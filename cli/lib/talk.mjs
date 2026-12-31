// orc talk: the voices of people in a game, as far as they are the user's own affair: keys, the limit for a day, what is
// missing. All of it lies outside the game.
import { cardsOf } from './cards.mjs';
import { GATEWAYS, known, namesOf, voiceOf, way } from './gateways.mjs';
import { findGame } from './project.mjs';
import { Purse, dropKeys, keepKeys, keepKnown, keysOf, knownVoices, letGame, voicesFolder } from './purse.mjs';
import { options, stopped } from './say.mjs';
import { WHYS, forecast, priceOf, readPrice, tryVoice } from './try-voice.mjs';
import { standIn, voiceIn } from './voices.mjs';

export const help = `orc talk [--json]                      which voice speaks for this game's people here, and what is missing for it
orc talk key GATEWAY                   keeps your key for a gateway: it asks for it and doesn't show what you type
orc talk key GATEWAY --forget          takes it away again
orc talk try [--yes] [--price IN,OUT]  tries this game's voice once, and lets this game speak with it
  Needed once after "voice" or "reserve" changed, and every 30 days. It looks up the price, says what trying costs, usually and at the very worst, and
  asks. Then it asks the voice up to nine small questions of its own, nothing out of your game, and says what an answer costs, how long it takes, and
  whether the limit for an answer holds. --yes is the yes of the person whose money it is, given before:
  an agent asks them first, with both sums, and never gives it by itself. --price 1.40,4.40 is dollars for a million tokens in and out, for a gateway
  without a public price list: look at its own page.
orc talk limit DOLLARS                 the most that all games together may spend on voices in a day; 1 until you say otherwise
  Which voice it is stands in the game, in talk/settings.json: {"voice": "neon/glm-5-4", "reserve": "neon/glm-5-3-flash"}.
  The first word names the gateway, the rest is the model as that gateway calls it. "pretend" needs nothing and costs nothing.
  Gateways: ${Object.keys(GATEWAYS).join(', ')}.
  Your key never lies in a game, and orc never shows it. If it is in the surroundings (${Object.values(GATEWAYS).filter((g) => g.key).slice(0, 3).map((g) => g.key).join(', ')}, ..), that one is used.
  Two of them need a second value beside the key: NEON_AI_GATEWAY_BASE_URL, without /v1 at its end, and CLOUDFLARE_ACCOUNT_ID.
  Never write a key behind a command: it would stay in your terminal's history.
  Key, limit and the yes to a trial are the person's. An agent never asks for a key, and asks the person before it changes the limit.`;

