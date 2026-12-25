# Job Search X-Ray benchmark

Answers two questions about the live job list:

1. **Right amount.** Does a search give enough jobs to be worth the visit, and few enough to read?
2. **Right jobs.** Are the jobs shown the role, place and level the person asked for, and are good ones left out?

## Run it

```bash
npm run benchmark                # against the frozen copy of real job boards (no network)
npm run benchmark -- --details   # also lists every wrong and missed title
npm run benchmark -- --live      # reads the boards now
npm run benchmark -- --refresh   # reads the boards now and replaces the frozen copy
```

It exits with an error when a number is below its pass mark. The pass marks are `TARGETS` in `run.mjs`.

## What it measures

| Part | Question | How |
| --- | --- | --- |
| Right amount | How many jobs does each person get? | Ten example people (`PERSONAS`) search the starter companies of their role. Wanted: 5 to 60 jobs, and no repeats. The national nurse and project manager searches test reach instead: at least 20 jobs from at least 5 employers. |
| Right jobs | Of the jobs shown, how many are the role? Of the jobs that are the role, how many are shown? Is the level read right? | Job titles labelled by hand, per role. |
| Fresh titles | Do the rules hold on titles they were not tuned on? | A second set of titles, labelled after the rules were settled. |
| Right place | Does "New York" find "US-NY", and does "United States" find "Houston, TX"? | Location texts labelled by hand. |

## The data

- `fixture.json` holds every open job of 14 companies, read on the date the run prints: the ten technology starters,
  plus Notion, Ramp, Palantir and OpenAI.
- It also holds the starter companies for nurses, project managers and data analysts, read a few hours later. These
  are very large, so only titles with a word of those roles are kept (`KEPT_TITLES`), and SmartRecruiters
  companies are cut at their newest 1,000 jobs, as in the tool.
- The starter companies in `companies.ts` were picked on 2026-12-25 from about 500 boards, by how many United States
  jobs of the last 30 days each had for common roles. Staffing agencies and test accounts were left out.
- `labels.json` holds the answers. For each role, a random sample of the job titles that contain a broad keyword
  (for Software Engineer: any title with "engineer" or "developer") was labelled: is this the role, and at which
  level. `places` does the same for 140 location texts.

## Read the numbers with care

- The labels were made by Claude, one pass, without a second person checking. They are a fair first measure, not
  a ground truth. Fix a label only when it is wrong, never to make a number pass.
- The first set of titles was used to improve the matching rules, so its numbers flatter the rules. The fresh
  titles are the honest check.
- Data Scientist and Data Analyst have few right answers in the labels, so their "found" share is shown but not judged.
- "Is the role" was labelled strictly. For Software Engineer, machine learning, security, data and research
  engineers count as other roles, and so do managers.
- The frozen copy ages. Dates are measured from the day it was read, so the result stays the same until you refresh it.
- One search fails today on purpose: a remote-only data analyst gets no job, because none of
  the starting companies has a recent remote one. That is a real limit of a ten company list.
- Most nurse jobs come from two Midwest hospital groups. A nurse searching one other state sees far fewer.
