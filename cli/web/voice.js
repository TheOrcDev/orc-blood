// Who speaks for the people in a game that talk (kit/talk.blood). The game never reaches out itself: it says what it wants
// (`orc_asks`), and what comes is handed to it as an input just before its next step (`orc_tell`). No page and no files in
// here: the page, `orc play` and `orc see` all use this one.
//
// A voice is a function: (ask, game) -> { answer(), stop() }. `answer` is asked before each step and gives a text, '' for
// "nothing to say", then the written line is heard, or undefined while there is none yet.

/** Steps until the pretended voice answers. Counted in steps, so that a play is the same every time. */
export const SOON = 60;
/** Letters that an answer may have, as in kit/talk.blood. A longer one is none: the written line comes at once, and not after nine seconds. */
const LONGEST = 600, long = (text) => [...text].length > LONGEST;
/** Steps after which an answer that came is said for sure, as in kit/talk.blood. */
const BREATH = 42;
/** So many people may wait for an answer at once. */
const MOST = 16;
const isName = (x) => typeof x === 'string' && /^[A-Za-z0-9_.]{1,64}$/.test(x);

export const VOICES = {
  /** Says the written line and that it only pretends: no key, no net, no cost, the same every time. */
  pretend: (ask, game) => { const due = game.steps + SOON; const text = `${ask.free ? `You typed: "${plain(ask.said)}". With a key of yours an AI answers here.` : ask.line} (pretended)`; return { answer: () => (game.steps < due ? undefined : long(text) ? ask.line : text) }; },
  /** Never answers: the written line comes when the person's patience is over. */
  silent: () => ({ answer: () => undefined }),
  /** There is no voice, and the game knows it at once: written lines only. So it is in a published game. */
  none: Object.assign(() => ({ answer: () => '' }), { hears: () => false }),
};
/** What a player typed, as far as it may go anywhere: one line, nothing that can't be seen, 200 signs at most. */
export const plain = (text) => [...String(text).replace(/[\p{Cc}\p{Default_Ignorable_Code_Point}\p{Cf}\p{Z}\u2800]/gu, ' ').replace(/ +/g, ' ').trim()].slice(0, 200).join('');

/** Reasons that don't pass by themselves: from then on nobody is asked, until the page is loaded anew. A game that goes on asking makes no call. */
const OVER = ['limit', 'key', 'untried', 'voice', 'page'];
/** A gateway may refuse one sentence. This many in a row, and it refuses the model: each was paid for in the day's limit. */
const REFUSED = 3;
/** So long the page waits for a voice, in milliseconds: a second longer than the server part needs at most, and less than the person's patience. */
const LONG = 8500;
/** A real voice, only under `orc open`: its server part holds the key, the cards and the limits. The page sends who is asked, at which moment, what the
 *  player said and what the person remembers, and nothing else. `token` is of this one run. */
export function asking(token, get = (...a) => fetch(...a), over = () => {}) {
  const fresh = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => (b % 36).toString(36)).join(''), talks = new Map();
  let off = false, refused = 0;
  const voice = ({ who, id, moment, said, knows }) => {
    if (off) return { answer: () => '' };
    // the numbers of a person's questions only grow: with a smaller one the game began anew, and nobody remembers the talk before
    const had = talks.get(who), goes = had && id > had.id, visit = goes ? had.visit : fresh(), unsaid = goes ? had.unsaid : undefined, now = { id, visit };
    talks.set(who, now);
    const gone = new AbortController();
    let text;
    get('orc-talk', { method: 'POST', headers: { 'content-type': 'application/json', 'x-orc-talk': token }, body: JSON.stringify({ who, moment, said, knows, visit, id, unsaid }), signal: AbortSignal.any([gone.signal, AbortSignal.timeout(LONG)]) })
      .then((r) => r.json()).then((j) => { text = typeof j.text === 'string' ? j.text : ''; refused = j.why === 'refused' ? refused + 1 : 0; if ((OVER.includes(j.why) || refused >= REFUSED) && !off) { off = true; over(j.why); } }).catch(() => { text = ''; });
    // Hanging up is not enough: the answer may have come already and not be said yet. So the next question tells which one was let go.
    return { answer: () => text, stop: () => gone.abort(), letGo: () => { now.unsaid = id; } };
  };
  return Object.assign(voice, { hears: () => !off, real: true });
}

