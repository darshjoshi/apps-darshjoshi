"""Run with: python -m unittest discover tests"""

import asyncio
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.config import settings  # noqa: E402
from app.services import job_feed  # noqa: E402
from app.services.job_feed import FeedBusy, FeedError, JobFeed, place_params, read_job  # noqa: E402


def row(n=1, **over):
    return {
        "id": str(n),
        "title": "Registered <strong>Nurse</strong> &amp; Educator",
        "company": {"display_name": "Sutter Health"},
        "location": {"area": ["US", "California", "Santa Clara County", "San Jose"], "display_name": "San Jose, Santa Clara County"},
        "created": "2026-12-20T10:00:00Z",
        "redirect_url": f"https://www.adzuna.com/land/ad/{n}?utm_medium=api",
        "salary_min": 120000.0,
        "salary_max": 150000,
        "salary_is_predicted": "0",
        **over,
    }


class ReadJob(unittest.TestCase):
    def test_a_job_becomes_a_live_job(self):
        self.assertEqual(
            read_job(row(), "us"),
            {
                "id": "adzuna-1",
                "company": "Sutter Health",
                "title": "Registered Nurse & Educator",
                "url": "https://www.adzuna.com/land/ad/1?utm_medium=api",
                "locations": ["San Jose, CA"],
                "workplace": "",
                "salary": "USD 120K to 150K",
                "postedAt": 1797760800000,
                "source": "adzuna",
            },
        )

    def test_estimated_pay_is_left_out(self):
        self.assertEqual(read_job(row(salary_is_predicted="1"), "us")["salary"], "")
        self.assertEqual(read_job(row(salary_min=40, salary_max=50), "us")["salary"], "")

    def test_only_adzuna_links_are_shown(self):
        for url in ["https://evil.example/adzuna.com", "https://notadzuna.com/x", "javascript:alert(1)", None, 5]:
            self.assertIsNone(read_job(row(redirect_url=url), "us"), url)
        self.assertTrue(read_job(row(redirect_url="http://www.adzuna.co.uk/x"), "gb")["url"].startswith("https://"))

    def test_damaged_jobs_do_not_break_the_list(self):
        for bad in [None, "x", {}, row(title=None), row(id=None)]:
            self.assertIsNone(read_job(bad, "us"))
        job = read_job(row(company=None, location=None, created=None), "us")
        self.assertEqual((job["company"], job["locations"], job["postedAt"]), ("Employer not named", [], None))

    def test_remote_needs_more_than_a_mention(self):
        def workplace(**over):
            return read_job(row(**over), "us")["workplace"]

        self.assertEqual(workplace(title="Remote Nurse"), "Remote")
        self.assertEqual(workplace(description="This is a fully <b>remote</b> role."), "Remote")
        self.assertEqual(workplace(description="Work from home three days."), "Remote")
        self.assertEqual(workplace(description="Serves remote areas of Alaska"), "")
        self.assertEqual(workplace(description="This is not a remote position"), "")

    def test_state_wide_and_country_wide_places(self):
        self.assertEqual(read_job(row(location={"area": ["US", "Ohio"]}), "us")["locations"], ["Ohio"])
        self.assertEqual(read_job(row(location={"area": ["US"]}), "us")["locations"], ["United States"])


class Places(unittest.TestCase):
    def test_states_cities_and_countries(self):
        for typed in ["California", "CA", "california "]:
            self.assertEqual(place_params(typed), ("us", {"location0": "US", "location1": "California"}))
        self.assertEqual(place_params("New York")[1]["where"], "New York")
        self.assertEqual(place_params("NY")[1]["location1"], "New York")
        self.assertEqual(place_params("Austin, TX")[1]["where"], "Austin, TX")
        self.assertEqual(place_params("United States"), ("us", {}))
        self.assertEqual(place_params("London")[0], "gb")
        self.assertEqual(place_params("Manchester")[0], "us")
        self.assertIsNone(place_params("Ireland"))


