// What a look is called here: `orc help god rays`. The names stand in one place only, the table "What it is called here" in docs/looks.md, which
// every game gets, too. So whoever searches the guide and whoever asks orc finds the same.
import fs from 'node:fs';
import path from 'node:path';

const GUIDE = path.join(import.meta.dirname, '../../docs/looks.md');
/** As many rows as an answer has at most: a word that fits more says little. */
const MOST = 4;

/** One word without its plural: puddles, bushes. Not glass or canvas. */
const single = (w) => (/(sh|ch|x|ss)es$/.test(w) ? w.slice(0, -2) : /[^s]s$/.test(w) && w.length > 3 && !/(us|as|is)$/.test(w) ? w.slice(0, -1) : w);
const wordsOf = (text) => text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map(single);

/** The rows of the table: [{ names, here, read }]. */
export function readLooks(text = fs.readFileSync(GUIDE, 'utf8')) {
  const part = /\n## What it is called here\n([\s\S]*?)(?=\n## |$)/.exec(text.replaceAll('\r\n', '\n'))?.[1] ?? '';
  return part.split('\n').filter((l) => l.startsWith('| ')).slice(1).map((l) => l.slice(1, -1).split('|').map((c) => c.trim())).map(([names, here, read]) => ({ names: names.split(', '), here, read }));
}

/** Words that only hold a name together, and those that stand in too many names to say which is meant: neither finds a row by itself. */
const GLUE = new Set(['a', 'an', 'and', 'at', 'by', 'for', 'in', 'it', 'of', 'on', 'the', 'to', 'with']);
const COMMON = new Set([...GLUE, 'better', 'color', 'colour', 'day', 'depth', 'far', 'lens', 'light', 'lighting', 'low', 'map', 'more', 'painted', 'picture', 'point', 'ray', 'scene', 'screen', 'soft', 'source', 'space'].map(single));

/** The rows that a word or a few words mean, the nearest first: this very name; all of the words in one name; a whole name in the words, the longest first; and
 *  only if there is nothing of it, one word that isn't common. */
export function looksFor(asked, rows = readLooks()) {
  const want = wordsOf(asked), says = (words) => words.some((w) => !COMMON.has(w));
  if (!want.length) return [];
  const some = (fits) => rows.filter((r) => r.names.some((n) => fits(wordsOf(n))));
  // how many words of the asked ones a row's longest name takes, if they hold that whole name
  const held = (r) => Math.max(0, ...r.names.map((n) => wordsOf(n).filter((w) => !GLUE.has(w))).filter((n) => says(n) && n.every((w) => want.includes(w))).map((n) => n.length));
  const sure = [...some((n) => n.join(' ') === want.join(' ')), ...(says(want) ? some((n) => want.every((w) => n.includes(w))) : []), ...rows.filter(held).sort((a, b) => held(b) - held(a))];
  const found = sure.length ? sure : some((n) => n.some((w) => want.includes(w) && !COMMON.has(w)));
  return [...new Set(found)].slice(0, MOST);
}

const plain = (text) => text.replaceAll('`', '');
export const looksInWords = (looks) => looks.map((l) => `${l.names.join(', ')}\n  Here: ${plain(l.here)}${l.read ? `\n  Read: ${plain(l.read)}` : ''}`).join('\n');
