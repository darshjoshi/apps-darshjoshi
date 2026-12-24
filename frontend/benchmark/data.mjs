/** Loads job data for the benchmark: the frozen copy in fixture.json, or the real boards with --live. */

import { readFileSync, writeFileSync } from 'node:fs';
import { findCompany } from '../lib/job-finder/liveJobs.ts';

const FIXTURE = new URL('./fixture.json', import.meta.url);

/** The starter companies, plus four larger boards that publish pay and workplace. */
export const COMPANIES = [
  'Stripe', 'Airbnb', 'Figma', 'Databricks', 'Anthropic', 'Reddit', 'Robinhood', 'Pinterest', 'Lyft', 'Duolingo',
  'Notion', 'Ramp', 'Palantir', 'OpenAI',
];

export async function fetchLive() {
  const results = [];
  for (const company of COMPANIES) results.push(await findCompany(company));
  return { collectedAt: Date.now(), results };
}

/** One row per job keeps the file small: [title, locations, workplace, salary, postedAt]. */
export function saveFixture({ collectedAt, results }) {
  const companies = results.map((r) => ({
    company: r.company,
    status: r.status,
    jobs: r.boards.flatMap((b) => b.jobs.map((j) => [j.title, j.locations, j.workplace, j.salary, j.postedAt])),
  }));
  const lines = companies.map((c) => `    ${JSON.stringify(c)}`).join(',\n');
  writeFileSync(FIXTURE, `{\n  "collectedAt": ${collectedAt},\n  "companies": [\n${lines}\n  ]\n}\n`);
}

export function loadFixture() {
  const { collectedAt, companies } = JSON.parse(readFileSync(FIXTURE, 'utf8'));
  const results = companies.map((c) => ({
    company: c.company,
    status: c.status,
    complete: true,
    boards: [
      {
        jobs: c.jobs.map(([title, locations, workplace, salary, postedAt], i) => ({
          id: `${c.company}-${i}`,
          company: c.company,
          url: 'https://example.com',
          title,
          locations,
          workplace,
          salary,
          postedAt,
        })),
      },
    ],
  }));
  return { collectedAt, results };
}
