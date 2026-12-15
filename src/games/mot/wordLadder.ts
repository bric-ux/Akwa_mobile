/** Mot à Mot : outils de l'échelle de mots (4 lettres, sans accent). Identique au site. */
import { WORDS_4 } from './words';

export const WORD_LENGTH = 4;

let wordSet: Set<string> | null = null;
export function getWords(): Set<string> {
  if (!wordSet) wordSet = new Set(WORDS_4.split(' '));
  return wordSet;
}

/** Nombre de lettres différentes, à la même position. */
export function letterDiff(a: string, b: string): number {
  let diff = 0;
  for (let i = 0; i < WORD_LENGTH; i += 1) if (a[i] !== b[i]) diff += 1;
  return diff;
}

export type StepCheck = { ok: boolean; reason?: string };

export function checkStep(prev: string, next: string, used: string[]): StepCheck {
  if (next.length !== WORD_LENGTH) return { ok: false, reason: 'Le mot doit faire 4 lettres.' };
  if (letterDiff(prev, next) !== 1) return { ok: false, reason: 'Changez une seule lettre à la fois.' };
  if (used.includes(next)) return { ok: false, reason: 'Ce mot est déjà dans votre échelle.' };
  if (!getWords().has(next)) return { ok: false, reason: `« ${next.toUpperCase()} » n'est pas dans notre dictionnaire.` };
  return { ok: true };
}