class Search(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        for name, value in {"ADZUNA_APP_ID": "id", "ADZUNA_APP_KEY": "key", "ADZUNA_DAILY_LIMIT": 80, "ADZUNA_MINUTE_LIMIT": 25, "ADZUNA_VISITOR_LIMIT": 20}.items():
            p = patch.object(settings, name, value)
            p.start()
            self.addCleanup(p.stop)
        self.feed = JobFeed()
        self.asked = []
        self.answers = {}

        async def get(url, params):
            self.asked.append((url, params))
            await asyncio.sleep(0)
            answer = self.answers.get(params["title_only"], [])
            if isinstance(answer, Exception):
                raise answer
            return {"count": 6361, "results": answer}

        self.feed._get = get

    async def find(self, titles=("Registered Nurse",), places=("California",), days=30, remote=False, page=1, visitor=""):
        return await self.feed.search(list(titles), list(places), days, remote, page, visitor)

    async def test_off_without_a_key(self):
        with patch.object(settings, "ADZUNA_APP_KEY", ""):
            self.assertEqual((await self.find())["status"], "off")
        self.assertEqual(self.asked, [])

    async def test_a_full_page_needs_one_request_and_never_sends_the_count(self):
        self.answers["Registered Nurse"] = [row(n) for n in range(50)]
        answer = await self.find(titles=["Registered Nurse", "RN"])
        self.assertEqual((answer["status"], len(answer["jobs"]), answer["more"], len(self.asked)), ("ok", 50, True, 1))
        self.assertEqual(set(answer), {"status", "jobs", "more"})
        self.assertEqual(self.asked[0][1]["max_days_old"], "30")

    async def test_a_short_page_also_tries_the_other_name(self):
        self.answers = {"Registered Nurse": [row(1)], "RN": [row(1), row(2)]}
        answer = await self.find(titles=["Registered Nurse", "RN"])
        self.assertEqual([j["id"] for j in answer["jobs"]], ["adzuna-1", "adzuna-2"])

    async def test_equal_searches_share_one_request(self):
        self.answers["Registered Nurse"] = [row(n) for n in range(50)]
        await asyncio.gather(self.find(), self.find(places=["CA"]), self.find())
        await self.find()
        self.assertEqual(len(self.asked), 1)

    async def test_stops_at_the_daily_limit(self):
        with patch.object(settings, "ADZUNA_DAILY_LIMIT", 1):
            await self.find()
            self.assertEqual((await self.find(places=["Texas"]))["status"], "busy")
            self.assertEqual((await self.find())["status"], "ok")
        self.assertEqual(len(self.asked), 1)

    async def test_problems_are_reported_and_soon_tried_again(self):
        self.answers["Registered Nurse"] = FeedError()
        with patch.object(job_feed, "KEEP_PROBLEM_S", 0.05):
            for _ in range(3):
                self.assertEqual((await self.find())["status"], "error")
        self.assertEqual(len(self.asked), 1)
        await asyncio.sleep(0.06)
        self.answers["Registered Nurse"] = [row(1)]
        self.assertEqual((await self.find())["status"], "ok")

    async def test_jobs_found_before_a_problem_are_kept(self):
        self.answers = {"Registered Nurse": [row(1)], "RN": FeedBusy()}
        answer = await self.find(titles=["Registered Nurse", "RN"])
        self.assertEqual((answer["status"], len(answer["jobs"])), ("busy", 1))

    async def test_a_short_month_answers_shorter_dates_too(self):
        self.answers["Registered Nurse"] = [row(1)]
        for days in [30, 7, 1]:
            self.assertEqual(len((await self.find(days=days))["jobs"]), 1)
        self.assertEqual(len(self.asked), 1)
        await self.find(days=None)
        self.assertNotIn("max_days_old", self.asked[1][1])

    async def test_the_next_page_follows_the_name_that_has_more(self):
        self.answers = {"Registered Nurse": [row(999)], "RN": [row(n) for n in range(50)]}
        titles = ["Registered Nurse", "RN"]
        self.assertTrue((await self.find(titles=titles))["more"])
        await self.find(titles=titles, page=2)
        self.assertEqual([p["title_only"] for _, p in self.asked], ["Registered Nurse", "RN", "RN"])
        self.assertIn("/search/2", self.asked[-1][0])

    async def test_one_visitor_cannot_use_up_the_day(self):
        with patch.object(settings, "ADZUNA_VISITOR_LIMIT", 1):
            await self.find(places=["Ohio"], visitor="a")
            self.assertEqual((await self.find(places=["Texas"], visitor="a"))["status"], "busy")
            self.assertEqual((await self.find(places=["Ohio"], visitor="a"))["status"], "ok")
            self.assertEqual((await self.find(places=["Texas"], visitor="b"))["status"], "ok")

    async def test_old_answers_are_thrown_away(self):
        with patch.object(job_feed, "KEEP_S", -1):
            await self.find()
            await self.find()
        self.assertEqual(len(self.asked), 2)


if __name__ == "__main__":
    unittest.main()
