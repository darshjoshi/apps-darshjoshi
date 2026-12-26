import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCompanyQuery, buildLargeEmployerQuery, buildQueryPlan, companiesFor, companyList, countWords, liveTitles, localDate, parseSearch, serializeSearch, tidyTitle, GOOGLE_WORD_LIMIT, PLATFORMS, POPULAR_ROLES } from './queries.ts';
import { COMPANY_BOARDS, SUGGESTED_COMPANIES, TECH_STARTERS, startersFor } from './companies.ts';
import { PROVIDERS, boardCandidates, companyLabel, findCompany } from './liveJobs.ts';
import { filterJobs, levelOf, placeMatches, titleMatches } from './matching.ts';
import { addFeed, feedParams, joinStates, parseFeed, placesLeftOut } from './feed.ts';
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
  assert.deepEqual(companyList(search().companies), startersFor('Data Analyst'), 'a link without companies gets the starter set');
  assert.deepEqual(companyList('Stripe, stripe , OpenAI'), ['Stripe', 'OpenAI']);
  assert.ok(liveTitles({ title: 'software engineer', aliases: [] }).includes('Backend Engineer'));
});

test('starting companies follow the title until the visitor picks their own', () => {
  assert.deepEqual(startersFor('Software Engineer'), TECH_STARTERS);
  assert.deepEqual(startersFor('Server Engineer'), TECH_STARTERS);
  assert.ok(startersFor('Teacher').includes('City of New York'), 'unknown titles get large mixed employers');
  assert.ok(startersFor('ICU Nurse').includes('Henry Ford Health'));
  assert.ok(startersFor('Project Manager').includes('AECOM'));
  assert.equal(companiesFor('Registered Nurse', TECH_STARTERS.join(', ')), startersFor('Registered Nurse').join(', '));
  assert.equal(companiesFor('Registered Nurse', 'Stripe, Figma'), 'Stripe, Figma');
  assert.equal(companiesFor('Registered Nurse', ''), '', 'no companies is a choice too');
  assert.ok(!serializeSearch(search()).includes('companies'), 'a set nobody chose stays out of the link');
  assert.match(serializeSearch(search({ companies: '' })), /companies=/);
  for (const { title } of POPULAR_ROLES) assert.ok(companyList(startersFor(title).join(',')).length >= 8);
});

const flat = (company) => boardCandidates(company).map((group) => group.map((c) => `${c.provider}:${c.slug}`));

test('company names and pasted links become board addresses', () => {
  assert.deepEqual(flat('Scale AI Inc.'), [
    ['greenhouse:scaleai', 'lever:scaleai', 'ashby:scaleai'],
    ['greenhouse:scale-ai', 'lever:scale-ai', 'ashby:scale-ai'],
    ['smartrecruiters:scaleai'],
  ]);
  assert.deepEqual(flat('https://jobs.lever.co/palantir/abc'), [['lever:palantir']]);
  assert.deepEqual(flat('job-boards.greenhouse.io/robinhood'), [['greenhouse:robinhood']]);
  assert.deepEqual(flat('jobs.ashbyhq.com/OpenAI'), [['ashby:OpenAI']]);
  assert.deepEqual(flat('https://jobs.smartrecruiters.com/AECOM2/123'), [['smartrecruiters:AECOM2']]);
  assert.deepEqual(flat('https://apply.workable.com/advisacare-2/'), [['workable:advisacare-2']]);
  assert.deepEqual(flat('henry ford health'), [['smartrecruiters:HenryFordHealth1']], 'a known board is not guessed');
  assert.deepEqual(flat('Domino’s'), [['smartrecruiters:Dominos']]);
  assert.deepEqual(flat('https://apply.workable.com/j/C6C2CF8E6C'), [], 'a single job does not name its company');
  assert.ok(!flat('Some Unknown Clinic').flat().some((c) => c.startsWith('workable')), 'Workable blocks guessing');
  for (const name of [...COMPANY_BOARDS.keys(), ...SUGGESTED_COMPANIES]) assert.ok(!name.includes(','), name);
});

