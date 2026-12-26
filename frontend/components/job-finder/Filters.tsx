'use client';

import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { usePostHog } from 'posthog-js/react';
import { CompanyResult } from '@/lib/job-finder/liveJobs';
import { DATE_RANGES, JobSearch, LEVELS, companyList, getDateRange } from '@/lib/job-finder/queries';
import { CompanyPicker } from './CompanyPicker';
import { HELP, choice, plural } from './ui';

type Panel = 'date' | 'companies' | 'level';

interface FiltersProps {
  search: JobSearch;
  result: (company: string) => CompanyResult | undefined;
  onChange: (changes: Partial<JobSearch>) => void;
}

/** Filters as a row of buttons. Each opens a small panel, so the jobs stay on screen. */
export function Filters({ search, result, onChange }: FiltersProps) {
  const posthog = usePostHog();
  const [open, setOpen] = useState<Panel | null>(null);
  const companies = companyList(search.companies);

  const change = (filter: string, changes: Partial<JobSearch>) => {
    posthog?.capture('filter_changed', { filter });
    onChange(changes);
  };

  const chips: { id: Panel; label: string; active: boolean }[] = [
    { id: 'date', label: getDateRange(search.dateRange).label, active: search.dateRange !== 'none' },
    { id: 'companies', label: plural(companies.length, 'company', 'companies'), active: companies.length > 0 },
    { id: 'level', label: LEVELS.find((l) => l.value === search.level)!.label, active: search.level !== 'any' },
  ];

  return (
    <div className="mb-6">
      <div className="flex flex-wrap gap-2">
        {chips.map((chip) => (
          <button
            key={chip.id}
            aria-expanded={open === chip.id}
            aria-controls="filter-panel"
            onClick={() => setOpen(open === chip.id ? null : chip.id)}
            className={`flex items-center gap-1 px-3 py-2 text-xs ${choice(chip.active)} ${
              open === chip.id ? 'ring-2 ring-black ring-offset-2' : ''
            }`}
          >
            {chip.label}
            <ChevronDown className={`w-3 h-3 transition-transform ${open === chip.id ? 'rotate-180' : ''}`} aria-hidden />
          </button>
        ))}
        <button
          aria-pressed={search.remoteOnly}
          onClick={() => change('remote', { remoteOnly: !search.remoteOnly })}
          className={`px-3 py-2 text-xs ${choice(search.remoteOnly)}`}
        >
          Remote only
        </button>
      </div>

      {open && (
        <div id="filter-panel" className="border-2 border-black bg-white p-4 mt-3">
          {open === 'date' && (
            <fieldset>
              <legend className="text-sm font-mono font-bold mb-2">POSTED WITHIN</legend>
              <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
                {DATE_RANGES.map((range) => (
                  <button
                    key={range.value}
                    aria-pressed={search.dateRange === range.value}
                    onClick={() => change('date', { dateRange: range.value })}
                    className={`px-3 py-3 text-sm ${choice(search.dateRange === range.value)}`}
                  >
                    {range.label}
                  </button>
                ))}
              </div>
            </fieldset>
          )}
          {open === 'level' && (
            <fieldset>
              <legend className="text-sm font-mono font-bold mb-2">LEVEL</legend>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2">
                {LEVELS.map((level) => (
                  <button
                    key={level.value}
                    aria-pressed={search.level === level.value}
                    onClick={() => change('level', { level: level.value })}
                    className={`px-3 py-3 text-left ${choice(search.level === level.value)}`}
                  >
                    <span className="block text-sm">{level.label}</span>
                    <span className="block text-xs font-normal mt-1">{level.hint}</span>
                  </button>
                ))}
              </div>
              <p className={HELP}>
                Read from the words in each job title. It filters the live jobs, not the Google searches.
              </p>
            </fieldset>
          )}
          {open === 'companies' && (
            <CompanyPicker
              title={search.title}
              companies={companies}
              result={result}
              onChange={(next) => change('companies', { companies: next.join(', ') })}
            />
          )}
        </div>
      )}
    </div>
  );
}
