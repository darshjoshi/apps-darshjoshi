'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { X } from 'lucide-react';
import { usePostHog } from 'posthog-js/react';
import { filterJobs } from '@/lib/job-finder/matching';
import { PastSearch, baseline, companyKey, forgetSearch, isNewJob } from '@/lib/job-finder/memory';
import { JobSearch, MAX_COMPANIES, POPULAR_ROLES, companyList, getDateRange, parseSearch } from '@/lib/job-finder/queries';
import { useCompanies } from '@/lib/job-finder/useCompanies';
import { updateMemory, useMemory } from '@/lib/job-finder/useMemory';
import { JobList } from './JobList';
import { JobRow } from './JobRow';
import { liveFilter } from './Results';
import { SECONDARY, SMALL, dayLabel, plural } from './ui';

const PATH = '/job-finder/try';
/** Each remembered search reads its job boards again, so only the latest few are checked. */
const SHOWN_SEARCHES = 3;

function PastSearchCard({ past, now }: { past: PastSearch; now: number }) {
  const search = useMemo(() => parseSearch(new URLSearchParams(past.query)), [past.query]);
  const companies = useMemo(() => companyList(search.companies).slice(0, MAX_COMPANIES), [search.companies]);
  const answers = useCompanies(companies);
  const memory = useMemory();

  const done = companies.flatMap((c) => answers.get(companyKey(c)) ?? []);
  const loading = companies.length - done.length;
  const { matches } = filterJobs(done.flatMap((r) => r.boards.flatMap((b) => b.jobs)), liveFilter(search), now);
  const open = matches.filter((j) => !memory.jobs[j.id]);
  const before = baseline(past, now);
  const fresh = before.at === null ? [] : open.filter((j) => isNewJob(j, before.ids));
  const since = dayLabel(before.at ?? past.visitedAt, now);
  const place = [search.location.trim(), search.remoteOnly ? 'Remote only' : ''].filter(Boolean).join(', ') || 'Any location';

  return (
    <li className="border-2 border-black bg-white p-4 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-lg font-bold break-words">{search.title}</h3>
          <p className="text-xs text-gray-600 break-words">
            {place} · {getDateRange(search.dateRange).label} · {plural(companies.length, 'company', 'companies')}
          </p>
        </div>
        <button
          onClick={() => updateMemory((m) => forgetSearch(m, past.key))}
          aria-label={`Forget the ${search.title} search`}
          className="shrink-0 p-2 border-2 border-gray-300 hover:border-black transition-colors"
        >
          <X className="w-4 h-4" aria-hidden />
        </button>
      </div>

      <p className="font-mono font-bold text-sm mt-4" aria-live="polite">
        {loading > 0
          ? 'Checking for new jobs...'
          : fresh.length > 0
            ? `${fresh.length} new since ${since}`
            : `Nothing new since ${since}`}
      </p>
      {fresh.length > 0 && (
        <ul className="space-y-2 mt-3">
          {fresh.slice(0, 3).map((job) => (
            <JobRow key={job.id} job={job} now={now} isNew />
          ))}
        </ul>
      )}
      <Link href={`${PATH}?${past.query}`} className={`inline-block mt-4 ${SECONDARY}`}>
        {loading > 0 ? 'OPEN' : `SEE ALL ${plural(open.length, 'JOB', 'JOBS')}`}
      </Link>
    </li>
  );
}

/** Shown before a search: what is new in earlier searches, and quick ways to start one. */
export function StartView({ search, onSearch }: { search: JobSearch; onSearch: (search: JobSearch) => void }) {
  const posthog = usePostHog();
  const memory = useMemory();
  const [now] = useState(() => Date.now());
  const searches = memory.searches.slice(0, SHOWN_SEARCHES);

  return (
    <>
      {searches.length > 0 && (
        <section className="mb-12" aria-labelledby="welcome-back">
          <h1 id="welcome-back" className="text-2xl font-bold font-mono mb-4">
            Welcome back
          </h1>
          <ul className="space-y-4">
            {searches.map((past) => (
              <PastSearchCard key={past.key} past={past} now={now} />
            ))}
          </ul>
        </section>
      )}

      <section className="mb-12" aria-labelledby="popular">
        <h2 id="popular" className="text-sm font-mono font-bold mb-3">
          {searches.length > 0 ? 'START A NEW SEARCH' : 'OR START WITH A POPULAR ROLE'}
        </h2>
        <div className="flex flex-wrap gap-2">
          {POPULAR_ROLES.map(({ title, aliases }) => (
            <button
              key={title}
              onClick={() => {
                posthog?.capture('popular_search_selected', { title, aliases });
                onSearch({ ...search, title, aliases });
              }}
              className={SMALL}
            >
              {title}
            </button>
          ))}
        </div>
        <p className="text-xs text-gray-600 mt-3">Popular roles also search the other names companies use for the same job.</p>
      </section>

      <section aria-label="Your jobs">
        <JobList now={now} />
      </section>
    </>
  );
}
