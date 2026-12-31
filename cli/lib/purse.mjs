// What voices cost on this computer, for all games together, and the user's own keys. All of it lies outside every game, so
// nothing that a game brings along can change it.
//
// The book is a folder for each day, with files 1, 2, 3 ..: each holds the sum up to it. Whoever wants to spend reads the
// last one and makes the next. It counts in whole millionths of a dollar, always up: sums of broken numbers drift. A file is made only once, so of two who come at the same moment one has to read again; and
// whatever ends in the middle leaves nothing half done. In doubt the answer is no.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { GATEWAYS, namesOf } from './gateways.mjs';

const WINDOWS = process.platform === 'win32';
/** The user's own folder for all this. ORC_VOICES names another one. */
export const voicesFolder = (env = process.env) => path.resolve(env.ORC_VOICES || path.join(env.XDG_CONFIG_HOME || (WINDOWS ? env.APPDATA || path.join(os.homedir(), 'AppData/Roaming') : path.join(os.homedir(), '.config')), 'orc-blood/voices'));

const made = (folder) => { fs.mkdirSync(folder, { recursive: true, mode: 0o700 }); return folder; };
/** A file gets there whole or not at all, and only its owner may read it. `once`: false when it was there already. */
function put(file, text, once = false) {
  const whole = path.join(made(path.dirname(file)), `.${process.pid}-${Math.random().toString(36).slice(2)}`);
  try {
    fs.writeFileSync(whole, text, { mode: 0o600, flag: 'wx' });
    if (!once) { fs.renameSync(whole, file); return true; }
    try { fs.linkSync(whole, file); return true; } catch (e) { if (e.code === 'EEXIST') return false; throw e; }
  } finally { fs.rmSync(whole, { force: true }); }
}
/** null only when there is no such file. One that holds nothing but `null` is broken, like any other that is no object. */
const read = (file) => {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  const v = JSON.parse(text);
  if (!v || typeof v !== 'object') throw Error('it is no object');
  return v;
};

/** Dollars a day for all games together, until the user says something else. */
export const DAY = 1;
/** Millionths of a dollar, one at least: nothing that costs is counted as nothing. What is a hair above a whole one only by rounding is that one. */
const millionths = (dollars) => (dollars > 0 ? Math.max(1, Math.ceil(dollars * 1e6 - 1e-6)) : 0);

export class Purse {
  constructor(folder = voicesFolder(), clock = Date.now) { this.folder = folder; this.clock = clock; }
  /** The user's own limit for a day, in dollars. */
  limit() { const l = read(path.join(this.folder, 'limit.json')); if (l === null) return DAY; if (!(Number.isFinite(l.day) && l.day >= 0 && l.day <= 100)) throw Error('the limit can\'t be read'); return l.day; }
  setLimit(day) { put(path.join(this.folder, 'limit.json'), `${JSON.stringify({ day })}\n`); }
  today() { return path.join(this.folder, 'book', new Date(this.clock()).toISOString().slice(0, 10)); }
  /** The last file of today: { n, sum }, in millionths. */
  last(day = this.today()) {
    let names;
    try { names = fs.readdirSync(day); } catch (e) { if (e.code === 'ENOENT') return { n: 0, sum: 0 }; throw e; }
    const n = names.filter((f) => /^\d+$/.test(f)).reduce((a, f) => Math.max(a, Number(f)), 0);
    if (!n) return { n, sum: 0 };
    const { sum } = read(path.join(day, String(n))) ?? {};
    if (!(Number.isSafeInteger(sum) && sum >= 0)) throw Error('the book can\'t be read');
    return { n, sum };
  }
  spent() { return this.last().sum / 1e6; }
  /** Adds dollars to today; with `limit` only when that isn't passed. */
  add(dollars, limit = Infinity) {
    if (!(Number.isFinite(dollars) && dollars >= 0)) return false;
    const more = millionths(dollars), most = limit === Infinity ? Infinity : Math.round(limit * 1e6);
    for (let go = 0; go < 200; go++) {
      const day = this.today(), { n, sum } = this.last(day);
      if (sum + more > most) return false;
      if (!put(path.join(day, String(n + 1)), JSON.stringify({ sum: sum + more }), true)) continue;
      // None of them is ever taken away: a program that looked in earlier would find its number free again, and what it books there counts nowhere
      return true;
    }
    return false;
  }
  /** Books the most that an answer can cost. Never given back. Anything that goes wrong is a no. */
  take(dollars) { try { return dollars > 0 && this.add(dollars, this.limit()); } catch { return false; } }
  /** What an answer cost above its booking, over any limit. If it can't be written down, nobody may spend any more: false. */
  more(dollars) { try { return this.add(dollars); } catch { return false; } }
}

// --- keys ---
const NAMES = [...new Set(Object.values(GATEWAYS).flatMap(namesOf))];
let taken = null;
/** Takes the keys out of this process's surroundings, once and before anything else is started: the compiler, the browser and
 *  whatever orc begins never get to see one. They stay in here. */
export function takeKeys(env = process.env) {
  taken ??= {};
  for (const n of NAMES) if (env[n] !== undefined) { if (env[n]) taken[n] = env[n]; delete env[n]; }
}
const keysFile = (folder, id) => path.join(folder, 'keys', `${id}.json`);
/** All that belongs to one gateway, from the surroundings first and then from what `orc talk key` kept. Only its own names, nothing of others. */
export function keysOf(gateway, id, folder = voicesFolder()) {
  let kept = null;
  try { kept = read(keysFile(folder, id)); } catch { /* as if there were none */ }
  return Object.fromEntries(namesOf(gateway).map((n) => [n, taken?.[n] ?? (typeof kept?.[n] === 'string' ? kept[n] : undefined)]).filter(([, v]) => v));
}
export const keepKeys = (id, keys, folder = voicesFolder()) => put(keysFile(folder, id), `${JSON.stringify(keys)}\n`);
export const dropKeys = (id, folder = voicesFolder()) => { const file = keysFile(folder, id), was = fs.existsSync(file); fs.rmSync(file, { force: true }); return was; };

// --- what was tried, and which game may ---
/** { "neon/glm-5-4": { price, most, extra, holds, on, from } }, as `orc talk try` wrote it. */
export const knownVoices = (folder = voicesFolder()) => { try { return read(path.join(folder, 'known.json')) ?? {}; } catch { return {}; } };
export const keepKnown = (name, what, folder = voicesFolder()) => put(path.join(folder, 'known.json'), `${JSON.stringify({ ...knownVoices(folder), [name]: what }, null, 1)}\n`);
const home = (game) => fs.realpathSync.native(game);
/** The folder itself, and not only its place: another game that is put there later has to ask anew. */
const itself = (at) => { const s = fs.statSync(at, { bigint: true }); return `${s.dev}-${s.ino}-${s.birthtimeNs}`; };
const allowed = (folder) => { try { return read(path.join(folder, 'allowed.json')) ?? {}; } catch { return {}; } };
const wants = (at, { voice, reserve }) => [voice, reserve ?? null, itself(at)];
/** Whether the user let this folder speak with exactly these voices. Another voice, also one that came with an update, is asked about anew. */
export function mayGame(game, settings, folder = voicesFolder()) { const all = allowed(folder), at = home(game); return Object.hasOwn(all, at) && JSON.stringify(all[at]) === JSON.stringify(wants(at, settings)); }
export const letGame = (game, settings, folder = voicesFolder()) => put(path.join(folder, 'allowed.json'), `${JSON.stringify({ ...allowed(folder), [home(game)]: wants(home(game), settings) }, null, 1)}\n`);
