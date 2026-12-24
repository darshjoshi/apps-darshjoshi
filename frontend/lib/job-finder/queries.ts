/** Pure search logic for Job Search X-Ray: URL state, Google query building, ranking. */

export type DateRange = 'today' | '3days' | 'week' | 'month' | 'none';

export interface JobSearch {
  title: string;
  aliases: string[];
  skills: string;
  location: string;
  platforms: string[];
  companies: string;
  dateRange: DateRange;
  remoteOnly: boolean;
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

export const getDateRange = (value: DateRange) =>
  DATE_RANGES.find((r) => r.value === value) ?? DATE_RANGES[2];

/** Google silently ignores everything after this many words. OR is not counted. */
export const GOOGLE_WORD_LIMIT = 32;

const STARTUP_SITES = ['site:workatastartup.com', 'site:wellfound.com/jobs', 'site:builtin.com/job/'];

export const splitList = (value: string): string[] =>
  value.split(',').map((s) => s.trim()).filter(Boolean);

// ---------------------------------------------------------------- URL state

interface ReadableParams {
  get(name: string): string | null;
}

export function parseSearch(params: ReadableParams): JobSearch {
  const platformsParam = params.get('platforms');
  const date = params.get('date');
  const remoteOnly = params.get('remote') === 'true';
  return {
    title: params.get('title')?.trim() ?? '',
    aliases: splitList(params.get('aliases') ?? ''),
    skills: params.get('skills') ?? '',
    location: remoteOnly ? '' : params.get('location') ?? '',
    platforms:
      platformsParam === null
        ? DEFAULT_PLATFORMS
        : splitList(platformsParam).filter((p) => Object.hasOwn(PLATFORMS, p)),
    companies: params.get('companies') ?? '',
    dateRange: DATE_RANGES.find((r) => r.value === date)?.value ?? 'week',
    remoteOnly,
    includeLinkedIn: params.get('linkedin') === 'true',
  };
}

export function serializeSearch(s: JobSearch): string {
  const params = new URLSearchParams();
  params.set('title', s.title.trim());
  if (s.aliases.length > 0) params.set('aliases', s.aliases.join(','));
  if (s.skills.trim()) params.set('skills', s.skills.trim());
  if (s.location.trim()) params.set('location', s.location.trim());
  params.set('platforms', s.platforms.join(','));
  if (s.companies.trim()) params.set('companies', s.companies.trim());
  if (s.dateRange !== 'week') params.set('date', s.dateRange);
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
  const remote = { terms: ['remote', 'work from home'], min: 1 };
  const place = search.remoteOnly ? [remote] : locations.length > 0 ? [{ terms: locations, min: 1 }] : [];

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
      make('remote', 'Remote instead', `Swaps ${locations.join(', ')} for remote roles.`, { groups: [remote] })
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
