'use client';

import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Check, Copy, ExternalLink } from 'lucide-react';
import { usePostHog } from 'posthog-js/react';
import { LiveJobs } from '@/components/job-finder/LiveJobs';
import { GOOGLE_WORD_LIMIT, JobSearch, SearchQuery, buildQueryPlan, getDateRange, splitList } from '@/lib/job-finder/queries';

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
    <div className="flex flex-col border-2 border-black p-6 bg-white min-w-0">
      {primary && (
        <div className="self-start px-2 py-0.5 bg-black text-white text-xs font-mono font-bold mb-2">BEST FIRST SEARCH</div>
      )}
      <h3 className="text-lg font-bold mb-1">{query.title}</h3>
      <p className="text-sm text-gray-600 mb-3 break-words">{query.description}</p>
      <code className="block bg-gray-50 border-2 border-gray-300 p-3 text-xs text-gray-800 break-words mb-3">
        {query.query}
      </code>
      {query.dropped.length > 0 && (
        <p className="text-xs text-gray-700 mb-3">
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
          className="flex-1 flex items-center justify-center gap-2 px-4 py-3 border-2 border-black bg-black text-white font-mono font-bold text-sm hover:bg-white hover:text-black transition-colors"
        >
          <ExternalLink className="w-4 h-4" aria-hidden />
          SEARCH GOOGLE
        </a>
        <button
          onClick={handleCopy}
          className="flex items-center justify-center gap-2 px-4 py-3 border-2 border-black bg-white text-black font-mono font-bold text-sm hover:bg-black hover:text-white transition-colors"
        >
          {copied ? <Check className="w-4 h-4" aria-hidden /> : <Copy className="w-4 h-4" aria-hidden />}
          {copied ? 'COPIED!' : 'COPY'}
        </button>
      </div>
    </div>
  );
}

interface SearchResultsProps {
  search: JobSearch;
  onEdit: () => void;
  onReset: () => void;
}

export function SearchResults({ search, onEdit, onReset }: SearchResultsProps) {
  const posthog = usePostHog();
  const [now] = useState(() => new Date());
  const plan = useMemo(() => buildQueryPlan(search, now), [search, now]);
  const hasCompanies = splitList(search.companies).length > 0;

  useEffect(() => {
    posthog?.capture('queries_generated', {
      job_title: search.title,
      has_aliases: search.aliases.length > 0,
      platforms: search.platforms,
      date_range: search.dateRange,
      has_skills: search.skills.trim().length > 0,
      has_location: search.location.trim().length > 0,
      remote_only: search.remoteOnly,
      include_linkedin: search.includeLinkedIn,
      has_companies: hasCompanies,
      query_count: 1 + plan.alternatives.length,
    });
  }, [posthog, search, plan, hasCompanies]);

  const place = search.remoteOnly ? 'Remote only' : search.location.trim() || 'Any location';

  return (
    <div className="mb-12">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-2 border-black p-6 bg-white mb-6">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold font-mono break-words">{search.title}</h1>
          <p className="text-sm text-gray-600 mt-1 break-words">
            {place}, {getDateRange(search.dateRange).phrase}
          </p>
        </div>
        <div className="flex gap-2 shrink-0">
          <button
            onClick={onEdit}
            className="flex items-center gap-2 px-4 py-2 border-2 border-black bg-white text-black font-mono font-bold text-sm hover:bg-black hover:text-white transition-colors"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden />
            EDIT
          </button>
          <button
            onClick={onReset}
            className="px-4 py-2 border-2 border-gray-300 bg-white text-gray-600 font-mono font-bold text-sm hover:border-black hover:text-black transition-colors"
          >
            NEW SEARCH
          </button>
        </div>
      </div>

      {hasCompanies ? (
        <LiveJobs search={search} now={now.getTime()} />
      ) : (
        <p className="border-2 border-gray-300 px-6 py-4 bg-white text-sm mb-6">
          Have companies in mind?{' '}
          <button onClick={onEdit} className="underline font-bold hover:text-gray-500">
            Add them
          </button>{' '}
          to see their live openings here.
        </p>
      )}

      <h2 className="text-2xl font-bold font-mono mb-4">Google Searches</h2>
      <QueryCard query={plan.best} primary />

      <h3 className="text-sm font-mono font-bold mt-8 mb-3">IF YOU WANT MORE</h3>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {plan.alternatives.map((q) => (
          <QueryCard key={q.id} query={q} />
        ))}
      </div>

      <h3 className="text-sm font-mono font-bold mt-8 mb-3">SEARCH ONE PLACE AT A TIME</h3>
      <div className="flex flex-wrap gap-2">
        {plan.single.map((q) => (
          <a
            key={q.id}
            href={q.googleUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => posthog?.capture('query_searched_google', { query_id: q.id })}
            className="flex items-center gap-2 px-4 py-2 border-2 border-gray-300 bg-white font-mono font-bold text-sm hover:border-black transition-colors"
          >
            {q.title}
            <ExternalLink className="w-3 h-3" aria-hidden />
          </a>
        ))}
      </div>

      <div className="border-2 border-black p-6 bg-white mt-8">
        <h3 className="text-lg font-bold mb-3">Tips</h3>
        <ul className="list-disc pl-5 space-y-2 text-sm text-gray-700">
          <li>Too few results? Remove the location or widen the date first.</li>
          <li>Bookmark this page. The dates update each time you open it.</li>
          <li>Google estimates dates, so check the posting itself before you apply.</li>
        </ul>
      </div>
    </div>
  );
}
