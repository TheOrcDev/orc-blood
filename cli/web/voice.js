// Who speaks for the people in a game that talk (kit/talk.blood). The game never reaches out itself: it says what it wants
// (`orc_asks`), and what comes is handed to it as an input just before its next step (`orc_tell`). No page and no files in
// here: the page, `orc play` and `orc see` all use this one.
//
// A voice is a function: (ask, game) -> { answer(), stop() }. `answer` is asked before each step and gives a text, '' for
// "nothing to say", then the written line is heard, or undefined while there is none yet.

/** Steps until the pretended voice answers. Counted in steps, so that a play is the same every time. */
export const SOON = 60;
/** So many people may wait for an answer at once. */
const MOST = 16;
const isName = (x) => typeof x === 'string' && /^[A-Za-z0-9_.]{1,64}$/.test(x);

export const VOICES = {
  /** Says the written line and that it only pretends: no key, no net, no cost, the same every time. */
  pretend: (ask, game) => { const due = game.steps + SOON; return { answer: () => (game.steps >= due ? `${ask.line} (pretended)` : undefined) }; },
  /** Never answers: the written line comes when the person's patience is over. */
  silent: () => ({ answer: () => undefined }),
  /** There is no voice, and the game knows it at once: written lines only. So it is in a published game. */
  none: () => ({ answer: () => '' }),
};

/** So long the page waits for a voice, in milliseconds: a second longer than the server part needs at most, and less than the person's patience. */
const LONG = 8500;
/** A real voice, only under `orc open`: its server part holds the key, the cards and the limits. The page sends who is asked, at which moment, what the
 *  player said and what the person remembers, and nothing else. `token` is of this one run. */
export function asking(token, get = (...a) => fetch(...a)) {
  const visit = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => (b % 36).toString(36)).join('');
  return ({ who, moment, said, knows }) => {
    const gone = new AbortController();
    let text;
    get('orc-talk', { method: 'POST', headers: { 'content-type': 'application/json', 'x-orc-talk': token }, body: JSON.stringify({ who, moment, said, knows, visit }), signal: AbortSignal.any([gone.signal, AbortSignal.timeout(LONG)]) })
      .then((r) => r.json()).then((j) => { text = typeof j.text === 'string' ? j.text : ''; }).catch(() => { text = ''; });
    return { answer: () => text, stop: () => gone.abort() };
  };
}

/** What a game wants from outside: [{ line, ask }], one for each line. Throws a sentence when it can't be read. */
export function readAsks(text) {
  const all = [];
  for (const line of text.split('\n')) {
    if (!line) continue;
    let ask;
    try { ask = JSON.parse(line); } catch { throw Error(`orc_asks gave a line that is no JSON: ${line.slice(0, 80)}`); }
    const good = ask && isName(ask.who) && Number.isSafeInteger(ask.id) && ask.id >= 0 && isName(ask.moment) && typeof ask.said === 'string' && typeof ask.line === 'string' && Array.isArray(ask.knows) && ask.knows.every(isName);
    if (!good) throw Error(`orc_asks gave a question that isn't whole: ${line.slice(0, 80)}`);
    all.push({ line, ask });
  }
  if (all.length > MOST) throw Error(`orc_asks has ${all.length} questions at once, and ${MOST} is the most`);
  return all;
}

/** Between a game and its voice. A question is known by its whole line: one that is gone, because the player asked something else or
 *  began anew, is let go, and what still comes for it reaches nobody. */
export class Talks {
  constructor(game, voice) { this.game = game; this.voice = voice; this.open = new Map(); this.asked = new Set(); }
  /** Just before a step: hands over what has come. */
  before() {
    for (const o of this.open.values()) {
      if (o.told) continue;
      const text = o.from.answer();
      if (text === undefined) continue;
      o.told = true;
      this.game.tell(`answer ${o.ask.who} ${o.ask.id}${text ? ` ${text.replace(/\s+/g, ' ')}` : ''}`);
    }
  }
  /** Just after a step: what is new is asked for. */
  after() {
    const text = this.game.asks();
    if (!text && !this.open.size) return;
    const now = new Map(readAsks(text).map((a) => [a.line, a.ask]));
    for (const [line, o] of this.open) if (!now.has(line)) { o.from.stop?.(); this.open.delete(line); }
    for (const [line, ask] of now) if (!this.open.has(line)) this.asked.add(JSON.stringify([ask.who, ask.moment, ask.knows]));
    for (const [line, ask] of now) if (!this.open.has(line)) this.open.set(line, { ask, from: this.voice(ask, this.game), told: false });
  }
  end() { for (const o of this.open.values()) o.from.stop?.(); this.open.clear(); }
}
