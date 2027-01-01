// A seed is a whole number from 0 to 2^64-1. 007 is 7. Shared by orc play --seeds and orc open --seed.
import { stopped } from './say.mjs';

export const MAX_SEED = (1n << 64n) - 1n;

/** One whole number from 0 to 2^64-1. Digits only. */
export function readSeed(word, example = '--seed 42') {
  if (typeof word !== 'string' || !/^\d+$/.test(word)) {
    throw stopped(word ? `${word} is no seed` : 'a seed is a whole number', `A seed is a whole number from 0 to 18446744073709551615, for example: ${example}.`);
  }
  const n = BigInt(word);
  if (n > MAX_SEED) throw stopped(`${word} is too large for a seed`, `A seed is a whole number from 0 to 18446744073709551615, for example: ${example}.`);
  return n;
}
