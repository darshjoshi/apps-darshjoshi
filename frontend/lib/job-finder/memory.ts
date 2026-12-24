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

export function forgetSearch(memory: Memory, key: string): Memory {
  return { ...memory, searches: memory.searches.filter((s) => s.key !== key) };
}

/** Stores which roles were on each board. Call it once every company has answered. */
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
  const ids = seen[companyKey(job.company)];
  return ids !== undefined && !ids.includes(job.id);
}

/** Reads stored text, dropping anything that is damaged or from an unknown format. */
export function parseMemory(raw: string | null): Memory {
  try {
    const data = JSON.parse(raw ?? '') as Partial<Memory> | null;
    const jobs = Object.entries(data?.jobs ?? {}).filter(
      ([, t]) => ['saved', 'applied', 'hidden'].includes(t?.status) && Array.isArray(t.job?.locations) && t.job.title
    );
    const searches = (Array.isArray(data?.searches) ? data.searches : []).filter(
      (s) => typeof s?.key === 'string' && typeof s.query === 'string' && s.seen && s.before
    );
    return { jobs: Object.fromEntries(jobs), searches };
  } catch {
    return EMPTY_MEMORY;
  }
}
