"""
Finds jobs across the whole market through Adzuna's search API.

Adzuna's free plan allows few requests, so answers are kept for a while, equal searches share one
request, and we stop for the day before the limit instead of running into it.
Terms: https://developer.adzuna.com/docs/terms_of_service. Every job must be shown with an Adzuna
label and Adzuna's own link, and vacancy counts must not be published, so `count` is never passed on.
"""

import asyncio
import html
import logging
import re
import time
from collections import Counter, OrderedDict, deque
from datetime import datetime, timezone
from typing import Any, Optional
from urllib.parse import urlsplit

import aiohttp

from app.config import settings

logger = logging.getLogger("app.services.job_feed")

API = "https://api.adzuna.com/v1/api/jobs/{country}/search/{page}"
PAGE_SIZE = 50  # The most Adzuna sends at once.
FEW_JOBS = 20  # With fewer jobs than this, another name for the job is tried as well.
CITY_KM = 40  # Adzuna's own default is 5 km, which leaves out the suburbs.
TIMEOUT_S = 10
KEEP_S = 6 * 3600
KEEP_TODAY_S = 3600
KEEP_PROBLEM_S = 120  # So a search that fails does not use up the day.
LAST_PAGE = 10
ANY_DATE = 100_000  # Days. Longer than any job stays open.
MAX_KEPT = 300
PAUSE_S = 600

STATES = {
    "AL": "Alabama", "AK": "Alaska", "AZ": "Arizona", "AR": "Arkansas", "CA": "California", "CO": "Colorado",
    "CT": "Connecticut", "DE": "Delaware", "FL": "Florida", "GA": "Georgia", "HI": "Hawaii", "ID": "Idaho",
    "IL": "Illinois", "IN": "Indiana", "IA": "Iowa", "KS": "Kansas", "KY": "Kentucky", "LA": "Louisiana",
    "ME": "Maine", "MD": "Maryland", "MA": "Massachusetts", "MI": "Michigan", "MN": "Minnesota",
    "MS": "Mississippi", "MO": "Missouri", "MT": "Montana", "NE": "Nebraska", "NV": "Nevada",
    "NH": "New Hampshire", "NJ": "New Jersey", "NM": "New Mexico", "NY": "New York", "NC": "North Carolina",
    "ND": "North Dakota", "OH": "Ohio", "OK": "Oklahoma", "OR": "Oregon", "PA": "Pennsylvania",
    "RI": "Rhode Island", "SC": "South Carolina", "SD": "South Dakota", "TN": "Tennessee", "TX": "Texas",
    "UT": "Utah", "VT": "Vermont", "VA": "Virginia", "WA": "Washington", "WV": "West Virginia",
    "WI": "Wisconsin", "WY": "Wyoming",
}
STATE_CODES = {name: code for code, name in STATES.items()}
# "New York" alone usually means the city, so only "New York State" or "NY" means the state.
STATE_NAMES = {name.lower(): name for name in STATES.values() if name != "New York"}
STATE_NAMES |= {code.lower(): name for code, name in STATES.items()}
STATE_NAMES |= {"new york state": "New York", "washington state": "Washington"}

# Adzuna has one job list per country. Everything not listed here is looked up in the United States.
COUNTRIES = {
    "us": "us", "usa": "us", "united states": "us", "america": "us",
    "uk": "gb", "united kingdom": "gb", "england": "gb",
    "canada": "ca", "australia": "au", "india": "in", "germany": "de", "france": "fr", "ireland": None,
}
# Cities that share their name with a larger American place, such as Manchester and Melbourne, are left out.
FOREIGN_CITIES = {
    "london": "gb", "toronto": "ca", "vancouver": "ca", "montreal": "ca",
    "sydney": "au", "berlin": "de", "munich": "de", "paris": "fr",
    "bangalore": "in", "bengaluru": "in", "mumbai": "in", "hyderabad": "in",
}
CURRENCY = {"us": "USD", "gb": "GBP", "ca": "CAD", "au": "AUD", "in": "INR", "de": "EUR", "fr": "EUR"}
# "san francisco" and "bay area" are the same search to a visitor, but Adzuna knows only the first.
SAME_PLACE = {
    "nyc": "New York", "new york city": "New York", "sf": "San Francisco", "la": "Los Angeles",
    "bay area": "San Francisco", "san francisco bay area": "San Francisco", "silicon valley": "San Jose",
    "dc": "Washington, DC", "washington dc": "Washington, DC",
}


class FeedBusy(Exception):
    """We are at a request limit."""


class FeedError(Exception):
    """Adzuna could not be read."""


