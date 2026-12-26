"""
Finds employers' own job listings through Headcount Labs, which reads company career sites and hiring systems.

We keep no jobs: every search is asked when the visitor makes it, and the answer is passed on and forgotten.
Only equal searches running at the same moment share one request. Headcount Labs keeps the list and checks it
about daily, so a job can be closed for a while before it disappears here.
Terms: https://headcountlabs.com/docs. The page must credit "Job data: Headcount Labs" with a link, and a
posting's own `attribution` when it is required.
"""

import asyncio
import json
import logging
import re
import time
from collections import Counter, deque
from datetime import datetime, timedelta, timezone
from typing import Any, Optional
from urllib.parse import urlsplit

import aiohttp

from app.config import settings

logger = logging.getLogger("app.services.job_feed")

API = "https://api.headcountlabs.com/v1/jobs"
PAGE_SIZE = 50  # Jobs asked for at a time, over all names and places of a search.
FEW_JOBS = 20  # With fewer recent jobs than this, older ones are asked for as well.
RECENT_DAYS = 7  # The list cannot be sorted by posting date, so the newest jobs are asked for first.
CITY_MILES = 25
TIMEOUT_S = 18
AROUND_TIMEOUT_S = 10  # Around a city the answer comes in 1 to 5 seconds, or not at all.
SLOW_S = 10  # After a slower first round, older jobs wait until asked for. The page gives up after 45 seconds.
PAUSE_S = 600
MAX_CHECK_AGE = timedelta(days=14)  # A listing nobody has looked at for longer may well be closed.
REPOST_AGE = timedelta(days=14)
FIELDS = "title,employer_name,locations,work_arrangement,postings"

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

COUNTRIES = {
    "us": "US", "usa": "US", "united states": "US", "america": "US",
    "uk": "GB", "united kingdom": "GB", "england": "GB",
    "canada": "CA", "australia": "AU", "india": "IN", "germany": "DE", "france": "FR", "ireland": "IE",
}
# Cities that share their name with a larger American place, such as Manchester and Melbourne, are left out.
FOREIGN_CITIES = {
    "london": "GB", "toronto": "CA", "vancouver": "CA", "montreal": "CA",
    "sydney": "AU", "berlin": "DE", "munich": "DE", "paris": "FR", "dublin": "IE",
    "bangalore": "IN", "bengaluru": "IN", "mumbai": "IN", "hyderabad": "IN",
}
# A search around a city needs its state. Other cities typed without one are matched by name alone.
CITIES = {
    "new york": "New York, NY", "nyc": "New York, NY", "new york city": "New York, NY",
    "san francisco": "San Francisco, CA", "sf": "San Francisco, CA", "bay area": "San Francisco, CA",
    "san francisco bay area": "San Francisco, CA", "silicon valley": "San Jose, CA", "san jose": "San Jose, CA",
    "la": "Los Angeles, CA", "los angeles": "Los Angeles, CA", "san diego": "San Diego, CA",
    "sacramento": "Sacramento, CA", "chicago": "Chicago, IL", "houston": "Houston, TX", "dallas": "Dallas, TX",
    "austin": "Austin, TX", "san antonio": "San Antonio, TX", "phoenix": "Phoenix, AZ",
    "philadelphia": "Philadelphia, PA", "pittsburgh": "Pittsburgh, PA", "boston": "Boston, MA",
    "seattle": "Seattle, WA", "denver": "Denver, CO", "atlanta": "Atlanta, GA", "miami": "Miami, FL",
    "tampa": "Tampa, FL", "orlando": "Orlando, FL", "detroit": "Detroit, MI", "minneapolis": "Minneapolis, MN",
    "las vegas": "Las Vegas, NV", "baltimore": "Baltimore, MD", "charlotte": "Charlotte, NC",
    "raleigh": "Raleigh, NC", "nashville": "Nashville, TN", "salt lake city": "Salt Lake City, UT",
    "dc": "Washington, DC", "washington dc": "Washington, DC", "washington, dc": "Washington, DC",
}

