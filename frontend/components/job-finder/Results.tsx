'use client';

import { useEffect, useMemo, useState } from 'react';
import { usePostHog } from 'posthog-js/react';
import { LiveJob, companyLabel } from '@/lib/job-finder/liveJobs';
import { LiveFilter, Miss, filterJobs, titleMatches } from '@/lib/job-finder/matching';
import { baseline, companyKey, isNewJob, isTracked, recordVisit, searchKey, trackedIds } from '@/lib/job-finder/memory';
import { JobSearch, companyList, getDateRange, liveTitles, serializeSearch, splitList } from '@/lib/job-finder/queries';
import { loadCompanies, useCompanies } from '@/lib/job-finder/useCompanies';
import { addFeed, feedParams, placesLeftOut } from '@/lib/job-finder/feed';
import { loadFeed, useFeed } from '@/lib/job-finder/useFeed';
import { updateMemory, useMemory } from '@/lib/job-finder/useMemory';
import { Filters } from './Filters';
import { GoogleSearches } from './GoogleSearches';
import { JobList } from './JobList';
import { FewResults } from './FewResults';
import { JobRow, SourceCredit } from './JobRow';
import { SECONDARY, SMALL, choice, dayLabel, plural } from './ui';

const WHY: Record<Miss, string> = { place: 'another place', date: 'posted earlier', level: 'another level' };

export function liveFilter(search: JobSearch): LiveFilter {
  return {
    titles: liveTitles(search),
    locations: splitList(search.location),
    remoteOnly: search.remoteOnly,
    days: getDateRange(search.dateRange).days,
    level: search.level,
  };
}

/** With fewer jobs than this, other ways to find some come right after the list. */
const FEW_JOBS = 5;

/** The company filter's choice for every employer the visitor did not pick. No company name holds a comma. */
const OTHERS = ',others';

interface ResultsProps {
  search: JobSearch;
  onChange: (changes: Partial<JobSearch>) => void;
}

