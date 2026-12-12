// How a reply the person hasn't seen yet appears: word by word, quickly, and never for longer than
// REVEAL.maxMs. Replies that were already there (history, the first load), long replies and
// "reduce motion" appear at once. Pure timing; the page does the drawing.

export const REVEAL = { msPerWord: 32, maxMs: 1500, maxWords: 400 } as const;

export interface RevealPlan {
  msPerWord: number;
  totalMs: number;
}

/** null means show it all at once. */
export function revealPlan(words: number, options: { fresh: boolean; reducedMotion: boolean }): RevealPlan | null {
  if (!options.fresh || options.reducedMotion || words <= 1 || words > REVEAL.maxWords) return null;
  const msPerWord = Math.min(REVEAL.msPerWord, REVEAL.maxMs / words);
  return { msPerWord, totalMs: msPerWord * words };
}

/** How many words are showing this long after the reveal started (the first one at once). */
export function wordsShown(elapsedMs: number, plan: RevealPlan, words: number): number {
  if (elapsedMs < 0) return 0;
  return Math.min(words, Math.floor(elapsedMs / plan.msPerWord) + 1);
}

/** A text cut into words, each keeping the spaces after it, so joining them gives the text back. */
export function splitWords(text: string): string[] {
  return text.match(/\s+|\S+\s*/g) ?? [];
}
