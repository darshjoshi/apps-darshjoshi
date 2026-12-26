'use client';

import { ReactNode, useState } from 'react';
import { usePostHog } from 'posthog-js/react';
import { LiveJob } from '@/lib/job-finder/liveJobs';
import { JobStatus, setJobStatus } from '@/lib/job-finder/memory';
import { updateMemory, useMemory } from '@/lib/job-finder/useMemory';
import { JobRow, SourceCredit } from './JobRow';
import { SECONDARY, SMALL, choice, dayLabel } from './ui';

type Tab = 'review' | JobStatus;

const TABS: { id: Tab; label: string }[] = [
  { id: 'review', label: 'To review' },
  { id: 'saved', label: 'Saved' },
  { id: 'applied', label: 'Applied' },
  { id: 'hidden', label: 'Hidden' },
];

/** What you can do with a job, depending on the tab it is in. */
const ACTIONS: Record<Tab, { label: string; status: JobStatus | null }[]> = {
  review: [
    { label: 'Save', status: 'saved' },
    { label: 'I applied', status: 'applied' },
    { label: 'Hide', status: 'hidden' },
  ],
  saved: [
    { label: 'I applied', status: 'applied' },
    { label: 'Move back', status: null },
  ],
  applied: [{ label: 'Move back', status: null }],
  hidden: [{ label: 'Move back', status: null }],
};

const PAGE_SIZE = 20;

interface JobListProps {
  now: number;
  /** Jobs from the current search that have not been sorted yet. Leave out where there is no search. */
  review?: {
    jobs: LiveJob[];
    /** How many there are before the company filter. */
    total: number;
    isNew: (job: LiveJob) => boolean;
    /** Shown above the jobs, such as the company filter. */
    top?: ReactNode;
    /** Shown when there are no jobs. */
    empty: ReactNode;
  };
}

/** One list of jobs, with tabs for the ones you saved, applied to or hid. */
export function JobList({ now, review }: JobListProps) {
  const posthog = usePostHog();
  const memory = useMemory();
  const [chosen, setChosen] = useState<Tab>('review');
  const [limit, setLimit] = useState(PAGE_SIZE);

  const tracked = Object.values(memory.jobs).sort((a, b) => b.at - a.at);
  const kept = (status: Tab) => tracked.filter((t) => t.status === status).map((t) => t.job);
  const tabs = TABS.filter((t) => review || t.id !== 'review').map((t) => ({
    ...t,
    count: t.id === 'review' ? review!.total : kept(t.id).length,
  }));
  if (!review && tracked.length === 0) return null;

  // Without a search there is nothing to review, so open the first tab that has jobs.
  const tab = review || chosen !== 'review' ? chosen : (tabs.find((t) => t.count > 0)?.id ?? 'saved');
  const jobs = tab === 'review' ? review!.jobs : kept(tab);

  const setStatus = (job: LiveJob, status: JobStatus | null) => {
    updateMemory((m) => setJobStatus(m, job, status, Date.now()));
    posthog?.capture('job_status_set', { status: status ?? 'cleared' });
  };

  return (
    <div>
      <div className="flex flex-wrap gap-2 mb-4">
        {tabs.map((t) => (
          <button
            key={t.id}
            aria-pressed={tab === t.id}
            onClick={() => {
              setChosen(t.id);
              setLimit(PAGE_SIZE);
            }}
            className={`px-3 py-2 text-xs ${choice(tab === t.id)}`}
          >
            {t.label} {t.count}
          </button>
        ))}
      </div>

      {tab === 'review' && review!.top}

      {jobs.length > 0 ? (
        <ul className="space-y-2">
          {jobs.slice(0, limit).map((job) => (
            <JobRow
              key={job.id}
              job={job}
              now={now}
              isNew={tab === 'review' && review!.isNew(job)}
              note={
                job.source && memory.jobs[job.id]
                  ? `Kept since ${dayLabel(memory.jobs[job.id].at, now)}. Open it to check that the job is still there.`
                  : undefined
              }
              onOpen={() => posthog?.capture('live_job_opened', { provider: job.id.split('-')[0], tab })}
            >
              {ACTIONS[tab].map((action) => (
                <button key={action.label} onClick={() => setStatus(job, action.status)} className={SMALL}>
                  {action.label}
                </button>
              ))}
            </JobRow>
          ))}
        </ul>
      ) : tab === 'review' ? (
        review!.empty
      ) : (
        <p className="text-sm text-gray-700 border-2 border-gray-300 bg-white p-4">Nothing here yet.</p>
      )}

      {jobs.length > limit && (
        <button onClick={() => setLimit(limit + PAGE_SIZE)} className={`mt-3 ${SECONDARY}`}>
          SHOW MORE ({jobs.length - limit} LEFT)
        </button>
      )}
      <SourceCredit jobs={jobs} />
      <p className="text-xs text-gray-600 mt-3">
        Saved, applied and hidden jobs are kept in this browser. No account needed.
      </p>
    </div>
  );
}