/** What a game wants from outside: [{ line, ask }], one for each line. Throws a sentence when it can't be read. */
export function readAsks(text) {
  const all = [];
  for (const line of text.split('\n')) {
    if (!line) continue;
    let ask;
    try { ask = JSON.parse(line); } catch { throw Error(`orc_asks gave a line that is no JSON, ${line.length} signs long`); }
    const good = ask && isName(ask.who) && Number.isSafeInteger(ask.id) && ask.id >= 0 && isName(ask.moment) && typeof ask.said === 'string' && typeof ask.line === 'string' && Array.isArray(ask.knows) && ask.knows.every(isName) && (ask.free === undefined || ask.free === true);
    // what a player typed may be in it, and stands in no log
    if (!good) throw Error(`orc_asks gave a question that isn't whole${isName(ask?.who) ? `, for ${ask.who}` : ''}`);
    all.push({ line, ask });
  }
  if (all.length > MOST) throw Error(`orc_asks has ${all.length} questions at once, and ${MOST} is the most`);
  return all;
}

/** Between a game and its voice. A question is known by its whole line: one that is gone, because the player asked something else or
 *  began anew, is let go, and what still comes for it reaches nobody. One that still stands there after its answer was handed over is asked once more:
 *  the game began anew in that very step. After that the answers surely don't get where they belong, and `strict`, for the tools, says so. */
export class Talks {
  constructor(game, voice, strict = false) { this.game = game; this.voice = voice; this.strict = strict; this.open = new Map(); this.asked = new Set(); this.said = []; this.rests = new Map(); this.came = new Map(); this.typing = false; }
  /** Whether anybody is there who can answer what is typed. */
  get hears() { return this.voice.hears?.() ?? true; }
  /** The player typed something for `who`: false when it can't go out now, and then it stays in the line. One question at a time: each costs money. */
  type(who, text) {
    const words = plain(text);
    if (!words || !this.hears || !isName(who) || this.busy(who)) return false;
    this.said.push(`typed ${who} ${words}`);
    this.rests.set(who, this.game.steps + BREATH);
    return true;
  }
  /** The player left the line. */
  leave(who) {
    if (!isName(who)) return;
    // The kit lets go of what was typed, and not of a ready question. It takes its question back as soon as an answer has come, and says it a little later.
    const came = this.came.get(who);
    for (const o of [...this.open.values(), ...(came && this.game.steps < this.rests.get(who) ? [came] : [])]) if (o.ask.who === who && o.ask.free) o.from.letGo?.();
    this.rests.delete(who);
    this.said = this.said.filter((s) => !s.startsWith(`typed ${who} `));
    this.said.push(`left ${who}`);
  }
  /** Whether an answer of this person is under way, or has just come and isn't said yet. */
  busy(who) { return this.game.steps < (this.rests.get(who) ?? 0) || [...this.open.values()].some((o) => o.ask.who === who && !o.told); }
  /** Just before a step: says who is there, and hands over what has come. */
  before() {
    // said anew before each step, so that a person who began in the last one knows it, too
    this.game.hears?.(!this.hears ? 'off' : this.typing ? 'typing' : 'on');
    for (const text of this.said.splice(0)) this.game.tell(text);
    for (const o of this.open.values()) {
      if (o.told) continue;
      const came = o.from.answer();
      if (came === undefined) continue;
      const text = came.replace(/\s+/g, ' ').trim();
      o.told = true;
      // the kit says it when the person has drawn breath since the question, and at once if that is over: then the line is free again
      this.came.set(o.ask.who, o);
      this.rests.set(o.ask.who, Math.max(o.begun + BREATH - 1, this.game.steps + 1));
      this.game.tell(`answer ${o.ask.who} ${o.ask.id}${text && !long(text) ? ` ${text}` : ''}`);
    }
  }
  /** Just after a step: what is new is asked for. */
  after() {
    const text = this.game.asks();
    if (!text && !this.open.size) return;
    const now = new Map(readAsks(text).map((a) => [a.line, a.ask]));
    for (const [line, o] of this.open) if (!now.has(line)) { o.from.stop?.(); this.open.delete(line); }
    for (const [line, ask] of now) {
      const had = this.open.get(line);
      if (had && !had.told) continue;
      if (had?.again) {
        if (this.strict) throw Error(`${ask.who} asks, and the answers don't reach them`);
        continue;
      }
      had?.from.stop?.();
      this.asked.add(JSON.stringify([ask.who, ask.moment, ask.knows, !!ask.free]));
      this.open.set(line, { ask, from: this.voice(ask, this.game), told: false, again: !!had, begun: this.game.steps });
    }
  }
  end() { for (const o of this.open.values()) o.from.stop?.(); this.open.clear(); }
}