# Networks that copy listings from employers, and software made for staffing agencies. At most 10 can be left out.
LEFT_OUT_SOURCES = (
    "directemployers", "welcometothejungle", "recruiterflow", "bullhorn", "jobadder", "manatal", "zoho_recruit",
)
# Job sites. A listing that only leads to one of these is not the employer's own.
JOB_SITES = re.compile(
    r"(^|\.)(adzuna|appcast|builtin|careerbuilder|dejobs|doximity|flexjobs|glassdoor|healthecareers|indeed|jobgether|"
    r"jobot|jooble|lensa|naukri|ourability|reed|seek|simplyhired|snagajob|talentify|themuse|totaljobs|vivian|wellfound|"
    r"ziprecruiter)\.(co\.|com\.)?[a-z]+$|^(www\.)?(dice|linkedin|monster|talent)\.(co\.|com\.)?[a-z]+$|-(healthcare|jobs)\.jobs$"
)
# Staffing agencies and job sites that list other companies' jobs, often without saying whose they are.
AGENCIES = re.compile(
    r"\b(staffing|recruiters?|recruitment|talent (solutions|partners)|employment agency|(human resources|personnel) services|"
    r"(truck|driver|medical|healthcare|executive|technical) recruiting|cross country (healthcare|nurses|medical)|"
    r"beacon hill (solutions|associates)|supplemental health care|express employment)\b|"
    r"^(24-mag|actalent|addison group|adecco|aerotek|akkodis|allegis|amn healthcare|apex systems|aya healthcare|"
    r"collabera|creative circle|cybercoders|derex technologies|hays|host healthcare|insight global|ironside human resources|"
    r"jobgether|jobot|judge group|kelly services|kforce|lensa|manpower(group)?|medical solutions(,? (llc|inc))?$|"
    r"motion recruitment|peopleready|pivotal solutions|randstad|robert half|spherion|staffmark|teksystems|"
    r"the judge group|the staff pad|totalmed|trueblue|trustaff|vaco)\b",
    re.I,
)
WORKPLACE = {"remote": "Remote", "hybrid": "Hybrid", "in_person": "On-site"}
PER = {"hour": "an hour", "day": "a day", "week": "a week", "month": "a month", "year": "a year"}


class FeedBusy(Exception):
    """We are at a limit."""


class FeedError(Exception):
    """Headcount Labs could not be read."""


class CannotSearchAround(FeedError):
    """Headcount Labs does not know the city, or gave up on the area around it."""


def place_filters(place: str) -> dict[str, str]:
    """The place filters for what someone typed."""
    typed = re.sub(r"\s+", " ", place).strip()
    key = typed.lower().replace(".", "")
    if not key:
        return {"country": "US"}
    if key in COUNTRIES:
        return {"country": COUNTRIES[key]}
    if key in FOREIGN_CITIES:
        return {"city": typed, "country": FOREIGN_CITIES[key]}
    # "LA" is Los Angeles to most people, as it is in the rest of the tool.
    if key in CITIES:
        return _around(CITIES[key])
    if key in STATE_NAMES:
        return {"state": STATE_CODES[STATE_NAMES[key]], "country": "US"}
    if re.fullmatch(r"\d{5}", key):
        return _around(key)
    city, _, state = typed.rpartition(",")
    state = STATE_NAMES.get(state.strip().lower().replace(".", "")) or state.strip()
    if city and state in STATE_CODES:
        return _around(f"{city.strip()}, {STATE_CODES[state]}")
    return {"city": typed, "country": "US"}


def _around(near: str) -> dict[str, str]:
    return {"near": near, "radius_miles": str(CITY_MILES), "country": "US"}


def _dict(value: Any) -> dict:
    return value if isinstance(value, dict) else {}


def _list(value: Any) -> list:
    return value if isinstance(value, list) else []


def _value(field: Any) -> Any:
    """Their fields say how a value was found: {"state": "known", "value": ...}."""
    return _dict(field).get("value")


def _text(value: Any) -> str:
    return re.sub(r"\s+", " ", value).strip() if isinstance(value, str) else ""


def _time(value: Any) -> Optional[datetime]:
    try:
        when = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    return when if when.tzinfo else when.replace(tzinfo=timezone.utc)


