// Which voice speaks for a game on this computer, and what is still missing for it. Used by `orc open`, `orc check`,
// `orc publish` and `orc talk`. Nothing in here asks a gateway for anything.
import { timingSafeEqual, randomBytes } from 'node:crypto';
import { cardsOf, settingsOf } from './cards.mjs';
import { Door } from './door.mjs';
import { known, namesOf, voiceOf } from './gateways.mjs';
import { Purse, keysOf, knownVoices, mayGame, voicesFolder } from './purse.mjs';

/** A stand-in for every gateway, on this computer only: for tests. Never without a folder of its own for keys, prices and the book, so that no test
 *  gets at the user's real ones. */
export const standIn = (env = process.env) => (env.ORC_VOICES && /^http:\/\/127\.0\.0\.1:\d+$/.test(env.ORC_STAND_IN ?? '') ? env.ORC_STAND_IN : null);

/** { settings, ready, problems, missing }. `ready`: the voice may speak now. `missing`: [{ what, fix }], what the user still has to do. */
export function voiceIn(game, { folder = voicesFolder(), instead = standIn(), now = Date.now() } = {}) {
  const settings = settingsOf(game, instead), missing = [];
  if (settings.problems.length || settings.voice === 'pretend') return { settings, ready: false, problems: settings.problems, missing };
  const each = [settings.voice, settings.reserve].filter(Boolean).map((n) => voiceOf(n, instead)), paid = each.filter((v) => !v.free);
  for (const id of new Set(paid.filter((v) => { const keys = keysOf(v, v.id, folder); return namesOf(v).some((n) => !keys[n]); }).map((v) => v.id))) missing.push({ what: `there is no key for ${id} on this computer`, fix: `Run: orc talk key ${id}` });
  // the same command tries a voice and lets the game use it
  const untried = paid.filter((v) => !known(knownVoices(folder), v.name, now)).map((v) => v.name);
  if (untried.length) missing.push({ what: `${untried.join(' and ')} ${untried.length > 1 ? 'were' : 'was'} not tried here in the last 30 days, so nobody knows the price`, fix: 'Run: orc talk try' });
  else if (paid.length && !mayGame(game, settings, folder)) missing.push({ what: `this game hasn't your permission yet to speak with ${paid.map((v) => v.name).join(' and ')} for your money`, fix: 'Look at whose game it is, and then run: orc talk try' });
  return { settings, ready: !missing.length, problems: [], missing };
}

/** Bytes of a question, and milliseconds until all of it has to be here. */
const MOST = 4000, SOON = 5000;
const same = (a, b) => { const [x, y] = [a, b].map((t) => Buffer.from(String(t))); return x.length === y.length && timingSafeEqual(x, y); };
const WHY = { slow: 'too slow', key: 'the gateway doesn\'t take the key', full: 'too many questions at the gateway, or no money left there', refused: 'the gateway doesn\'t know this model, or not such a request', broken: 'the gateway failed', empty: 'an empty answer', endless: 'the model minded no limit and was cut off; it counts as much as it can have cost at most', leak: 'an answer with a key in it', check: 'the answers broke a rule', limit: 'your limit for the day is reached: orc talk', untried: 'it cost more than it may, or its trial is too old: orc talk try', often: 'too many questions in a minute', card: 'card and talk are too long together', form: 'the card doesn\'t have this moment', voice: 'no such voice' };
/** The server part of `orc open` for a voice that is ready: { token, answer(request, response) }. `say` is told one line for each question: who, which
 *  moment, how long and how dear. Never what the player typed. */
export function openDoor(game, settings, { folder = voicesFolder(), instead = standIn(), say = () => {} } = {}) {
  const door = new Door({ settings, cards: () => cardsOf(game), purse: new Purse(folder), keysOf: (v, id) => keysOf(v, id, folder), knownVoices: () => knownVoices(folder), instead });
  // Made anew each time orc open begins, and only the game's own page gets it: another page in this browser can't use up the money. Another program
  // of this user could read it, as it could read everything of theirs; the limits hold for it as well.
  const token = randomBytes(24).toString('hex');
  return {
    token, door,
    async answer(ask, res, head) {
      const give = (code, body) => { if (!res.headersSent) { res.writeHead(code, { ...head, 'content-type': 'application/json' }); res.end(JSON.stringify(body)); } };
      const from = ask.headers['sec-fetch-site'];
      if (ask.method !== 'POST') return give(405, { why: 'form' });
      if (ask.headers.origin !== `http://${ask.headers.host}` || (from && from !== 'same-origin') || !same(ask.headers['x-orc-talk'] ?? '', token)) return give(403, { why: 'page' });
      if (!/^application\/json\b/.test(ask.headers['content-type'] ?? '')) return give(415, { why: 'form' });
      // whoever sends too much, or never comes to an end, is cut off
      const end = (code) => { if (res.headersSent || res.destroyed) return; res.on('finish', () => ask.destroy()); res.writeHead(code, { ...head, 'content-type': 'application/json', connection: 'close' }); res.end('{"why":"form"}'); };
      const parts = [], late = setTimeout(() => end(408), SOON);
      let size = 0, q;
      try {
        for await (const p of ask) { size += p.length; if (size > MOST) { end(413); return undefined; } parts.push(p); }
        // cut off for being late, and the beginning alone is no question
        if (res.headersSent) return undefined;
        q = JSON.parse(Buffer.concat(parts).toString('utf8'));
      } catch { return end(400); } finally { clearTimeout(late); }
      const gone = new AbortController();
      res.on('close', () => { if (!res.writableEnded) gone.abort(); });
      try { const r = await door.answer(q, gone.signal), dollars = (r.calls ?? []).reduce((n, c) => n + c.dollars, 0), who = r.why === 'form' ? 'a question' : `${q.who}, ${q.moment}`; say(`${who}: ${r.text ? `${r.voice}, ${(r.calls.reduce((n, c) => n + c.ms, 0) / 1000).toFixed(1)} s` : `the written line, ${WHY[r.why]}`}${dollars ? `, ${dollars.toFixed(5)} dollars` : ''}`); return give(200, r.text ? { text: r.text } : { why: r.why }); } catch { return give(500, { why: 'broken' }); }
    },
  };
}
