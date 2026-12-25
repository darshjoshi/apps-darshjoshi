/** Pure search logic for Job Search X-Ray: URL state, Google query building, ranking. */

import { isStarterSet, startersFor } from './companies.ts';
import { shortFormsOf, usualTitle } from './titles.ts';

export type DateRange = 'today' | '3days' | 'week' | 'month' | 'none';

/** Applies to live jobs only. Google has no reliable way to filter by level. */
export type Level = 'any' | 'entry' | 'mid' | 'senior';

export interface JobSearch {
  title: string;
  aliases: string[];
  skills: string;
  location: string;
  platforms: string[];
  companies: string;
  dateRange: DateRange;
  remoteOnly: boolean;
  level: Level;
  includeLinkedIn: boolean;
}

export interface SearchQuery {
  id: string;
  title: string;
  description: string;
  query: string;
  googleUrl: string;
  /** Terms left out so the query stays inside Google's word limit. */
  dropped: string[];
  /** Still too long after trimming everything optional. */
  overLimit: boolean;
}

export interface QueryPlan {
  best: SearchQuery;
  alternatives: SearchQuery[];
  /** One search per platform, plus the whole web. Shown as compact links. */
  single: SearchQuery[];
}

export const PLATFORMS: Record<string, { label: string; site: string }> = {
  greenhouse: { label: 'Greenhouse', site: 'site:greenhouse.io' },
  lever: { label: 'Lever', site: 'site:jobs.lever.co' },
  workday: { label: 'Workday', site: 'site:myworkdayjobs.com' },
  taleo: { label: 'Taleo', site: 'site:taleo.net/careersection' },
  jobvite: { label: 'Jobvite', site: 'site:jobs.jobvite.com' },
  icims: { label: 'iCIMS', site: 'site:icims.com' },
  smartrecruiters: { label: 'SmartRecruiters', site: 'site:jobs.smartrecruiters.com' },
  ashby: { label: 'Ashby', site: 'site:jobs.ashbyhq.com' },
  workable: { label: 'Workable', site: 'site:apply.workable.com' },
  rippling: { label: 'Rippling', site: 'site:ats.rippling.com' },
};

export const DEFAULT_PLATFORMS = ['greenhouse', 'lever', 'workday'];

export const DATE_RANGES: { value: DateRange; label: string; phrase: string; days: number | null; tbs: string }[] = [
  { value: 'today', label: 'Today (24h)', phrase: 'from the last 24 hours', days: 1, tbs: 'qdr:d' },
  { value: '3days', label: '3 Days', phrase: 'from the last 3 days', days: 3, tbs: 'qdr:d3' },
  { value: 'week', label: 'Week', phrase: 'from the last week', days: 7, tbs: 'qdr:w' },
  { value: 'month', label: 'Month', phrase: 'from the last month', days: 30, tbs: 'qdr:m' },
  { value: 'none', label: 'Any Time', phrase: 'from any date', days: null, tbs: '' },
];

export const LEVELS: { value: Level; label: string; hint: string }[] = [
  { value: 'any', label: 'Any level', hint: 'Every matching job' },
  { value: 'entry', label: 'Entry', hint: 'Intern, new grad, junior, associate' },
  { value: 'mid', label: 'Mid', hint: 'No level in the title, or II' },
  { value: 'senior', label: 'Senior and up', hint: 'Senior, staff, lead, manager' },
];

/** A month, because most open jobs were posted more than a week ago. Measured by the benchmark. */
export const DEFAULT_DATE_RANGE: DateRange = 'month';

export const getDateRange = (value: DateRange) =>
  DATE_RANGES.find((r) => r.value === value) ?? DATE_RANGES[3];

/** Google silently ignores everything after this many words. OR is not counted. */
export const GOOGLE_WORD_LIMIT = 32;

const STARTUP_SITES = ['site:workatastartup.com', 'site:wellfound.com/jobs', 'site:builtin.com/job/'];

export const splitList = (value: string): string[] =>
  value.split(',').map((s) => s.trim()).filter(Boolean);

