'use client';

import { FormEvent, useMemo, useState } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { usePostHog } from 'posthog-js/react';
import { companyLabel } from '@/lib/job-finder/liveJobs';
import { GOOGLE_WORD_LIMIT, JobSearch, PLATFORMS, SearchQuery, buildCompanyQuery, buildQueryPlan } from '@/lib/job-finder/queries';
import { HELP, INPUT, LABEL, PRIMARY, SECONDARY, SMALL, choice } from './ui';

function QueryCard({ query, primary = false }: { query: SearchQuery; primary?: boolean }) {
  const posthog = usePostHog();
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(query.query);
      setCopied(true);
      posthog?.capture('query_copied', { query_id: query.id });
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy:', err);
    }
  };

  return (
    <div className={`flex flex-col border-2 p-4 sm:p-6 bg-white min-w-0 ${primary ? 'border-black' : 'border-gray-300'}`}>
      {primary && (
        <div className="self-start px-2 py-0.5 bg-black text-white text-xs font-mono font-bold mb-2">BEST FIRST SEARCH</div>
      )}
      <h3 className="text-lg font-bold mb-1">{query.title}</h3>
      <p className="text-sm text-gray-600 mb-3 break-words">{query.description}</p>
      <code className="block bg-gray-50 border-2 border-gray-300 p-3 text-xs text-gray-800 break-words mb-3">
        {query.query}
      </code>
      {query.dropped.length > 0 && (
        <p className="text-xs text-gray-700 mb-3 break-words">
          Left out to fit Google&apos;s {GOOGLE_WORD_LIMIT}-word limit: {query.dropped.join(', ')}
        </p>
      )}
      {query.overLimit && (
        <p className="text-xs text-red-600 mb-3">
          This is over Google&apos;s {GOOGLE_WORD_LIMIT}-word limit, so the end will be ignored. Try a shorter title.
        </p>
      )}
      <div className="flex flex-col sm:flex-row gap-3 mt-auto">
        <a
          href={query.googleUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => posthog?.capture('query_searched_google', { query_id: query.id })}
          className={`flex-1 flex items-center justify-center gap-2 ${PRIMARY}`}
        >
          <ExternalLink className="w-4 h-4" aria-hidden />
          SEARCH GOOGLE
        </a>
        <button onClick={handleCopy} className={`flex items-center justify-center gap-2 ${SECONDARY}`}>
          {copied ? <Check className="w-4 h-4" aria-hidden /> : <Copy className="w-4 h-4" aria-hidden />}
          {copied ? 'COPIED!' : 'COPY'}
        </button>
      </div>
    </div>
  );
}

