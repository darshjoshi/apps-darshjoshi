import test from 'node:test';
import assert from 'node:assert/strict';
import { buildQueryPlan, countWords, localDate, parseSearch, serializeSearch, GOOGLE_WORD_LIMIT, PLATFORMS } from './queries.ts';
import { PROVIDERS, boardCandidates, filterJobs, findCompany, titleMatches } from './liveJobs.ts';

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

test('a title that cannot fit is flagged', () => {
  assert.equal(buildQueryPlan(search({ title: 'word '.repeat(40).trim() }), evening).best.overLimit, true);
});

test('URL state survives a round trip and ignores unknown platforms', () => {
  const s = search({ platforms: [], companies: 'Stripe, OpenAI', remoteOnly: true, dateRange: '3days' });
  assert.deepEqual(parseSearch(new URLSearchParams(serializeSearch(s))), s);
  assert.deepEqual(parseSearch(new URLSearchParams('title=x&platforms=foo,constructor,lever')).platforms, ['lever']);
});

test('company names and pasted links become board addresses', () => {
  assert.deepEqual(boardCandidates('Scale AI, Inc.'.replace(',', '')).slugs, ['scaleai', 'scale-ai']);
  assert.deepEqual(boardCandidates('https://jobs.lever.co/palantir/abc'), { providers: ['lever'], slugs: ['palantir'] });
  assert.deepEqual(boardCandidates('job-boards.greenhouse.io/robinhood').providers, ['greenhouse']);
  assert.deepEqual(boardCandidates('jobs.ashbyhq.com/OpenAI'), { providers: ['ashby'], slugs: ['OpenAI'] });
});

test('titles match whole words in any order', () => {
  assert.ok(titleMatches('Senior Software Engineer, Payments', ['Software Engineer']));
  assert.ok(titleMatches('Engineer, Software', ['Software Engineer']));
  assert.ok(!titleMatches('PMO Lead', ['PM']));
  assert.ok(!titleMatches('C Developer', ['C++ Developer']));
});

test('Ashby hybrid roles do not count as remote, and unlisted roles are hidden', () => {
  const jobs = PROVIDERS.ashby.parse({
    jobs: [
      { id: 1, title: 'A', isRemote: true, workplaceType: 'Hybrid', isListed: true },
      { id: 2, title: 'B', workplaceType: 'Remote', isListed: true },
      { id: 3, title: 'C', isListed: false },
    ],
  });
  assert.deepEqual(jobs.map((j) => j.remote), [false, true]);
});

test('filters split full matches from role-only matches, newest first', () => {
  const now = Date.now();
  const job = (id, days, locations) => ({ id, title: 'Data Analyst', url: 'https://x', locations, remote: false, postedAt: now - days * 864e5 });
  const { matches, roleOnly } = filterJobs(
    [job('old', 20, ['New York']), job('b', 3, ['New York, NY']), job('a', 1, ['new york']), job('far', 1, ['Paris'])],
    { titles: ['Data Analyst'], locations: ['New York'], remoteOnly: false, days: 7 },
    now
  );
  assert.deepEqual(matches.map((j) => j.id), ['a', 'b']);
  assert.deepEqual(roleOnly.map((j) => j.id), ['far', 'old']);
});

test('lookup tells missing from failed', async (t) => {
  const signal = new AbortController().signal;
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 404 }));
  assert.equal((await findCompany('Nope', signal)).status, 'missing');
  t.mock.method(globalThis, 'fetch', async () => new Response('<html>', { status: 200 }));
  assert.equal((await findCompany('Flaky', signal)).status, 'error');
});
