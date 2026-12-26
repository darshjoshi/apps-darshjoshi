/**
 * Benchmark for Job Search X-Ray: does a search return the right amount of jobs, and the right jobs?
 *
 *   npm run benchmark              measures against the frozen copy of real job boards
 *   npm run benchmark -- --live    reads the boards now (needs network)
 *   npm run benchmark -- --refresh reads the boards now and replaces the frozen copy
 *
 * See README.md in this folder for what each number means and how the answers were labelled.
 */

import { readFileSync } from 'node:fs';
import { startersFor } from '../lib/job-finder/companies.ts';
import { filterJobs, levelOf, placeMatches, titleMatches } from '../lib/job-finder/matching.ts';
import { DEFAULT_DATE_RANGE, aliasesFor, getDateRange, liveTitles } from '../lib/job-finder/queries.ts';
import { fetchLive, loadFixture, saveFixture } from './data.mjs';

const DAY = 86_400_000;

/** Pass marks. A search should give enough jobs to be worth the visit, and few enough to read. */
export const TARGETS = {
  jobsPerSearch: [5, 60],
  rightJobs: 0.9, // of the jobs shown, how many are the role asked for
  foundJobs: 0.8, // of the jobs that are the role, how many are shown
  rightLevel: 0.9,
  rightPlace: 0.95,
  foundPlace: 0.9,
  copies: 0.05, // of the jobs shown, how many repeat another one
};

/** People looking for a job, and the search each would run. Companies are the ones a first visit gets. */
export const PERSONAS = [
  { who: 'First visit, title only', title: 'Software Engineer' },
  { who: 'Software engineer in New York', title: 'Software Engineer', locations: ['New York'] },
  { who: 'New graduate engineer', title: 'Software Engineer', level: 'entry', days: null },
  { who: 'Senior product manager, San Francisco', title: 'Product Manager', locations: ['San Francisco'], level: 'senior' },
  { who: 'Data scientist, United States', title: 'Data Scientist', locations: ['United States'] },
  { who: 'Data analyst, remote only', title: 'Data Analyst', remoteOnly: true },
  { who: 'Product designer', title: 'Product Designer' },
  { who: 'Account executive in New York', title: 'Account Executive', locations: ['New York'] },
  // National searches in large fields. The aim is reach: enough jobs, from more than a few employers.
  { who: 'Nurse, United States', title: 'Registered Nurse', locations: ['United States'], jobs: [20, Infinity], employers: 5 },
  { who: 'Project manager, United States', title: 'Project Manager', locations: ['United States'], jobs: [20, Infinity], employers: 5 },
];

/** With fewer right answers than this in the labels, a share is shown but not judged. */
const MIN_LABELLED = 20;
const DEFAULT_DAYS = getDateRange(DEFAULT_DATE_RANGE).days;

const titlesFor = (title) => liveTitles({ title, aliases: aliasesFor(title) });
const share = (part, whole) => (whole === 0 ? null : part / whole);
const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? null;

