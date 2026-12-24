'use client';

import { useEffect, useMemo, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { usePostHog } from 'posthog-js/react';
import { JobSearch, getDateRange, splitList } from '@/lib/job-finder/queries';
import { CompanyResult, LiveFilter, LiveJob, MAX_COMPANIES, PROVIDERS, filterJobs, findCompany } from '@/lib/job-finder/liveJobs';

const PAGE_SIZE = 10;

function postedLabel(postedAt: number | null, now: number): string {
  if (postedAt === null) return 'No date given';
  const days = Math.floor((now - postedAt) / 86_400_000);
  if (days < 1) return 'Posted in the last 24 hours';
  return days === 1 ? 'Posted 1 day ago' : `Posted ${days} days ago`;
}

function JobRow({ job, now, onOpen }: { job: LiveJob; now: number; onOpen: () => void }) {
  return (
    <li>
      <a
        href={job.url}
        target="_blank"
        rel="noopener noreferrer"
        onClick={onOpen}
        className="flex items-start justify-between gap-4 px-4 py-3 border-2 border-gray-300 bg-white hover:border-black transition-colors"
      >
        <span className="min-w-0">
          <span className="block font-bold break-words">{job.title}</span>
          <span className="block text-xs text-gray-600 mt-1 break-words">
            {[job.locations.slice(0, 3).join(' / ') || 'No location given', postedLabel(job.postedAt, now)].join(' · ')}
            {job.locations.length > 3 && ` · ${job.locations.length - 3} more locations`}
          </span>
        </span>
        <ExternalLink className="w-4 h-4 shrink-0 mt-1" aria-hidden />
        <span className="sr-only">(opens in a new tab)</span>
      </a>
    </li>
  );
}

function CompanyJobs({ result, filter, now }: { result: CompanyResult; filter: LiveFilter; now: number }) {
  const posthog = usePostHog();
  const [showAll, setShowAll] = useState(false);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const jobs = useMemo(() => result.boards.flatMap((b) => b.jobs), [result]);
  const { matches, roleOnly } = useMemo(() => filterJobs(jobs, filter, now), [jobs, filter, now]);

  const shown = showAll ? [...matches, ...roleOnly] : matches;
  const roles = (n: number) => `${n} ${n === 1 ? 'role' : 'roles'}`;

  return (
    <div className="border-t-2 border-gray-200 pt-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 mb-3">
        <h3 className="text-lg font-bold break-words min-w-0">{result.company}</h3>
        {result.status === 'found' && (
          <p className="text-xs font-mono text-gray-600">
            {matches.length} of {jobs.length} open {jobs.length === 1 ? 'role matches' : 'roles match'} ·{' '}
            {result.boards.map((b, i) => (
              <span key={b.url}>
                {i > 0 && ', '}
                <a href={b.url} target="_blank" rel="noopener noreferrer" className="underline hover:text-black">
                  {PROVIDERS[b.provider].label} board
                </a>
              </span>
            ))}
          </p>
        )}
      </div>

      {result.status === 'missing' && (
        <p className="text-sm text-gray-700">
          No Greenhouse, Lever or Ashby board found under this name. They may use another system, so try the Google
          searches below, or edit your search and paste their job board link.
        </p>
      )}
      {result.status === 'error' && (
        <p className="text-sm text-gray-700">
          Couldn&apos;t check every job board for this company. Reload the page to try again.
        </p>
      )}

      {shown.length > 0 && (
        <ul className="space-y-2">
          {shown.slice(0, limit).map((job) => (
            <JobRow
              key={job.id}
              job={job}
              now={now}
              onOpen={() => posthog?.capture('live_job_opened', { provider: job.id.split('-')[0] })}
            />
          ))}
        </ul>
      )}
      {result.status === 'found' && matches.length === 0 && !showAll && (
        <p className="text-sm text-gray-700">
          {roleOnly.length > 0
            ? `Nothing fits your location and date filters, but ${roles(roleOnly.length)} ${roleOnly.length === 1 ? 'matches' : 'match'} the title.`
            : 'No open role matches this title right now.'}
        </p>
      )}

      <div className="flex flex-wrap gap-2 mt-3 empty:hidden">
        {shown.length > limit && (
          <button
            onClick={() => setLimit(limit + PAGE_SIZE * 2)}
            className="px-4 py-2 border-2 border-black bg-white font-mono font-bold text-xs hover:bg-black hover:text-white transition-colors"
          >
            SHOW MORE ({shown.length - limit} LEFT)
          </button>
        )}
        {roleOnly.length > 0 && (
          <button
            onClick={() => setShowAll(!showAll)}
            className="px-4 py-2 border-2 border-gray-300 bg-white font-mono font-bold text-xs hover:border-black transition-colors"
          >
            {showAll ? 'APPLY LOCATION AND DATE FILTERS' : `ANY LOCATION OR DATE (+${roleOnly.length})`}
          </button>
        )}
      </div>
    </div>
  );
}

export function LiveJobs({ search, now }: { search: JobSearch; now: number }) {
  const posthog = usePostHog();
  const all = useMemo(() => [...new Set(splitList(search.companies))], [search.companies]);
  const companies = useMemo(() => all.slice(0, MAX_COMPANIES), [all]);
  const [results, setResults] = useState<Record<string, CompanyResult>>({});

  const filter = useMemo<LiveFilter>(
    () => ({
      titles: [search.title, ...search.aliases],
      locations: splitList(search.location),
      remoteOnly: search.remoteOnly,
      days: getDateRange(search.dateRange).days,
    }),
    [search]
  );

  useEffect(() => {
    const controller = new AbortController();
    const lookups = companies.map(async (company) => {
      const result = await findCompany(company, controller.signal);
      setResults((prev) => ({ ...prev, [company]: result }));
      return result.status;
    });
    Promise.all(lookups).then(
      (statuses) =>
        posthog?.capture('live_jobs_loaded', {
          company_count: statuses.length,
          found_count: statuses.filter((s) => s === 'found').length,
          error_count: statuses.filter((s) => s === 'error').length,
        }),
      () => {} // Aborted because the visitor left the results.
    );
    return () => controller.abort();
  }, [companies, posthog]);

  const pending = companies.filter((c) => !results[c]).length;

  return (
    <section className="border-2 border-black p-6 bg-white mb-6" aria-labelledby="live-heading">
      <h2 id="live-heading" className="text-2xl font-bold font-mono">
        Live Openings
      </h2>
      <p className="text-sm text-gray-600 mt-1 mb-4" aria-live="polite">
        {pending > 0
          ? `Checking ${pending} ${pending === 1 ? 'company' : 'companies'}...`
          : 'Read just now from each company\'s own job board. Boards are matched by name, so check it is the right company.'}
      </p>
      <div className="space-y-6">
        {companies.map((company) =>
          results[company] ? (
            <CompanyJobs key={company} result={results[company]} filter={filter} now={now} />
          ) : (
            <div key={company} className="border-t-2 border-gray-200 pt-4 text-gray-500">
              <h3 className="text-lg font-bold break-words">{company}</h3>
              <p className="text-sm font-mono">Loading...</p>
            </div>
          )
        )}
      </div>
      {all.length > MAX_COMPANIES && (
        <p className="text-sm text-gray-700 mt-4">
          Showing the first {MAX_COMPANIES} companies. Not checked: {all.slice(MAX_COMPANIES).join(', ')}.
        </p>
      )}
    </section>
  );
}
