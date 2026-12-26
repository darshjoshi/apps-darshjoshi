"""Run with: python -m unittest discover tests"""

import asyncio
import json
import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.config import settings  # noqa: E402
from app.services.job_feed import CannotSearchAround, FeedBusy, FeedError, JobFeed, place_filters, read_after, read_job  # noqa: E402

NOW = datetime(2026, 12, 26, 12, tzinfo=timezone.utc)


def known(value):
    return {"state": "known", "value": value}


def posting(**over):
    return {
        "source": "workday",
        "posting_status": "listed",
        "posting_url": known("https://sutter.wd1.myworkdayjobs.com/careers/job/1"),
        "application_url": known("https://sutter.wd1.myworkdayjobs.com/careers/job/1/apply"),
        "pay": known({"min": 58.5, "max": 70, "currency": "USD", "interval": "hour"}),
        "source_posted_at": "2026-12-20T10:00:00.000Z",
        "first_seen_at": "2026-12-20T18:00:00.000Z",
        "last_completed_fetch_at": "2026-12-26T02:00:00.000Z",
        "attribution": {"required": None, "text": None, "link": None},
        **over,
    }


def row(n=1, **over):
    return {
        "job_id": str(n),
        "title": known("Registered  Nurse"),
        "employer_name": known("Sutter Health"),
        "locations": [known({"city": "San Jose", "region": "US-CA", "country": "US"})],
        "work_arrangement": known("in_person"),
        "postings": [posting()],
        **over,
    }


class ReadJob(unittest.TestCase):
    def test_a_listing_becomes_a_live_job(self):
        self.assertEqual(
            read_job(row(), NOW),
            {
                "id": "headcount-1",
                "company": "Sutter Health",
                "title": "Registered Nurse",
                "url": "https://sutter.wd1.myworkdayjobs.com/careers/job/1",
                "locations": ["San Jose, CA"],
                "workplace": "On-site",
                "salary": "USD 58.50 to 70 an hour",
                "postedAt": 1797760800000,
                "firstSeenAt": None,
                "source": "headcount",
                "credit": None,
            },
        )

    def test_only_the_employers_own_link_is_shown(self):
        for url in ["https://www.glassdoor.co.uk/x", "https://www.monster.co.uk/x", "https://www.doximity.com/x", "https://cvs.ourability.jobs/x", "https://www.indeed.com/x", "javascript:alert(1)", None, 5]:
            self.assertIsNone(read_job(row(postings=[posting(posting_url=known(url), application_url=known(url))]), NOW), url)
        copies = [posting(source="directemployers", posting_url=known("https://sutter.dejobs.org/1")), posting()]
        self.assertIn("myworkdayjobs", read_job(row(postings=copies), NOW)["url"])
        self.assertIsNone(read_job(row(postings=copies[:1]), NOW))
        for url in ["https://careers.linkedin.com/x", "https://jobs.lever.co/x", "https://talent.stanford.edu/x", "https://careers.monstercable.com/x"]:
            self.assertEqual(read_job(row(postings=[posting(posting_url=known(url))]), NOW)["url"], url)

    def test_agencies_and_unnamed_employers_are_left_out(self):
        for name in ["Siemens Medical Solutions USA, Inc.", "Cross Country Home Services", "Department of Employment Services", "U.S. Army Recruiting Command", "Haystack"]:
            self.assertIsNotNone(read_job(row(employer_name=known(name)), NOW), name)
        for name in ["Medical Solutions", "Ironside Human Resources", "AMN Healthcare", "Synergy Medical Staffing", "Jobgether", "10-4 Truck Recruiting", "", None]:
            self.assertIsNone(read_job(row(employer_name=known(name)), NOW), name)

    def test_closed_and_long_unchecked_listings_are_left_out(self):
        self.assertIsNone(read_job(row(postings=[posting(posting_status="no_longer_listed")]), NOW))
        self.assertIsNone(read_job(row(postings=[posting(last_completed_fetch_at="2026-11-28T00:00:00Z")]), NOW))
        self.assertIsNotNone(read_job(row(postings=[posting(last_completed_fetch_at=None)]), NOW))

    def test_an_old_listing_with_a_new_date_says_so(self):
        job = read_job(row(postings=[posting(first_seen_at="2026-09-07T00:00:00Z")]), NOW)
        self.assertEqual(datetime.fromtimestamp(job["firstSeenAt"] / 1000, timezone.utc).date().isoformat(), "2026-09-07")

    def test_a_date_without_a_time_stays_the_same_day_in_america(self):
        job = read_job(row(postings=[posting(source_posted_at="2026-12-25T00:00:00.000Z")]), NOW)
        in_california = datetime.fromtimestamp(job["postedAt"] / 1000, timezone(timedelta(hours=-8)))
        self.assertEqual(in_california.date().isoformat(), "2026-12-25")

    def test_a_required_credit_is_passed_on(self):
        credit = {"required": True, "text": "Source: X", "link": "https://x.example"}
        self.assertEqual(read_job(row(postings=[posting(attribution=credit)]), NOW)["credit"], {"text": "Source: X", "url": "https://x.example"})

    def test_damaged_jobs_do_not_break_the_list(self):
        for bad in [None, "x", {}, row(title=None), row(job_id=None), row(postings=None), row(postings=["x", None])]:
            self.assertIsNone(read_job(bad, NOW))
        job = read_job(row(locations=None, work_arrangement={"state": "source_omitted"}, postings=[posting(pay=None, source_posted_at=None)]), NOW)
        self.assertEqual((job["locations"], job["workplace"], job["salary"], job["postedAt"]), ([], "", "", None))

    def test_places_and_pay(self):
        places = [{"region": "US-OH", "country": "US"}, {"country": "US"}, {"city": "London", "region": "GB-LND", "country": "GB"}]
        self.assertEqual(read_job(row(locations=[known(p) for p in places]), NOW)["locations"], ["Ohio", "United States", "London, GB"])
        for pay, shown in [
            ({"min": 119400, "max": 136200, "currency": "USD", "interval": "year"}, "USD 119K to 136K a year"),
            ({"min": 20, "max": 20, "currency": "USD", "interval": "hour"}, "USD 20 an hour"),
            ({"min": 20, "max": 30, "currency": "USD"}, ""),
        ]:
            self.assertEqual(read_job(row(postings=[posting(pay=known(pay))]), NOW)["salary"], shown)


