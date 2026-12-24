'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { CompanyResult, findCompany } from './liveJobs';
import { companyKey } from './memory';

const FRESH_MS = 10 * 60_000;
const MAX_PARALLEL = 4;

/** Shared by the whole page, so results, the company picker and past searches download a board once. */
type Results = ReadonlyMap<string, CompanyResult>;
const NONE: Results = new Map();
let results: Results = NONE;
const checkedAt = new Map<string, number>();
const waiting = new Map<string, string>();
let running = 0;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

function startNext() {
  while (running < MAX_PARALLEL && waiting.size > 0) {
    const [key, company] = waiting.entries().next().value!;
    waiting.delete(key);
    running++;
    findCompany(company).then((result) => {
      running--;
      results = new Map(results).set(key, result);
      if (!result.complete) checkedAt.delete(key); // Ask again next time it is needed.
      listeners.forEach((l) => l());
      startNext();
    });
  }
}

export function loadCompanies(companies: string[]) {
  for (const company of companies) {
    const key = companyKey(company);
    if (Date.now() - (checkedAt.get(key) ?? 0) < FRESH_MS) continue;
    checkedAt.set(key, Date.now());
    waiting.set(key, company);
  }
  startNext();
}

/** Looks the companies up and returns every answer so far, by `companyKey`. */
export function useCompanies(companies: string[]): Results {
  const all = useSyncExternalStore(subscribe, () => results, () => NONE);
  useEffect(() => loadCompanies(companies), [companies]);
  return all;
}
