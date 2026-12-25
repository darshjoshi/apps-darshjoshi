/**
 * Reads open roles straight from the public job board APIs of Greenhouse, Lever and Ashby.
 * All three allow anonymous cross-origin reads, so this runs in the visitor's browser.
 */

export type Provider = 'greenhouse' | 'lever' | 'ashby';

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
}

export interface Board {
  provider: Provider;
  slug: string;
  url: string;
  jobs: LiveJob[];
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

function leverSalary(range: Json): string {
  if (typeof range.min !== 'number' || typeof range.max !== 'number' || !range.max) return '';
  const amount = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}K` : String(n));
  const per = text(range.interval).match(/hour|day|week|month/)?.[0];
  return `${text(range.currency)} ${amount(range.min)} to ${amount(range.max)}${per ? ` per ${per}` : ''}`.trim();
}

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
    api: (s) => `https://boards-api.greenhouse.io/v1/boards/${s}/jobs`,
    board: (s) => `https://job-boards.greenhouse.io/${s}`,
    parse: (data) => {
      if (!Array.isArray(obj(data).jobs)) return null;
      return list(obj(data).jobs).map((j) => {
        const locations = unique([text(obj(j.location).name)]);
        return {
          id: `greenhouse-${j.id}`,
          title: text(j.title),
          url: text(j.absolute_url),
          locations,
          workplace: workplaceOf('', locations),
          salary: '',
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
};

/** Accepts a company name or a pasted board link, and lists the board addresses worth trying. */
export function boardCandidates(company: string): { providers: Provider[]; slugs: string[] } {
  const link = company.match(BOARD_LINK);
  if (link) {
    return { providers: [(link[1] ?? link[2] ?? link[3]).toLowerCase() as Provider], slugs: [link[4]] };
  }
  const words = company
    .normalize('NFKD')
    .replace(/[\u0300-\u036f'’]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  if (words.length > 1 && /^(inc|llc|ltd|corp|co)$/.test(words[words.length - 1])) words.pop();
  return {
    providers: ['greenhouse', 'lever', 'ashby'],
    slugs: unique([words.join(''), words.join('-')]),
  };
}

const BOARD_LINK = /(?:(?:job-)?boards\.(greenhouse)\.io|jobs\.(lever)\.co|jobs\.(ashby)hq\.com)\/([\w.%-]+)/i;

/** What to call a company on screen. A pasted board link is shown as its last part. */
export const companyLabel = (company: string) => company.match(BOARD_LINK)?.[4] ?? company;

async function fetchBoard(company: string, provider: Provider, slug: string): Promise<Board | null> {
  const { api, board, parse } = PROVIDERS[provider];
  const res = await fetch(api(slug), {
    credentials: 'omit',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${provider} answered ${res.status}`);
  const jobs = parse(await res.json());
  if (!jobs) throw new Error(`${provider} sent an unexpected answer`);
  return {
    provider,
    slug,
    url: board(slug),
    jobs: jobs.filter((j) => j.title && j.url.startsWith('https://')).map((j) => ({ ...j, company })),
  };
}

export async function findCompany(company: string): Promise<CompanyResult> {
  const { providers, slugs } = boardCandidates(company);
  let failed = false;
  for (const slug of slugs) {
    const settled = await Promise.allSettled(providers.map((p) => fetchBoard(company, p, slug)));
    failed ||= settled.some((r) => r.status === 'rejected');
    const boards = settled.flatMap((r) => (r.status === 'fulfilled' && r.value ? [r.value] : []));
    // A company that moved systems can leave an empty board behind. Prefer boards with roles.
    const active = boards.filter((b) => b.jobs.length > 0);
    if (active.length > 0) return { company, status: 'found', boards: active, complete: !failed };
    if (boards.length > 0 && !failed) return { company, status: 'found', boards, complete: true };
  }
  return { company, status: failed ? 'error' : 'missing', boards: [], complete: !failed };
}