def place_params(place: str) -> Optional[tuple[str, dict[str, str]]]:
    """The country list and the place filter for what someone typed, or None when Adzuna has no such list."""
    typed = re.sub(r"\s+", " ", place).strip()
    key = typed.lower().replace(".", "")
    if not key:
        return "us", {}
    if key in COUNTRIES:
        country = COUNTRIES[key]
        return (country, {}) if country else None
    if key in FOREIGN_CITIES:
        return FOREIGN_CITIES[key], {"where": typed, "distance": str(CITY_KM)}
    # "LA" is Los Angeles to most people, as it is in the rest of the tool.
    if key in SAME_PLACE:
        return "us", {"where": SAME_PLACE[key], "distance": str(CITY_KM)}
    if key in STATE_NAMES:
        return "us", {"location0": "US", "location1": STATE_NAMES[key]}
    return "us", {"where": typed, "distance": str(CITY_KM)}


def _text(value: Any) -> str:
    plain = re.sub(r"<[^>]*>", "", value) if isinstance(value, str) else ""
    return re.sub(r"\s+", " ", html.unescape(plain)).strip()


def _dict(value: Any) -> dict:
    return value if isinstance(value, dict) else {}


def _location(job: dict) -> str:
    """Adzuna writes "San Jose, Santa Clara County". People look for "San Jose, CA"."""
    location = _dict(job.get("location"))
    area = [_text(a) for a in location.get("area") or [] if _text(a)]
    if len(area) >= 2 and area[0] == "US":
        state = area[1]
        return f"{area[-1]}, {STATE_CODES.get(state, state)}" if len(area) > 2 else state
    return "United States" if area == ["US"] else _text(location.get("display_name"))


def _salary(job: dict, currency: str) -> str:
    """Pay the employer gave. Adzuna's own estimates are left out."""
    low, high = job.get("salary_min"), job.get("salary_max")
    if str(job.get("salary_is_predicted")) != "0" or not all(isinstance(v, (int, float)) for v in (low, high)):
        return ""
    if high < 1000:
        return ""  # Too low for a year, and Adzuna does not say what it is per.
    amounts = [f"{round(v / 1000)}K" if v >= 1000 else str(round(v)) for v in (low, high)]
    return f"{currency} {amounts[0] if amounts[0] == amounts[1] else ' to '.join(amounts)}"


# Many descriptions mention remote work without offering it, so a bare "remote" is not enough.
REMOTE = re.compile(
    r"\b(fully|100%|completely) remote\b|\bremote (position|role|job|opportunity|work)\b|\bwork(ing)? (from home|remotely)\b",
    re.I,
)
NOT_REMOTE = re.compile(r"\b(not|no|isn't|non)[\s-]+(a |an |eligible for |available for |fully )*(remote|work(ing)? from home)", re.I)


def _is_remote(title: str, description: str) -> bool:
    said = re.search(r"\bremote\b|\bwork from home\b", title, re.I) or REMOTE.search(description)
    return bool(said) and not NOT_REMOTE.search(f"{title}. {description}")


def _is_adzuna_link(url: Any) -> bool:
    try:
        parts = urlsplit(url)
        return parts.scheme == "https" and bool(re.search(r"(^|\.)adzuna\.[a-z.]{2,6}$", parts.hostname or ""))
    except (TypeError, ValueError, AttributeError):
        return False


def read_job(job: Any, country: str) -> Optional[dict]:
    """One Adzuna job in the shape of the frontend's LiveJob, or None when it cannot be shown."""
    job = _dict(job)
    title, url = _text(job.get("title")), job.get("redirect_url")
    if isinstance(url, str) and url.startswith("http://"):
        url = "https://" + url[len("http://"):]
    if not title or not job.get("id") or not _is_adzuna_link(url):
        return None
    location = _location(job)
    try:
        posted = int(datetime.fromisoformat(str(job.get("created")).replace("Z", "+00:00")).timestamp() * 1000)
    except ValueError:
        posted = None
    return {
        "id": f"adzuna-{job['id']}",
        "company": _text(_dict(job.get("company")).get("display_name")) or "Employer not named",
        "title": title,
        "url": url,
        "locations": [location] if location else [],
        "workplace": "Remote" if _is_remote(title, _text(job.get("description"))) else "",
        "salary": _salary(job, CURRENCY[country]),
        "postedAt": posted,
        "source": "adzuna",
    }