test('titles are understood the way people type them', () => {
  const typed = {
    'Sofware Enginer': 'Software Engineer', 'software engineers': 'Software Engineer', 'data analytics': 'Data Analyst',
    'project management': 'Project Manager', RN: 'Registered Nurse', csm: 'Customer Success Manager', nurses: 'nurse',
    'Chef de projet': 'Chef de projet', 'eLearning Developer': 'eLearning Developer', 'Director, Analytics': 'Director, Analytics',
    'Head of Engineering': 'Head of Engineering', 'Computer Science': 'Computer Science',
    'Produce Manager': 'Produce Manager', Sales: 'Sales', 'Operations Manager': 'Operations Manager', '  ': '',
  };
  for (const [from, to] of Object.entries(typed)) assert.equal(tidyTitle(from), to);
  assert.ok(titleMatches('Sr. Back-End Engineer', ['Senior Backend Engineer']));
  assert.ok(titleMatches('Registered Nurses - ICU', ['Registered Nurse']));
  assert.ok(titleMatches('RN, Emergency', liveTitles({ title: 'Registered Nurse', aliases: [] })));
  assert.ok(titleMatches('RN Case Manager', ['RN']) && !titleMatches('RN Manager', ['RN']));
  assert.ok(titleMatches('UI/UX Designer', ['UX Designer']));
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
  assert.ok(placeMatches(['Houston, TX'], 'Texas'));
  const found = { 'Hawthorne, CA': 'California', 'Indianapolis, IN': 'Indiana', 'Somerville, MA': 'Massachusetts', 'Peoria, IL 61602': 'Illinois', 'Vancouver, WA': 'Washington', 'Ottawa, IL': 'Illinois', 'Augusta, GA, United States': 'Georgia' };
  for (const [text, state] of Object.entries(found)) {
    assert.ok(placeMatches([text], state), text);
    assert.ok(placeMatches([text], 'United States'), text);
    assert.ok(!placeMatches([text], 'Canada'), text);
  }
  assert.ok(!placeMatches(['Perth, WA, Australia'], 'Washington'));
  for (const text of ['Toronto, CA', 'Montréal, Qc', 'Ottawa, ON', 'Hamilton, Ontario']) assert.ok(placeMatches([text], 'Canada'), text);
  for (const text of ['Eindhoven, NB, Netherlands', 'New Brunswick, NJ, United States', 'Bratislava, SK']) assert.ok(!placeMatches([text], 'Canada'), text);
  assert.ok(!placeMatches(['Toronto, CA'], 'California'));
  assert.ok(!placeMatches(['Bengaluru, IN'], 'Indiana'));
  assert.ok(placeMatches(['Toronto, ON'], 'Canada') && placeMatches(['Vancouver'], 'Canada'));
  assert.ok(!placeMatches(['Ontario, CA'], 'Canada') && !placeMatches(['Vancouver, WA'], 'Canada'));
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

test('Greenhouse pay and the city behind "Hybrid" are read', () => {
  const read = (over) => PROVIDERS.greenhouse.parse({ jobs: [{ id: 1, title: 'A', location: { name: 'Hybrid' }, ...over }] })[0];
  const pay = (min, max, currency = 'USD', title = 'Annual') => ({ min_cents: min * 100, max_cents: max * 100, currency_type: currency, title });
  assert.equal(read({ pay_input_ranges: [pay(100000, 120000), pay(90000, 110000), pay(70000, 80000, 'GBP')] }).salary, 'USD 90K to 120K');
  assert.equal(read({ pay_input_ranges: [pay(25, 30, 'USD', 'Hourly pay')] }).salary, 'USD 25 to 30 per hour');
  assert.equal(read({}).salary, '');
  const hybrid = read({ metadata: [{ name: 'Job Posting Location', value: ['Austin, US'] }] });
  assert.deepEqual([hybrid.locations, hybrid.workplace], [['Austin, US', 'Hybrid'], 'Hybrid']);
});

test('SmartRecruiters is read page by page, Workable at once, and http links are upgraded', async (t) => {
  const asked = [];
  const posting = (id) => ({ id, name: 'Nurse', company: { identifier: 'Big' }, releasedDate: '2026-12-20T00:00:00Z', location: { city: 'Detroit', region: 'MI', country: 'us' } });
  t.mock.method(globalThis, 'fetch', async (url) => {
    asked.push(url);
    const offset = Number(new URL(url).searchParams.get('offset') ?? 0);
    return Response.json({ totalFound: 1530, content: Array.from({ length: 100 }, (_, i) => posting(offset + i)) });
  });
  const [sr] = (await findCompany('jobs.smartrecruiters.com/Big')).boards;
  assert.deepEqual([asked.length, sr.jobs.length, sr.total], [10, 1000, 1530]);
  assert.equal(new Set(sr.jobs.map((j) => j.id)).size, 1000);
  assert.deepEqual([sr.jobs[0].url, sr.jobs[0].locations], ['https://jobs.smartrecruiters.com/Big/0', ['Detroit, MI, United States']]);

  t.mock.method(globalThis, 'fetch', async () => Response.json({ totalFound: 0, content: [] }));
  assert.equal((await findCompany('jobs.smartrecruiters.com/Nobody')).status, 'missing', 'an unknown company answers "no jobs"');

  const workable = { shortcode: 'X', title: 'Nurse', url: 'http://apply.workable.com/j/X', telecommuting: true, city: 'Flint', state: 'Michigan', country: 'United States', published_on: '2026-12-20' };
  t.mock.method(globalThis, 'fetch', async () => Response.json({ jobs: [workable] }));
  const [job] = (await findCompany('apply.workable.com/acme')).boards[0].jobs;
  assert.deepEqual([job.url, job.workplace, job.locations], ['https://apply.workable.com/j/X', 'Remote', ['Flint, Michigan, United States']]);
});

test('the search of large employers fits the limit', () => {
  const q = buildLargeEmployerQuery(search({ title: 'Registered Nurse', aliases: ['RN'], location: 'Texas' }), evening);
  assert.match(q.query, /site:myworkdayjobs\.com OR site:icims\.com/);
  assert.ok(q.query.endsWith('"Texas"') && !q.overLimit && q.dropped.length === 0);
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

// ---------------------------------------------------------------- Wider feed

const feedFilter = (over = {}) => ({ titles: ['Registered Nurse', 'RN'], locations: ['California'], remoteOnly: false, days: 30, level: 'any', ...over });
const FEED_NOW = Date.parse('2026-12-25T00:00:00Z');
const feedJob = (id, over = {}) => ({
  id: `headcount-${id}`, company: 'Sutter Health', title: 'Registered Nurse', url: 'https://careers.sutterhealth.org/x', locations: ['San Jose, CA'],
  workplace: '', salary: '', postedAt: FEED_NOW - 86_400_000, source: 'headcount', ...over,
});

test('the feed is asked for the title, one other name and up to two places', () => {
  assert.equal(feedParams(feedFilter({ titles: ['Registered Nurse', 'RN', 'Nurse'] })).toString(), 'title=Registered+Nurse&title=RN&place=California&days=30');
  assert.deepEqual(joinStates(['Austin', 'TX', 'Ohio', 'CA', 'Dallas']), ['Austin, TX', 'Ohio', 'CA', 'Dallas']);
  assert.deepEqual(joinStates(['Billings', 'Montana', 'Washington', 'DC', 'California', 'Texas']), ['Billings, Montana', 'Washington, DC', 'California', 'Texas']);
  assert.deepEqual(placesLeftOut(feedFilter({ locations: ['Austin', 'TX', 'Ohio', 'Utah'] })), ['Utah']);
  assert.equal(feedParams(feedFilter({ locations: ['remote'], days: null })).toString(), 'title=Registered+Nurse&title=RN&remote=true');
});

test('changing the level does not use up another feed request', () => {
  assert.equal(feedParams(feedFilter({ level: 'senior' })).toString(), feedParams(feedFilter()).toString());
});

test('feed jobs pass the same title, date and level rules, and keep suburbs of the place', () => {
  const jobs = [
    feedJob(1, { locations: ['Milpitas, Santa Clara County'] }),
    feedJob(2, { title: 'Nurse Recruiter' }),
    feedJob(3, { title: 'Senior RN', postedAt: FEED_NOW - 40 * 86_400_000 }),
  ];
  assert.deepEqual(addFeed([], jobs, feedFilter(), FEED_NOW).matches.map((j) => j.id), ['headcount-1']);
});

test("a company's own link wins over the same role in the feed", () => {
  const own = [{ ...feedJob(0), id: 'greenhouse-1', company: 'sutter health', source: undefined, postedAt: FEED_NOW - 5 * 86_400_000 }];
  const found = addFeed(own, [feedJob(1, { company: 'Sutter Health, Inc.' }), feedJob(2, { title: 'RN - ICU' })], feedFilter(), FEED_NOW).matches;
  assert.deepEqual(found.map((j) => j.id), ['headcount-2', 'greenhouse-1']);
});

test('remote searches keep only feed jobs that say remote', () => {
  const jobs = [feedJob(1), feedJob(2, { title: 'Registered Nurse, Remote', workplace: 'Remote' })];
  for (const over of [{ remoteOnly: true }, { locations: ['Remote'] }]) {
    assert.deepEqual(addFeed([], jobs, feedFilter(over), FEED_NOW).matches.map((j) => j.id), ['headcount-2']);
  }
});

test('a damaged feed answer is an error, and feed jobs are never marked new', () => {
  for (const bad of [null, 'x', {}, { status: 'ok' }, { status: 'fine', jobs: [] }]) assert.equal(parseFeed(bad).status, 'error');
  assert.equal(isNewJob(feedJob(1), { 'sutter health': [] }), false);
});

test('the same role in two cities stays two feed jobs, each with its own link', () => {
  const jobs = [feedJob(1), feedJob(2, { locations: ['Fresno, CA'] }), feedJob(3)];
  assert.deepEqual(addFeed([], jobs, feedFilter(), FEED_NOW).matches.map((j) => j.id), ['headcount-1', 'headcount-2']);
});

test('an old listing with a renewed date does not go above a new one', () => {
  const jobs = [feedJob(1, { title: 'RN - ICU', firstSeenAt: FEED_NOW - 100 * 86_400_000 }), feedJob(2, { postedAt: FEED_NOW - 5 * 86_400_000 })];
  assert.deepEqual(addFeed([], jobs, feedFilter(), FEED_NOW).matches.map((j) => j.id), ['headcount-2', 'headcount-1']);
});

test('feed jobs of another level are offered as near misses', () => {
  const { matches, near } = addFeed([], [feedJob(1, { title: 'Senior Registered Nurse' })], feedFilter({ level: 'entry' }), FEED_NOW);
  assert.deepEqual([matches.length, near[0].why], [0, ['level']]);
});

test('school grades, Head Start and trauma centers do not change the job', () => {
  assert.ok(titleMatches('Head Start Teacher', ['Teacher']));
  assert.equal(titleMatches('Head Teacher', ['Teacher']), false);
  for (const title of ['Grade 3 Teacher', 'Teacher - Grade 1']) assert.equal(levelOf(title, ['Teacher']), 'mid');
  assert.equal(levelOf('Registered Nurse - Level I Trauma', ['Registered Nurse']), 'mid');
});
