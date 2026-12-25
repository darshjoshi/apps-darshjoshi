/** Decides which live jobs fit a search. Pure functions, measured by `npm run benchmark`. */

import type { LiveJob } from './liveJobs';
import type { Level } from './queries';
import { sameSpelling } from './titles.ts';

export interface LiveFilter {
  titles: string[];
  locations: string[];
  remoteOnly: boolean;
  days: number | null;
  level: Level;
}

export type Miss = 'place' | 'date' | 'level';

export interface NearMiss {
  job: LiveJob;
  /** The filters this job fails. */
  why: Miss[];
}

const wordsOf = (value: string) => sameSpelling(value).match(/[\p{L}\p{N}+#]+/gu) ?? [];

/** A title is read in parts: "Manager, Software Engineering - Platform" has three. */
const partsOf = (title: string) =>
  sameSpelling(title)
    .split(/\s[-–—]\s|[,;:|()/[\]]/)
    .map(wordsOf)
    .filter((words) => words.length > 0);

/** Words that name the field instead of the person: "Product Design Intern" is a product designer. */
const FIELD: Record<string, string> = {
  engineering: 'engineer',
  management: 'manager',
  design: 'designer',
  science: 'scientist',
  research: 'researcher',
  analytics: 'analyst',
  development: 'developer',
};

/** Someone who runs the team is a different job from someone on it. */
const RUNS_TEAM = new Set(['manager', 'director', 'head', 'vp', 'president', 'chief', 'recruiter', 'sourcer']);
const LEVEL_WORDS =
  /^(intern|interns|internship|new|grad|graduate|phd|associate|junior|jr|senior|sr|staff|principal|lead|early|career|summer|fall|winter|spring|start|\d+|i|ii|iii|iv|v)$/;

const startOf = (words: string[], phrase: string[]) =>
  words.findIndex((_, i) => phrase.every((w, k) => words[i + k] === w));

/** Where one wanted title sits in a job title, or null. */
function locate(parts: string[][], need: string[]): { part: number } | null {
  if (need.length === 0) return null;
  const allowed = (word: string) => !RUNS_TEAM.has(word) || need.includes(word);
  for (let p = 0; p < parts.length; p++) {
    const at = startOf(parts[p], need);
    if (at < 0) continue;
    // "Manager, Account Executive" and "Data Scientist Manager" run the team.
    const around = [...parts.slice(0, p).flat(), ...parts[p].slice(0, at), ...parts[p].slice(at + need.length)];
    return around.every(allowed) ? { part: p } : null;
  }
  // "Software Engineering Intern": the field, with nothing but a level around it.
  const first = parts[0] ?? [];
  const at = startOf(first.map((w) => FIELD[w] ?? w), need);
  if (at < 0 || startOf(first, need) >= 0) return null;
  const rest = [...first.slice(0, at), ...first.slice(at + need.length)];
  return rest.every((w) => LEVEL_WORDS.test(w)) ? { part: 0 } : null;
}

function locateAny(jobTitle: string, titles: string[]) {
  const parts = partsOf(jobTitle);
  for (const title of titles) {
    const found = locate(parts, wordsOf(title));
    if (found) return { parts, need: wordsOf(title), ...found };
  }
  return null;
}

/**
 * True when a wanted title appears in the job title as a phrase: "Senior Product Manager, Ads"
 * is a Product Manager, and "Product Marketing Manager" is not.
 */
export const titleMatches = (jobTitle: string, titles: string[]): boolean => locateAny(jobTitle, titles) !== null;

// --------------------------------------------------------------------- Level

const ENTRY =
  /\b(intern|internship|interns|new grad|new graduate|graduate|university|early career|early in career|entry level|junior|jr|apprentice|apprenticeship|trainee|co op|student)\b/;
/** Entry words that lose to a senior word: "Senior Software Engineer I" is senior. */
const ENTRY_UNLESS_SENIOR = /\b(associate|i|1)\b/;
const SENIOR =
  /\b(senior|sr|staff|principal|lead|head|director|vp|vice president|manager|architect|distinguished|fellow|chief|expert|iii|iv|v|3|4|5)\b/;

/**
 * Reads the level from a job title. Words of the role itself are ignored,
 * so "Product Manager" is not senior because it says manager.
 */
export function levelOf(jobTitle: string, titles: string[]): Exclude<Level, 'any'> {
  const found = locateAny(jobTitle, titles);
  const parts = found?.parts ?? partsOf(jobTitle);
  const role = found?.need.flatMap((w) => [w, ...Object.keys(FIELD).filter((f) => FIELD[f] === w)]) ?? [];
  const text = (from: string[][]) => from.flat().filter((w) => !role.includes(w)).join(' ');
  if (ENTRY.test(text(parts))) return 'entry';
  // After the role comes the team, and "Software Engineer, Ads Manager" works on a product called Ads Manager.
  if (SENIOR.test(text(found ? parts.slice(0, found.part + 1) : parts))) return 'senior';
  return ENTRY_UNLESS_SENIOR.test(text(parts)) ? 'entry' : 'mid';
}

// ------------------------------------------------------------------ Location

const BAY_AREA = [
  'san francisco',
  'sf',
  'oakland',
  'palo alto',
  'mountain view',
  'san jose',
  'sunnyvale',
  'menlo park',
  'redwood city',
  'san mateo',
  'santa clara',
  'cupertino',
  'south san francisco',
];

/** Georgia is left out because it is also a country. */
const US_STATES = [
  'alabama', 'alaska', 'arizona', 'arkansas', 'california', 'colorado', 'connecticut', 'delaware', 'florida',
  'hawaii', 'idaho', 'illinois', 'indiana', 'iowa', 'kansas', 'kentucky', 'louisiana', 'maine', 'maryland',
  'massachusetts', 'michigan', 'minnesota', 'mississippi', 'missouri', 'montana', 'nebraska', 'nevada',
  'new hampshire', 'new jersey', 'new mexico', 'new york', 'north carolina', 'north dakota', 'ohio', 'oklahoma',
  'oregon', 'pennsylvania', 'rhode island', 'south carolina', 'south dakota', 'tennessee', 'texas', 'utah',
  'vermont', 'virginia', 'washington', 'west virginia', 'wisconsin', 'wyoming',
];
const US_CITIES = [
  ...BAY_AREA,
  'nyc', 'ny', 'new york city', 'seattle', 'sea', 'chicago', 'chi', 'boston', 'austin', 'denver', 'atlanta',
  'los angeles', 'dc', 'miami', 'houston', 'dallas', 'phoenix', 'philadelphia', 'san diego', 'bellevue', 'portland',
  'minneapolis', 'pittsburgh', 'nashville', 'detroit', 'raleigh', 'salt lake city',
];
/** Cities whose country has the same code as a state: "Toronto, CA", "Berlin, DE", "Bengaluru, IN". */
const FOREIGN_CITY: Record<string, RegExp> = {
  CA: / (toronto|vancouver|montreal|ottawa|calgary|edmonton|winnipeg|mississauga|waterloo|kitchener|markham|halifax|quebec) /,
  DE: / (berlin|munich|munchen|hamburg|frankfurt|cologne|koln|dusseldorf|stuttgart|leipzig|dresden|nuremberg|hannover) /,
  IN: / (bengaluru|bangalore|mumbai|delhi|gurgaon|gurugram|noida|hyderabad|pune|chennai|kolkata|ahmedabad|kochi) /,
  IL: / (tel aviv|tel aviv yafo|haifa|jerusalem|herzliya) /,
  CO: / (bogota|medellin|cali|barranquilla) /,
  MA: / (casablanca|rabat) /,
  AR: / (buenos aires|cordoba) /,
  ID: / jakarta /,
  WA: / perth /,
};
/** ", TX" at the end of a place, or before a zip code or the country. ", WA, Australia" does not count. */
const STATE_AT_END = /,\s*([A-Z]{2})\.?(?=\s*(?:$|\d{5}|[(;/|&+-]|,?\s*(?:US|USA|U\.S\.|United States)\b))/g;
const UNITED_STATES = ['us', 'usa', 'united states', 'u s', ...US_STATES, ...US_CITIES];

/** Other ways a board may write the place someone typed. */
const SAME_PLACE: Record<string, string[]> = {
  nyc: ['new york', 'ny'],
  'new york city': ['new york', 'nyc', 'ny'],
  'new york': ['nyc', 'ny'],
  ny: ['new york', 'nyc'],
  sf: ['san francisco', 'bay area', 'ssf'],
  'san francisco': ['sf', 'bay area', 'ssf'],
  'bay area': BAY_AREA,
  'san francisco bay area': ['bay area', ...BAY_AREA],
  'silicon valley': ['bay area', ...BAY_AREA],
  'los angeles': ['la'],
  la: ['los angeles'],
  dc: ['washington'],
  'washington dc': ['washington'],
  us: UNITED_STATES,
  usa: UNITED_STATES,
  'united states': UNITED_STATES,
  america: UNITED_STATES,
  uk: ['united kingdom', 'england', 'scotland', 'wales', 'london', 'manchester', 'edinburgh'],
  'united kingdom': ['uk', 'england', 'scotland', 'wales', 'london', 'manchester', 'edinburgh'],
  bangalore: ['bengaluru'],
  bengaluru: ['bangalore'],
};

/** Typing "Texas" should find "Houston, TX". */
const STATE_CODES: Record<string, string> = {
  alabama: 'AL', alaska: 'AK', arizona: 'AZ', arkansas: 'AR', california: 'CA', colorado: 'CO', connecticut: 'CT',
  delaware: 'DE', florida: 'FL', georgia: 'GA', hawaii: 'HI', idaho: 'ID', illinois: 'IL', indiana: 'IN', iowa: 'IA', kansas: 'KS',
  kentucky: 'KY', louisiana: 'LA', maine: 'ME', maryland: 'MD', massachusetts: 'MA', michigan: 'MI', minnesota: 'MN',
  mississippi: 'MS', missouri: 'MO', montana: 'MT', nebraska: 'NE', nevada: 'NV', 'new hampshire': 'NH',
  'new jersey': 'NJ', 'new mexico': 'NM', 'new york state': 'NY', 'north carolina': 'NC', 'north dakota': 'ND', ohio: 'OH',
  oklahoma: 'OK', oregon: 'OR', pennsylvania: 'PA', 'rhode island': 'RI', 'south carolina': 'SC', 'south dakota': 'SD',
  tennessee: 'TN', texas: 'TX', utah: 'UT', vermont: 'VT', virginia: 'VA', washington: 'WA', 'washington state': 'WA', 'west virginia': 'WV',
  wisconsin: 'WI', wyoming: 'WY',
};

const CODES = new Set([...Object.values(STATE_CODES), 'DC']);

/** True for "TX" and "tx", so "Austin, TX" can be told from a list of two places. */
export const isStateCode = (value: string) => CODES.has(value.trim().toUpperCase());
export const isStateName = (value: string) => value.trim().toLowerCase() in STATE_CODES;

const CANADA_CITIES =
  / (toronto|montreal|ottawa|calgary|edmonton|winnipeg|vancouver|mississauga|quebec|halifax|markham|kitchener|saskatoon) /;
const CANADA_REGIONS = / (canada|ontario|british columbia|alberta|manitoba|saskatchewan|nova scotia|new brunswick) /;
/** NB and SK are left out: they are also a Dutch province and Slovakia. */
const PROVINCE_CODE = /,\s*(ON|BC|QC|AB|MB|NS)\s*(?=$|[(;/|-]|,?\s*(?:CA|CAN|Canada)\b)/i;

/** Lower case without accents or punctuation, with a space on both sides. */
const plain = (value: string) =>
  ` ${(value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(' ')} `;

/** State codes written in a place, such as TX in "Houston, TX". */
const statesIn = (location: string): string[] =>
  [...location.matchAll(STATE_AT_END)]
    .map((found) => found[1])
    .filter((code) => CODES.has(code) && !FOREIGN_CITY[code]?.test(plain(location)));

const inUnitedStates = (location: string) =>
  statesIn(location).length > 0 || UNITED_STATES.some((n) => plain(location).includes(` ${n} `));

/** Ottawa is also in Illinois, Ontario in California and New Brunswick in New Jersey. */
const inCanada = (location: string) =>
  / canada /.test(plain(location)) ||
  PROVINCE_CODE.test(location) ||
  (!/ (united states|usa?|california|washington|illinois|new jersey) /.test(plain(location)) &&
    statesIn(location).length === 0 &&
    (CANADA_CITIES.test(plain(location)) || CANADA_REGIONS.test(plain(location))));

/** Whole words only, so "India" does not match "Indiana". */
export function placeMatches(jobLocations: string[], wanted: string): boolean {
  const want = plain(wanted).trim();
  if (!want) return false;
  if (want === 'canada') return jobLocations.some(inCanada);
  if (SAME_PLACE[want] === UNITED_STATES) return jobLocations.some(inUnitedStates);
  const names = [want, ...(SAME_PLACE[want] ?? [])];
  const state = STATE_CODES[want];
  return jobLocations.some(
    (l) =>
      names.some((n) => plain(l).includes(` ${n} `)) ||
      (state !== undefined && statesIn(l).includes(state))
  );
}

// ------------------------------------------------------------------- Filter

/**
 * A company often posts one role once per office. Shows it once, with every office listed.
 * Each feed job has a link of its own, so those are only joined within one place, and never without an employer.
 */
const NO_EMPLOYER = 'Employer not named';
function oncePerRole<T>(items: T[], jobOf: (item: T) => LiveJob, merge: (item: T, job: LiveJob) => T): T[] {
  const first = new Map<string, number>();
  const out: T[] = [];
  for (const item of items) {
    const job = jobOf(item);
    const own = job.source ? `|${job.company === NO_EMPLOYER ? job.id : job.locations.join()}` : '';
    const key = `${job.company}|${job.title}${own}`.toLowerCase();
    const at = first.get(key);
    if (at === undefined) {
      first.set(key, out.push(item) - 1);
    } else {
      const kept = jobOf(out[at]);
      out[at] = merge(out[at], {
        ...kept,
        locations: [...new Set([...kept.locations, ...job.locations])],
        copies: [...(kept.copies ?? []), job.id],
      });
    }
  }
  return out;
}

/** Newest first. `matches` pass every filter. `near` match the role but fail a filter. */
export function filterJobs(jobs: LiveJob[], filter: LiveFilter, now: number) {
  const ids = new Set<string>();
  const byRole = jobs
    // Two names for one company would list its jobs twice.
    .filter((j) => !ids.has(j.id) && ids.add(j.id))
    .filter((j) => titleMatches(j.title, filter.titles))
    .sort((a, b) => (b.postedAt ?? 0) - (a.postedAt ?? 0));
  const cutoff = filter.days === null ? null : now - filter.days * 86_400_000;
  // Remote jobs name a country more often than a city, so the remote switch replaces the places.
  // Typing "remote" as a place adds remote jobs to the places instead.
  const typed = filter.remoteOnly ? [] : filter.locations;
  const places = typed.filter((l) => !/^remote$/i.test(l.trim()));
  const orRemote = places.length < typed.length;

  const matches: LiveJob[] = [];
  const near: NearMiss[] = [];
  for (const job of byRole) {
    const why: Miss[] = [];
    const placeOk = filter.remoteOnly
      ? job.workplace === 'Remote'
      : typed.length === 0 ||
        (orRemote && job.workplace === 'Remote') ||
        places.some((p) => placeMatches(job.locations, p));
    if (!placeOk) why.push('place');
    if (cutoff !== null && (job.postedAt === null || job.postedAt < cutoff)) why.push('date');
    if (filter.level !== 'any' && levelOf(job.title, filter.titles) !== filter.level) why.push('level');
    if (why.length === 0) matches.push(job);
    else near.push({ job, why });
  }
  return {
    matches: oncePerRole(matches, (job) => job, (_, job) => job),
    near: oncePerRole(near, (n) => n.job, (n, job) => ({ ...n, job })),
  };
}
