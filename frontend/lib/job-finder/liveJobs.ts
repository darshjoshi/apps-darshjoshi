/**
 * Reads open roles straight from the public job board APIs of Greenhouse, Lever, Ashby,
 * SmartRecruiters and Workable. All allow anonymous cross-origin reads, so this runs in the visitor's browser.
 */

import { COMPANY_BOARDS } from './companies.ts';

export type Provider = 'greenhouse' | 'lever' | 'ashby' | 'smartrecruiters' | 'workable';

export type Workplace = 'Remote' | 'Hybrid' | 'On-site' | '';

export interface LiveJob {
  id: string;
  /** The name the visitor typed for the company. */
  company: string;
  title: string;
  url: string;
  locations: string[];
  /** Empty when the board does not say. */
  workplace: Workplace;
  /** Empty when the board does not publish pay. */
  salary: string;
  /** Epoch milliseconds, or null when the board gives no date. */
  postedAt: number | null;
  /** Ids of the same role in other offices, when the list shows them as one. */
  copies?: string[];
  /** Set when our server found the listing through Headcount Labs, which must be credited where it is shown. */
  source?: 'headcount';
  /** When the listing was first found, if that is well before `postedAt`. Employers often renew the date of old listings. */
  firstSeenAt?: number | null;
  /** A credit that has to stand next to this job. */
  credit?: { text: string; url: string } | null;
}

export interface Board {
  provider: Provider;
  slug: string;
  url: string;
  jobs: LiveJob[];
  /** How many jobs are open, when that is more than we read. The newest are read first. */
  total?: number;
}

export interface CompanyResult {
  company: string;
  /** found: at least one board. missing: every board said no. error: a board could not be read. */
  status: 'found' | 'missing' | 'error';
  boards: Board[];
  /** False when a board failed to answer, so roles may be missing from `boards`. */
  complete: boolean;
}

type ParsedJob = Omit<LiveJob, 'company'>;

const TIMEOUT_MS = 20_000;

/** SmartRecruiters sends its jobs in pages, newest first. Very large employers are cut at MAX_PAGES. */
const PAGE_SIZE = 100;
const MAX_PAGES = 10;

type Json = Record<string, unknown>;

const text = (v: unknown): string => (typeof v === 'string' ? v : '');
const obj = (v: unknown): Json => (v && typeof v === 'object' ? (v as Json) : {});
const list = (v: unknown): Json[] => (Array.isArray(v) ? v.map(obj) : []);
const unique = (values: string[]) => [...new Set(values.map((v) => v.trim()).filter(Boolean))];
const time = (v: unknown): number | null => {
  const ms = typeof v === 'number' ? v : Date.parse(text(v));
  return Number.isFinite(ms) ? ms : null;
};

function workplaceOf(value: unknown, locations: string[]): Workplace {
  const said = `${text(value)} ${locations.join(' ')}`;
  if (/\bremote\b/i.test(said)) return 'Remote';
  if (/\bhybrid\b/i.test(said)) return 'Hybrid';
  return /\bon-?site\b/i.test(said) ? 'On-site' : '';
}

