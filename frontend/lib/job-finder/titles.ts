/** Understands the different ways people and companies write the same job title. Pure functions. */

/** Two spellings of one word. Applied to what the visitor types and to the job title, so either finds the other. */
const SPELLINGS: [RegExp, string][] = [
  [/\bui\s*[/&]\s*ux\b|\bux\s*[/&]\s*ui\b/g, 'ux'],
  [/\b(back|front)[\s-]+end\b/g, '$1end'],
  [/\bfull[\s-]+stack\b/g, 'fullstack'],
  [/\bsr\b\.?/g, 'senior'],
  [/\bjr\b\.?/g, 'junior'],
  [/\bmgr\b\.?/g, 'manager'],
  [/\bsolutions\b/g, 'solution'],
  // Head Start is a preschool program, a trauma center has a level, and a school grade is not a job level.
  [/\bhead start\b/g, 'headstart'],
  [/\blevel (?:i{1,3}|iv|[1-4]) trauma\b/g, 'trauma'],
  [/\bgrades? \d+(?=.*\bteacher)|(?<=\bteacher\b.*)\bgrades? \d+/g, 'grade'],
  // A case manager looks after patients and runs no team, so "RN Case Manager" is still a nurse.
  [/\b(case|care) manager/g, '$1manager'],
];

/** "Engineers" and "analysts", but not "sales" or "operations". */
const PLURAL_PERSON = /\b(\p{L}{2,}(?:er|or|yst|ist|ant|ect|ive)|nurse|clerk|rep|tech|intern)s\b/gu;

/** Lower case, one spelling per word. Punctuation stays, because it separates the parts of a title. */
export const sameSpelling = (title: string): string =>
  SPELLINGS.reduce((t, [from, to]) => t.replace(from, to), title.toLowerCase()).replace(PLURAL_PERSON, '$1');

/** Short forms with one clear meaning in a job title. A company may use either. */
const SHORT_FORMS: Record<string, string> = {
  swe: 'Software Engineer',
  sre: 'Site Reliability Engineer',
  'ml engineer': 'Machine Learning Engineer',
  tpm: 'Technical Program Manager',
  csm: 'Customer Success Manager',
  sdr: 'Sales Development Representative',
  bdr: 'Business Development Representative',
  hrbp: 'HR Business Partner',
  rn: 'Registered Nurse',
  lpn: 'Licensed Practical Nurse',
  cna: 'Certified Nursing Assistant',
};

/** The short form of a full title, or nothing. Used for live jobs, where extra titles cost nothing. */
export const shortFormsOf = (title: string): string[] =>
  Object.keys(SHORT_FORMS).filter((short) => SHORT_FORMS[short].toLowerCase() === title.trim().toLowerCase());

/** The last word, when it names the work instead of the person: "data analytics" is a data analyst. */
const WORK_TO_PERSON: Record<string, string> = {
  engineering: 'engineer',
  management: 'manager',
  analytics: 'analyst',
};
/** "Director of Engineering" is a title already. */
const FULL_TITLE = /\b(director|head|vp|president|chief|lead|manager|intern|of|and)\b|[,&/]/i;

/** Words worth correcting. Long and common in job titles, so a near miss is almost surely a typo. */
const COMMON_WORDS = [
  'software', 'engineer', 'developer', 'manager', 'analyst', 'designer', 'scientist', 'marketing', 'accountant',
  'registered', 'project', 'customer', 'success', 'research', 'recruiter', 'machine', 'learning', 'security', 'business',
  'financial', 'assistant', 'coordinator', 'administrator', 'representative', 'specialist', 'technician', 'consultant',
  'architect', 'director', 'executive', 'mechanical', 'electrical', 'operations',
];
/** Real words, some of them French, German or Spanish, that are one letter away from a common one. */
const NOT_TYPOS = new Set([
  'operation', 'manage', 'manages', 'managed', 'directory', 'earning', 'elearning', 'protect', 'securite', 'projet',
  'projekt', 'technicien', 'architecte', 'architekt', 'analyste', 'analyse', 'analist', 'assistent', 'assistante',
  'coordinador', 'koordinator', 'administrador', 'spezialist', 'specialista', 'executiva', 'executivo', 'diretor',
]);

/** One letter added, missing, changed, or two swapped. */
function oneSlip(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1 || a === b) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const swapped = a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
  return swapped || a.slice(i + 1) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i) || a.slice(i) === b.slice(i + 1);
}

function fixWord(word: string): string {
  const lower = word.toLowerCase();
  if (lower.length < 6 || !/^[a-z]+$/.test(lower) || NOT_TYPOS.has(lower) || COMMON_WORDS.includes(lower)) return word;
  const right = COMMON_WORDS.find((w) => oneSlip(lower, w));
  if (!right) return word;
  return word[0] === word[0].toUpperCase() ? right[0].toUpperCase() + right.slice(1) : right;
}

const sameCase = (like: string, word: string) =>
  like[0] === like[0]?.toUpperCase() ? word[0].toUpperCase() + word.slice(1) : word;

/** Turns what someone typed into the usual title: "Sofware engineers" becomes "Software engineer". */
export function usualTitle(typed: string): string {
  const title = typed.trim().replace(/\s+/g, ' ').split(' ').map(fixWord).join(' ');
  const single = title.replace(/\b(\p{L}{2,}(?:er|or|yst|ist|ant|ect|ive)|nurse|clerk|rep|tech|intern)s$/iu, '$1');
  const full = SHORT_FORMS[single.toLowerCase()] ?? SHORT_FORMS[single.toLowerCase().replace(/s$/, '')];
  if (full) return full;
  if (/^data science$/i.test(single)) return 'Data Scientist';
  const words = single.split(' ');
  const last = words[words.length - 1];
  const person = words.length > 1 && !FULL_TITLE.test(single) ? WORK_TO_PERSON[last.toLowerCase()] : undefined;
  return person ? [...words.slice(0, -1), sameCase(last, person)].join(' ') : single;
}
