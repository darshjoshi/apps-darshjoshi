'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { isAxiosError } from 'axios';
import { jobFinderAPI } from '@/lib/api/apps/job-finder';
import { FeedAnswer, parseFeed } from './feed';

const FRESH_MS = 30 * 60_000;

export interface Feed extends FeedAnswer {
  loading: boolean;
  at: number;
}

/** Shared by the whole page, so going back to a search does not use up another request. */
type Feeds = ReadonlyMap<string, Feed>;
const NONE: Feeds = new Map();
let feeds: Feeds = NONE;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

function store(query: string, feed: Feed) {
  feeds = new Map(feeds).set(query, feed);
  listeners.forEach((l) => l());
}

async function read(query: string, after: string): Promise<FeedAnswer> {
  const params = new URLSearchParams(query);
  if (after) params.set('after', after);
  try {
    return parseFeed(await jobFinderAPI.findJobs(params));
  } catch (error) {
    // A server without this feature answers 404, which is the same as having no feed.
    const off = isAxiosError(error) && error.response?.status === 404;
    return { status: off ? 'off' : 'error', jobs: [], after: '' };
  }
}

/** Reads the first jobs, or more of them when `next` is true. */
export async function loadFeed(query: string, next = false) {
  const old = feeds.get(query);
  if (old?.loading) return;
  if (!next && old && old.status !== 'error' && old.status !== 'busy' && Date.now() - old.at < FRESH_MS) return;
  const after = next && old ? old.after : '';
  const kept = next && old ? old.jobs : [];
  store(query, { status: 'ok', jobs: kept, after, loading: true, at: Date.now() });
  const answer = await read(query, after);
  const nextFailed = next && answer.status !== 'ok' && answer.jobs.length === 0;
  store(query, {
    status: answer.status,
    jobs: [...kept, ...answer.jobs],
    // After a failed request for more, the button stays so the visitor can try again.
    after: nextFailed ? after : answer.after,
    loading: false,
    at: Date.now(),
  });
}

/** The feed for a query from `feedParams`, or undefined before it starts loading. */
export function useFeed(query: string): Feed | undefined {
  const all = useSyncExternalStore(subscribe, () => feeds, () => NONE);
  useEffect(() => void loadFeed(query), [query]);
  return all.get(query);
}
