// Runs a program that isn't orc's own, such as one built from a game's files, apart from orc: it sees next to nothing of the
// person's environment, ends when orc ends, may not run for ever, and may not say more than orc can hold.
import { spawn } from 'node:child_process';

/** What Windows itself needs to start a program. Nothing else goes in: no keys, no folders, no names. */
const NEEDS = ['SystemRoot', 'windir', 'TEMP', 'TMP'];
/** { code, signal, late, much, out, err }: `late` when `seconds` were over, `much` when it said more than `most` bytes to its output. Of what
 *  it says beside that, only the end is kept. `input` is what it reads. */
export const apart = (program, args, { cwd, input = null, seconds, most = 1 << 25 }) => new Promise((done, fail) => {
  const env = process.platform === 'win32' ? Object.fromEntries(NEEDS.filter((k) => process.env[k]).map((k) => [k, process.env[k]])) : {};
  const child = spawn(program, args, { cwd, env, stdio: [input === null ? 'ignore' : 'pipe', 'pipe', 'pipe'] }), out = [];
  let late = false, much = false, size = 0, err = Buffer.alloc(0);
  const end = () => child.kill('SIGKILL'), clock = setTimeout(() => { late = true; end(); }, seconds * 1000), over = () => { clearTimeout(clock); process.off('exit', end); };
  process.once('exit', end);
  child.stdout.on('data', (d) => { size += d.length; if (size > most) { if (!much) end(); much = true; } else out.push(d); });
  child.stderr.on('data', (d) => { err = Buffer.concat([err, d]).subarray(-65536); });
  child.on('error', (e) => { over(); fail(e); });
  child.on('close', (code, signal) => { over(); done({ code, signal, late, much, out: Buffer.concat(out).toString(), err: err.toString() }); });
  // one that ends without reading is no error of orc's
  child.stdin?.on('error', () => {});
  child.stdin?.end(input);
});
/** One line of what such a program said, without anything that steers a terminal. */
export const plainly = (text, most = 300) => String(text).replace(/[^\P{C}]/gu, ' ').trim().slice(0, most);