function payRange(currency: string, min: unknown, max: unknown, per = ''): string {
  if (typeof min !== 'number' || typeof max !== 'number' || !max) return '';
  const amount = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}K` : String(n));
  const range = min === max ? amount(max) : `${amount(min)} to ${amount(max)}`;
  return `${currency} ${range}${per ? ` per ${per}` : ''}`.trim();
}

const leverSalary = (range: Json) =>
  payRange(text(range.currency), range.min, range.max, text(range.interval).match(/hour|day|week|month/)?.[0]);

/** Several ranges are zones or countries. Shows the widest span in the first one's currency. */
function greenhouseSalary(value: unknown): string {
  const ranges = list(value).filter((r) => typeof r.min_cents === 'number' && typeof r.max_cents === 'number');
  if (ranges.length === 0) return '';
  const currency = text(ranges[0].currency_type);
  const same = ranges.filter((r) => r.currency_type === currency);
  const min = Math.min(...same.map((r) => r.min_cents as number)) / 100;
  const max = Math.max(...same.map((r) => r.max_cents as number)) / 100;
  // Many boards leave the unit out. Nobody earns under 200 a year.
  return payRange(currency, min, max, max < 200 || /hour/i.test(text(ranges[0].title)) ? 'hour' : '');
}

/** "Hybrid" and "In-Office" say how you work, not where. */
const NO_PLACE = /^(remote|hybrid|distributed|in[- ]?office|on-?site|flexible|n\/?a)?$/i;

/** Some companies put "Hybrid" as the location and the city in a field of their own. */
function greenhouseLocations(job: Json): string[] {
  const said = text(obj(job.location).name).trim();
  if (!NO_PLACE.test(said)) return unique([said]);
  const own = list(job.metadata)
    .filter((m) => /location/i.test(text(m.name)))
    .flatMap((m) => (Array.isArray(m.value) ? m.value.map(text) : [text(m.value)]));
  return unique([...own, said]);
}

const COUNTRY = new Intl.DisplayNames(['en'], { type: 'region' });
function countryName(code: string): string {
  try {
    return COUNTRY.of(code.toUpperCase()) ?? '';
  } catch {
    return '';
  }
}
const placeOf = (...parts: unknown[]) => unique(parts.map(text)).join(', ');

export const PROVIDERS: Record<
  Provider,
  {
    label: string;
    api: (slug: string) => string;
    board: (slug: string) => string;
    parse: (data: unknown) => ParsedJob[] | null;
  }
> = {
  greenhouse: {
    label: 'Greenhouse',
    api: (s) => `https://boards-api.greenhouse.io/v1/boards/${s}/jobs?pay_transparency=true`,
    board: (s) => `https://job-boards.greenhouse.io/${s}`,
    parse: (data) => {
      if (!Array.isArray(obj(data).jobs)) return null;
      return list(obj(data).jobs).map((j) => {
        const locations = greenhouseLocations(j);
        return {
          id: `greenhouse-${j.id}`,
          title: text(j.title),
          url: text(j.absolute_url),
          locations,
          workplace: workplaceOf('', locations),
          salary: greenhouseSalary(j.pay_input_ranges),
          postedAt: time(j.first_published) ?? time(j.updated_at),
        };
      });
    },
  },
  lever: {
    label: 'Lever',
    api: (s) => `https://api.lever.co/v0/postings/${s}?mode=json`,
    board: (s) => `https://jobs.lever.co/${s}`,
    parse: (data) => {
      if (!Array.isArray(data)) return null;
      return list(data).map((j) => {
        const categories = obj(j.categories);
        const all = Array.isArray(categories.allLocations) ? categories.allLocations.map(text) : [];
        const locations = unique([text(categories.location), ...all]);
        return {
          id: `lever-${j.id}`,
          title: text(j.text),
          url: text(j.hostedUrl),
          locations,
          workplace: workplaceOf(j.workplaceType, locations),
          salary: leverSalary(obj(j.salaryRange)),
          postedAt: time(j.createdAt),
        };
      });
    },
  },
  ashby: {
    label: 'Ashby',
    api: (s) => `https://api.ashbyhq.com/posting-api/job-board/${s}?includeCompensation=true`,
    board: (s) => `https://jobs.ashbyhq.com/${s}`,
    parse: (data) => {
      if (!Array.isArray(obj(data).jobs)) return null;
      return list(obj(data).jobs)
        .filter((j) => j.isListed !== false)
        .map((j) => {
          const locations = unique([text(j.location), ...list(j.secondaryLocations).map((l) => text(l.location))]);
          return {
            id: `ashby-${j.id}`,
            title: text(j.title),
            url: text(j.jobUrl),
            locations,
            // Ashby's isRemote is also true for hybrid roles, so use workplaceType.
            workplace: workplaceOf(j.workplaceType, locations),
            salary: text(obj(j.compensation).compensationTierSummary).split(' • ')[0],
            postedAt: time(j.publishedAt),
          };
        });
    },
  },
  smartrecruiters: {
    label: 'SmartRecruiters',
    api: (s) => `https://api.smartrecruiters.com/v1/companies/${s}/postings?limit=${PAGE_SIZE}`,
    board: (s) => `https://jobs.smartrecruiters.com/${s}`,
    parse: (data) => {
      if (!Array.isArray(obj(data).content)) return null;
      return list(obj(data).content).map((j) => {
        const place = obj(j.location);
        const locations = unique([
          text(place.fullLocation) || placeOf(place.city, place.region, countryName(text(place.country))),
        ]);
        return {
          id: `smartrecruiters-${j.id}`,
          title: text(j.name),
          url: `https://jobs.smartrecruiters.com/${text(obj(j.company).identifier)}/${j.id}`,
          locations,
          workplace: place.remote === true ? 'Remote' : place.hybrid === true ? 'Hybrid' : workplaceOf('', locations),
          salary: '',
          postedAt: time(j.releasedDate),
        };
      });
    },
  },
  workable: {
    label: 'Workable',
    api: (s) => `https://apply.workable.com/api/v1/widget/accounts/${s}`,
    board: (s) => `https://apply.workable.com/${s}/`,
    parse: (data) => {
      if (!Array.isArray(obj(data).jobs)) return null;
      return list(obj(data).jobs).map((j) => {
        const all = list(j.locations).map((l) => placeOf(l.city, l.region, l.country));
        const locations = unique(all.some(Boolean) ? all : [placeOf(j.city, j.state, j.country)]);
        return {
          id: `workable-${j.shortcode}`,
          title: text(j.title),
          url: text(j.url),
          locations,
          workplace: j.telecommuting === true ? 'Remote' : workplaceOf('', locations),
          salary: '',
          postedAt: time(j.published_on),
        };
      });
    },
  },
};

const GUESSED: Provider[] = ['greenhouse', 'lever', 'ashby'];

export interface Candidate {
  provider: Provider;
  slug: string;
}