def _ms(when: Optional[datetime]) -> Optional[int]:
    # Midnight means that only the day is known. Noon is the same day in America too.
    if when and when.time() == datetime.min.time():
        when += timedelta(hours=12)
    return int(when.timestamp() * 1000) if when else None


def _location(place: Any) -> str:
    place = _dict(place)
    city, country = _text(place.get("city")).rstrip(".,"), _text(place.get("country"))
    region = _text(place.get("region")).removeprefix(f"{country}-")
    if country == "US":
        return ", ".join(filter(None, [city, region if city else STATES.get(region, region)])) or "United States"
    return ", ".join(filter(None, [city, country]))


def _salary(pay: Any) -> str:
    pay = _dict(pay)
    low, high, per = pay.get("min"), pay.get("max"), PER.get(_text(pay.get("interval")).lower())
    amounts = [v for v in (low, high) if isinstance(v, (int, float)) and not isinstance(v, bool) and v > 0]
    if not amounts or not per:
        return ""
    # Cents matter for an hourly wage, and thousands for a yearly one.
    shown = [f"{round(v / 1000)}K" if v >= 10_000 else f"{v:,.2f}".removesuffix(".00") for v in amounts]
    return f"{_text(pay.get('currency'))} {' to '.join(dict.fromkeys(shown))} {per}".strip()


def _own_link(posting: dict) -> str:
    """The link to the listing on the employer's own site or hiring system, or nothing."""
    for name in ("posting_url", "application_url"):
        url = _value(posting.get(name))
        try:
            parts = urlsplit(url)
            host = (parts.hostname or "").lower()
        except (TypeError, ValueError, AttributeError):
            continue
        if parts.scheme in ("http", "https") and "." in host and not JOB_SITES.search(host):
            return url
    return ""


def _credit(posting: dict) -> Optional[dict[str, str]]:
    credit = _dict(posting.get("attribution"))
    text, link = _text(credit.get("text")), credit.get("link")
    if not credit.get("required") or not text:
        return None
    return {"text": text, "url": link if isinstance(link, str) and link.startswith("https://") else ""}


def read_job(job: Any, now: datetime) -> Optional[dict]:
    """One job in the shape of the frontend's LiveJob, or None when it is not an employer's own open listing."""
    job = _dict(job)
    title, company = _text(_value(job.get("title"))), _text(_value(job.get("employer_name")))
    if not title or not job.get("job_id") or not company or AGENCIES.search(company):
        return None
    listed = []
    for posting in map(_dict, _list(job.get("postings"))):
        checked, url = _time(posting.get("last_completed_fetch_at")), _own_link(posting)
        if posting.get("posting_status") != "listed" or posting.get("source") in LEFT_OUT_SOURCES or not url:
            continue
        # Large sites such as Walmart's are never read completely, so they have no date. Those count as open too.
        if checked is None or now - checked <= MAX_CHECK_AGE:
            listed.append((checked is not None, checked or now, url, posting))
    if not listed:
        return None
    *_, url, posting = max(listed, key=lambda found: found[:2])
    posted, seen = _time(posting.get("source_posted_at")), _time(posting.get("first_seen_at"))
    places = [_location(_value(place)) for place in _list(job.get("locations"))]
    return {
        "id": f"headcount-{job['job_id']}",
        "company": company,
        "title": title,
        "url": url,
        "locations": list(dict.fromkeys(filter(None, places))),
        "workplace": WORKPLACE.get(_text(_value(job.get("work_arrangement"))), ""),
        "salary": _salary(_value(posting.get("pay"))),
        "postedAt": _ms(posted),
        # Employers often give an old listing a new date. This is how long it has really been around.
        "firstSeenAt": _ms(seen) if posted and seen and posted - seen > REPOST_AGE else None,
        "source": "headcount",
        "credit": _credit(posting),
    }


# Where a search continues for one name in one place: (0 for recent jobs or 1 for older ones, their cursor).
Spot = tuple[int, str]