/** Each company is a separate download in the visitor's browser. */
export const MAX_COMPANIES = 15;

/** The companies of a search: no repeats, whatever the capitals, and no more than can be checked at once. */
export function companyList(value: string): string[] {
  const seen = new Set<string>();
  return splitList(value)
    .filter((c) => !seen.has(c.toLowerCase()) && seen.add(c.toLowerCase()))
    .slice(0, MAX_COMPANIES);
}

/**
 * Popular roles. `aliases` are other names for the same job, used in Google and in live jobs.
 * `also` are narrower titles that count as the role in live jobs only, where words cost nothing.
 * Both lists are checked by `npm run benchmark`.
 */
export const POPULAR_ROLES: { title: string; aliases: string[]; also?: string[] }[] = [
  {
    title: 'Software Engineer',
    aliases: ['SWE', 'Software Developer'],
    also: ['Backend Engineer', 'Frontend Engineer', 'Front End Engineer', 'Full Stack Engineer', 'Fullstack Engineer', 'Android Engineer', 'iOS Engineer', 'Mobile Engineer'],
  },
  { title: 'Data Engineer', aliases: ['Data Infrastructure Engineer', 'Analytics Engineer'] },
  { title: 'AI Engineer', aliases: ['Artificial Intelligence Engineer', 'ML Engineer', 'Machine Learning Engineer'] },
  { title: 'Data Analyst', aliases: ['BI Analyst', 'Business Intelligence Analyst'] },
  { title: 'DevOps Engineer', aliases: ['SRE', 'Site Reliability Engineer', 'Platform Engineer'] },
  // No aliases: "Research Scientist" and "Applied Scientist" brought in mostly lab research jobs.
  { title: 'Data Scientist', aliases: [] },
  { title: 'Product Manager', aliases: ['PM', 'Product Lead', 'Product Owner'] },
  { title: 'Cybersecurity Engineer', aliases: ['Security Engineer', 'InfoSec Engineer', 'Security Analyst'] },
  { title: 'UX Researcher', aliases: ['User Researcher', 'Design Researcher'] },
  { title: 'Project Manager', aliases: [] },
  { title: 'Marketing Manager', aliases: [] },
  { title: 'Registered Nurse', aliases: ['RN'] },
];

const popular = (title: string) => POPULAR_ROLES.find((r) => r.title.toLowerCase() === title.trim().toLowerCase());

export const aliasesFor = (title: string): string[] => popular(title)?.aliases ?? [];

/** "sofware engineers" becomes "Software Engineer". Other titles keep the visitor's capitals. */
export function tidyTitle(typed: string): string {
  const title = usualTitle(typed);
  return popular(title)?.title ?? title;
}

/** Every title that counts as this search in live jobs. */
export const liveTitles = (search: { title: string; aliases: string[] }): string[] => [
  search.title,
  ...search.aliases,
  ...(popular(search.title)?.also ?? []),
  ...shortFormsOf(search.title),
];

// ---------------------------------------------------------------- URL state

interface ReadableParams {
  get(name: string): string | null;
}

/** Companies the visitor chose stay. A starting set nobody chose follows the job title. */
export const companiesFor = (title: string, companies: string | null): string =>
  companies === null || isStarterSet(companyList(companies)) ? startersFor(title).join(', ') : companies;

export function parseSearch(params: ReadableParams): JobSearch {
  const platformsParam = params.get('platforms');
  const date = params.get('date');
  const remoteOnly = params.get('remote') === 'true';
  const title = params.get('title')?.trim() ?? '';
  return {
    title,
    aliases: splitList(params.get('aliases') ?? ''),
    skills: params.get('skills') ?? '',
    location: params.get('location') ?? '',
    platforms:
      platformsParam === null
        ? DEFAULT_PLATFORMS
        : splitList(platformsParam).filter((p) => Object.hasOwn(PLATFORMS, p)),
    // No companies in the link means the visitor has not chosen yet. An empty value means none.
    companies: companiesFor(title, params.get('companies')),
    dateRange: DATE_RANGES.find((r) => r.value === date)?.value ?? DEFAULT_DATE_RANGE,
    remoteOnly,
    level: LEVELS.find((l) => l.value === params.get('level'))?.value ?? 'any',
    includeLinkedIn: params.get('linkedin') === 'true',
  };
}