/** `matcher` is the code under test, so another version can be measured the same way. */
export function measure({ results, collectedAt }, labels, matcher = { filterJobs, levelOf, placeMatches, titleMatches }) {
  const all = results.flatMap((r) => r.boards.flatMap((b) => b.jobs));

  const searches = PERSONAS.map((p) => {
    const starters = new Set(startersFor(p.title));
    const firstVisit = all.filter((j) => starters.has(j.company));
    const filter = {
      titles: titlesFor(p.title),
      locations: p.locations ?? [],
      remoteOnly: p.remoteOnly ?? false,
      days: p.days === undefined ? DEFAULT_DAYS : p.days,
      level: p.level ?? 'any',
    };
    const { matches, near } = matcher.filterJobs(firstVisit, filter, collectedAt);
    const ages = matches.filter((j) => j.postedAt !== null).map((j) => (collectedAt - j.postedAt) / DAY);
    const titles = matches.map((j) => `${j.company}|${j.title}`);
    return {
      who: p.who,
      jobs: matches.length,
      employers: new Set(matches.map((j) => j.company)).size,
      range: p.jobs ?? TARGETS.jobsPerSearch,
      minEmployers: p.employers ?? 1,
      nearMisses: near.length,
      medianAgeDays: median(ages),
      recentShare: share(ages.filter((a) => a <= 30).length, matches.length),
      copies: share(titles.length - new Set(titles).size, titles.length),
    };
  });

  const judge = ([role, rows]) => {
    const titles = titlesFor(role);
    const shown = rows.filter(([title]) => matcher.titleMatches(title, titles));
    const wanted = rows.filter(([, label]) => label !== 'no');
    const both = shown.filter(([, label]) => label !== 'no');
    const levelRight = both.filter(([title, label]) => matcher.levelOf(title, titles) === label);
    return {
      role,
      labelled: rows.length,
      wanted: wanted.length,
      rightJobs: share(both.length, shown.length),
      foundJobs: share(both.length, wanted.length),
      rightLevel: share(levelRight.length, both.length),
      wrongShown: shown.filter(([, label]) => label === 'no').map(([title]) => title),
      missed: wanted.filter(([title]) => !matcher.titleMatches(title, titles)).map(([title]) => title),
      wrongLevel: both
        .filter(([title, label]) => matcher.levelOf(title, titles) !== label)
        .map(([title, label]) => `${title} (is ${label}, read as ${matcher.levelOf(title, titles)})`),
    };
  };
  const roles = Object.entries(labels.roles).map(judge);
  // Labelled after the matching rules were settled, so it shows whether they hold on titles they were not tuned on.
  const holdout = Object.entries(labels.holdout).map(judge);

  const placeNames = [...new Set(labels.places.flatMap(([, names]) => names))];
  const places = placeNames.map((place) => {
    const shown = labels.places.filter(([text]) => matcher.placeMatches([text], place));
    const wanted = labels.places.filter(([, names]) => names.includes(place));
    const both = shown.filter(([, names]) => names.includes(place));
    return {
      place,
      wanted: wanted.length,
      rightPlace: share(both.length, shown.length),
      foundPlace: share(both.length, wanted.length),
      wrongShown: shown.filter(([, names]) => !names.includes(place)).map(([text]) => text),
      missed: wanted.filter(([text]) => !matcher.placeMatches([text], place)).map(([text]) => text),
    };
  });

  const data = {
    companies: results.length,
    companiesFound: results.filter((r) => r.status === 'found').length,
    jobs: all.length,
    withDate: share(all.filter((j) => j.postedAt !== null).length, all.length),
    withWorkplace: share(all.filter((j) => j.workplace).length, all.length),
    withSalary: share(all.filter((j) => j.salary).length, all.length),
  };

  return { searches, roles, holdout, places, data };
}

/** Every number that is below its pass mark. */
export function failures({ searches, roles, holdout, places }) {
  const out = [];
  const below = (name, what, value, target) => value !== null && value < target && out.push(`${name}: ${what} ${pct(value)}, wanted ${pct(target)}`);
  for (const s of searches) {
    const [min, max] = s.range;
    if (s.jobs < min || s.jobs > max) out.push(`${s.who}: ${s.jobs} jobs, wanted ${min} to ${max}`);
    if (s.jobs > 0 && s.employers < s.minEmployers) out.push(`${s.who}: ${s.employers} employers, wanted ${s.minEmployers}`);
    if (s.copies !== null && s.copies > TARGETS.copies) out.push(`${s.who}: ${pct(s.copies)} repeated jobs, wanted at most ${pct(TARGETS.copies)}`);
  }
  for (const r of [...roles, ...holdout.map((h) => ({ ...h, role: `${h.role} (fresh titles)` }))]) {
    below(r.role, 'right jobs', r.rightJobs, TARGETS.rightJobs);
    if (r.wanted < MIN_LABELLED) continue;
    below(r.role, 'found jobs', r.foundJobs, TARGETS.foundJobs);
    below(r.role, 'right level', r.rightLevel, TARGETS.rightLevel);
  }
  for (const p of places) {
    below(p.place, 'right place', p.rightPlace, TARGETS.rightPlace);
    below(p.place, 'found place', p.foundPlace, TARGETS.foundPlace);
  }
  return out;
}

