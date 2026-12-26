'use client';

import { ReactNode } from 'react';
import { ExternalLink } from 'lucide-react';
import { LiveJob, companyLabel } from '@/lib/job-finder/liveJobs';
import { dayLabel } from './ui';

interface JobRowProps {
  job: LiveJob;
  now: number;
  isNew?: boolean;
  /** A short remark after the details, such as why it is not in the main list. */
  note?: string;
  onOpen?: () => void;
  /** Buttons shown under the job. */
  children?: ReactNode;
}

/** "careers.walmart.com", so people see that the link goes to the employer. */
function siteOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/** Headcount Labs' terms ask for this wherever its jobs are shown. */
export function SourceCredit({ jobs }: { jobs: LiveJob[] }) {
  if (!jobs.some((j) => j.source === 'headcount')) return null;
  return (
    <p className="text-xs text-gray-600 mt-3">
      Job data:{' '}
      <a href="https://headcountlabs.com" target="_blank" rel="noopener noreferrer" className="underline hover:text-black">
        Headcount Labs
      </a>
      , ODbL 1.0. Listings from other employers are checked about once a day, so a few may have closed.
    </p>
  );
}

export function JobRow({ job, now, isNew = false, note, onOpen, children }: JobRowProps) {
  const places = job.locations.slice(0, 2).join(' / ') || 'No location given';
  const more = job.locations.length > 2 ? ` +${job.locations.length - 2} more` : '';
  const details = [
    companyLabel(job.company),
    places + more,
    // A place that already says "Remote" does not need it twice.
    job.workplace && !places.toLowerCase().includes(job.workplace.toLowerCase()) ? job.workplace : '',
    job.postedAt === null ? 'No date given' : dayLabel(job.postedAt, now),
    job.firstSeenAt ? `listed since ${dayLabel(job.firstSeenAt, now)} or earlier` : '',
    job.source ? siteOf(job.url) : '',
  ].filter(Boolean);

  return (
    <li className="border-2 border-gray-300 bg-white hover:border-black transition-colors p-4">
      <a href={job.url} target="_blank" rel="noopener noreferrer" onClick={onOpen} className="group flex items-start gap-3">
        <span className="min-w-0 flex-1">
          <span className="block font-bold break-words group-hover:underline">
            {isNew && (
              <span className="inline-block align-middle mr-2 px-2 py-0.5 bg-black text-white text-xs font-mono font-bold">
                NEW
              </span>
            )}
            {job.title}
          </span>
          <span className="block text-xs text-gray-600 mt-1 break-words">{details.join(' · ')}</span>
          {job.salary && <span className="block text-xs font-mono font-bold mt-1 break-words">{job.salary}</span>}
          {note && <span className="block text-xs text-gray-600 mt-1">{note}</span>}
        </span>
        <ExternalLink className="w-4 h-4 shrink-0 mt-1" aria-hidden />
        <span className="sr-only">(opens in a new tab)</span>
      </a>
      {(children || job.credit) && (
        <div className="flex flex-wrap items-center gap-2 mt-3">
          {children}
          {job.credit && (
            <span className="ml-auto text-xs text-gray-600">
              {job.credit.url ? (
                <a href={job.credit.url} target="_blank" rel="noopener noreferrer" className="underline hover:text-black">
                  {job.credit.text}
                </a>
              ) : (
                job.credit.text
              )}
            </span>
          )}
        </div>
      )}
    </li>
  );
}
