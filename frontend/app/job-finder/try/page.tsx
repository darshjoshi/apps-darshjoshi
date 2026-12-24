'use client';

import { Suspense, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { usePostHog } from 'posthog-js/react';
import { AppLayout } from '@/components/layouts/AppLayout';
import { Results } from '@/components/job-finder/Results';
import { SearchBar } from '@/components/job-finder/SearchBar';
import { StartView } from '@/components/job-finder/StartView';
import { WelcomePopup } from '@/components/job-finder/WelcomePopup';
import { JobSearch, parseSearch, serializeSearch } from '@/lib/job-finder/queries';
import { useMemory } from '@/lib/job-finder/useMemory';

const PATH = '/job-finder/try';

/**
 * The URL decides what is on screen, so links, reload and the Back button all work:
 * a title shows the jobs, and no title shows the start view.
 */
function JobFinderTryContent() {
  const router = useRouter();
  const params = useSearchParams();
  const posthog = usePostHog();
  const memory = useMemory();
  const fromUrl = useMemo(() => parseSearch(params), [params]);
  // Someone opening a shared link came for the jobs, not the intro.
  const [offerWelcome] = useState(fromUrl.title === '');

  // A new search starts with the companies of the last one.
  const lastQuery = memory.searches[0]?.query;
  const search = useMemo(
    () =>
      fromUrl.title || params.has('companies') || !lastQuery
        ? fromUrl
        : { ...fromUrl, companies: parseSearch(new URLSearchParams(lastQuery)).companies },
    [fromUrl, params, lastQuery]
  );

  const handleSearch = (next: JobSearch) => {
    posthog?.capture('queries_generated', {
      job_title: next.title,
      has_aliases: next.aliases.length > 0,
      has_location: next.location.trim().length > 0,
    });
    router.push(`${PATH}?${serializeSearch(next)}`);
  };

  // Filters replace the address, so Back leaves the search in one step.
  const handleChange = (changes: Partial<JobSearch>) =>
    router.replace(`${PATH}?${serializeSearch({ ...search, ...changes })}`, { scroll: false });

  return (
    <>
      <SearchBar key={`${search.title}|${search.location}`} search={search} onSearch={handleSearch} />
      {search.title ? (
        <Results key={search.title} search={search} onChange={handleChange} />
      ) : (
        <StartView search={search} onSearch={handleSearch} />
      )}
      {/* Someone with a remembered search has seen the intro. */}
      {offerWelcome && memory.searches.length === 0 && <WelcomePopup />}
    </>
  );
}

export default function JobFinderTry() {
  return (
    <AppLayout appName="JOB SEARCH X-RAY" backUrl="/job-finder">
      <Suspense fallback={<p className="text-center text-gray-600 font-mono text-sm py-40">Loading search tool...</p>}>
        <JobFinderTryContent />
      </Suspense>
    </AppLayout>
  );
}
