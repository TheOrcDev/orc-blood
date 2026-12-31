// The gateways that can speak for people in a game, and one adapter for each form of request, not for each company.
// `fetch` of Node and nothing else. Nothing is logged here, and what a gateway says when it fails is never handed on: it may
// hold details of somebody's account. A key is handed in; nothing here reads a file or the environment.

// `speaks`: the form of the request. `most`: what the field is called that holds an answer back. `key`: the name of the key, and in
// `address` {NAME} is a part of the address that comes with it. `fits`: the only addresses that may get the key. `free`: a model on this computer.
export const GATEWAYS = {
  neon: { speaks: 'chat', address: '{NEON_AI_GATEWAY_BASE_URL}/v1', fits: /^https:\/\/[a-z0-9.-]+\.neon\.tech\/v1$/, key: 'NEON_AI_GATEWAY_TOKEN' },
  vercel: { speaks: 'chat', address: 'https://ai-gateway.vercel.sh/v1', key: 'AI_GATEWAY_API_KEY' },
  openrouter: { speaks: 'chat', address: 'https://openrouter.ai/api/v1', key: 'OPENROUTER_API_KEY' },
  cloudflare: { speaks: 'chat', address: 'https://api.cloudflare.com/client/v4/accounts/{CLOUDFLARE_ACCOUNT_ID}/ai/v1', fits: /^https:\/\/api\.cloudflare\.com\/client\/v4\/accounts\/[0-9a-f]{32}\/ai\/v1$/, key: 'CLOUDFLARE_API_TOKEN', head: { 'cf-aig-gateway-id': 'default', 'cf-aig-collect-log-payload': 'false' } },
  openai: { speaks: 'chat', address: 'https://api.openai.com/v1', key: 'OPENAI_API_KEY', most: 'max_completion_tokens', also: { store: false } },
  anthropic: { speaks: 'messages', address: 'https://api.anthropic.com/v1', key: 'ANTHROPIC_API_KEY' },
  gemini: { speaks: 'chat', address: 'https://generativelanguage.googleapis.com/v1beta/openai', key: 'GEMINI_API_KEY' },
  ollama: { speaks: 'chat', address: 'http://127.0.0.1:11434/v1', free: true },
  lmstudio: { speaks: 'chat', address: 'http://127.0.0.1:1234/v1', free: true },
};
/** What somebody else wrote, for a sentence in the terminal: nothing in it moves the cursor, clears the screen or turns the writing direction. */
export const shown = (x) => String(x).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '?').slice(0, 80);
export const LOCAL = /^http:\/\/127\.0\.0\.1:\d+(\/|$)/;
/** What belongs to a gateway's key: the key itself, and the parts of its address. */
export const namesOf = (g) => [...(g.key ? [g.key] : []), ...[...g.address.matchAll(/\{(\w+)\}/g)].map((m) => m[1])];

/** "neon/glm-5-4": the first word names the gateway, all behind it is the model as that gateway calls it. Throws a sentence.
 *  `instead`: the address of a stand-in on this computer, for tests. Nothing else is taken for one. */
export function voiceOf(name, instead = null) {
  const at = String(name).indexOf('/'), id = String(name).slice(0, Math.max(at, 0)), model = String(name).slice(at + 1);
  if (!Object.hasOwn(GATEWAYS, id)) throw Error(`"${shown(name)}" names no gateway. A voice is written like neon/glm-5-4; there are ${Object.keys(GATEWAYS).join(', ')}, and "pretend"`);
  if (!/^[\w@.:/+-]{1,120}$/.test(model)) throw Error(`"${shown(name)}" names no model behind its gateway`);
  const g = GATEWAYS[id];
  // A local server hands these on to its maker's computers, for money and with the player's words. Wherever the word stands: behind it may come a tag or a sum
  if (g.free && /cloud/i.test(model)) throw Error(`${name} doesn't run on this computer but in a cloud, and here nobody would count what it costs`);
  return { ...g, name: `${id}/${model}`, id, model, ...(instead && LOCAL.test(instead) && { address: `${instead.replace(/\/+$/, '')}/${id}`, fits: null, standIn: true }) };
}

/** Where to, and with what; null when a key is missing or the address isn't this gateway's. */
export function way(v, keys) {
  if (namesOf(v).some((n) => !keys[n])) return null;
  const address = v.address.replace(/\{(\w+)\}/g, (_, n) => keys[n].replace(/\/+$/, '')), token = v.free ? '' : keys[v.key];
  if (v.fits && !v.fits.test(address)) return null;
  // a key never goes over an open line, and to this computer itself only for a test
  if (v.free || v.standIn ? !LOCAL.test(address) : !address.startsWith('https://')) return null;
  return { address, token };
}