/**
 * Lists the board addresses worth trying for a company name or a pasted board link, best first.
 * Each group is tried together, and the next one only when it finds nothing.
 * Workable is never guessed: it blocks visitors who ask for boards that do not exist.
 */
export function boardCandidates(company: string): Candidate[][] {
  const link = readLink(company);
  if (link) return [[link]];
  // A link to a single Workable job does not say whose it is.
  if (/apply\.workable\.com/i.test(company)) return [];
  const known = COMPANY_BOARDS.get(company.trim().toLowerCase().replace(/’/g, "'"));
  if (known) return [[known]];
  const words = company
    .normalize('NFKD')
    .replace(/[\u0300-\u036f'’]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  if (words.length > 1 && /^(inc|llc|ltd|corp|co)$/.test(words[words.length - 1])) words.pop();
  const slugs = unique([words.join(''), words.join('-')]);
  return [
    ...slugs.map((slug) => GUESSED.map((provider) => ({ provider, slug }))),
    ...slugs.slice(0, 1).map((slug) => [{ provider: 'smartrecruiters' as const, slug }]),
  ];
}

const BOARD_LINKS: [Provider, RegExp][] = [
  ['greenhouse', /(?:job-)?boards\.greenhouse\.io\/([\w.%-]+)/i],
  ['lever', /jobs\.lever\.co\/([\w.%-]+)/i],
  ['ashby', /jobs\.ashbyhq\.com\/([\w.%-]+)/i],
  ['smartrecruiters', /(?:jobs|careers)\.smartrecruiters\.com\/(?:oneclick-ui\/company\/)?([\w.%-]+)/i],
  ['workable', /apply\.workable\.com\/(?!j\/)([\w.%-]+)/i],
];

function readLink(company: string): Candidate | null {
  for (const [provider, pattern] of BOARD_LINKS) {
    const slug = company.match(pattern)?.[1];
    if (slug) return { provider, slug };
  }
  return null;
}

/** What to call a company on screen. A pasted board link is shown as its last part. */
export const companyLabel = (company: string) => readLink(company)?.slug ?? company;

async function getJson(url: string, provider: Provider): Promise<unknown> {
  const res = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${provider} answered ${res.status}`);
  return res.json();
}

/** SmartRecruiters allows eight requests at once, and several companies load together. */
const MAX_PAGES_AT_ONCE = 5;
let pagesLoading = 0;
const queue: (() => void)[] = [];

async function takeTurn<T>(load: () => Promise<T>): Promise<T> {
  if (pagesLoading >= MAX_PAGES_AT_ONCE) await new Promise<void>((go) => queue.push(go));
  else pagesLoading++;
  try {
    return await load();
  } finally {
    const next = queue.shift();
    if (next) next();
    else pagesLoading--;
  }
}

async function fetchBoard(company: string, { provider, slug }: Candidate): Promise<Board | null> {
  const { api, board, parse } = PROVIDERS[provider];
  const read = (data: unknown) => {
    const jobs = parse(data);
    if (!jobs) throw new Error(`${provider} sent an unexpected answer`);
    return jobs;
  };
  const first = await getJson(api(slug), provider);
  if (first === null) return null;
  const jobs = read(first);

  let total: number | undefined;
  if (provider === 'smartrecruiters') {
    const open = Number(obj(first).totalFound) || 0;
    // SmartRecruiters answers "no jobs" for a company it does not know.
    if (open === 0) return null;
    const pages = Math.min(Math.ceil(open / PAGE_SIZE), MAX_PAGES);
    const rest = Array.from({ length: pages - 1 }, (_, i) => `${api(slug)}&offset=${(i + 1) * PAGE_SIZE}`);
    const answers = await Promise.all(rest.map((url) => takeTurn(() => getJson(url, provider))));
    jobs.push(...answers.flatMap(read));
    if (open > pages * PAGE_SIZE) total = open;
  }
  return {
    provider,
    slug,
    url: board(slug),
    total,
    jobs: jobs
      // Block's http links lose the job on the way to https, and the https address opens it.
      .map((j) => ({ ...j, company, url: j.url.replace(/^http:\/\//i, 'https://') }))
      .filter((j) => j.title && j.url.startsWith('https://')),
  };
}

export async function findCompany(company: string): Promise<CompanyResult> {
  let failed = false;
  for (const group of boardCandidates(company)) {
    const settled = await Promise.allSettled(group.map((c) => fetchBoard(company, c)));
    failed ||= settled.some((r) => r.status === 'rejected');
    const boards = settled.flatMap((r) => (r.status === 'fulfilled' && r.value ? [r.value] : []));
    // A company that moved systems can leave an empty board behind. Prefer boards with roles.
    const active = boards.filter((b) => b.jobs.length > 0);
    if (active.length > 0) return { company, status: 'found', boards: active, complete: !failed };
    if (boards.length > 0 && !failed) return { company, status: 'found', boards, complete: true };
  }
  return { company, status: failed ? 'error' : 'missing', boards: [], complete: !failed };
}
