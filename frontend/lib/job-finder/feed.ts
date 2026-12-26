/**
 * Employers' own listings from the whole market, looked up by our server at the moment of the search. They fill
 * in the employers whose job boards the browser cannot read. Pure functions. `useFeed.ts` does the loading.
 */

import type { LiveJob } from './liveJobs';
import { type LiveFilter, filterJobs, isStateCode, isStateName } from './matching.ts';
import { sameSpelling } from './titles.ts';

/** off: our server has no feed. busy: at a request limit. */
export type FeedStatus = 'ok' | 'off' | 'busy' | 'error';

export interface FeedAnswer {
  status: FeedStatus;
  jobs: LiveJob[];
  /** Send this to get the next jobs. Empty when there are none. */
  after: string;
}

/** The server accepts two of each, because every pair is a request of its own. */
const MAX_NAMES = 2;

/** "Austin, TX" and "Billings, Montana" are one place, and "Austin, Dallas" is two. */
export function joinStates(locations: string[]): string[] {
  const places: string[] = [];
  for (const part of locations) {
    const city = places[places.length - 1];
    const isCity = city && !isStateCode(city) && !isStateName(city) && !/^remote$|,/i.test(city);
    const isCapital = /^washington$/i.test(city ?? '') && /^d\.?c\.?$/i.test(part);
    if (isCapital || (isCity && (isStateCode(part) || isStateName(part)))) places[places.length - 1] = `${city}, ${part}`;
    else places.push(part);
  }
  return places;
}

/** What to ask the server. Level is not part of it, because it is read from the job title here. */
export function feedParams(filter: LiveFilter): URLSearchParams {
  const params = new URLSearchParams();
  filter.titles.slice(0, MAX_NAMES).forEach((t) => params.append('title', t.slice(0, 80)));
  const places = joinStates(filter.locations).filter((l) => !/^remote$/i.test(l));
  const remote = filter.remoteOnly || (filter.locations.length > 0 && places.length === 0);
  if (!remote) places.slice(0, MAX_NAMES).forEach((p) => params.append('place', p.slice(0, 80)));
  if (filter.days !== null) params.set('days', String(filter.days));
  if (remote) params.set('remote', 'true');
  return params;
}

/** Places the feed was not asked about, because of `MAX_NAMES`. */
export const placesLeftOut = (filter: LiveFilter): string[] =>
  filter.remoteOnly ? [] : joinStates(filter.locations).filter((l) => !/^remote$/i.test(l)).slice(MAX_NAMES);

const STATUSES: FeedStatus[] = ['ok', 'off', 'busy', 'error'];

export function parseFeed(data: unknown): FeedAnswer {
  const answer = (data && typeof data === 'object' ? data : {}) as Partial<FeedAnswer>;
  if (!STATUSES.includes(answer.status as FeedStatus) || !Array.isArray(answer.jobs)) {
    return { status: 'error', jobs: [], after: '' };
  }
  return { status: answer.status!, jobs: answer.jobs.map((j) => ({ ...j, source: 'headcount' })), after: typeof answer.after === 'string' ? answer.after : '' };
}

const employer = (name: string) =>
  name.toLowerCase().replace(/\b(inc|llc|ltd|corp|corporation|company|co|the)\b/g, '').replace(/[^\p{L}\p{N}]/gu, '');
/** A renewed listing counts from when it was first found, so it does not push down jobs that are really new. */
const age = (job: LiveJob) => job.firstSeenAt ?? job.postedAt ?? 0;
const role = (job: LiveJob) => `${employer(job.company)}|${sameSpelling(job.title).replace(/[^\p{L}\p{N}]+/gu, ' ').trim()}`;

/**
 * Adds feed jobs to the jobs read from company boards, newest first. When both have the same role,
 * the company's own link stays. The feed was asked for the place already, so place is not checked again:
 * a job in a suburb does not name the city. `near` holds the jobs that fail only the level or the remote switch.
 */
export function addFeed(own: LiveJob[], feed: LiveJob[], filter: LiveFilter, now: number) {
  const known = new Set(own.map(role));
  const orRemote = filter.locations.length > 0 && filter.locations.every((l) => /^remote$/i.test(l.trim()));
  const { matches, near } = filterJobs(feed, { ...filter, locations: [], remoteOnly: filter.remoteOnly || orRemote }, now);
  return {
    matches: [...own, ...matches.filter((j) => !known.has(role(j)))].sort((a, b) => age(b) - age(a)),
    near: near.filter((n) => !known.has(role(n.job)) && !n.why.includes('date')),
  };
}