/** Some give a string and some a list of pieces. What a model thought is no part of its answer. */
const words = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.filter((p) => p?.type === 'text' && typeof p.text === 'string').map((p) => p.text).join('') : '');
/** The only settings of a model that go into a request, all about how much it thinks. They stand first, so they change nothing else. */
const MAY = ['reasoning_effort', 'thinking', 'output_config'], thinks = (x) => Object.fromEntries(Object.entries(x ?? {}).filter(([k]) => MAY.includes(k)));
const FORMS = {
  chat: {
    path: '/chat/completions',
    head: (token) => (token ? { authorization: `Bearer ${token}` } : {}),
    body: (v, q) => ({ ...thinks(q.extra), ...v.also, stream: true, stream_options: { include_usage: true }, model: v.model, [v.most ?? 'max_tokens']: q.most, messages: [{ role: 'system', content: q.system }, { role: 'user', content: q.said }] }),
    read: (j) => ({ text: words(j.choices?.[0]?.message?.content), in: j.usage?.prompt_tokens, out: j.usage?.completion_tokens, dollars: j.usage?.cost, failed: !!(j.error || j.choices?.[0]?.error) }),
    // one piece of an answer that comes bit by bit: `thought` is what one sees of the thinking
    piece: (j, a) => {
      const c = j.choices?.[0], d = c?.delta ?? {};
      a.text += words(d.content);
      a.thought += [d.reasoning, d.reasoning_content, d.thinking].find((x) => typeof x === 'string')?.length ?? 0;
      if (j.usage) Object.assign(a, { in: j.usage.prompt_tokens, out: j.usage.completion_tokens, dollars: j.usage.cost });
      if (j.error || c?.error) a.failed = true;
      if (c?.finish_reason) a.ended = true;
    },
  },
  messages: {
    path: '/messages',
    head: (token) => ({ 'x-api-key': token, 'anthropic-version': '2023-06-01' }),
    body: (v, q) => ({ ...thinks(q.extra), stream: true, model: v.model, max_tokens: q.most, system: q.system, messages: [{ role: 'user', content: q.said }] }),
    read: (j) => ({ text: words(j.content), in: (j.usage?.input_tokens ?? NaN) + (j.usage?.cache_read_input_tokens ?? 0) + (j.usage?.cache_creation_input_tokens ?? 0), out: j.usage?.output_tokens, failed: !!j.error }),
    piece: (j, a) => {
      if (j.type === 'message_start') Object.assign(a, FORMS.messages.read(j.message ?? {}), { text: '', failed: false });
      if (j.type === 'content_block_delta') { a.text += j.delta?.type === 'text_delta' ? j.delta.text ?? '' : ''; a.thought += j.delta?.thinking?.length ?? 0; }
      if (j.type === 'message_delta' && j.usage?.output_tokens !== undefined) a.out = j.usage.output_tokens;
      if (j.type === 'error') a.failed = true;
      if (j.type === 'message_stop') a.ended = true;
    },
  },
};
/** So long an answer may be as it comes over the line. */
const MOST_BYTES = 1 << 20;
export async function read(r) {
  const parts = [];
  let size = 0;
  for await (const p of r.body ?? []) { size += p.length; if (size > MOST_BYTES) throw Error('too long'); parts.push(p); }
  return JSON.parse(Buffer.concat(parts).toString('utf8'));
}

/** Letters after which an answer of so many tokens has surely gone past them. A token has four letters or so, and hardly ever more than eight. */
const past = (most) => most * 8 + 200;
/** An answer as it comes, bit by bit. One that goes past its length is cut off at once: { cut: true }. Whether the gateway then stops charging, no
 *  page says for all of them. */
async function listen(r, form, most, cut) {
  const a = { text: '', thought: 0, failed: false, ended: false }, reader = new TextDecoder();
  let rest = '', size = 0;
  const line = (l) => { const m = /^data:\s?(.*)$/.exec(l); if (m && m[1] && m[1] !== '[DONE]') form.piece(JSON.parse(m[1]), a); if (m?.[1] === '[DONE]') a.ended = true; };
  for await (const p of r.body ?? []) {
    size += p.length;
    const lines = (rest + reader.decode(p, { stream: true })).split(/\r?\n/);
    rest = lines.pop();
    lines.forEach(line);
    if (a.text.length + a.thought > past(most) || a.out > most + SLACK || size > MOST_BYTES) { cut(); return { cut: true }; }
  }
  if (rest) line(rest);
  if (!a.ended) a.failed = true;
  return a;
}
/** Tokens above its limit that a gateway may count for an answer that kept it. */
export const SLACK = 10;
/** Tokens of an answer when nobody knows how many a model may give at most. */
export const UNKNOWN = 131072;