export function Results({ search, onChange }: ResultsProps) {
  const posthog = usePostHog();
  const memory = useMemory();
  const [now] = useState(() => Date.now());
  const [onlyCompany, setOnlyCompany] = useState<string | null>(null);
  const [showNear, setShowNear] = useState(false);

  const companies = useMemo(() => companyList(search.companies), [search.companies]);
  const answers = useCompanies(companies);
  const results = useMemo(() => companies.map((c) => answers.get(companyKey(c))), [companies, answers]);
  const done = useMemo(() => results.filter((r) => r !== undefined), [results]);
  const loading = results.length - done.length;

  const filter = useMemo(() => liveFilter(search), [search]);
  const { matches: own, near: ownNear } = useMemo(
    () => filterJobs(done.flatMap((r) => r.boards.flatMap((b) => b.jobs)), filter, now),
    [done, filter, now]
  );

  const feedQuery = useMemo(() => feedParams(filter).toString(), [filter]);
  const feed = useFeed(feedQuery);
  const feedLoading = feed?.loading ?? true;
  const { matches, near: feedNear } = useMemo(() => addFeed(own, feed?.jobs ?? [], filter, now), [own, feed, filter, now]);
  const near = useMemo(() => [...ownNear, ...feedNear], [ownNear, feedNear]);
  const hasFeed = feed !== undefined && feed.jobs.length > 0;
  const waiting = loading > 0 || (feedLoading && !hasFeed);

  // Remember the search once every company has answered, so the next visit can show what is new.
  const key = searchKey(search);
  const query = serializeSearch(search);
  useEffect(() => {
    if (loading > 0) return;
    const isRole = (job: LiveJob) => titleMatches(job.title, filter.titles);
    updateMemory((m) => recordVisit(m, { key, query }, done, isRole, now));
  }, [loading, done, key, query, filter.titles, now]);

  useEffect(() => {
    if (waiting) return;
    posthog?.capture('live_jobs_loaded', {
      company_count: done.length,
      found_count: done.filter((r) => r.status === 'found').length,
      error_count: done.filter((r) => !r.complete).length,
      match_count: matches.length,
      feed_status: feed?.status,
      feed_count: matches.length - own.length,
    });
    // Once per search, not on every filter change.
  }, [waiting, key]); // eslint-disable-line react-hooks/exhaustive-deps

  const past = memory.searches.find((s) => s.key === key);
  const before = past ? baseline(past, now) : null;
  const isNew = (job: LiveJob) => before !== null && before.at !== null && isNewJob(job, before.ids);

  const tracked = useMemo(() => trackedIds(memory), [memory]);
  const review = matches.filter((j) => !isTracked(j, tracked));
  const newCount = review.filter(isNew).length;
  const perCompany = companies
    .map((c) => ({ company: c, count: review.filter((j) => companyKey(j.company) === companyKey(c)).length }))
    .filter((c) => c.count > 0)
    .sort((a, b) => b.count - a.count);
  const picked = new Set(companies.map(companyKey));
  const others = review.filter((j) => !picked.has(companyKey(j.company)));
  const choices = [
    ...perCompany.map(({ company, count }) => ({ id: company, label: companyLabel(company), count })),
    ...(others.length > 0 ? [{ id: OTHERS, label: 'Other employers', count: others.length }] : []),
  ];
  const only = choices.some((c) => c.id === onlyCompany) ? onlyCompany : null;
  const shown =
    only === null ? review : only === OTHERS ? others : review.filter((j) => companyKey(j.company) === companyKey(only));

  const failed = done.filter((r) => !r.complete).map((r) => r.company);
  const missing = done.filter((r) => r.status === 'missing').map((r) => r.company);
  const cut = done.filter((r) => r.boards.some((b) => b.total)).map((r) => r.company);
  const nearLeft = near.filter((n) => !isTracked(n.job, tracked));

  const boards = `Read just now from ${plural(done.length - missing.length, "company's own job board", 'company job boards')}`;
  const unread = feed && !feed.loading && (feed.status === 'busy' || feed.status === 'error');
  const leftOut = placesLeftOut(filter);

  const status =
    loading > 0
      ? `Checking ${plural(loading, 'more company', 'more companies')}...`
      : feedLoading
        ? 'Looking for other employers...'
        : companies.length === 0
          ? hasFeed ? 'Listings from employers\' own sites.' : 'No companies picked.'
          : hasFeed ? `${boards}, with more listings from other employers' own sites.` : `${boards}.`;

  return (
    <>
      <Filters search={search} result={(c) => answers.get(companyKey(c))} onChange={onChange} />

      <section aria-labelledby="jobs-heading">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 mb-4">
          <h1 id="jobs-heading" className="text-2xl font-bold font-mono break-words min-w-0">
            {plural(review.length, 'job')} to review
            {newCount > 0 && before?.at && (
              <span className="block sm:inline sm:ml-3 text-sm font-mono font-bold">
                {newCount} new since {dayLabel(before.at, now)}
              </span>
            )}
          </h1>
          <p className="text-xs text-gray-600" aria-live="polite">
            {status}
          </p>
        </div>

        {failed.length > 0 && (
          <p className="border-2 border-black bg-white px-4 py-3 text-sm mb-4 break-words">
            Couldn&apos;t read every job board for {failed.map(companyLabel).join(', ')}, so some jobs may be missing.{' '}
            <button onClick={() => loadCompanies(failed)} className="underline font-bold hover:text-gray-500">
              Try again
            </button>
          </p>
        )}

        {cut.length > 0 && (
          <p className="text-xs text-gray-600 mb-4 break-words">
            {cut.map(companyLabel).join(', ')} {cut.length === 1 ? 'has' : 'have'} more jobs than we can read here, so you
            see the newest 1,000 of {cut.length === 1 ? 'it' : 'each'}.
          </p>
        )}

        {unread && (
          <p className="border-2 border-black bg-white px-4 py-3 text-sm mb-4">
            {feed.status === 'busy'
              ? 'The search of other employers has reached its limit for now, so you may see fewer jobs than usual. If trying again does not help, come back tomorrow.'
              : "Couldn't load every job from other employers, so some are missing."}{' '}
            <button onClick={() => loadFeed(feedQuery, hasFeed)} className="underline font-bold hover:text-gray-500">
              Try again
            </button>
          </p>
        )}

        {hasFeed && leftOut.length > 0 && (
          <p className="text-xs text-gray-600 mb-4 break-words">
            Jobs from other employers cover your first two places. Search {leftOut.join(', ')} separately.
          </p>
        )}

        <JobList
          now={now}
          review={{
            jobs: shown,
            total: review.length,
            isNew,
            top: choices.length > 1 && (
              <div className="flex flex-wrap gap-2 mb-4" role="group" aria-label="Show one company">
                <button aria-pressed={only === null} onClick={() => setOnlyCompany(null)} className={`px-3 py-1 text-xs ${choice(only === null)}`}>
                  All {review.length}
                </button>
                {choices.map(({ id, label, count }) => (
                  <button
                    key={label}
                    aria-pressed={only === id}
                    onClick={() => setOnlyCompany(id)}
                    className={`px-3 py-1 text-xs ${choice(only === id)}`}
                  >
                    {label} {count}
                  </button>
                ))}
              </div>
            ),
            empty: (
              <p className="text-sm text-gray-700 border-2 border-gray-300 bg-white p-4">
                {waiting
                  ? 'Reading the job boards...'
                  : companies.length === 0
                    ? 'Pick some companies in the filters above to see their open jobs here.'
                    : matches.length > 0
                      ? 'You have gone through every job. Come back later for new ones.'
                      : nearLeft.length > 0
                        ? 'No job fits all your filters right now. The ones below come close.'
                        : `No open ${search.title} job found right now. Try another title or place, or add companies.`}
              </p>
            ),
          }}
        />

        {feed && !feed.loading && feed.after !== '' && (
          <button onClick={() => loadFeed(feedQuery, true)} className={`mt-3 ${SECONDARY}`}>
            GET MORE JOBS FROM OTHER EMPLOYERS
          </button>
        )}

        {!waiting && !feedLoading && matches.length < FEW_JOBS && (
          <FewResults
            search={search}
            now={now}
            older={nearLeft.filter((n) => n.why.join() === 'date').length}
            onChange={onChange}
          />
        )}

        {nearLeft.length > 0 && (
          <div className="mt-6">
            <button aria-expanded={showNear} onClick={() => setShowNear(!showNear)} className={SMALL}>
              {showNear ? 'Hide' : 'Show'} {plural(nearLeft.length, 'more job')} that {nearLeft.length === 1 ? 'matches' : 'match'} the
              title but not your filters
            </button>
            {showNear && (
              <ul className="space-y-2 mt-3">
                {nearLeft.slice(0, 50).map(({ job, why }) => (
                  <JobRow key={job.id} job={job} now={now} note={`Not in your list: ${why.map((w) => WHY[w]).join(', ')}`} />
                ))}
              </ul>
            )}
            {showNear && !shown.some((j) => j.source) && <SourceCredit jobs={nearLeft.map((n) => n.job)} />}
          </div>
        )}
      </section>

      <GoogleSearches search={search} now={now} missing={missing} onChange={onChange} />
    </>
  );
}
