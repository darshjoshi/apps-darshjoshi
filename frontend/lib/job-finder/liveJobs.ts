/**
 * Reads open roles straight from the public job board APIs of Greenhouse, Lever and Ashby.
 * All three allow anonymous cross-origin reads, so this runs in the visitor's browser.
 */

export type Provider = 'greenhouse' | 'lever' | 'ashby';

export interface LiveJob {
  id: string;
  title: string;
  url: string;
  locations: string[];
  remote: boolean;
  /** Epoch milliseconds, or null when the board gives no date. */
  postedAt: number | null;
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
}

export interface LiveFilter {
  titles: string[];
  locations: string[];
  remoteOnly: boolean;
  days: number | null;
}

export const MAX_COMPANIES = 8;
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
const saysRemote = (locations: string[]) => locations.some((l) => /\bremote\b/i.test(l));

export const PROVIDERS: Record<
  Provider,
  {
    label: string;
    api: (slug: string) => string;
    board: (slug: string) => string;
    parse: (data: unknown) => LiveJob[] | null;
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
          remote: saysRemote(locations),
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
          remote: j.workplaceType === 'remote' || saysRemote(locations),
          postedAt: time(j.createdAt),
        };
      });
    },
  },
  ashby: {
    label: 'Ashby',
    api: (s) => `https://api.ashbyhq.com/posting-api/job-board/${s}`,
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
            remote: j.workplaceType === 'Remote' || saysRemote(locations),
            postedAt: time(j.publishedAt),
          };
        });
    },
  },
};

/** Accepts a company name or a pasted board link, and lists the board addresses worth trying. */
export function boardCandidates(company: string): { providers: Provider[]; slugs: string[] } {
  const link = company.match(
    /(?:(?:job-)?boards\.(greenhouse)\.io|jobs\.(lever)\.co|jobs\.(ashby)hq\.com)\/([\w.%-]+)/i
  );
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

async function fetchBoard(provider: Provider, slug: string, signal: AbortSignal): Promise<Board | null> {
  const { api, board, parse } = PROVIDERS[provider];
  const res = await fetch(api(slug), {
    credentials: 'omit',
    signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${provider} answered ${res.status}`);
  const jobs = parse(await res.json());
  if (!jobs) throw new Error(`${provider} sent an unexpected answer`);
  return { provider, slug, url: board(slug), jobs: jobs.filter((j) => j.title && j.url.startsWith('https://')) };
}

export async function findCompany(company: string, signal: AbortSignal): Promise<CompanyResult> {
  const { providers, slugs } = boardCandidates(company);
  let failed = false;
  for (const slug of slugs) {
    const settled = await Promise.allSettled(providers.map((p) => fetchBoard(p, slug, signal)));
    signal.throwIfAborted();
    failed ||= settled.some((r) => r.status === 'rejected');
    const boards = settled.flatMap((r) => (r.status === 'fulfilled' && r.value ? [r.value] : []));
    // A company that moved systems can leave an empty board behind. Prefer boards with roles.
    const active = boards.filter((b) => b.jobs.length > 0);
    if (active.length > 0) return { company, status: 'found', boards: active };
    if (boards.length > 0 && !failed) return { company, status: 'found', boards };
  }
  return { company, status: failed ? 'error' : 'missing', boards: [] };
}

const wordsOf = (value: string) => value.toLowerCase().match(/[\p{L}\p{N}+#]+/gu) ?? [];

/** True when every word of any wanted title appears in the job title, in any order. */
export function titleMatches(jobTitle: string, titles: string[]): boolean {
  const have = new Set(wordsOf(jobTitle));
  return titles.some((t) => {
    const need = wordsOf(t);
    return need.length > 0 && need.every((w) => have.has(w));
  });
}

/** Newest first. `matches` passes every filter; `roleOnly` matches the role but not place or date. */
export function filterJobs(jobs: LiveJob[], filter: LiveFilter, now: number) {
  const byRole = jobs
    .filter((j) => titleMatches(j.title, filter.titles))
    .sort((a, b) => (b.postedAt ?? 0) - (a.postedAt ?? 0));
  const cutoff = filter.days === null ? null : now - filter.days * 86_400_000;
  const passes = (j: LiveJob) =>
    (!filter.remoteOnly || j.remote) &&
    (filter.locations.length === 0 ||
      filter.locations.some((l) => j.locations.some((have) => have.toLowerCase().includes(l.toLowerCase())))) &&
    (cutoff === null || (j.postedAt !== null && j.postedAt >= cutoff));
  return { matches: byRole.filter(passes), roleOnly: byRole.filter((j) => !passes(j)) };
}
