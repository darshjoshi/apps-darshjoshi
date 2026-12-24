'use client';

import { FormEvent, useState } from 'react';
import { usePostHog } from 'posthog-js/react';
import { DATE_RANGES, JobSearch, PLATFORMS } from '@/lib/job-finder/queries';

const POPULAR_SEARCHES = [
  { label: 'Software Engineer', title: 'Software Engineer', aliases: ['SWE', 'Software Developer'] },
  { label: 'Data Engineer', title: 'Data Engineer', aliases: ['Data Infrastructure Engineer', 'Analytics Engineer'] },
  { label: 'AI Engineer', title: 'AI Engineer', aliases: ['Artificial Intelligence Engineer', 'ML Engineer', 'Machine Learning Engineer'] },
  { label: 'Data Analyst', title: 'Data Analyst', aliases: ['BI Analyst', 'Business Intelligence Analyst'] },
  { label: 'DevOps', title: 'DevOps Engineer', aliases: ['SRE', 'Site Reliability Engineer', 'Platform Engineer'] },
  { label: 'Data Scientist', title: 'Data Scientist', aliases: ['Applied Scientist', 'Research Scientist'] },
  { label: 'Product Manager', title: 'Product Manager', aliases: ['PM', 'Product Lead', 'Product Owner'] },
  { label: 'Cybersecurity', title: 'Cybersecurity Engineer', aliases: ['Security Engineer', 'InfoSec Engineer', 'Security Analyst'] },
  { label: 'UX Researcher', title: 'UX Researcher', aliases: ['User Researcher', 'Design Researcher'] },
];

const LABEL = 'block text-sm font-mono font-bold mb-2';
const HELP = 'text-xs text-gray-600 mt-1';
const INPUT =
  'w-full px-4 py-3 border-2 border-black font-mono text-sm focus:outline-none focus:ring-2 focus:ring-black disabled:bg-gray-100 disabled:text-gray-400';
const choice = (active: boolean) =>
  `border-2 font-mono font-bold transition-colors ${
    active ? 'border-black bg-black text-white' : 'border-gray-300 bg-white text-black hover:border-black'
  }`;

interface SearchFormProps {
  initial: JobSearch;
  onSubmit: (search: JobSearch) => void;
}

