import test from 'node:test';
import assert from 'node:assert/strict';
import { STARTER_COMPANIES, buildCompanyQuery, buildQueryPlan, companyList, countWords, liveTitles, localDate, parseSearch, serializeSearch, GOOGLE_WORD_LIMIT, PLATFORMS } from './queries.ts';
import { PROVIDERS, boardCandidates, companyLabel, findCompany } from './liveJobs.ts';
import { filterJobs, levelOf, placeMatches, titleMatches } from './matching.ts';
import { EMPTY_MEMORY, baseline, isNewJob, isTracked, parseMemory, recordVisit, setJobStatus, trackedIds } from './memory.ts';

process.env.TZ = 'America/New_York';
const evening = new Date('2026-12-24T21:00:00-05:00'); // already Dec 25 in UTC
const search = (over = {}) => ({ ...parseSearch(new URLSearchParams('title=Data Analyst')), ...over });

test('dates use the local calendar, not UTC', () => {
  assert.equal(localDate(evening, 0), '2026-12-24');
  assert.equal(localDate(new Date(2026, 0, 1), 1), '2025-12-31');
});

test('the 24 hour search uses its own Google time filter', () => {
  const today = buildQueryPlan(search(), evening).alternatives.find((q) => q.id === 'today');
  assert.match(today.query, /after:2026-12-23/);
  assert.equal(new URL(today.googleUrl).searchParams.get('tbs'), 'qdr:d');
});

test('no platforms means all platforms, never an unrestricted search', () => {
  const plan = buildQueryPlan(search({ platforms: [] }), evening);
  for (const { site } of Object.values(PLATFORMS)) assert.ok(plan.best.query.includes(site));
  for (const q of plan.alternatives) assert.match(q.query, /site:/);
});

test('every selected platform gets its own search', () => {
  const ids = buildQueryPlan(search(), evening).single.map((q) => q.id);
  assert.deepEqual(ids, ['platform-greenhouse', 'platform-lever', 'platform-workday', 'whole-web']);
});

test('long searches are trimmed to the limit and say what was dropped', () => {
  const skills = 'Python, React, SQL, AWS, Go, Rust, Kafka, Spark, Airflow, dbt, Terraform, Docker';
  const plan = buildQueryPlan(
    search({ platforms: Object.keys(PLATFORMS), skills, location: 'New York, San Francisco', aliases: ['BI Analyst', 'Business Intelligence Analyst'] }),
    evening
  );
  const q = plan.alternatives.find((a) => a.id === 'skills');
  assert.ok(countWords(q.query) <= GOOGLE_WORD_LIMIT);
  assert.ok(q.dropped.includes('Docker'));
  assert.ok(q.query.includes('"San Francisco"') && q.query.includes('"Python"'));
  assert.equal(q.overLimit, false);
});

test('companies without a job board get a search of the whole web', () => {
  const q = buildCompanyQuery(search({ location: 'Austin' }), ['Microsoft', 'Netflix'], evening);
  assert.equal(q.query, '"Data Analyst" after:2026-11-24 ("Microsoft" OR "Netflix") "Austin"');
});

test('a title that cannot fit is flagged', () => {
  assert.equal(buildQueryPlan(search({ title: 'word '.repeat(40).trim() }), evening).best.overLimit, true);
});

test('URL state survives a round trip and ignores unknown platforms', () => {
  const s = search({ platforms: [], companies: '', location: 'Berlin', remoteOnly: true, dateRange: 'week', level: 'senior' });
  assert.deepEqual(parseSearch(new URLSearchParams(serializeSearch(s))), s);
  assert.deepEqual(parseSearch(new URLSearchParams('title=x&platforms=foo,constructor,lever')).platforms, ['lever']);
  assert.deepEqual(companyList(search().companies), STARTER_COMPANIES, 'a link without companies gets the starter set');
  assert.deepEqual(companyList('Stripe, stripe , OpenAI'), ['Stripe', 'OpenAI']);
  assert.ok(liveTitles({ title: 'software engineer', aliases: [] }).includes('Backend Engineer'));
});

test('company names and pasted links become board addresses', () => {
  assert.deepEqual(boardCandidates('Scale AI, Inc.'.replace(',', '')).slugs, ['scaleai', 'scale-ai']);
  assert.deepEqual(boardCandidates('https://jobs.lever.co/palantir/abc'), { providers: ['lever'], slugs: ['palantir'] });
  assert.deepEqual(boardCandidates('job-boards.greenhouse.io/robinhood').providers, ['greenhouse']);
  assert.deepEqual(boardCandidates('jobs.ashbyhq.com/OpenAI'), { providers: ['ashby'], slugs: ['OpenAI'] });
});