def read_after(after: str, count: int) -> list[Optional[Spot]]:
    """Where to continue, as sent with the page before. None means that a name and place have no more jobs."""
    if not after:
        return [(0, "")] * count
    spots = json.loads(after)
    if not isinstance(spots, list) or len(spots) != count:
        raise ValueError("not a place to continue from")
    for spot in spots:
        if spot is not None and not (
            isinstance(spot, list) and len(spot) == 2 and spot[0] in (0, 1) and isinstance(spot[1], str)
        ):
            raise ValueError("not a place to continue from")
    return [spot and (spot[0], spot[1]) for spot in spots]


# Marks the cursor of a search inside a city, made when the search around it did not work.
IN_CITY = "in-city:"


def _unsorted(params: dict[str, str]) -> dict[str, str]:
    """
    Around a city, sorting takes 10 to 25 seconds, against 1 to 5 without. Unsorted, the listings of one nurse
    staffing agency fill the first pages, so the kind of source it uses is left out here. That also leaves out
    employers with a hiring system of their own, such as Walmart.
    """
    around = {**params, "exclude_source": f"{params['exclude_source']},employer_site"}
    del around["sort"]
    return around


class JobFeed:
    def __init__(self) -> None:
        self._running: dict[tuple, asyncio.Task] = {}
        self._minute: deque[float] = deque()
        self._day = ""
        self._jobs_today = 0
        self._asked_today = 0
        self._visitors: Counter[str] = Counter()  # Jobs sent to each visitor today.
        self._paused_until = 0.0

    @property
    def ready(self) -> bool:
        return bool(settings.HEADCOUNT_API_KEY)

    def _spend(self, visitor: str, jobs: int) -> None:
        """Counts one request for this many jobs, or refuses it when a limit is reached."""
        now, day = time.monotonic(), datetime.now(timezone.utc).date().isoformat()
        if day != self._day:
            self._day, self._jobs_today, self._asked_today = day, 0, 0
            self._visitors.clear()
        while self._minute and now - self._minute[0] > 60:
            self._minute.popleft()
        if (
            now < self._paused_until
            or self._jobs_today + jobs > settings.HEADCOUNT_DAILY_JOBS
            or self._asked_today >= settings.HEADCOUNT_DAILY_REQUESTS
            or self._visitors[visitor] + jobs > settings.HEADCOUNT_VISITOR_JOBS
            or len(self._minute) >= settings.HEADCOUNT_MINUTE_REQUESTS
        ):
            raise FeedBusy
        self._asked_today += 1
        self._jobs_today += jobs
        self._visitors[visitor] += jobs
        self._minute.append(now)

    async def _get(self, params: dict[str, str]) -> Any:
        headers = {"Accept": "application/json", "Authorization": f"Bearer {settings.HEADCOUNT_API_KEY}"}
        try:
            timeout = aiohttp.ClientTimeout(total=AROUND_TIMEOUT_S if "near" in params else TIMEOUT_S)
            async with aiohttp.ClientSession(timeout=timeout, trust_env=True) as session:
                async with session.get(API, params=params, headers=headers) as answer:
                    if answer.status == 429:
                        self._paused_until = time.monotonic() + PAUSE_S
                        logger.warning("Headcount Labs says we are over a limit")
                        raise FeedBusy
                    if answer.status in (400, 503) and "near" in params:
                        raise CannotSearchAround
                    if answer.status != 200:
                        logger.error("Headcount Labs answered %s", answer.status)
                        raise FeedError
                    return await answer.json(content_type=None)
        except asyncio.TimeoutError:
            logger.warning("Headcount Labs took too long")
            raise (CannotSearchAround if "near" in params else FeedError) from None
        except (aiohttp.ClientError, ValueError) as error:
            logger.error("Headcount Labs could not be read: %s", type(error).__name__)
            raise FeedError from None

    async def _load(self, params: dict[str, str], visitor: str) -> tuple[list, str]:
        asked = int(params["limit"])
        self._spend(visitor, asked)
        data = _dict(await self._get(params))
        rows = data.get("data")
        if not isinstance(rows, list):
            logger.error("Headcount Labs sent an unexpected answer")
            raise FeedError
        # Only the jobs that came count. Those asked for were set aside, in case other requests come in between.
        unused = max(asked - len(rows), 0)
        self._jobs_today -= min(unused, self._jobs_today)
        self._visitors[visitor] -= min(unused, self._visitors[visitor])
        return rows, _text(data.get("next_cursor"))

    async def _ask(self, params: dict[str, str], visitor: str) -> tuple[list, str]:
        """Jobs and the cursor for the next ones. Equal requests at the same moment are sent once."""
        key = tuple(sorted(params.items()))
        task = self._running.get(key)
        if task is None:
            task = asyncio.create_task(self._load(params, visitor))
            self._running[key] = task
            task.add_done_callback(lambda _: self._running.pop(key, None))
        # A visitor who leaves must not cancel the request for the others.
        return await asyncio.shield(task)

    async def _step(self, query: dict[str, str], spot: Spot, days: Optional[int], visitor: str) -> tuple[list, Optional[Spot]]:
        """The next jobs of one name in one place, and where to continue."""
        older, cursor = spot
        today = datetime.now(timezone.utc).date()
        split = today - timedelta(days=RECENT_DAYS)
        params = dict(query)
        if not older:
            params["posted_since"] = (today - timedelta(days=min(days or RECENT_DAYS, RECENT_DAYS))).isoformat()
        else:
            params["posted_until"] = (split - timedelta(days=1)).isoformat()
            if days:
                params["posted_since"] = (today - timedelta(days=days)).isoformat()
        in_city = cursor.startswith(IN_CITY)
        if cursor:
            params["cursor"] = cursor.removeprefix(IN_CITY)
        if "near" in params and not in_city:
            try:
                rows, following = await self._ask(_unsorted(params), visitor)
            except CannotSearchAround:
                if cursor or "," not in params["near"]:
                    raise
                in_city = True
        if in_city:
            city, _, state = params.pop("near", "").partition(", ")
            params.pop("radius_miles", None)
            rows, following = await self._ask({**params, "city": city, "state": state}, visitor)
            following = following and IN_CITY + following
        elif "near" not in params:
            rows, following = await self._ask(params, visitor)
        if following:
            return rows, (older, following)
        has_older = not older and (days is None or days > RECENT_DAYS)
        return rows, (1, "") if has_older else None

    async def search(
        self,
        titles: list[str],
        places: list[str],
        days: Optional[int] = None,
        remote: bool = False,
        after: str = "",
        visitor: str = "",
    ) -> dict[str, Any]:
        """
        `status` is ok, off (no key yet), busy (at a limit) or error. Jobs found before a problem are still sent.
        `after` continues a search and is empty when there are no more jobs. Raises ValueError for a damaged one.
        """
        if not self.ready:
            return {"status": "off", "jobs": [], "after": ""}
        queries = [
            {
                "title": title,
                **place_filters(place),
                **({"work_arrangement": "remote"} if remote else {}),
                "currentness": "current",
                "exclude_source": ",".join(LEFT_OUT_SOURCES),
                "sort": "updated",
                "fields": FIELDS,
                "limit": str(PAGE_SIZE // (len(titles) * max(len(places), 1))),
            }
            for place in places or [""]
            for title in titles
        ]
        spots = read_after(after, len(queries))
        found: dict[str, dict] = {}
        status, now, start = "ok", datetime.now(timezone.utc), time.monotonic()
        # Usually one round. A second one adds older jobs when few are recent.
        for _ in range(2):
            open_spots = [i for i, spot in enumerate(spots) if spot]
            answers = await asyncio.gather(
                *(self._step(queries[i], spots[i], days, visitor) for i in open_spots), return_exceptions=True
            )
            for i, answer in zip(open_spots, answers):
                if isinstance(answer, FeedBusy):
                    status = "busy"
                elif isinstance(answer, FeedError):
                    status = "error" if status == "ok" else status
                elif isinstance(answer, BaseException):
                    raise answer
                else:
                    rows, spots[i] = answer
                    found |= {job["id"]: job for job in (read_job(row, now) for row in rows) if job}
            if status != "ok" or len(found) >= FEW_JOBS or not any(spots) or time.monotonic() - start > SLOW_S:
                break
        return {
            "status": status,
            "jobs": list(found.values()),
            "after": json.dumps(spots, separators=(",", ":")) if any(spots) else "",
        }


feed = JobFeed()
