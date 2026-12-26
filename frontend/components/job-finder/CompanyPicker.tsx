'use client';

import { FormEvent, useState } from 'react';
import { X } from 'lucide-react';
import { SUGGESTED_COMPANIES, startersFor } from '@/lib/job-finder/companies';
import { CompanyResult, PROVIDERS, companyLabel } from '@/lib/job-finder/liveJobs';
import { MAX_COMPANIES, companyList } from '@/lib/job-finder/queries';
import { loadCompanies } from '@/lib/job-finder/useCompanies';
import { HELP, INPUT, LABEL, SECONDARY, SMALL, plural } from './ui';

interface CompanyPickerProps {
  title: string;
  companies: string[];
  result: (company: string) => CompanyResult | undefined;
  onChange: (companies: string[]) => void;
}

function Coverage({ company, result }: { company: string; result: CompanyResult | undefined }) {
  if (!result) return <>Checking...</>;
  if (result.status === 'missing') return <>No live list. We will search Google for it.</>;
  if (result.status === 'error') {
    return (
      <>
        Couldn&apos;t check.{' '}
        <button onClick={() => loadCompanies([company])} className="underline font-bold hover:text-black">
          Try again
        </button>
      </>
    );
  }
  const jobs = result.boards.reduce((n, b) => n + b.jobs.length, 0);
  const open = result.boards.reduce((n, b) => n + (b.total ?? b.jobs.length), 0);
  return (
    <>
      {open > jobs ? `Newest ${jobs} of ${open} open jobs` : plural(jobs, 'open job')}, shown live from{' '}
      {result.boards.map((b, i) => (
        <span key={b.url}>
          {i > 0 && ' and '}
          <a href={b.url} target="_blank" rel="noopener noreferrer" className="underline hover:text-black">
            their {PROVIDERS[b.provider].label} board
          </a>
        </span>
      ))}
      {!result.complete && ' (one job board did not answer)'}
    </>
  );
}

/** Pick the companies to watch, and see at once which ones can be shown live. */
export function CompanyPicker({ title, companies, result, onChange }: CompanyPickerProps) {
  const [typed, setTyped] = useState('');
  const full = companies.length >= MAX_COMPANIES;
  const add = (names: string) => onChange(companyList([...companies, names].join(',')));
  const suggestions = [...new Set([...startersFor(title), ...SUGGESTED_COMPANIES])].filter(
    (name) => !companies.some((c) => c.toLowerCase() === name.toLowerCase())
  );

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!typed.trim()) return;
    add(typed);
    setTyped('');
  };

  return (
    <div>
      <form onSubmit={handleSubmit}>
        <label htmlFor="add-company" className={LABEL}>
          ADD A COMPANY
        </label>
        <div className="flex gap-2">
          <input
            id="add-company"
            type="text"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder="e.g., Coinbase"
            disabled={full}
            className={`min-w-0 ${INPUT} disabled:bg-gray-100`}
          />
          <button type="submit" disabled={full || !typed.trim()} className={`shrink-0 disabled:opacity-50 ${SECONDARY}`}>
            ADD
          </button>
        </div>
        <p className={HELP}>
          {full
            ? `That is the most we can check at once (${MAX_COMPANIES}). Remove one to add another.`
            : 'Type a name, or paste a link to their Greenhouse, Lever, Ashby, SmartRecruiters or Workable job board. Boards are matched by name, so check the link is the right company.'}
        </p>
      </form>

      {companies.length > 0 && (
        <ul className="mt-4 space-y-2">
          {companies.map((company) => (
            <li key={company} className="flex items-center gap-3 border-2 border-gray-300 bg-white px-3 py-2">
              <span className="min-w-0 flex-1">
                <span className="block font-bold break-words">{companyLabel(company)}</span>
                <span className="block text-xs text-gray-600">
                  <Coverage company={company} result={result(company)} />
                </span>
              </span>
              <button
                onClick={() => onChange(companies.filter((c) => c !== company))}
                aria-label={`Remove ${companyLabel(company)}`}
                className="shrink-0 p-2 border-2 border-gray-300 hover:border-black transition-colors"
              >
                <X className="w-4 h-4" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}

      {!full && suggestions.length > 0 && (
        <div className="mt-4">
          <p className={LABEL}>MORE COMPANIES WITH LIVE JOBS</p>
          <div className="flex flex-wrap gap-2">
            {suggestions.map((name) => (
              <button key={name} onClick={() => add(name)} className={SMALL}>
                + {name}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
