// The one door between a game's page and a voice: a question goes in, an answer or one of our own words why there is none
// comes out. It holds the cards, the limits and what was said; the page can send neither a model nor a prompt nor a limit.
import { check, MOST_SAID, prompt, spoken, tidy, tooMuch } from './cards.mjs';
import { ask, cost, known, voiceOf, worst } from './gateways.mjs';

/** Milliseconds: all that one question may take here, one call, and the least that a call still needs. The page waits a second longer, and the person in the game nine. */
export const TIMES = { whole: 7500, call: 5000, least: 1000 };
/** Questions in a minute, over all people. A game that asks in every step gets its written lines. */
const MINUTE = 20;
/** Questions that may be under way at once. */
const ONCE = 4;
/** Lines of a talk that a person has in mind, and people and visits whose talks are kept. */
const MIND = 8, TALKS = 64;
const NAME = /^[A-Za-z0-9_.]{1,64}$/, VISIT = /^[a-z0-9]{8,40}$/;

/** `settings`: { voice, reserve }. `cards()` gives { cards } as they are now. `purse`, `keysOf(gateway, id)`, `knownVoices()`: see purse.mjs. */
export class Door {
  constructor({ settings, cards, purse, keysOf, knownVoices, instead = null, clock = Date.now }) {
    Object.assign(this, { settings, cards, purse, keysOf, knownVoices, instead, clock });
    this.asked = [];
    this.talks = new Map();
    this.shut = false;
    this.under = 0;
    /** Voices that cost more than was booked: their limit doesn't hold, and they are done here. */
    this.dear = new Set();
  }
  /** What the page sent, looked through: { who, moment, said, knows, visit, id, unsaid, card, its } or null. Only these seven, and only names that the card has. */
  form(q) {
    if (!q || typeof q !== 'object' || Array.isArray(q)) return null;
    const { who, moment, said, knows, visit, id, unsaid } = q;
    if (![who, moment].every((x) => typeof x === 'string' && NAME.test(x)) || typeof said !== 'string' || said.length > MOST_SAID * 2 || typeof visit !== 'string' || !VISIT.test(visit)) return null;
    if (!Array.isArray(knows) || knows.length > 8 || !knows.every((k) => typeof k === 'string' && NAME.test(k))) return null;
    if (![id, unsaid].every((n) => n === undefined || (Number.isSafeInteger(n) && n >= 0))) return null;
    const { cards } = this.cards(), card = Object.hasOwn(cards, who) ? cards[who] : null, its = card && Object.hasOwn(card.moments, moment) ? card.moments[moment] : null;
    return its ? { who, moment, said: tidy(said, MOST_SAID), knows: [...new Set(knows)], visit, id, unsaid, card, its } : null;
  }
  often() {
    const now = this.clock();
    this.asked = this.asked.filter((t) => Math.abs(now - t) < 60e3);
    if (this.asked.length >= MINUTE) return true;
    this.asked.push(now);
    return false;
  }
  mind(key) {
    const past = this.talks.get(key) ?? [];
    this.talks.delete(key);
    this.talks.set(key, past);
    if (this.talks.size > TALKS) this.talks.delete(this.talks.keys().next().value);
    return past;
  }
  /** { text, voice } or { why }, and `calls`: who was asked, how long it took and what it cost. `stop` is told when the page hung up: from then on nothing is asked or booked any more. */
  async answer(q, stop = null) {
    const f = this.form(q);
    if (!f) return { why: 'form' };
    // an answer had come, and the player went away before it was said: they never heard it
    if (f.unsaid !== undefined) { const had = this.talks.get(`${f.visit} ${f.who}`) ?? [], at = had.findIndex((p) => p.id === f.unsaid); if (at >= 0) had.splice(at, 1); }
    if (this.shut) return { why: 'limit' };
    if (this.under >= ONCE || this.often()) return { why: 'often' };
    const past = this.mind(`${f.visit} ${f.who}`), of = (n) => prompt(f.card, f.its, { said: f.said, knows: f.knows, past: n ? past.slice(-n) : [] });
    // what was said longest ago is forgotten first
    let known = past.length, told = of(known);
    while (known && tooMuch(told)) told = of(known -= 1);
    if (tooMuch(told)) return { why: 'card' };
    this.under += 1;
    let r;
    try { r = await this.speak(told, f, stop); } finally { this.under -= 1; }
    // What the person said, or what their written line said for them: the page heard one of the two. What was typed has no written line, so without an
    // answer it was never said; and what the player walked away from wasn't either. It is paid for all the same.
    const answer = r.text ?? f.its.express;
    if (answer && !stop?.aborted) past.push({ id: f.id, said: f.said, answer });
    if (past.length > MIND) past.shift();
    return r;
  }
  /** Two calls at most for one question, whoever they go to: a call that was given up may still be charged. */
  async speak(told, { card, its }, stop) {
    const from = performance.now(), left = () => TIMES.whole - (performance.now() - from), bytes = Buffer.byteLength(told.system + told.said);
    const calls = [];
    let last = 'voice', name = this.settings.voice, hint = '';
    for (let go = 0; go < 2 && name; go++) {
      if (stop?.aborted || left() < TIMES.least) return { why: 'slow', calls };
      if (this.shut) return { why: 'limit', calls };
      let v;
      try { v = voiceOf(name, this.instead); } catch { return { why: 'voice', calls }; }
      const k = v.free ? { most: 300, extra: known(this.knownVoices(), name)?.extra } : known(this.knownVoices(), name, this.clock()), keys = this.keysOf(v, v.id);
      const most = k && !v.free ? worst(k.price, k.most, bytes + hint.length) : 0;
      if (!k || this.dear.has(name)) last = 'untried';
      else if (!v.free && !this.purse.take(most)) last = 'limit';
      else {
        const a = await ask(v, keys, { system: told.system + hint, said: told.said, most: k.most, extra: k.extra }, { wait: Math.min(TIMES.call, left()), stop });
        // what it cost above its booking is written down, or nothing is asked any more
        const paid = v.free ? 0 : cost(k.price, a, { bytes: bytes + hint.length, out: k.out }), more = paid - most;
        calls.push({ voice: name, ms: a.ms, dollars: paid });
        if (more > 0) { this.dear.add(name); if (!this.purse.more(more)) this.shut = true; }
        if (a.text) {
          const line = spoken(a.text), bad = check(line, card, its);
          if (!bad) return { text: line, voice: name, calls };
          last = 'check';
          hint = `\n\nYour last answer broke a rule (${bad}). Shorter, plainer, and only what is allowed.`;
          if (this.shut) break;
          if (!this.dear.has(name)) continue;       // the same voice once more, if this was the first call
        } else last = a.why;
        if (a.why === 'leak' || this.shut) break;
      }
      name = name === this.settings.voice ? this.settings.reserve : null;
    }
    return { why: last, calls };
  }
}
