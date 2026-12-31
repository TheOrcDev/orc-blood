// orc talk try: a voice is tried once before it may speak for money. Says beforehand what that costs, usually and at the very
// worst, and asks. Then it finds out what no page of a gateway says for sure: whether the limit for an answer holds back a
// model's thinking, too, how long an answer takes, and which setting keeps the thinking short.
import { check, prompt, spoken } from './cards.mjs';
import { LOCAL, SLACK, UNKNOWN, ask, cost, read, worst } from './gateways.mjs';

/** Price lists that everybody may read, without a key. Nothing is sent along but the address. */
const LISTS = {
  neon: { at: 'https://neon.com/models.json', of: (j, m) => { const x = own(j?.neon?.models, m); return x && { price: [x.cost?.input, x.cost?.output], out: x.limit?.output }; } },
  openrouter: { at: 'https://openrouter.ai/api/v1/models', of: (j, m) => { const x = j?.data?.find((y) => y.id === m); return x && { price: [x.pricing?.prompt * 1e6, x.pricing?.completion * 1e6], out: x.top_provider?.max_completion_tokens }; } },
  vercel: { at: 'https://ai-gateway.vercel.sh/v1/models', of: (j, m) => { const x = j?.data?.find((y) => y.id === m); return x && { price: [x.pricing?.input * 1e6, x.pricing?.output * 1e6], out: x.max_tokens }; } },
};
const own = (all, k) => (all && Object.hasOwn(all, k) ? all[k] : null);
/** Between a thousandth of a dollar and ten thousand for a million tokens: anything else is a slip, or no price. */
const good = (p) => Array.isArray(p) && p.length === 2 && p.every((x) => Number.isFinite(x) && x >= 0.001 && x < 10000);

/** What the gateway's own list says of a model: { price: [in, out] for a million tokens, out, from }, or { why }. */
export async function priceOf(v, instead = null) {
  const list = own(LISTS, v.id);
  if (!list) return { why: `${v.id} has no price list that can be read without a key`, by: 'hand' };
  if (instead && !LOCAL.test(`${instead}/`)) return { why: 'the stand-in isn\'t on this computer' };
  try {
    const r = await fetch(instead ? `${instead}/prices/${v.id}` : list.at, { redirect: 'error', signal: AbortSignal.timeout(20000) });
    if (!r.ok) return { why: `the price list of ${v.id} doesn't come (${r.status})`, by: 'hand' };
    const x = list.of(await read(r), v.model);
    if (!x) return { why: `${v.id} has no model called ${v.model}` };
    const price = x.price.map((p) => (Number.isFinite(p) ? Number(p.toFixed(6)) : NaN));
    if (!good(price)) return { why: `the list of ${v.id} has no price for ${v.model}, or says it costs nothing`, by: 'hand' };
    return { price, out: Number.isInteger(x.out) && x.out > 0 ? x.out : UNKNOWN, from: list.at };
  } catch { return { why: `the price list of ${v.id} can't be read`, by: 'hand' }; }
}
/** "1.40,4.40": dollars for a million tokens in and out, as the gateway's page has it. */
export const readPrice = (word) => { const p = String(word).split(',').map((x) => (/^\d+(\.\d+)?$/.test(x.trim()) ? Number(x) : NaN)); return good(p) ? p : null; };

// The least thinking first. What a model refuses costs nothing.
const EXTRAS = { chat: [{ reasoning_effort: 'none' }, { reasoning_effort: 'low' }, {}], messages: [{ thinking: { type: 'disabled' } }, { output_config: { effort: 'low' } }, {}] };
/** Tokens for the first question, which only shows whether a limit holds, and for an answer: of a model that doesn't think, and of one that does. */
const SMALL = 40, PLAIN = 160, THINKS = 700;
const HARD = { system: 'Think it through step by step, checking every case, and then answer.', said: 'Five people sit at a round table. Ann is not beside Bob. Cid sits two places left of Dee. Eve is beside Ann. How many different seatings are there?' };
const MILLER = { speaks: 'A miller, 50, by a river. Dry, friendly, short.', samples: ['The river does the work. I count the sacks.'], moments: { greet: { express: 'Good morning, the mill is running again since yesterday.', may: ['The wheel was broken for a week.'] } }, remembers: {} };
const TALK = prompt(MILLER, MILLER.moments.greet, { said: 'Good morning! Is the mill running?' });
const bytes = (x) => Buffer.byteLength(x.system + x.said);

