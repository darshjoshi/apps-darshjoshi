/**
 * What the tool remembers between visits: saved jobs and past searches.
 * Pure functions over plain data. `useMemory.ts` keeps it in localStorage.
 */

import type { CompanyResult, LiveJob } from './liveJobs';

export type JobStatus = 'saved' | 'applied' | 'hidden';

export interface TrackedJob {
  status: JobStatus;
  at: number;
  job: LiveJob;
}

/** Job ids by company. */
type SeenJobs = Record<string, string[]>;

export interface PastSearch {
  key: string;
  /** The URL query that reopens it. */
  query: string;
  visitedAt: number;
  seen: SeenJobs;
  /** What had been seen before the current visit started, and when that was. */
  before: SeenJobs;
  beforeAt: number | null;
}

export interface Memory {
  jobs: Record<string, TrackedJob>;
  /** Latest first. */
  searches: PastSearch[];
}

export const EMPTY_MEMORY: Memory = { jobs: {}, searches: [] };
export const MAX_SEARCHES = 5;

/** Coming back within this time is the same visit, so a reload does not clear the "new" marks. */
const VISIT_GAP_MS = 30 * 60_000;

export const companyKey = (company: string) => company.trim().toLowerCase();

/** A search is its title and place. Changing a filter keeps it the same search. */
export function searchKey(s: { title: string; location: string }): string {
  return [s.title, s.location].map((part) => part.trim().toLowerCase()).join('|');
}

export function setJobStatus(memory: Memory, job: LiveJob, status: JobStatus | null, now: number): Memory {
  const jobs = { ...memory.jobs };
  if (status) jobs[job.id] = { status, at: now, job };
  else delete jobs[job.id];
  return { ...memory, jobs };
}

/** Every id that has a status, counting the other offices of a role shown as one job. */
export const trackedIds = (memory: Memory): Set<string> =>
  new Set(Object.values(memory.jobs).flatMap((t) => [t.job.id, ...(t.job.copies ?? [])]));

/** True when this job, or the same role in another office, has a status. */
export const isTracked = (job: LiveJob, tracked: Set<string>) =>
  tracked.has(job.id) || (job.copies ?? []).some((id) => tracked.has(id));

export function forgetSearch(memory: Memory, key: string): Memory {
  return { ...memory, searches: memory.searches.filter((s) => s.key !== key) };
}

/**
 * Stores which roles were on each board. Call it once every company has answered.
 * `now` is when the page was opened, so changing a filter later is still the same visit.
 */
export function recordVisit(
  memory: Memory,
  search: { key: string; query: string },
  results: CompanyResult[],
  isRole: (job: LiveJob) => boolean,
  now: number
): Memory {
  const old = memory.searches.find((s) => s.key === search.key);
  const seen: SeenJobs = { ...old?.seen };
  for (const r of results) {
    // An incomplete answer would make the missing roles look new next time.
    if (!r.complete) continue;
    seen[companyKey(r.company)] = r.boards.flatMap((b) => b.jobs.filter(isRole).map((j) => j.id));
  }
  const last = old ? baseline(old, now) : { ids: {}, at: null };
  const entry: PastSearch = { ...search, visitedAt: now, seen, before: last.ids, beforeAt: last.at };
  return {
    ...memory,
    searches: [entry, ...memory.searches.filter((s) => s.key !== search.key)].slice(0, MAX_SEARCHES),
  };
}

/** The roles seen up to the last visit, not counting the visit in progress. */
export function baseline(search: PastSearch, now: number): { ids: SeenJobs; at: number | null } {
  return now - search.visitedAt > VISIT_GAP_MS
    ? { ids: search.seen, at: search.visitedAt }
    : { ids: search.before, at: search.beforeAt };
}

/** New means the company was checked last time and this job was not there. */
export function isNewJob(job: LiveJob, seen: SeenJobs): boolean {
  // The feed shows a part of what is open, so a job missing from it last time may still be old.
  const ids = job.source ? undefined : seen[companyKey(job.company)];
  return ids !== undefined && !ids.includes(job.id);
}

/** Reads stored text, dropping anything that is damaged or from an unknown format. */
export function parseMemory(raw: string | null): Memory {
  try {
    const data = JSON.parse(raw ?? '') as Partial<Memory> | null;
    const text = (...values: unknown[]) => values.every((v) => typeof v === 'string');
    const jobs = Object.entries(data?.jobs ?? {}).filter(
      ([, t]) =>
        ['saved', 'applied', 'hidden'].includes(t?.status) &&
        typeof t.at === 'number' &&
        text(t.job?.id, t.job.company, t.job.title, t.job.url, t.job.workplace, t.job.salary) &&
        Array.isArray(t.job.locations) &&
        (t.job.postedAt === null || typeof t.job.postedAt === 'number')
    );
    const searches = (Array.isArray(data?.searches) ? data.searches : []).filter(
      (s) => text(s?.key, s.query) && typeof s.visitedAt === 'number' && s.seen && s.before
    );
    return { jobs: Object.fromEntries(jobs), searches };
  } catch {
    return EMPTY_MEMORY;
  }
}
