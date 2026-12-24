'use client';

import { FormEvent, useState } from 'react';
import { Search } from 'lucide-react';
import { JobSearch, aliasesFor, tidyTitle } from '@/lib/job-finder/queries';
import { HELP, INPUT, LABEL, PRIMARY } from './ui';

interface SearchBarProps {
  search: JobSearch;
  onSearch: (search: JobSearch) => void;
}

/** The two things everyone knows: what job, and where. Everything else is a filter below. */
export function SearchBar({ search, onSearch }: SearchBarProps) {
  const [title, setTitle] = useState(search.title);
  const [location, setLocation] = useState(search.location);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const wanted = tidyTitle(title);
    if (!wanted) return;
    const sameTitle = wanted.toLowerCase() === search.title.toLowerCase();
    const known = aliasesFor(wanted);
    onSearch({
      ...search,
      title: wanted,
      aliases: known.length > 0 ? known : sameTitle ? search.aliases : [],
      location: location.trim(),
    });
  };

  return (
    <form onSubmit={handleSubmit} className="border-2 border-black p-4 sm:p-6 bg-white mb-6">
      <div className="grid grid-cols-1 md:grid-cols-[1fr_1fr_auto] gap-4 md:items-end">
        <div>
          <label htmlFor="job-title" className={LABEL}>
            JOB TITLE <span className="text-red-600">*</span>
          </label>
          <input
            id="job-title"
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g., Product Manager"
            className={INPUT}
          />
        </div>
        <div>
          <label htmlFor="location" className={LABEL}>
            LOCATION
          </label>
          <input
            id="location"
            type="text"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder="e.g., New York, London"
            className={INPUT}
          />
        </div>
        <button type="submit" disabled={!title.trim()} className={`flex items-center justify-center gap-2 ${PRIMARY}`}>
          <Search className="w-4 h-4" aria-hidden />
          SEARCH
        </button>
      </div>
      <p className={HELP}>
        {search.title && search.aliases.length > 0
          ? `Also searching: ${search.aliases.join(', ')}`
          : 'Leave the location empty to search everywhere. Separate several places with commas.'}
      </p>
    </form>
  );
}