/** One question to one model, always with a limit for the answer: { text, in, out, dollars, ms, why }. `why` is there when it didn't work, in one of our own words:
 *  key, full, refused (it can't take such a request), slow, broken, empty, leak, endless (cut off: it went past its limit). `q`: { system, said, most, extra }. */
export async function ask(v, keys, q, { wait = 5000, stop = null } = {}) {
  const to = way(v, keys), form = FORMS[v.speaks], from = performance.now(), done = (more) => ({ ms: Math.round(performance.now() - from), ...more });
  if (!to) return done({ why: 'key' });
  const hangup = new AbortController();
  try {
    // Node takes whole milliseconds only
    const over = AbortSignal.timeout(Math.max(1, Math.floor(wait))), signal = AbortSignal.any([over, hangup.signal, ...(stop ? [stop] : [])]);
    const r = await fetch(to.address + form.path, { method: 'POST', redirect: 'error', signal, headers: { 'content-type': 'application/json', ...form.head(to.token), ...v.head }, body: JSON.stringify(form.body(v, q)) });
    if (!r.ok) {
      await r.body?.cancel();
      return done({ why: r.status === 401 ? 'key' : [402, 403, 429, 529].includes(r.status) ? 'full' : [400, 404, 422].includes(r.status) ? 'refused' : 'broken' });
    }
    // one that can't come bit by bit comes whole
    const all = /event-stream/i.test(r.headers.get('content-type') ?? '') ? await listen(r, form, q.most, () => hangup.abort()) : form.read(await read(r));
    if (all.cut) return done({ why: 'endless', cut: true });
    const { failed, thought, ended, ...a } = all, counted = Number.isFinite(a.in) && Number.isFinite(a.out) && a.in >= 0 && a.out >= 0;
    if (!counted) { delete a.in; delete a.out; }
    if (!(Number.isFinite(a.dollars) && a.dollars >= 0)) delete a.dollars;
    const no = (why) => done({ ...a, text: undefined, why });
    if (failed) return no('broken');
    if (holds(a.text, v.free ? [] : [...namesOf(v).map((n) => keys[n]), new URL(to.address).host])) return no('leak');
    // What can't be counted can't be put into the book. This comes before `empty`, or an answer with nothing in it, not even a count, would pass for one that kept its limit
    if (!v.free && !counted) return no('broken');
    if (!a.text.trim()) return no('empty');
    return done(a);
  } catch (e) { return done(hangup.signal.aborted ? { why: 'endless', cut: true } : { why: e?.name === 'TimeoutError' || e?.name === 'AbortError' ? 'slow' : 'broken' }); }
}
/** Whether a text holds one of these, plainly, turned round, or in a form that is easily read back. */
export function holds(text, secrets) {
  return secrets.filter((s) => s && s.length >= 8).some((s) => [s, [...s].reverse().join(''), encodeURIComponent(s), ...['base64', 'base64url', 'hex'].map((f) => Buffer.from(s).toString(f).replace(/=+$/, '')), Buffer.from(s).toString('hex').toUpperCase()].some((x) => text.includes(x)));
}

const DAYS = 30;
/** What `orc talk try` found out about a voice, if it is whole and not too old: { price: [in, out], most, extra, on }. */
export function known(all, name, now = Date.now()) {
  const k = Object.hasOwn(all ?? {}, name) ? all[name] : null, age = now - Date.parse(k?.on);
  const good = k && Array.isArray(k.price) && k.price.length === 2 && k.price.every((p) => Number.isFinite(p) && p > 0) && k.holds === true && Number.isInteger(k.most) && k.most >= 40 && k.most <= 2000 && age > -864e5 && age < DAYS * 864e5;
  return good ? k : null;
}
/** The most that one answer can cost, in dollars. All text counts a token a byte: that is more than any model makes of it, with a third on top for
 *  what keeping a text for later may cost. */
export const worst = (price, most, bytes) => ((bytes + 300) * 1.35 * price[0] + (most + 50) * price[1]) / 1e6;
/** What it did cost. A gateway that tells dollars knows better than its price list. One that was cut off counts as much as it can have cost at most, with all
 *  `out` tokens that the model may give: some gateways go on charging after one hangs up. */
export const cost = (price, a, { bytes = 0, out = UNKNOWN } = {}) => (a.cut ? worst(price, out, bytes) : a.dollars) ?? (a.in === undefined ? 0 : (a.in * price[0] + a.out * price[1]) / 1e6);
