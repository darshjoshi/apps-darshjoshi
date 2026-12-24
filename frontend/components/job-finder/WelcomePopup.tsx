'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { usePostHog } from 'posthog-js/react';

const STORAGE_KEY = 'job-finder-welcome-count';
const MAX_VIEWS = 3;

const readViews = () => {
  try {
    return parseInt(localStorage.getItem(STORAGE_KEY) || '0', 10) || 0;
  } catch {
    return MAX_VIEWS;
  }
};

// Read once per page load, so counting this view does not hide the popup mid-read.
let viewsAtLoad: number | null = null;
const getViews = () => (viewsAtLoad ??= readViews());
const noSubscription = () => () => {};

const STEPS = [
  {
    title: 'Pick your role.',
    body: 'Popular searches also cover other names for the same job, like "SWE" for Software Engineer.',
  },
  {
    title: 'Start simple.',
    body: 'A job title is enough. Add skills or a location only when you get too many results.',
  },
  {
    title: 'Add target companies.',
    body: 'If they hire through Greenhouse, Lever or Ashby, you see their open roles right here.',
  },
];

export function WelcomePopup() {
  const posthog = usePostHog();
  const views = useSyncExternalStore(noSubscription, getViews, () => MAX_VIEWS);
  const [dismissed, setDismissed] = useState(false);
  const visible = views < MAX_VIEWS && !dismissed;

  useEffect(() => {
    if (!visible) return;
    try {
      localStorage.setItem(STORAGE_KEY, String(getViews() + 1));
    } catch {
      // Storage can be blocked. The popup still works.
    }
    posthog?.capture('welcome_popup_shown', { show_count: getViews() + 1 });
  }, [visible, posthog]);

  if (!visible) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="welcome-title"
        className="border-2 border-black bg-white p-6 max-w-lg max-h-full overflow-y-auto"
      >
        <h2 id="welcome-title" className="text-xl font-bold mb-4">
          Get the most out of X-Ray Search
        </h2>
        <ol className="space-y-4 text-sm text-gray-700 mb-6">
          {STEPS.map((step, i) => (
            <li key={step.title} className="flex items-start gap-3">
              <span className="shrink-0 w-6 h-6 flex items-center justify-center bg-black text-white text-xs font-mono font-bold">
                {i + 1}
              </span>
              <p>
                <strong>{step.title}</strong> {step.body}
              </p>
            </li>
          ))}
        </ol>
        <p className="text-sm text-gray-700 mb-6">
          Found a job with this, or found a bug? Tell me on{' '}
          <a
            href="https://www.linkedin.com/in/darshjoshi"
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => posthog?.capture('welcome_linkedin_clicked')}
            className="underline font-bold hover:text-gray-500 transition-colors"
          >
            LinkedIn
          </a>
          .
        </p>
        <button
          autoFocus
          onClick={() => {
            setDismissed(true);
            posthog?.capture('welcome_popup_dismissed');
          }}
          className="w-full px-4 py-3 border-2 border-black bg-black text-white font-mono font-bold text-sm hover:bg-white hover:text-black transition-colors"
        >
          GOT IT, LET&apos;S GO
        </button>
      </div>
    </div>
  );
}