class JobFeed:
    def __init__(self) -> None:
        # Answers by search, without the date range: (kept until, days asked for, jobs or None after a problem).
        self._kept: OrderedDict[tuple, tuple[float, int, Optional[list]]] = OrderedDict()
        self._running: dict[tuple, asyncio.Task] = {}
        self._minute: deque[float] = deque()
        self._day = ""
        self._today = 0
        self._visitors: Counter[str] = Counter()
        self._paused_until = 0.0

    @property
    def ready(self) -> bool:
        return bool(settings.ADZUNA_APP_ID and settings.ADZUNA_APP_KEY)

    def _spend(self, visitor: str) -> None:
        """Counts one request, or refuses it when a limit is reached."""
        now, day = time.monotonic(), datetime.now(timezone.utc).date().isoformat()
        if day != self._day:
            self._day, self._today = day, 0
            self._visitors.clear()
        while self._minute and now - self._minute[0] > 60:
            self._minute.popleft()
        if (
            now < self._paused_until
            or self._today >= settings.ADZUNA_DAILY_LIMIT
            or self._visitors[visitor] >= settings.ADZUNA_VISITOR_LIMIT
            or len(self._minute) >= settings.ADZUNA_MINUTE_LIMIT
        ):
            raise FeedBusy
        self._today += 1
        self._visitors[visitor] += 1
        self._minute.append(now)

    async def _get(self, url: str, params: dict[str, str]) -> Any:
        """Never log the address or the exception text: both hold the key."""
        try:
            timeout = aiohttp.ClientTimeout(total=TIMEOUT_S)
            async with aiohttp.ClientSession(timeout=timeout, trust_env=True) as session:
                async with session.get(url, params=params, headers={"Accept": "application/json"}) as answer:
                    if answer.status == 429:
                        self._paused_until = time.monotonic() + PAUSE_S
                        logger.warning("Adzuna says we are over a limit")
                        raise FeedBusy
                    if answer.status != 200:
                        logger.error("Adzuna answered %s", answer.status)
                        raise FeedError
                    return await answer.json(content_type=None)
        except (aiohttp.ClientError, asyncio.TimeoutError, ValueError) as error:
            logger.error("Adzuna could not be read: %s", type(error).__name__)
            raise FeedError from None

    def _keep(self, key: tuple, seconds: float, days: int, rows: Optional[list]) -> None:
        self._kept[key] = (time.monotonic() + seconds, days, rows)
        self._kept.move_to_end(key)
        while len(self._kept) > MAX_KEPT:
            self._kept.popitem(last=False)

    def _find_kept(self, key: tuple, days: int) -> Optional[list]:
        until, kept_days, rows = self._kept.get(key, (0.0, 0, None))
        if until <= time.monotonic():
            return None
        if rows is None:
            if kept_days == days:
                raise FeedError
            return None
        # A short list from the last month already holds every job from the last week.
        # The visitor's page drops the older ones.
        holds_all = len(rows) < PAGE_SIZE and key[1] == 1 and kept_days >= days
        return rows if kept_days == days or holds_all else None

    async def _load(self, key: tuple, days: int, visitor: str, query: dict[str, str]) -> list[dict]:
        self._spend(visitor)
        params = {
            "app_id": settings.ADZUNA_APP_ID,
            "app_key": settings.ADZUNA_APP_KEY,
            "results_per_page": str(PAGE_SIZE),
            "sort_by": "date",
            **query,
        }
        if days != ANY_DATE:
            params["max_days_old"] = str(days)
        try:
            data = await self._get(API.format(country=key[0], page=key[1]), params)
            rows = _dict(data).get("results")
            if not isinstance(rows, list):
                logger.error("Adzuna sent an unexpected answer")
                raise FeedError
        except FeedError:
            self._keep(key, KEEP_PROBLEM_S, days, None)
            raise
        self._keep(key, KEEP_TODAY_S if days == 1 else KEEP_S, days, rows)
        return rows

    async def _page(self, country: str, page: int, query: dict[str, str], days: int, visitor: str) -> list[dict]:
        key = (country, page, *sorted((k, v.lower()) for k, v in query.items()))
        kept = self._find_kept(key, days)
        if kept is not None:
            return kept
        task = self._running.get((key, days))
        if task is None:
            task = asyncio.create_task(self._load(key, days, visitor, query))
            self._running[(key, days)] = task
            task.add_done_callback(lambda _: self._running.pop((key, days), None))
        # A visitor who leaves must not cancel the request for the others.
        return await asyncio.shield(task)

    async def search(
        self,
        titles: list[str],
        places: list[str],
        days: Optional[int] = None,
        remote: bool = False,
        page: int = 1,
        visitor: str = "",
    ) -> dict[str, Any]:
        """
        `status` is ok, off (no key yet), busy (at a limit) or error. Jobs found before a problem are still sent.
        `more` says whether the next page has jobs.
        """
        if not self.ready:
            return {"status": "off", "jobs": [], "more": False}
        found: dict[str, dict] = {}
        status, more = "ok", False
        for place in places or [""]:
            where = place_params(place)
            if where is None:
                continue
            country, filters = where
            in_place = 0
            for title in titles:
                query = {"title_only": title, **filters}
                if remote:
                    query["what"] = "remote"
                try:
                    # Nothing comes after a short page.
                    if page > 1 and len(await self._page(country, page - 1, query, days or ANY_DATE, visitor)) < PAGE_SIZE:
                        continue
                    rows = await self._page(country, page, query, days or ANY_DATE, visitor)
                except (FeedBusy, FeedError) as problem:
                    status = "busy" if isinstance(problem, FeedBusy) else "error"
                    break
                for job in filter(None, (read_job(row, country) for row in rows)):
                    found[job["id"]] = job
                in_place += len(rows)
                more = more or len(rows) == PAGE_SIZE
                # The job's other name costs a request of its own, so it only fills up a short list.
                if in_place >= FEW_JOBS:
                    break
        return {"status": status, "jobs": list(found.values()), "more": more and page < LAST_PAGE}


feed = JobFeed()