class Places(unittest.TestCase):
    def test_states_cities_and_countries(self):
        for typed in ["California", "CA", "california "]:
            self.assertEqual(place_filters(typed), {"state": "CA", "country": "US"})
        for typed, near in {"New York": "New York, NY", "LA": "Los Angeles, CA", "Billings, Montana": "Billings, MT", "Washington, D.C.": "Washington, DC", "78701": "78701"}.items():
            self.assertEqual(place_filters(typed)["near"], near)
        self.assertEqual(place_filters("NY"), {"state": "NY", "country": "US"})
        self.assertEqual(place_filters("Tulsa"), {"city": "Tulsa", "country": "US"})
        self.assertEqual(place_filters("London"), {"city": "London", "country": "GB"})
        self.assertEqual(place_filters("Ireland"), {"country": "IE"})


class Search(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        limits = {"HEADCOUNT_API_KEY": "key", "HEADCOUNT_DAILY_JOBS": 3200, "HEADCOUNT_DAILY_REQUESTS": 950, "HEADCOUNT_MINUTE_REQUESTS": 50, "HEADCOUNT_VISITOR_JOBS": 600}
        for name, value in limits.items():
            p = patch.object(settings, name, value)
            p.start()
            self.addCleanup(p.stop)
        self.feed = JobFeed()
        self.asked = []
        self.answers = {}
        self.today = datetime.now(timezone.utc).date()

        async def get(params):
            self.asked.append(params)
            await asyncio.sleep(0)
            when = "older" if "posted_until" in params else "recent"
            answer = self.answers.get((params["title"], when), [])
            if isinstance(answer, Exception):
                raise answer
            fresh = datetime.now(timezone.utc).isoformat()
            rows, cursor = answer if isinstance(answer, tuple) else (answer, None)
            return {"data": [row(n, postings=[posting(last_completed_fetch_at=fresh)]) for n in rows], "next_cursor": cursor}

        self.feed._get = get

    async def find(self, titles=("Registered Nurse",), places=("California",), days=30, remote=False, after="", visitor=""):
        return await self.feed.search(list(titles), list(places), days, remote, after, visitor)

    async def test_off_without_a_key(self):
        with patch.object(settings, "HEADCOUNT_API_KEY", ""):
            self.assertEqual((await self.find())["status"], "off")
        self.assertEqual(self.asked, [])

    async def test_enough_recent_jobs_need_one_request(self):
        self.answers["Registered Nurse", "recent"] = (range(50), "next")
        answer = await self.find()
        self.assertEqual((answer["status"], len(answer["jobs"]), len(self.asked)), ("ok", 50, 1))
        self.assertEqual(json.loads(answer["after"]), [[0, "next"]])
        self.assertEqual(self.asked[0]["posted_since"], (self.today - timedelta(days=7)).isoformat())
        self.assertEqual(self.asked[0]["state"], "CA")

    async def test_older_jobs_fill_a_short_list_without_overlap(self):
        self.answers = {("Registered Nurse", "recent"): [1], ("Registered Nurse", "older"): [2]}
        answer = await self.find()
        self.assertEqual([j["id"] for j in answer["jobs"]], ["headcount-1", "headcount-2"])
        self.assertEqual(answer["after"], "")
        self.assertEqual(self.asked[1]["posted_until"], (self.today - timedelta(days=8)).isoformat())
        self.assertEqual(self.asked[1]["posted_since"], (self.today - timedelta(days=30)).isoformat())

    async def test_jobs_around_a_city_are_not_sorted(self):
        await self.find(places=["Austin, TX"], days=7)
        await self.find(days=7)
        self.assertEqual([("sort" in p, "employer_site" in p["exclude_source"]) for p in self.asked], [(False, True), (True, False)])

    async def test_a_week_or_less_never_asks_for_older_jobs(self):
        for days in (1, 7):
            self.asked.clear()
            self.assertEqual((await self.find(days=days))["after"], "")
            self.assertEqual([p["posted_since"] for p in self.asked], [(self.today - timedelta(days=days)).isoformat()])

    async def test_any_date_has_no_start(self):
        await self.find(days=None)
        self.assertNotIn("posted_since", self.asked[1])

    async def test_both_names_share_the_page_and_the_same_job_is_shown_once(self):
        self.answers = {("Registered Nurse", "recent"): range(20), ("RN", "recent"): range(10, 30)}
        answer = await self.find(titles=["Registered Nurse", "RN"])
        self.assertEqual(len(answer["jobs"]), 30)
        self.assertEqual([p["limit"] for p in self.asked], ["25", "25"])

    async def test_the_next_jobs_continue_each_name_where_it_stopped(self):
        self.answers = {("Registered Nurse", "recent"): (range(25), "a"), ("RN", "recent"): range(25, 30)}
        titles = ["Registered Nurse", "RN"]
        after = (await self.find(titles=titles, days=7))["after"]
        self.assertEqual(json.loads(after), [[0, "a"], None])
        self.asked.clear()
        await self.find(titles=titles, days=7, after=after)
        self.assertEqual([(p["title"], p["cursor"]) for p in self.asked], [("Registered Nurse", "a")])

    async def test_a_damaged_continuation_is_refused(self):
        for bad in ["x", "{}", "[]", "[1]", '[[2,""]]', '[[0,5]]', "[null,null]"]:
            with self.assertRaises(ValueError, msg=bad):
                read_after(bad, 1)

    async def test_nothing_is_kept_after_an_answer(self):
        await asyncio.gather(self.find(days=7), self.find(places=["CA"], days=7))
        self.assertEqual(len(self.asked), 1, "equal searches at the same moment share a request")
        await self.find(days=7)
        self.assertEqual(len(self.asked), 2, "a later search is asked again")
        await asyncio.sleep(0)
        self.assertEqual(self.feed._running, {})

    async def test_limits(self):
        for name, value in {"HEADCOUNT_DAILY_JOBS": 60, "HEADCOUNT_DAILY_REQUESTS": 1, "HEADCOUNT_MINUTE_REQUESTS": 1, "HEADCOUNT_VISITOR_JOBS": 60}.items():
            self.feed.__init__()
            self.answers["Registered Nurse", "recent"] = range(30)
            with patch.object(settings, name, value):
                self.assertEqual((await self.find(visitor="a"))["status"], "ok")
                self.assertEqual((await self.find(visitor="a"))["status"], "busy", name)
                expected = "ok" if name == "HEADCOUNT_VISITOR_JOBS" else "busy"
                self.assertEqual((await self.find(visitor="b"))["status"], expected, name)

    async def test_jobs_found_before_a_problem_are_kept(self):
        for problem, status in [(FeedBusy(), "busy"), (FeedError(), "error")]:
            self.answers = {("Registered Nurse", "recent"): [1], ("RN", "recent"): problem}
            answer = await self.find(titles=["Registered Nurse", "RN"])
            self.assertEqual((answer["status"], len(answer["jobs"])), (status, 1))
            self.assertEqual(json.loads(answer["after"])[1], [0, ""], "the failed part can be asked again")

    async def test_a_city_that_cannot_be_searched_around_is_searched_by_name(self):
        get = self.feed._get

        async def no_map(params):
            if "near" in params:
                raise CannotSearchAround
            return await get(params)

        self.feed._get = no_map
        self.answers["Registered Nurse", "recent"] = (range(50), "c")
        answer = await self.find(places=["Smallville, KS"], days=7)
        self.assertEqual((answer["status"], json.loads(answer["after"])), ("ok", [[0, "in-city:c"]]))
        await self.find(places=["Smallville, KS"], days=7, after=answer["after"])
        self.assertEqual((self.asked[1]["city"], self.asked[1]["cursor"]), ("Smallville", "c"))
        self.assertEqual((self.asked[0]["city"], self.asked[0]["state"]), ("Smallville", "KS"))
        self.assertEqual((await self.find(places=["00000"], days=7))["status"], "error")


if __name__ == "__main__":
    unittest.main()