const gatewayOf = (id) => {
  if (!id || !Object.hasOwn(GATEWAYS, id)) throw stopped(id ? `there is no gateway called ${id.slice(0, 40)}` : 'it does not say which gateway', `There are: ${Object.keys(GATEWAYS).join(', ')}.`);
  if (!GATEWAYS[id].key) throw stopped(`${id} runs on this computer and needs no key`, 'Start it, and write its model into talk/settings.json.');
  return GATEWAYS[id];
};
/** A limit in words: "1 dollar", "2.5 dollars". */
const dollars = (n) => `${n} dollar${n === 1 ? '' : 's'}`;
const money = (d) => (d >= 1 ? `${d.toFixed(2)} dollars` : d >= 0.01 ? `${(d * 100).toFixed(1)} cents` : 'less than a cent');
/** Yes only for a y, and only for a whole line of it: whoever just presses Enter has said no, and so has a terminal that goes away. */
export async function yes(question, { input, out }) {
  out.write(`${question} [y/N] `);
  input.setEncoding('utf8');
  const line = await new Promise((done) => {
    let so = '';
    const end = (x) => { input.off('data', on); input.off('end', gone); input.off('error', gone); input.pause(); done(x); };
    const gone = () => end(''), on = (some) => { so += some; const at = so.search(/[\r\n]/); if (at >= 0) end(so.slice(0, at)); };
    input.on('data', on);
    input.on('end', gone);
    input.on('error', gone);
    input.resume();
  });
  return /^y(es)?$/i.test(line.trim());
}
async function attempt({ named, folder, purse, input = process.stdin, out = process.stderr, instead = standIn() }) {
  const game = findGame(), { settings, problems } = voiceIn(game, { folder });
  if (problems.length) return { verdict: 'fail', problems, lines: [] };
  if (settings.voice === 'pretend') return { verdict: 'pass', lines: ['The voice of this game only pretends: there is nothing to try. Another one stands in talk/settings.json: {"voice": "neon/glm-5-4"}'], unchecked: ['how a real voice would sound'] };
  const each = [settings.voice, settings.reserve].filter(Boolean).map((n) => voiceOf(n, instead)), paid = each.filter((v) => !v.free);
  if (!paid.length) return { verdict: 'pass', lines: [`${settings.voice} runs on this computer and costs nothing, so it needs no trial and no permission: orc open`], unchecked: ['whether it is running, and how it speaks'] };
  for (const v of paid) if (namesOf(v).some((n) => !keysOf(v, v.id, folder)[n])) throw stopped(`there is no key for ${v.id} on this computer`, `Run: orc talk key ${v.id}`);
  let byHand = null;
  if (named.price !== undefined) { byHand = readPrice(named.price); if (!byHand) throw stopped(`--price ${named.price} is no price`, 'Dollars for a million tokens in and out, for example: --price 1.40,4.40'); if (paid.length > 1) throw stopped('--price goes with one voice only', 'Take "reserve" out for the moment, try, and then try both.'); }
  const fresh = paid.filter((v) => byHand || !known(knownVoices(folder), v.name)), plans = [];
  for (const v of fresh) {
    const p = byHand ? { price: byHand, out: 131072, from: 'written by hand' } : await priceOf(v, instead);
    if (p.why) throw stopped(p.why, p.by === 'hand' ? 'Look at the gateway\'s own page, and write: orc talk try --price IN,OUT, in dollars for a million tokens.' : 'Look at its list of models. The name stands behind the first / in talk/settings.json.');
    plans.push({ v, ...p, ...forecast(p) });
  }
  let limit, spent;
  try { limit = purse.limit(); spent = purse.spent(); } catch { throw stopped('the book of voices can\'t be read, so nothing is asked', `Look into ${folder}.`); }
  const usual = plans.reduce((n, p) => n + p.usual, 0), most = plans.reduce((n, p) => n + p.most, 0), told = [
    ...plans.map((p) => `${p.v.name}: ${p.price[0]} dollars for a million tokens in, ${p.price[1]} out (${p.from})`),
    ...(plans.length ? [`Trying costs about ${money(usual)}. At the very worst ${money(most)}, if a model minds no limit at all; then it is refused.${spent + most > limit ? ` That worst case alone could go past your limit of ${dollars(limit)} for today: only a yes to this allows it.` : ''}`] : []),
    `Then this game may speak with ${paid.map((v) => v.name).join(' and ')} on this computer, for at most ${dollars(limit)} a day with all your games together (${spent.toFixed(4)} counted today so far). What a player types goes to that gateway.`];
  if (plans.length && spent + usual > limit) throw stopped(`today's limit of ${dollars(limit)} leaves no room for it`, 'Tomorrow there is room again, or: orc talk limit DOLLARS');
  if (!named.yes) {
    const ask = { verdict: 'void', lines: told, usual, most, problems: [{ where: 'orc talk try', what: 'nobody said yes, so nothing was asked and nothing spent', fix: 'Show both sums to the person whose key and money it is. Only when they have said yes to them: orc talk try --yes. That yes is never an agent\'s own.' }] };
    if (!input.isTTY) return ask;
    out.write(`${told.join('\n')}\n`);
    if (!await yes('Shall it?', { input, out })) return { ...ask, lines: [] };
  }
  const lines = named.yes || !input.isTTY ? told : [], tried = [];
  /** What the book has now, with all that was booked, and what follows from it. */
  const booked = () => { let sum; try { sum = purse.spent(); } catch { return { line: `Your book can't be read any more, so nobody is asked for money until it can. Look into ${folder}.` }; } return { booked: Number((sum - spent).toFixed(6)), today: Number(sum.toFixed(6)), limit, line: `Your book has ${sum.toFixed(4)} of ${dollars(limit)} for today now, ${(sum - spent).toFixed(4)} of them since this trial began. That is the dearest each question could have been; what you really pay is less.${sum >= limit ? ' That is your limit or more: no voice that costs money is asked any more today.' : ''}` }; };
  for (const { v, ...p } of plans) {
    const r = await tryVoice(v, keysOf(v, v.id, folder), p, { take: (d) => purse.take(d), more: (d) => purse.more(d) });
    if (!r.ok) { const { line, ...now } = booked(); return { verdict: 'fail', lines: [...lines, line], ...now, problems: [{ where: v.name, what: `it can't speak: ${WHYS[r.why]}`, fix: r.why === 'key' ? `Look at the key at the gateway, and run: orc talk key ${v.id}` : r.why === 'limit' || r.why === 'refused' ? 'Take another model.' : r.why === 'dear' ? 'Look at the gateway\'s own page for the price, and write: orc talk try --price IN,OUT' : r.why === 'day' ? 'Tomorrow there is room again, or: orc talk limit DOLLARS' : 'Try again a little later.' }] }; }
    keepKnown(v.name, r.what, folder);
    const ms = r.what.ms, each1 = r.answers.reduce((n, a) => n + a.dollars, 0) / r.answers.length;
    tried.push({ voice: v.name, ...r.what, dollars: r.dollars, answers: r.answers });
    lines.push(`${v.name}: the limit holds. An answer took ${(ms[0] / 1000).toFixed(1)} to ${(ms.at(-1) / 1000).toFixed(1)} s, and 1,000 like these cost about ${money(each1 * 1000)}. Trying cost ${money(r.dollars)}.`, ...r.answers.map((a) => `  "${a.text}"${a.bad ? `  (would be thrown away: ${a.bad})` : ''}`));
    if (ms.at(-1) > 4000) lines.push('  That is slow: a call is given up after 5 s, and then the reserve or the written line speaks.');
  }
  letGame(game, settings, folder);
  const { line, ...now } = booked();
  return { verdict: 'pass', ...(plans.length && now), lines: [...lines, ...(plans.length ? [line] : []), 'This game may speak with it now: orc open. If that runs already, begin it anew.'], tried, unchecked: ['whether the gateway charges what its list says: look at its own page now and then'] };
}
/** So long nothing may come any more, in ms, before the terminal shows again what is typed: a long paste comes in pieces. */
const QUIET = 80;
/** What a terminal puts around something pasted. */
const PASTED = ['\u001b[200~', '\u001b[201~'];
/** What somebody types or pastes, one line for each of `names`, without showing any of it: { NAME: line }. All of them in one go: the terminal shows nothing
 *  from before the first question until after the last answer, also when several lines are pasted at once. */
