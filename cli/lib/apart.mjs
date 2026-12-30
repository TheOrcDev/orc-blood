// Runs a program that isn't orc's own, such as one built from a game's files, apart from orc: it sees next to nothing of the
// person's environment, ends when orc ends, may not run for ever, and may not say more than orc can hold.
import { spawn } from 'node:child_process';

// Node copies its coverage folder even into an empty environment. On Windows libuv also fills in
// missing names from the parent. Give them empty values and keep temporary files with the model.
function environment() {
  const env = { NODE_V8_COVERAGE: undefined };
  if (process.platform === 'win32') Object.assign(env, {
    SystemRoot: process.env.SystemRoot, windir: process.env.windir, TEMP: '.', TMP: '.',
    HOMEDRIVE: '', HOMEPATH: '', LOGONSERVER: '', PATH: '', SYSTEMDRIVE: '', USERDOMAIN: '', USERNAME: '', USERPROFILE: '',
  });
  return env;
}

/** { code, signal, late, much, out, err }: `late` when `seconds` were over, `much` when it said more than `most` bytes to its output. Of what
 *  it says beside that, only the end is kept. It gets nothing to read. */
export const apart = (program, args, { cwd, seconds, most = 1 << 25 }) => new Promise((done, fail) => {
  const child = spawn(program, args, { cwd, env: environment(), stdio: ['ignore', 'pipe', 'pipe'] }), out = [];
  let late = false, much = false, size = 0, err = Buffer.alloc(0);
  const end = () => child.kill('SIGKILL'), clock = setTimeout(() => { late = true; end(); }, seconds * 1000), over = () => { clearTimeout(clock); process.off('exit', end); };
  process.once('exit', end);
  child.stdout.on('data', (d) => { size += d.length; if (size > most) { if (!much) end(); much = true; } else out.push(d); });
  child.stderr.on('data', (d) => { err = Buffer.concat([err, d]).subarray(-65536); });
  child.on('error', (e) => { over(); fail(e); });
  child.on('close', (code, signal) => { over(); done({ code, signal, late, much, out: Buffer.concat(out).toString(), err: err.toString() }); });
});
/** One line of what such a program said, without anything that steers a terminal. */
export const plainly = (text, most = 300) => String(text).replace(/[^\P{C}]/gu, ' ').trim().slice(0, most);
/** What a program of carve refused, a fault in each line. When it broke off by itself only its last line says why, if any does. */
export const refusals = (ran) => { const all = ran.err.trim().split('\n'); return (ran.code === 1 ? all.slice(0, 21) : all.slice(-1)).map((l) => plainly(l)).filter(Boolean); };