export function serializeSearch(s: JobSearch): string {
  const params = new URLSearchParams();
  if (s.title.trim()) params.set('title', s.title.trim());
  if (s.aliases.length > 0) params.set('aliases', s.aliases.join(','));
  if (s.skills.trim()) params.set('skills', s.skills.trim());
  if (s.location.trim()) params.set('location', s.location.trim());
  if (s.platforms.join() !== DEFAULT_PLATFORMS.join()) params.set('platforms', s.platforms.join(','));
  if (!isStarterSet(companyList(s.companies))) params.set('companies', s.companies.trim());
  if (s.dateRange !== DEFAULT_DATE_RANGE) params.set('date', s.dateRange);
  if (s.level !== 'any') params.set('level', s.level);
  if (s.remoteOnly) params.set('remote', 'true');
  if (s.includeLinkedIn) params.set('linkedin', 'true');
  return params.toString();
}

// ------------------------------------------------------------ Query building

/** Calendar date in the visitor's own timezone. toISOString() would give the UTC date. */
export function localDate(now: Date, daysAgo: number): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Counts hyphenated words separately, so the estimate errs on the safe side. */
export function countWords(query: string): number {
  return query
    .replace(/[()"]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && w !== 'OR')
    .reduce((n, w) => n + (/^(site|after):/.test(w) ? 1 : w.split(/[-/]/).filter(Boolean).length), 0);
}

const quote = (term: string) => `"${term.replace(/["“”]/g, '').trim()}"`;
const anyOf = (terms: string[]) => (terms.length > 1 ? `(${terms.join(' OR ')})` : terms[0] ?? '');

interface QueryParts {
  sites?: string[];
  title: string;
  aliases: string[];
  dateRange: DateRange;
  /** Each group is ORed. Groups earlier in the list are trimmed first, down to `min` terms. */
  groups?: { terms: string[]; min: number }[];
}

function compose(parts: QueryParts, now: Date) {
  const range = getDateRange(parts.dateRange);
  const aliases = [...parts.aliases];
  const groups = (parts.groups ?? []).map((g) => ({ ...g, terms: [...g.terms] }));
  const dropped: string[] = [];

  const render = () =>
    [
      anyOf(parts.sites ?? []),
      anyOf([parts.title, ...aliases].map(quote)),
      range.days === null ? '' : `after:${localDate(now, range.days)}`,
      ...groups.map((g) => anyOf(g.terms.map(quote))),
    ]
      .filter(Boolean)
      .join(' ');

  while (countWords(render()) > GOOGLE_WORD_LIMIT) {
    const group = groups.find((g) => g.terms.length > g.min);
    const removed = group ? group.terms.pop() : aliases.pop();
    if (removed === undefined) break;
    dropped.push(removed);
  }

  const query = render();
  const params = new URLSearchParams({ q: query });
  if (range.tbs) params.set('tbs', range.tbs);
  return {
    query,
    googleUrl: `https://www.google.com/search?${params.toString()}`,
    dropped,
    overLimit: countWords(query) > GOOGLE_WORD_LIMIT,
  };
}

const REMOTE = { terms: ['remote', 'work from home'], min: 1 };

function placeGroups(search: JobSearch) {
  const locations = splitList(search.location);
  if (search.remoteOnly) return [REMOTE];
  return locations.length > 0 ? [{ terms: locations, min: 1 }] : [];
}

/** Finds roles at companies that have no readable job board. Covers their own career sites. */
export function buildCompanyQuery(search: JobSearch, companies: string[], now: Date) {
  return compose(
    {
      title: search.title,
      aliases: search.aliases,
      dateRange: search.dateRange,
      groups: [{ terms: companies, min: 1 }, ...placeGroups(search)],
    },
    now
  );
}

/** Hiring systems of large employers that have no public job list we can read. */
const LARGE_EMPLOYER_SYSTEMS = ['workday', 'icims', 'taleo', 'jobvite', 'rippling'];

/** Offered first when the live list is short. */
export function buildLargeEmployerQuery(search: JobSearch, now: Date) {
  return compose(
    {
      sites: LARGE_EMPLOYER_SYSTEMS.map((p) => PLATFORMS[p].site),
      title: search.title,
      aliases: search.aliases,
      dateRange: search.dateRange,
      groups: placeGroups(search),
    },
    now
  );
}

export function buildQueryPlan(search: JobSearch, now: Date): QueryPlan {
  const { title, aliases, dateRange } = search;
  // Picking no platform means "no preference", so search all of them.
  const platforms = search.platforms.length > 0 ? search.platforms : Object.keys(PLATFORMS);
  const sites = platforms.map((p) => PLATFORMS[p].site);
  const platformNames =
    platforms.length > 4 ? `${platforms.length} platforms` : platforms.map((p) => PLATFORMS[p].label).join(', ');
  const phrase = getDateRange(dateRange).phrase;

  const skills = splitList(search.skills);
  const companies = splitList(search.companies);
  const locations = splitList(search.location);
  const place = placeGroups(search);

  const base: QueryParts = { sites, title, aliases, dateRange, groups: place };
  const make = (id: string, name: string, description: string, parts: Partial<QueryParts> = {}): SearchQuery => ({
    id,
    title: name,
    description,
    ...compose({ ...base, ...parts }, now),
  });

  const best = make(
    'best',
    'All your platforms at once',
    `${title} roles on ${platformNames}, ${phrase}. Start here.`
  );

  const alternatives: SearchQuery[] = [];

  if (companies.length > 0) {
    alternatives.push(
      make('companies', 'Your target companies', `Roles that mention ${companies.join(', ')}, ${phrase}.`, {
        groups: [{ terms: companies, min: 1 }, ...place],
      })
    );
  }
  if (skills.length > 0) {
    alternatives.push(
      make('skills', 'Matched to your skills', `Roles that mention at least one of: ${skills.join(', ')}.`, {
        groups: [{ terms: skills, min: 1 }, ...place],
      })
    );
  }
  if (dateRange !== 'today') {
    alternatives.push(
      make('today', 'New in the last 24 hours', 'The same search, limited to the newest pages. Good for a daily check.', {
        dateRange: 'today',
      })
    );
  }
  if (!search.remoteOnly && locations.length > 0) {
    alternatives.push(
      make('remote', 'Remote instead', `Swaps ${locations.join(', ')} for remote roles.`, { groups: [REMOTE] })
    );
  }
  alternatives.push(
    make('startups', 'Startup job boards', 'Work at a Startup (Y Combinator), Wellfound and Built In.', {
      sites: STARTUP_SITES,
    })
  );
  if (search.includeLinkedIn) {
    alternatives.push(
      make('linkedin-jobs', 'LinkedIn jobs', 'Public LinkedIn job pages that Google has indexed.', {
        sites: ['site:linkedin.com/jobs/view'],
      }),
      make('linkedin-posts', 'LinkedIn hiring posts', 'Posts where people say they are hiring for this role.', {
        sites: ['site:linkedin.com/posts/'],
        groups: [{ terms: ['hiring', 'join our team', 'open role'], min: 1 }, ...place],
      })
    );
  }

  const single = [
    ...(platforms.length > 1
      ? platforms.map((p) =>
          make(`platform-${p}`, PLATFORMS[p].label, `Only ${PLATFORMS[p].label}.`, { sites: [PLATFORMS[p].site] })
        )
      : []),
    make('whole-web', 'Whole web', 'Every site, including big job boards.', { sites: [] }),
  ];

  return { best, alternatives, single };
}
