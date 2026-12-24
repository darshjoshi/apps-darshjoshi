'use client';

import { Suspense, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { usePostHog } from 'posthog-js/react';
import { AppLayout } from '@/components/layouts/AppLayout';
import { SearchForm } from '@/components/job-finder/SearchForm';
import { SearchResults } from '@/components/job-finder/SearchResults';
import { WelcomePopup } from '@/components/job-finder/WelcomePopup';
import { JobSearch, parseSearch, serializeSearch } from '@/lib/job-finder/queries';

const PATH = '/job-finder/try';

/**
 * The URL decides what is on screen, so links, reload and the Back button all work:
 * a title shows the results, and a title plus `edit` shows the filled-in form.
 */
function JobFinderTryContent() {
  const router = useRouter();
  const params = useSearchParams();
  const posthog = usePostHog();
  const search = useMemo(() => parseSearch(params), [params]);
  const showResults = search.title !== '' && !params.has('edit');
  // Someone opening a shared link came for the results, not the intro.
  const [offerWelcome] = useState(!showResults);

  const handleSubmit = (next: JobSearch) => {
    const query = serializeSearch(next);
    // Keep the filled-in form in history, so Back returns to it.
    window.history.replaceState(null, '', `${PATH}?${query}&edit=1`);
    router.push(`${PATH}?${query}`);
  };

  const handleEdit = () => {
    posthog?.capture('search_edited');
    router.push(`${PATH}?${serializeSearch(search)}&edit=1`);
  };

  const handleReset = () => {
    posthog?.capture('search_reset');
    router.push(PATH);
  };

  return (
    <>
      {showResults ? (
        <SearchResults key={params.toString()} search={search} onEdit={handleEdit} onReset={handleReset} />
      ) : (
        <SearchForm initial={search} onSubmit={handleSubmit} />
      )}
      {offerWelcome && <WelcomePopup />}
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
