// Says at the end of a round which tests took longest, and warns of each that everybody waits for. It never makes a round fail.
// For `node --test`, as a second reporter beside the usual one: tools/test-cli.mjs does it. And for what `blood test --slowest` says.
/** Seconds after which one test is slow. One that has to be: split it, or let it do less of the same. */
export const SLOW = 20;
const MOST = 5;

/** `all`: { name, seconds, where? }. The lines to show, the slowest first. */
export function slowest(all, slow = SLOW) {
  const list = all.filter((t) => t.seconds >= 1).toSorted((a, b) => b.seconds - a.seconds), late = list.filter((t) => t.seconds >= slow), one = (t) => `${t.seconds.toFixed(1).padStart(7)} s  ${t.name}${t.where ? ` (${t.where})` : ''}`;
  if (!list.length) return [];
  return ['The slowest tests:', ...list.slice(0, Math.max(MOST, late.length)).map(one), ...(late.length ? [`WARNING  ${late.length === 1 ? 'One of them takes' : `${late.length} of them take`} ${slow} s or more. Everybody waits for that in every round: split it, or let it do less.`] : [])];
}

/** What `blood test --slowest N` writes at its end, as such a list. */
export function fromBlood(text) {
  const from = text.lastIndexOf('slowest tests ');
  return from < 0 ? [] : [...text.slice(from).matchAll(/^ +(\d+(?:\.\d+)?) (ms|s) +(\S.*)$/gm)].map(([, n, unit, name]) => ({ name, seconds: Number(n) / (unit === 'ms' ? 1000 : 1) }));
}

/** The same words without that list. Whatever stands after it stays. */
export const withoutSlowest = (text) => text.replace(/^slowest tests .*\n?(?: +\d+(?:\.\d+)? (?:ms|s) +\S.*(?:\n|$))*/gm, '');

/** The reporter. A file is told as a test of its own when nothing in it has a name: that is no test, and its time is the sum of others. */
export default async function* report(source) {
  const all = [];
  for await (const { type, data } of source) {
    if ((type === 'test:pass' || type === 'test:fail') && data.nesting === 0 && data.details?.type !== 'suite' && data.name !== data.file) all.push({ name: data.name, seconds: data.details.duration_ms / 1000, where: data.file?.split(/[\\/]/).at(-1) });
  }
  const lines = slowest(all);
  if (lines.length) yield `\n${lines.join('\n')}\n`;
}
