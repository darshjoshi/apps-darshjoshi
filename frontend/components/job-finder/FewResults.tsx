'use client';

import { ExternalLink } from 'lucide-react';
import { usePostHog } from 'posthog-js/react';
import { JobSearch, buildLargeEmployerQuery } from '@/lib/job-finder/queries';
import { PRIMARY, SECONDARY, plural } from './ui';

interface FewResultsProps {
  search: JobSearch;
  now: number;
  /** Jobs that fit everything except the date. */
  older: number;
  onChange: (changes: Partial<JobSearch>) => void;
}

/** A short list is not the end: large employers through Google, and older jobs that are still open. */
export function FewResults({ search, now, older, onChange }: FewResultsProps) {
  const posthog = usePostHog();
  const query = buildLargeEmployerQuery(search, new Date(now));

  return (
    <div className="border-2 border-black bg-white p-4 sm:p-6 mt-4">
      <h2 className="text-lg font-bold mb-1">Few jobs here? Look at large employers next</h2>
      <p className="text-sm text-gray-700 mb-4">
        Many hospitals, banks, retailers and other large employers hire through Workday, iCIMS or Taleo. We can&apos;t
        list those jobs here, but Google can search them.
      </p>
      <div className="flex flex-col sm:flex-row gap-3">
        <a
          href={query.googleUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => posthog?.capture('query_searched_google', { query_id: 'large-employers' })}
          className={`flex items-center justify-center gap-2 ${PRIMARY}`}
        >
          <ExternalLink className="w-4 h-4 shrink-0" aria-hidden />
          SEARCH LARGE EMPLOYERS
        </a>
        {older > 0 && (
          <button
            onClick={() => {
              posthog?.capture('older_jobs_shown', { count: older });
              onChange({ dateRange: 'none' });
            }}
            className={SECONDARY}
          >
            SHOW {plural(older, 'OLDER JOB', 'OLDER JOBS')} STILL OPEN
          </button>
        )}
      </div>
    </div>
  );
}
