// The other side of movements.mjs, in a program of its own: reads the text of a clips file, and writes its movements as numbers.
// The file is a game's, so it gets a world with nothing in it but JavaScript: no files, no network, no Node, no import.
import vm from 'node:vm';

const parts = [];
for await (const d of process.stdin) parts.push(d);
const { text, keys, file } = JSON.parse(Buffer.concat(parts).toString());
const world = vm.createContext(Object.create(null), { codeGeneration: { strings: false, wasm: false } });
const run = (code, filename) => vm.runInContext(code, world, { filename, timeout: 10000 });
const wrong = (e) => {
  let what = 'it can\'t be read';
  try { what = `${e?.message ?? e}`; } catch { /* its own error that refuses to be told */ }
  process.stderr.write(what.split('\n')[0]);
  process.exitCode = 1;
};
// what a promise in there refuses comes later than everything else
process.on('unhandledRejection', wrong);
try {
  // Node answers an import() with an error of its own, and through that a file could get out of its world. The language allows no other way to
  // write this word, and nothing in there can make code out of a text: so a file without the word has no import
  if (/import/.test(text)) throw Error('it has the word import in it: a clips file can import nothing, and may not even say so in a comment');
  if (!/^export default\b/m.test(text)) throw Error('it has no line that begins with: export default');
  run(`'use strict'; var clips;${text.replace(/^export default\b/m, 'clips =')}`, file);
  // reckoned in there too: nothing of the file's ever comes out here but this one text
  const told = run(`(() => {
    const at = Array.from({ length: ${Number(keys)} }, (_, k) => k / ${Number(keys) - 1}), out = [];
    for (const [name, clip] of Object.entries(clips)) {
      const all = (kind) => Object.entries(clip[kind] ?? {}).map(([joint, f]) => { if (typeof f !== 'function') throw Error(name + ': ' + kind + ' of ' + joint + ' is no function of the time from 0 to 1'); return [joint, at.map((t) => Array.from(f(t)))]; });
      out.push({ name, seconds: clip.seconds, turns: all('turns'), moves: all('moves') });
    }
    return '' + JSON.stringify(out);
  })()`, 'orc');
  process.stdout.write(typeof told === 'string' ? told : 'null');
} catch (e) { wrong(e); }
