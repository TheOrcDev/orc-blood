// Says at the end of a round how many tests ran, which were skipped and why, and which never ran. For `node --test` a file that ends early has passed,
// with whatever tests it still had, and nothing in its own words shows it. So each place in the files that makes a test is held against what was told of it.
// Two parts, for tools/test-cli.mjs: a reporter that writes down each test, and what is made of that when the round has ended.

/** The reporter: a line for each whole test, with the place in its file where it is made. */
export default async function* report(source) {
  for await (const { type, data } of source) {
    if ((type !== 'test:pass' && type !== 'test:fail') || data.nesting !== 0 || data.details?.type === 'suite') continue;
    yield `${JSON.stringify({ file: data.file, line: data.line, column: data.column, name: data.name, ok: type === 'test:pass', skip: data.skip, seconds: data.details.duration_ms / 1000 })}\n`;
  }
}

/** Where a file makes its tests: { line, column, text }, counted from 1 as node does. One in a loop is one place. */
export function places(source) {
  return [...source.matchAll(/(?<![\w.$'"`/])test(?:\.\w+)?\(/g)].filter(({ index }) => !/^\s*(?:\/\/|\/?\*)/.test(source.slice(source.lastIndexOf('\n', index - 1) + 1, index))).map(({ index }) => {
    const before = source.slice(0, index), start = before.lastIndexOf('\n') + 1, end = source.indexOf('\n', index);
    return { line: before.split('\n').length, column: index - start + 1, text: source.slice(index, end < 0 ? undefined : end).trim().slice(0, 100) };
  });
}

const some = (n) => `${n} ${n === 1 ? 'test' : 'tests'}`;
/** `files`: [{ file, source }], all that were to run; `told`: what the reporter wrote; `chosen`: the options that leave tests out on purpose, if any.
 *  Gives { lines, good, times }, the last for slow-tests.mjs. Text that was cut off in the middle is no answer, and so is a file in which no test can be found. */
export function reckon(files, told, chosen = []) {
  let all;
  try { all = told.split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return { good: false, times: [], lines: ['MISSING  What the tests told was cut off, so nobody knows which of them ran.'] }; }
  const ran = new Set(), real = [], missing = [], empty = [], short = (file) => file.split(/[\\/]/).at(-1), at = ({ file, line, column }) => `${file}:${line}:${column}`;
  for (const { file, source } of files) {
    const here = places(source), wanted = new Set(here.map((p) => at({ file, ...p }))), mine = all.filter((t) => t.file === file && wanted.has(at(t)));
    for (const t of mine) ran.add(at(t));
    real.push(...mine);
    if (!here.length) empty.push(`  ${short(file)}: no test can be found in it`);
    missing.push(...here.filter((p) => !ran.has(at({ file, ...p }))).map((p) => `  ${short(file)}:${p.line}  ${p.text}`));
  }
  const skipped = real.filter((t) => t.skip !== undefined && t.skip !== false), why = new Map(), done = real.filter((t) => !skipped.includes(t)), failed = done.filter((t) => !t.ok).length;
  for (const t of skipped) { const w = typeof t.skip === 'string' && t.skip ? t.skip : 'no reason given'; why.set(w, [...(why.get(w) ?? []), t]); }
  const lines = [`${some(done.length)} of ${files.length} ${files.length === 1 ? 'file' : 'files'} ran${failed ? `, ${failed} failed` : ''}, ${skipped.length} skipped${skipped.length ? ':' : ''}`];
  for (const [w, list] of why) lines.push(`  ${list.length} because: ${w} (${[...new Set(list.map((t) => short(t.file)))].join(', ')})`);
  if (chosen.length && missing.length) lines.push(`Not all of them: ${chosen.join(' ')} left out ${missing.length} of the places that make tests.`);
  else if (missing.length) lines.push(`MISSING  ${missing.length === 1 ? 'One never ran' : `${missing.length} never ran`}, and nothing else says so. Something ended the file too early, or keeps them from being made:`, ...missing);
  if (empty.length) lines.push('MISSING  A test file without a test:', ...empty);
  return { lines, good: !empty.length && (!missing.length || chosen.length > 0), times: real.map((t) => ({ name: t.name, seconds: t.seconds, where: short(t.file) })) };
}
