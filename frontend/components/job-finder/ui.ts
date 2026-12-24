/** Shared looks for the Job Search X-Ray screens. */

export const LABEL = 'block text-sm font-mono font-bold mb-2';
export const HELP = 'text-xs text-gray-600 mt-1';
export const INPUT =
  'w-full px-4 py-3 border-2 border-black bg-white font-mono text-sm focus:outline-none focus:ring-2 focus:ring-black';
export const PRIMARY =
  'px-4 py-3 border-2 border-black bg-black text-white font-mono font-bold text-sm hover:bg-white hover:text-black transition-colors disabled:opacity-50 disabled:cursor-not-allowed';
export const SECONDARY =
  'px-4 py-3 border-2 border-black bg-white text-black font-mono font-bold text-sm hover:bg-black hover:text-white transition-colors';
export const SMALL =
  'px-3 py-2 border-2 border-gray-300 bg-white text-black font-mono font-bold text-xs hover:border-black transition-colors';

/** A button that is one of several choices. */
export const choice = (active: boolean) =>
  `border-2 font-mono font-bold transition-colors ${
    active ? 'border-black bg-black text-white' : 'border-gray-300 bg-white text-black hover:border-black'
  }`;

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "Dec 23", with the year when it is not this year. */
export function dayLabel(ms: number, now: number): string {
  const date = new Date(ms);
  const sameYear = date.getFullYear() === new Date(now).getFullYear();
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: sameYear ? undefined : 'numeric' });
}
