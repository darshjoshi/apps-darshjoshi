import Link from 'next/link';
import { AppLayout } from '@/components/layouts/AppLayout';
import { PLATFORMS } from '@/lib/job-finder/queries';

const REASONS = [
  {
    title: 'Go to the source',
    body: 'Many listings on big job boards are copies. The page on the hiring platform is the original, and it is usually where you apply anyway.',
  },
  {
    title: 'See only what you asked for',
    body: 'Search operators limit results to real hiring pages, an exact job title, a place and a date. That cuts out a lot of reposts and unrelated articles.',
  },
  {
    title: 'Find companies you had not thought of',
    body: 'One search can turn up any company Google has indexed on a hiring platform, including small ones you have never heard of.',
  },
];

const STEPS = [
  { title: 'Search a job title', body: 'A title is enough. You start with companies that hire for that kind of work, and can pick your own.' },
  { title: 'Go through one list', body: 'Open jobs from all your companies, newest first. Save, mark as applied or hide each one.' },
  { title: 'Come back for what is new', body: 'Your searches are remembered. Next time, new jobs are marked, and Google searches cover the rest.' },
];

const TECHNIQUES = [
  {
    title: 'Hiring sites only',
    body: 'site: limits Google to one website. OR joins several.',
    example: '(site:greenhouse.io OR site:jobs.lever.co) "UX Designer"',
  },
  {
    title: 'Every name for the role',
    body: 'Companies title the same job differently, so popular roles search all the common names.',
    example: '("Software Engineer" OR "SWE" OR "Software Developer")',
  },
  {
    title: 'Fresh pages',
    body: 'after: keeps pages Google dates after a given day. We also set Google\'s own time filter.',
    example: '"Product Manager" after:2026-12-01',
  },
  {
    title: 'Inside the word limit',
    body: 'Google appears to ignore everything past 32 words, without warning. We trim long searches and tell you what was left out.',
    example: '32 words, not counting OR',
  },
];

const CTA =
  'inline-block shrink-0 px-6 py-3 border-2 border-black bg-black text-white font-mono font-bold hover:bg-white hover:text-black transition-colors';

export default function JobFinderLanding() {
  return (
    <AppLayout appName="JOB SEARCH X-RAY">
      <section className="border-2 border-black p-6 bg-white mb-12">
        <div className="inline-block px-3 py-1 bg-black text-white text-xs font-mono font-bold mb-4">
          FIND JOBS LIKE A RECRUITER
        </div>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
          <h1 className="text-4xl font-bold">
            <span className="inline-block border-b-4 border-black pb-1">Job Search X-Ray</span>
          </h1>
          <Link href="/job-finder/try" className={CTA}>
            TRY IT NOW →
          </Link>
        </div>
        <div className="space-y-4 text-sm leading-relaxed">
          <p>
            Most companies run their hiring on platforms like Greenhouse, Lever, Workday and Ashby. Most open roles have a
            public page there, but no single search box covers every company.
          </p>
          <p>
            Recruiters get around this with <strong>X-Ray search</strong>: Google operators that look inside a specific
            website. It works just as well for finding jobs, once you know which sites to target and how to write the
            search.
          </p>
          <p>
            This tool does that part for you. Enter a role and a place, and see employers&apos; own listings in one list. Every
            link goes to the employer&apos;s site or hiring system, not to a copy on a job board. For the rest, you get one strong Google search and a few
            alternatives.
          </p>
        </div>
      </section>

      <section className="border-2 border-black p-8 bg-white mb-12">
        <h2 className="text-3xl font-bold mb-6">Why It Works</h2>
        <div className="space-y-6">
          {REASONS.map((r) => (
            <div key={r.title} className="border-l-4 border-black pl-6">
              <h3 className="text-lg font-bold mb-2">{r.title}</h3>
              <p className="text-sm text-gray-700">{r.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="border-2 border-black p-8 bg-white mb-12">
        <h2 className="text-3xl font-bold mb-6">How It Works</h2>
        <ol className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {STEPS.map((s, i) => (
            <li key={s.title} className="border-2 border-black p-6 bg-white">
              <div className="text-5xl font-bold mb-3">{i + 1}</div>
              <h3 className="text-lg font-bold mb-2">{s.title}</h3>
              <p className="text-sm text-gray-700">{s.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="border-2 border-black p-8 bg-white mb-12">
        <h2 className="text-3xl font-bold mb-4">Live Openings</h2>
        <div className="space-y-4 text-sm leading-relaxed">
          <p>
            Greenhouse, Lever, Ashby, SmartRecruiters and Workable let anyone read a company&apos;s public job board. Your browser reads the board
            of each company you pick, then shows the jobs that match your title, location, date and level in one list,
            with pay where the company publishes it.
          </p>
          <p>
            You can save a job, mark it as applied or hide it. The tool also remembers your searches and marks the
            jobs that are new since your last visit. Your lists stay in your browser, with no account.
          </p>
          <p>
            Most hospitals, schools, shops and other large employers use systems that can&apos;t be read this way. When
            you search, our server asks Headcount Labs, which reads employers&apos; career sites and checks most of them
            every day or two. A job that just closed can still show for a while. We leave out known staffing agencies and links to other job boards,
            and tell you when an old listing got a new date. We keep no list of jobs, and only your title, place,
            date and remote choice are sent.
          </p>
          <p className="text-xs text-gray-600">
            Job data:{' '}
            <a href="https://headcountlabs.com" target="_blank" rel="noopener noreferrer" className="underline">
              Headcount Labs
            </a>
            , ODbL 1.0
          </p>
        </div>
      </section>

      <section className="mb-12">
        <h2 className="text-3xl font-bold mb-6">What Goes Into Each Search</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {TECHNIQUES.map((t) => (
            <div key={t.title} className="border-2 border-black p-6 bg-white min-w-0">
              <h3 className="text-xl font-bold mb-3">{t.title}</h3>
              <p className="text-sm text-gray-700 mb-4">{t.body}</p>
              <code className="block bg-gray-50 border border-gray-300 p-3 text-xs text-gray-800 break-words">
                {t.example}
              </code>
            </div>
          ))}
        </div>
      </section>

      <section className="border-2 border-black p-8 bg-white mb-12">
        <h2 className="text-3xl font-bold mb-6">Platforms Covered by Google Searches</h2>
        <ul className="grid grid-cols-2 md:grid-cols-5 gap-4">
          {Object.entries(PLATFORMS).map(([id, { label, site }]) => (
            <li key={id} className="border-2 border-black p-3 bg-white min-w-0">
              <div className="font-bold mb-1 break-words">{label}</div>
              <div className="text-xs font-mono text-gray-600 break-words">{site.replace('site:', '').split('/')[0]}</div>
            </li>
          ))}
        </ul>
        <p className="text-sm text-gray-700 mt-6">
          Startup job boards are included too, and LinkedIn is available as an experimental extra.
        </p>
      </section>

      <section className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6 border-2 border-black p-8 bg-white mb-12">
        <div>
          <h2 className="text-xl font-bold mb-2">Ready to look?</h2>
          <p className="text-sm text-gray-600">Free, no account, and nothing to install.</p>
        </div>
        <Link href="/job-finder/try" className={CTA}>
          FIND JOBS →
        </Link>
      </section>
    </AppLayout>
  );
}