function hidden(names, input, out) {
  const got = {};
  let line = '', then = null, wait;
  return new Promise((done, fail) => {
    const end = () => {
      clearTimeout(wait);
      input.off('data', on); input.off('end', gone); input.off('error', gone);
      try { input.setRawMode(false); } catch { /* the terminal is gone, and with it what it could show */ }
      input.pause();
      then();
    };
    /** What still comes after the last answer is read and thrown away, unseen, until it is quiet. */
    const last = (what) => { then = what; wait = setTimeout(end, QUIET); };
    const no = () => fail(stopped('nothing was kept', 'Run it again when you have what it asks for.')), stop = () => { out.write('\n'); last(no); };
    const gone = () => { then ??= no; end(); }, ask = () => out.write(`${names[Object.keys(got).length]}: `);
    const on = (some) => {
      if (then) { wait.refresh(); return undefined; }
      for (const c of some) {
        if (c === '\u0003' || c === '\u0004') return stop();
        if (c === '\r' || c === '\n') {
          // Enter alone, or the second sign of a line's end
          if (!line.trim()) { line = ''; continue; }
          got[names[Object.keys(got).length]] = line.trim();
          line = '';
          out.write('\n');
          if (Object.keys(got).length === names.length) return last(() => done(got));
          ask();
        } else line = c === '\u007f' || c === '\b' ? line.slice(0, -1) : line + c;
        for (const p of PASTED) if (line.endsWith(p)) line = line.slice(0, -p.length);
      }
      return undefined;
    };
    input.setRawMode(true);
    input.setEncoding('utf8');
    input.on('data', on);
    input.once('end', gone);
    input.once('error', gone);
    input.resume();
    ask();
  });
}