function Options({ search, onChange }: { search: JobSearch; onChange: (changes: Partial<JobSearch>) => void }) {
  const [skills, setSkills] = useState(search.skills);
  const handleSkills = (e: FormEvent) => {
    e.preventDefault();
    onChange({ skills: skills.trim() });
  };
  const togglePlatform = (platform: string) =>
    onChange({
      platforms: search.platforms.includes(platform)
        ? search.platforms.filter((p) => p !== platform)
        : [...search.platforms, platform],
    });

  return (
    <div className="border-2 border-black bg-white p-4 mt-3 space-y-6">
      <form onSubmit={handleSkills}>
        <label htmlFor="skills" className={LABEL}>
          SKILLS (comma-separated)
        </label>
        <div className="flex gap-2">
          <input
            id="skills"
            type="text"
            value={skills}
            onChange={(e) => setSkills(e.target.value)}
            placeholder="e.g., Python, SQL"
            className={`min-w-0 ${INPUT}`}
          />
          <button type="submit" className={`shrink-0 ${SECONDARY}`}>
            APPLY
          </button>
        </div>
        <p className={HELP}>Adds a Google search for roles that mention at least one of these.</p>
      </form>

      <fieldset>
        <legend className={LABEL}>HIRING PLATFORMS</legend>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
          {Object.entries(PLATFORMS).map(([id, { label }]) => {
            const active = search.platforms.includes(id);
            return (
              <label key={id} className={`flex items-center gap-2 px-3 py-3 cursor-pointer min-w-0 ${choice(active)}`}>
                <input type="checkbox" checked={active} onChange={() => togglePlatform(id)} className="w-4 h-4 shrink-0" />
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
          onChange={(e) => onChange({ includeLinkedIn: e.target.checked })}
          className="w-5 h-5 shrink-0"
        />
        <span>
          <span className="block text-sm font-mono font-bold">ADD LINKEDIN SEARCHES (EXPERIMENTAL)</span>
          <span className="block text-xs text-gray-600 mt-1">
            Google covers only part of LinkedIn, and some pages may ask you to log in.
          </span>
        </span>
      </label>
    </div>
  );
}

interface GoogleSearchesProps {
  search: JobSearch;
  now: number;
  /** Companies with no readable job board. */
  missing: string[];
  onChange: (changes: Partial<JobSearch>) => void;
}

/** Google searches for everything the live list cannot reach. */
export function GoogleSearches({ search, now, missing, onChange }: GoogleSearchesProps) {
  const posthog = usePostHog();
  const [open, setOpen] = useState<'more' | 'options' | null>(null);
  const plan = useMemo(() => buildQueryPlan(search, new Date(now)), [search, now]);
  const missingQuery = useMemo(
    () => (missing.length > 0 ? buildCompanyQuery(search, missing.map(companyLabel), new Date(now)) : null),
    [search, missing, now]
  );
  const toggle = (panel: 'more' | 'options') => setOpen(open === panel ? null : panel);

  return (
    <section className="mt-12" aria-labelledby="google-heading">
      <h2 id="google-heading" className="text-2xl font-bold font-mono mb-2">
        Look beyond these companies
      </h2>
      <p className="text-sm text-gray-700 mb-4">
        The list above covers the companies you picked. These Google searches reach every company that hires through
        the big platforms.
      </p>

      {missingQuery && (
        <p className="border-2 border-gray-300 bg-white px-4 py-3 text-sm mb-4 break-words">
          No live list for {missing.map(companyLabel).join(', ')}.{' '}
          <a
            href={missingQuery.googleUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => posthog?.capture('query_searched_google', { query_id: 'missing-companies' })}
            className="underline font-bold hover:text-gray-500"
          >
            Search Google for their {search.title} jobs
          </a>
          .
        </p>
      )}

      <QueryCard query={plan.best} primary />

      <div className="flex flex-wrap gap-2 mt-4">
        <button aria-expanded={open === 'more'} onClick={() => toggle('more')} className={SMALL}>
          {open === 'more' ? 'Hide' : 'Show'} {plan.alternatives.length} more searches
        </button>
        <button aria-expanded={open === 'options'} onClick={() => toggle('options')} className={SMALL}>
          Skills and platforms
        </button>
      </div>

      {open === 'options' && <Options key={search.skills} search={search} onChange={onChange} />}

      {open === 'more' && (
        <div className="mt-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {plan.alternatives.map((q) => (
              <QueryCard key={q.id} query={q} />
            ))}
          </div>
          <h3 className="text-sm font-mono font-bold mt-6 mb-3">SEARCH ONE PLACE AT A TIME</h3>
          <div className="flex flex-wrap gap-2">
            {plan.single.map((q) => (
              <a
                key={q.id}
                href={q.googleUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => posthog?.capture('query_searched_google', { query_id: q.id })}
                className={`flex items-center gap-2 ${SMALL}`}
              >
                {q.title}
                <ExternalLink className="w-3 h-3" aria-hidden />
              </a>
            ))}
          </div>
        </div>
      )}
      <p className="text-xs text-gray-600 mt-4">
        Google estimates dates, so check the posting itself before you apply. Too few results? Remove the location or
        widen the date first.
      </p>
    </section>
  );
}