/** Dollars for trying: { usual, most }. `most` is when a model minds no limit in one question and gives all that it can: then nothing more is asked. */
export function forecast({ price, out }) {
  return { usual: worst(price, SMALL, bytes(HARD)) + worst(price, PLAIN, bytes(TALK)) * 3, most: worst(price, SMALL, bytes(HARD)) * 3 + worst(price, THINKS, bytes(TALK)) * 6 + worst(price, out, bytes(HARD)) };
}
/** Tries one voice: { ok, what: { price, most, extra, holds, on, from, ms }, dollars, answers, why }. `take(dollars)` books the most that a call may cost
 *  before it is made, and says no when the day has no room for it; `more(dollars)` is what one cost above that. After such a one nothing is asked any more. */
export async function tryVoice(v, keys, { price, out = UNKNOWN, from }, { take = () => true, more = () => true, now = Date.now(), wait = 45000 } = {}) {
  let dollars = 0, proven = false;
  const one = async (question, most, extra) => {
    const may = worst(price, most, bytes(question));
    if (!take(may)) return { why: 'day' };
    const a = await ask(v, keys, { ...question, most, extra }, { wait }), slow = a.why === 'slow' && !proven;
    // until the limit has shown that it holds, a long silence may be a model that thinks on and on, unseen: like one that was cut off it counts in full
    const d = cost(price, slow ? { ...a, cut: true } : a, { bytes: bytes(question), out });
    dollars += d;
    if (d > may && !more(d - may)) return { ...a, why: 'book' };
    // before anything else, also for an answer with nothing in it: longer than it may be, or dearer than it can be
    if (a.cut || a.out > most + SLACK) return { ...a, why: 'limit' };
    if (slow) return a;
    if (d > may) return { ...a, why: 'dear' };
    return a;
  };
  const no = (why, rest = {}) => ({ ok: false, why, dollars, ...rest });
  if (v.free) throw Error('a voice that costs nothing needs no trial');
  let extra = null;
  for (const e of EXTRAS[v.speaks]) {
    const a = await one(HARD, SMALL, e);
    if (a.why === 'refused') continue;
    if (a.why && a.why !== 'empty') return no(a.why, { out: a.out });
    extra = e;
    proven = true;
    break;
  }
  if (!extra) return no('refused');
  const answers = [];
  let most = PLAIN;
  for (let n = 0; n < 6 && answers.length < 3; n++) {
    const a = await one(TALK, most, extra);
    if (a.why === 'empty' && most === PLAIN) { most = THINKS; answers.length = 0; continue; }      // it thought until nothing was left
    if (a.why) return no(a.why, { out: a.out });
    const text = spoken(a.text);
    answers.push({ text, ms: a.ms, dollars: cost(price, a), bad: check(text, MILLER, MILLER.moments.greet) });
  }
  const ms = answers.map((a) => a.ms).sort((a, b) => a - b);
  return { ok: true, dollars, answers, what: { price, out, most, extra, holds: true, on: new Date(now).toISOString().slice(0, 10), from, ms } };
}
export const WHYS = { key: 'the gateway doesn\'t take the key', full: 'the gateway says that it is too much, or that there is no money left there', refused: 'the gateway doesn\'t know this model, or takes no such request', slow: 'no answer in 45 seconds', broken: 'the gateway failed, or didn\'t say what it counted', leak: 'an answer had a key in it', empty: 'only empty answers came', limit: 'the model minds no limit: it went on past it and was cut off, so nobody could say beforehand what an answer costs', dear: 'an answer cost more than its length and the price allow, so the price isn\'t the right one', day: 'your limit for today leaves no room for the next question', book: 'the cost can\'t be written into your book' };