async function key(plain, forget, { input = process.stdin, out = process.stderr, folder = voicesFolder() } = {}) {
  const [id, ...more] = plain, g = gatewayOf(id);
  if (more.length) throw stopped('a key never goes behind a command: it would stay in the history of your terminal', `Make a new one at the gateway, since this one was written there, and run: orc talk key ${id}`);
  if (forget) return { verdict: 'pass', lines: [dropKeys(id, folder) ? `The key for ${id} is gone from this computer. At the gateway it still counts until you take it back there.` : `There was no key for ${id} here.`] };
  const names = namesOf(g).reverse(), got = input.isTTY ? await hidden(names, input, out) : {};
  if (!input.isTTY) {
    const parts = [];
    for await (const p of input) parts.push(p);
    const lines = Buffer.concat(parts.map((p) => Buffer.from(p))).toString('utf8').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    // either NAME=VALUE for each, in any order, or the only one there is
    for (const l of lines) { const m = /^(?:export\s+)?([A-Z_][A-Z0-9_]*)=["']?(.*?)["']?$/.exec(l); if (m && names.includes(m[1])) [, , got[m[1]]] = m; else if (names.length === 1 && lines.length === 1) got[names[0]] = l; }
  }
  const none = names.filter((n) => !got[n]);
  if (none.length) throw stopped(`${none.join(' and ')} ${none.length > 1 ? 'are' : 'is'} missing`, `Run orc talk key ${id} in a terminal and paste what it asks for, or hand in lines like ${names.map((n) => `${n}=..`).join(' and ')}.`);
  if (names.some((n) => /[\s\u0000-\u001f\u007f]/.test(got[n]) || got[n].length > 4000)) throw stopped('that is no key: it has spaces or signs that can\'t be seen', 'Copy it again, whole and alone.');
  if (!way({ ...g, id }, got)) throw stopped(`the address isn't one of ${id}`, `${names.filter((n) => n !== g.key).join(' and ')} comes from the gateway's own page. Nothing was kept.`);
  keepKeys(id, got, folder);
  return { verdict: 'pass', lines: [`The key for ${id} is kept, outside every game and only for you. No game can use it before you say so: orc talk try, in the game's folder.`] };
}

export async function talk(argv, more = {}) {
  const { named, plain } = options(argv, { forget: false, yes: false, price: true }), [what, ...rest] = plain, folder = more.folder ?? voicesFolder(), purse = new Purse(folder);
  if (named.forget && what !== 'key') throw stopped('--forget goes only with key', 'For example: orc talk key neon --forget');
  for (const n of ['yes', 'price']) if (named[n] && what !== 'try') throw stopped(`--${n} goes only with try`, 'For example: orc talk try --yes');
  if (what === 'try') { if (rest.length) throw stopped('try takes no name', 'Which voice it is stands in talk/settings.json.'); return attempt({ ...more, named, folder, purse }); }
  if (what === 'key') return key(rest, !!named.forget, { ...more, folder });
  if (what === 'limit') {
    const most = /^\d+(\.\d{1,2})?$/.test(rest[0] ?? '') ? Number(rest[0]) : NaN;
    if (rest.length !== 1 || !(most <= 100)) throw stopped('a limit is a number of dollars from 0 to 100', 'For example: orc talk limit 2');
    purse.setLimit(most);
    return { verdict: 'pass', limit: most, lines: [`From now on all games together may spend ${dollars(most)} a day on voices on this computer. 0 is none at all.`] };
  }
  if (what) throw stopped(`talk knows no "${what.slice(0, 40)}"`, 'There are: orc talk, orc talk try, orc talk key GATEWAY, orc talk limit DOLLARS. See: orc help talk');
  const game = findGame(), v = voiceIn(game, { folder }), { cards, problems } = cardsOf(game), people = Object.keys(cards), all = [...v.problems, ...problems];
  let spent = null, limit = null;
  try { spent = purse.spent(); limit = purse.limit(); } catch { all.push({ where: 'the book of voices', what: 'it can\'t be read, so no voice that costs money is asked', fix: `Look into ${folder}.` }); }
  const { voice, reserve } = v.settings;
  return {
    verdict: all.length ? 'fail' : 'pass', problems: all, voice, ...(reserve && { reserve }), ready: v.ready || voice === 'pretend', people, ...(spent !== null && { spent: Number(spent.toFixed(4)), limit }), hints: v.missing.map((m) => ({ where: voice, ...m })),
    lines: [voice === 'pretend' ? 'The voice only pretends: no key, no net, no cost.' : `Voice: ${voice}${reserve ? `, and ${reserve} when it can't` : ''}. ${v.ready ? 'It may speak in orc open.' : 'It doesn\'t speak yet, and orc open pretends.'}`, `Cards in talk/: ${people.join(', ') || 'none'}`, ...(spent === null ? [] : [`Counted for voices today, all games together: ${spent.toFixed(4)} of ${dollars(limit)}. Each answer counts as the dearest that it could have been, so you really pay less.`])],
    unchecked: voice === 'pretend' ? ['how a real voice would sound'] : ['whether the key is still good, and what the voice says: orc open shows it'],
  };
}