export function SearchForm({ initial, onSubmit }: SearchFormProps) {
  const posthog = usePostHog();
  const [search, setSearch] = useState(initial);
  const update = (changes: Partial<JobSearch>) => setSearch((prev) => ({ ...prev, ...changes }));

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (search.title.trim()) onSubmit({ ...search, title: search.title.trim() });
  };

  const togglePlatform = (platform: string) =>
    update({
      platforms: search.platforms.includes(platform)
        ? search.platforms.filter((p) => p !== platform)
        : [...search.platforms, platform],
    });

  return (
    <form onSubmit={handleSubmit} className="border-2 border-black p-6 bg-white mb-12">
      <h1 className="text-2xl font-bold font-mono mb-6">Build Your Job Search</h1>

      <div className="space-y-6">
        <fieldset>
          <legend className={LABEL}>POPULAR SEARCHES</legend>
          <div className="flex flex-wrap gap-2">
            {POPULAR_SEARCHES.map(({ label, title, aliases }) => {
              const active = search.title === title && search.aliases.length > 0;
              return (
                <button
                  key={label}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    update({ title, aliases });
                    posthog?.capture('popular_search_selected', { title, aliases });
                  }}
                  className={`px-3 py-2 text-xs ${choice(active)}`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </fieldset>

        <div>
          <label htmlFor="job-title" className={LABEL}>
            JOB TITLE / ROLE <span className="text-red-600">*</span>
          </label>
          <input
            id="job-title"
            type="text"
            required
            value={search.title}
            onChange={(e) => update({ title: e.target.value, aliases: [] })}
            placeholder="e.g., Product Manager"
            className={INPUT}
          />
          <p className={HELP}>
            {search.aliases.length > 0
              ? `Also searching: ${search.aliases.join(', ')}`
              : 'One title works best. Popular searches add other names for the same role.'}
          </p>
        </div>

        <div>
          <label htmlFor="companies" className={LABEL}>
            TARGET COMPANIES (comma-separated)
          </label>
          <input
            id="companies"
            type="text"
            value={search.companies}
            onChange={(e) => update({ companies: e.target.value })}
            placeholder="e.g., Stripe, OpenAI, Palantir"
            className={INPUT}
          />
          <p className={HELP}>
            Shows live openings from companies that hire through Greenhouse, Lever or Ashby. You can also paste a link to
            their job board.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="location" className={LABEL}>
              LOCATION (comma-separated)
            </label>
            <input
              id="location"
              type="text"
              value={search.location}
              onChange={(e) => update({ location: e.target.value })}
              placeholder="e.g., San Francisco, New York"
              disabled={search.remoteOnly}
              className={INPUT}
            />
            <p className={HELP}>Leave blank to search everywhere</p>
          </div>
          <div className="md:pt-7">
            <label className="flex items-center gap-3 px-4 py-3 border-2 border-black bg-white hover:bg-gray-50 cursor-pointer">
              <input
                type="checkbox"
                checked={search.remoteOnly}
                onChange={(e) => update(e.target.checked ? { remoteOnly: true, location: '' } : { remoteOnly: false })}
                className="w-5 h-5"
              />
              <span className="text-sm font-mono font-bold">REMOTE ONLY</span>
            </label>
          </div>
        </div>

        <fieldset>
          <legend className={LABEL}>POSTED WITHIN</legend>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
            {DATE_RANGES.map((range) => (
              <button
                key={range.value}
                type="button"
                aria-pressed={search.dateRange === range.value}
                onClick={() => update({ dateRange: range.value })}
                className={`px-4 py-3 text-sm ${choice(search.dateRange === range.value)}`}
              >
                {range.label}
              </button>
            ))}
          </div>
        </fieldset>

        <div>
          <label htmlFor="skills" className={LABEL}>
            SKILLS (comma-separated)
          </label>
          <input
            id="skills"
            type="text"
            value={search.skills}
            onChange={(e) => update({ skills: e.target.value })}
            placeholder="e.g., Python, SQL"
            className={INPUT}
          />
          <p className={HELP}>Adds a Google search for roles that mention at least one of these</p>
        </div>

        <fieldset>
          <legend className={LABEL}>HIRING PLATFORMS FOR GOOGLE SEARCHES</legend>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            {Object.entries(PLATFORMS).map(([id, { label }]) => {
              const active = search.platforms.includes(id);
              return (
                <label key={id} className={`flex items-center gap-2 px-3 py-3 cursor-pointer min-w-0 ${choice(active)}`}>
                  <input
                    type="checkbox"
                    checked={active}
                    onChange={() => togglePlatform(id)}
                    className="w-4 h-4 shrink-0"
                  />
                  <span className="text-xs break-words min-w-0">{label}</span>
                </label>
              );
            })}
          </div>
          <p className={HELP}>
            {search.platforms.length === 0
              ? `None selected, so all ${Object.keys(PLATFORMS).length} will be searched.`
              : 'These are the sites where companies post their jobs first-hand.'}
          </p>
        </fieldset>

        <label className="flex items-start gap-3 px-4 py-3 border-2 border-black bg-white hover:bg-gray-50 cursor-pointer">
          <input
            type="checkbox"
            checked={search.includeLinkedIn}
            onChange={(e) => {
              update({ includeLinkedIn: e.target.checked });
              posthog?.capture('linkedin_toggled', { enabled: e.target.checked });
            }}
            className="w-5 h-5 shrink-0"
          />
          <span>
            <span className="block text-sm font-mono font-bold">ADD LINKEDIN SEARCHES (EXPERIMENTAL)</span>
            <span className="block text-xs text-gray-600 mt-1">
              Google covers only part of LinkedIn, and some pages may ask you to log in.
            </span>
          </span>
        </label>

        <button
          type="submit"
          disabled={!search.title.trim()}
          className="w-full px-6 py-4 border-2 border-black bg-black text-white font-mono font-bold text-lg
                   hover:bg-white hover:text-black transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          FIND JOBS →
        </button>
      </div>
    </form>
  );
}