test('a title matches as a phrase, and the person running the team is a different job', () => {
  assert.ok(titleMatches('Senior Software Engineer, Payments', ['Software Engineer']));
  assert.ok(titleMatches('Software Engineering Intern (Summer 2027)', ['Software Engineer']));
  assert.ok(titleMatches('Software Engineer, Ads Manager', ['Software Engineer']));
  assert.ok(titleMatches('Senior Product Manager - Growth', ['Product Manager']));
  assert.ok(!titleMatches('Product Marketing Manager', ['Product Manager']));
  assert.ok(!titleMatches('Manager, Account Executive - Startups', ['Account Executive']));
  assert.ok(!titleMatches('Data Science Manager II', ['Data Scientist']));
  assert.ok(!titleMatches('Recruiter, Software Engineering', ['Software Engineer']));
  assert.ok(!titleMatches('PMO Lead', ['PM']));
  assert.ok(!titleMatches('C Developer', ['C++ Developer']));
});

test('level is read from the title, ignoring the words of the role', () => {
  const pm = ['Product Manager'];
  assert.equal(levelOf('Product Manager, Billing', pm), 'mid');
  assert.equal(levelOf('Staff Product Manager', pm), 'senior');
  assert.equal(levelOf('Product Manager, New Grad (2027)', pm), 'entry');
  assert.equal(levelOf('Associate Product Manager', pm), 'entry');
  assert.equal(levelOf('Software Engineer, Ads Manager', ['Software Engineer']), 'mid');
  assert.equal(levelOf('Software Engineer II', ['Software Engineer']), 'mid');
  assert.equal(levelOf('Software Engineer I', ['Software Engineer']), 'entry');
  assert.equal(levelOf('Senior Software Engineer I', ['Software Engineer']), 'senior');
  assert.equal(levelOf('Associate Director, Product Manager', pm), 'senior');
});

test('places match whole words and common short forms', () => {
  assert.ok(placeMatches(['US-SF, US-NY, US-Remote'], 'New York'));
  assert.ok(placeMatches(['New York City, NY'], 'nyc'));
  assert.ok(placeMatches(['Houston, TX'], 'United States'));
  assert.ok(placeMatches(['Mountain View'], 'Bay Area'));
  assert.ok(!placeMatches(['Mountain View'], 'San Francisco'));
  assert.ok(!placeMatches(['Toronto, CA'], 'United States'));
  assert.ok(!placeMatches(['Berlin, DE'], 'United States'));
  assert.ok(!placeMatches(['Bangalore, IN'], 'US'));
  assert.ok(placeMatches(['Chicago, IL'], 'usa'));
  assert.ok(!placeMatches(['Indiana'], 'India'));
});

test('boards report workplace and pay, and unlisted roles are hidden', () => {
  const jobs = PROVIDERS.ashby.parse({
    jobs: [
      { id: 1, title: 'A', isRemote: true, workplaceType: 'Hybrid', isListed: true },
      { id: 2, title: 'B', workplaceType: 'Remote', compensation: { compensationTierSummary: '$100K – $120K • Offers Equity' } },
      { id: 3, title: 'C', isListed: false },
    ],
  });
  assert.deepEqual(jobs.map((j) => [j.workplace, j.salary]), [['Hybrid', ''], ['Remote', '$100K – $120K']]);
  const [lever] = PROVIDERS.lever.parse([
    { id: 'x', text: 'D', workplaceType: 'onsite', salaryRange: { min: 90000, max: 120000, currency: 'USD', interval: 'per-year-salary' } },
  ]);
  assert.deepEqual([lever.workplace, lever.salary], ['On-site', 'USD 90K to 120K']);
  const [gh] = PROVIDERS.greenhouse.parse({ jobs: [{ id: 1, title: 'E', location: { name: 'Remote - US' } }] });
  assert.equal(gh.workplace, 'Remote');
});

const NOW = Date.parse('2026-12-24T12:00:00Z');
const DAY = 864e5;
const job = (id, over = {}) => ({
  id, company: 'Acme', title: 'Data Analyst', url: 'https://x', locations: ['New York'], workplace: '', salary: '', postedAt: NOW - DAY, ...over,
});
const filter = (over = {}) => ({ titles: ['Data Analyst'], locations: [], remoteOnly: false, days: 7, level: 'any', ...over });

test('filters split matches from near misses, newest first, and say why', () => {
  const { matches, near } = filterJobs(
    [
      job('old', { postedAt: NOW - 20 * DAY }),
      job('b', { title: 'Senior Data Analyst', postedAt: NOW - 3 * DAY }),
      job('a', { locations: ['NYC'] }),
      job('far', { title: 'Data Analyst, Ads', locations: ['Paris'] }),
    ],
    filter({ locations: ['New York'] }),
    NOW
  );
  assert.deepEqual(matches.map((j) => j.id), ['a', 'b']);
  assert.deepEqual(near.map((n) => [n.job.id, n.why]), [['far', ['place']], ['old', ['date']]]);
  const senior = filterJobs([job('a'), job('b', { title: 'Senior Data Analyst' })], filter({ level: 'senior' }), NOW);
  assert.deepEqual([senior.matches.map((j) => j.id), senior.near[0].why], [['b'], ['level']]);
});

