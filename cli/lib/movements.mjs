// The movements of a figure out of models/NAME.clips.mjs, as numbers. That file is a program of the game's, so orc never loads it into itself.
import path from 'node:path';
import { apart, plainly } from './apart.mjs';

/** So many moments of each clip are kept, from its begin to its end. */
export const KEYS = 49;
const RUN = path.join(import.meta.dirname, 'movements-run.mjs');
/** Node's own lock on files, programs and threads. Before 22.13 it had another name. */
const LOCK = ['--permission', '--experimental-permission'].find((f) => process.allowedNodeEnvironmentFlags.has(f));

/** `text`: what the file has in it. Gives [{ name, seconds, turns: [[joint, [[x, y, z] in degrees, ...]]], moves: [[joint, [[x, y, z] in metres, ...]]] }] or throws an Error
 *  that says what is wrong with the file. */
export async function clipsOf(text, file = 'clips.mjs', { seconds = 30 } = {}) {
  if (!LOCK) throw Error('this Node can\'t be locked, so orc doesn\'t run it: Node 22 or newer can');
  const r = await apart(process.execPath, [LOCK, `--allow-fs-read=${RUN}`, '--disallow-code-generation-from-strings', '--no-warnings', '--max-old-space-size=512', RUN], { input: JSON.stringify({ text, file, keys: KEYS }), seconds });
  if (r.late) throw Error(`it wasn't through after ${seconds} seconds`);
  if (r.much) throw Error('it has more movements than orc can hold');
  if (r.code !== 0) throw Error(plainly(r.err.split('\n')[0]) || `it ended with ${r.code ?? r.signal}`);
  const list = JSON.parse(r.out), bad = (what) => { throw Error(what); }, named = (n) => typeof n === 'string' && /^[\x20-\x7e]{1,64}$/.test(n);
  if (!Array.isArray(list) || !list.length) bad('its default export has no clip');
  for (const { name, seconds: long, turns, moves } of list) {
    if (!named(name)) bad('a clip\'s name has 1 to 64 plain letters');
    if (!(typeof long === 'number' && long > 0 && long <= 600)) bad(`${name}: its seconds have to be a number above 0, 600 at most`);
    for (const [kind, all] of Object.entries({ turns, moves })) for (const [joint, at] of all) {
      if (!named(joint)) bad(`${name}: a joint's name has 1 to 64 plain letters`);
      if (at.length !== KEYS || !at.every((v) => Array.isArray(v) && v.length === 3 && v.every((x) => Number.isFinite(x) && Math.abs(x) < 1e6))) bad(`${name}: ${kind} of ${joint} has to give three numbers for every time from 0 to 1`);
    }
  }
  return list;
}