const pct = (value) => (value === null ? 'n/a' : `${Math.round(value * 100)}%`);

function table(head, rows) {
  const all = [head, ...rows].map((r) => r.map(String));
  const widths = head.map((_, i) => Math.max(...all.map((r) => r[i].length)));
  return all.map((r) => r.map((cell, i) => cell.padEnd(widths[i])).join('  ').trimEnd()).join('\n');
}

export function report(result, { details = false } = {}) {
  const { searches, roles, holdout, places, data } = result;
  const roleRow = (r) => [r.role, r.labelled, r.wanted, pct(r.rightJobs), pct(r.foundJobs) + (r.wanted < MIN_LABELLED ? ' *' : ''), pct(r.rightLevel)];
  const roleHead = ['Role', 'Labelled', 'Are the role', 'Shown that are right', 'Right ones found', 'Level read right'];
  const lines = [
    `DATA  ${data.companiesFound} of ${data.companies} companies found, ${data.jobs} open jobs.`,
    `      Date on ${pct(data.withDate)}, workplace on ${pct(data.withWorkplace)}, pay on ${pct(data.withSalary)}.`,
    '',
    `RIGHT AMOUNT  what each person gets from the starter companies of their role (wanted: ${TARGETS.jobsPerSearch.join(' to ')} jobs unless the search says more)`,
    table(
      ['Search', 'Jobs', 'Employers', 'Near misses', 'Median age', 'Last 30 days', 'Repeats'],
      searches.map((s) => [s.who, s.jobs, s.employers, s.nearMisses, s.medianAgeDays === null ? 'n/a' : `${Math.round(s.medianAgeDays)} d`, pct(s.recentShare), pct(s.copies)])
    ),
    '',
    'RIGHT JOBS  checked against job titles labelled by hand',
    table(roleHead, roles.map(roleRow)),
    `* Fewer than ${MIN_LABELLED} right answers in the labels, so this share is shown but not judged.`,
    '',
    'SAME CHECK ON FRESH TITLES  labelled after the rules were settled',
    table(roleHead, holdout.map(roleRow)),
    '',
    'RIGHT PLACE  checked against location texts labelled by hand',
    table(
      ['Place', 'Are the place', 'Shown that are right', 'Right ones found'],
      places.map((p) => [p.place, p.wanted, pct(p.rightPlace), pct(p.foundPlace)])
    ),
  ];
  if (details) {
    for (const r of [...roles, ...holdout]) {
      lines.push('', `${r.role}: shown but wrong`, ...r.wrongShown.map((t) => `  ${t}`), `${r.role}: missed`, ...r.missed.map((t) => `  ${t}`), `${r.role}: wrong level`, ...r.wrongLevel.map((t) => `  ${t}`));
    }
    for (const p of places) {
      lines.push('', `${p.place}: shown but wrong`, ...p.wrongShown.map((t) => `  ${t}`), `${p.place}: missed`, ...p.missed.map((t) => `  ${t}`));
    }
  }
  const failed = failures(result);
  lines.push('', failed.length === 0 ? 'PASS  every number meets its pass mark.' : `BELOW THE PASS MARK (${failed.length})`, ...failed.map((f) => `  ${f}`));
  return lines.join('\n');
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  let data;
  if (args.includes('--live') || args.includes('--refresh')) {
    data = await fetchLive();
    if (args.includes('--refresh')) saveFixture(data);
  } else {
    data = loadFixture();
  }
  const labels = JSON.parse(readFileSync(new URL('./labels.json', import.meta.url), 'utf8'));
  const result = measure(data, labels);
  console.log(`Jobs read on ${new Date(data.collectedAt).toISOString().slice(0, 10)}.\n`);
  console.log(report(result, { details: args.includes('--details') }));
  process.exitCode = failures(result).length === 0 ? 0 : 1;
}