test('one role posted in several offices is shown once, and remote can be typed as a place', () => {
  const jobs = [job('ny'), job('sf', { locations: ['San Francisco'], postedAt: NOW - 2 * DAY }), job('r', { title: 'Staff Data Analyst', workplace: 'Remote' })];
  const { matches } = filterJobs(jobs, filter(), NOW);
  assert.deepEqual(matches.map((j) => [j.id, j.locations]), [['ny', ['New York', 'San Francisco']], ['r', ['New York']]]);
  assert.deepEqual(matches[0].copies, ['sf']);
  assert.deepEqual(filterJobs(jobs, filter({ locations: ['remote'] }), NOW).matches.map((j) => j.id), ['r']);
  const either = filterJobs(jobs, filter({ locations: ['San Francisco', 'remote'] }), NOW);
  assert.deepEqual(either.matches.map((j) => j.id), ['r', 'sf'], 'a place or remote');
  const remoteOnly = filterJobs(jobs, filter({ locations: ['Paris'], remoteOnly: true }), NOW);
  assert.deepEqual(remoteOnly.matches.map((j) => j.id), ['r'], 'the remote switch replaces the place');
  assert.equal(filterJobs([job('a'), job('a')], filter(), NOW).matches.length, 1, 'the same job listed twice is shown once');
});

test('lookup tells missing from failed, and names a pasted link', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 404 }));
  assert.deepEqual(await findCompany('Nope'), { company: 'Nope', status: 'missing', boards: [], complete: true });
  t.mock.method(globalThis, 'fetch', async () => new Response('<html>', { status: 200 }));
  assert.equal((await findCompany('Flaky')).status, 'error');
  assert.equal(companyLabel('https://jobs.lever.co/palantir/abc'), 'palantir');
});

const board = (ids, complete = true) => [{ company: 'Acme', status: 'found', complete, boards: [{ jobs: ids.map((id) => job(id)) }] }];
const visit = (memory, ids, at, complete) => recordVisit(memory, { key: 'k', query: 'title=x' }, board(ids, complete), () => true, at);

test('new jobs are the ones that were not there on the last visit', () => {
  const HOUR = 36e5;
  let memory = visit(EMPTY_MEMORY, ['a', 'b'], NOW);
  const fresh = (m, at) => {
    const before = baseline(m.searches[0], at);
    return ['a', 'b', 'c'].filter((id) => before.at !== null && isNewJob(job(id), before.ids));
  };
  assert.deepEqual(fresh(memory, NOW + HOUR / 2), [], 'nothing is new on a first visit');
  assert.deepEqual(fresh(memory, NOW + DAY), ['c']);

  memory = visit(memory, ['a', 'b', 'c'], NOW + DAY);
  assert.deepEqual(fresh(memory, NOW + DAY + HOUR / 4), ['c'], 'a reload keeps the mark');
  assert.deepEqual(fresh(memory, NOW + 2 * DAY), [], 'the next visit clears it');
  assert.equal(isNewJob(job('z', { company: 'Other' }), memory.searches[0].seen), false, 'a company added later has no new jobs');

  const sameTab = visit(memory, ['a', 'b', 'c'], NOW + DAY);
  assert.deepEqual(fresh(sameTab, NOW + DAY), ['c'], 'recording again in the same page view keeps the mark');

  const afterFailure = visit(memory, [], NOW + 2 * DAY, false);
  assert.deepEqual(afterFailure.searches[0].seen.acme, ['a', 'b', 'c'], 'a failed read keeps what was seen');
});

test('saved jobs survive storage, and damaged storage is ignored', () => {
  const memory = setJobStatus(visit(EMPTY_MEMORY, ['a'], NOW), job('a'), 'saved', NOW);
  assert.deepEqual(parseMemory(JSON.stringify(memory)), memory);
  assert.deepEqual(setJobStatus(memory, job('a'), null, NOW).jobs, {});
  const hidden = trackedIds(setJobStatus(EMPTY_MEMORY, job('ny', { copies: ['sf'] }), 'hidden', NOW));
  assert.ok(isTracked(job('sf'), hidden), 'hiding a role hides it in its other offices');
  assert.ok(isTracked(job('la', { copies: ['ny'] }), hidden));
  assert.ok(!isTracked(job('other'), hidden));
  assert.deepEqual(parseMemory('{"jobs":{"x":{"status":"odd"},"y":{"status":"saved","at":1,"job":{"title":"T","locations":[]}}},"searches":[{"key":1}]}'), EMPTY_MEMORY);
  assert.deepEqual(parseMemory('not json'), EMPTY_MEMORY);
  assert.deepEqual(parseMemory(null), EMPTY_MEMORY);
});
