// orc talk: the voices of people in a game, as far as they are the user's own affair: keys, the limit for a day, what is
// missing. All of it lies outside the game.
import { cardsOf } from './cards.mjs';
import { GATEWAYS, namesOf, way } from './gateways.mjs';
import { findGame } from './project.mjs';
import { Purse, dropKeys, keepKeys, keysOf, voicesFolder } from './purse.mjs';
import { options, stopped } from './say.mjs';
import { voiceIn } from './voices.mjs';

export const help = `orc talk [--json]                      which voice speaks for this game's people here, and what is missing for it
orc talk key GATEWAY                   keeps your key for a gateway: it asks for it and doesn't show what you type
orc talk key GATEWAY --forget          takes it away again
orc talk limit DOLLARS                 the most that all games together may spend on voices in a day; 1 until you say otherwise
  Which voice it is stands in the game, in talk/settings.json: {"voice": "neon/glm-5-4", "reserve": "neon/glm-5-3-flash"}.
  The first word names the gateway, the rest is the model as that gateway calls it. "pretend" needs nothing and costs nothing.
  Gateways: ${Object.keys(GATEWAYS).join(', ')}.
  Your key never lies in a game, and orc never shows it. If it is in the surroundings (${Object.values(GATEWAYS).filter((g) => g.key).slice(0, 3).map((g) => g.key).join(', ')}, ..), that one is used.
  Never write a key behind a command: it would stay in your terminal's history.`;

const gatewayOf = (id) => {
  if (!id || !Object.hasOwn(GATEWAYS, id)) throw stopped(id ? `there is no gateway called ${id.slice(0, 40)}` : 'it does not say which gateway', `There are: ${Object.keys(GATEWAYS).join(', ')}.`);
  if (!GATEWAYS[id].key) throw stopped(`${id} runs on this computer and needs no key`, 'Start it, and write its model into talk/settings.json.');
  return GATEWAYS[id];
};
/** One line from whoever sits there, without showing it; or the next line of what is handed in. */
async function hidden(what, input, out) {
  if (!input.isTTY) return null;
  out.write(`${what}: `);
  input.setRawMode(true);
  input.resume();
  input.setEncoding('utf8');
  try {
    let line = '';
    for await (const some of input) {
      for (const c of some) {
        if (c === '\u0003') throw stopped('nothing was kept', 'Run it again when you have the key.');
        if (c === '\r' || c === '\n') return line.trim();
        line = c === '\u007f' || c === '\b' ? line.slice(0, -1) : line + c;
      }
    }
    return line.trim();
  } finally { input.setRawMode(false); input.pause(); out.write('\n'); }
}

async function key(plain, forget, { input = process.stdin, out = process.stderr, folder = voicesFolder() } = {}) {
  const [id, ...more] = plain, g = gatewayOf(id);
  if (more.length) throw stopped('a key never goes behind a command: it would stay in the history of your terminal', `Make a new one at the gateway, since this one was written there, and run: orc talk key ${id}`);
  if (forget) return { verdict: 'pass', lines: [dropKeys(id, folder) ? `The key for ${id} is gone from this computer. At the gateway it still counts until you take it back there.` : `There was no key for ${id} here.`] };
  const names = namesOf(g).reverse(), got = {};
  if (input.isTTY) for (const n of names) got[n] = await hidden(n, input, out);
  else {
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
  const { named, plain } = options(argv, { forget: false }), [what, ...rest] = plain, folder = more.folder ?? voicesFolder(), purse = new Purse(folder);
  if (named.forget && what !== 'key') throw stopped('--forget goes only with key', 'For example: orc talk key neon --forget');
  if (what === 'key') return key(rest, !!named.forget, { ...more, folder });
  if (what === 'limit') {
    const dollars = /^\d+(\.\d{1,2})?$/.test(rest[0] ?? '') ? Number(rest[0]) : NaN;
    if (rest.length !== 1 || !(dollars <= 100)) throw stopped('a limit is a number of dollars from 0 to 100', 'For example: orc talk limit 2');
    purse.setLimit(dollars);
    return { verdict: 'pass', limit: dollars, lines: [`From now on all games together may spend ${dollars} dollars a day on voices on this computer. 0 is none at all.`] };
  }
  if (what) throw stopped(`talk knows no "${what.slice(0, 40)}"`, 'There are: orc talk, orc talk key GATEWAY, orc talk limit DOLLARS. See: orc help talk');
  const game = findGame(), v = voiceIn(game, { folder }), { cards, problems } = cardsOf(game), people = Object.keys(cards), all = [...v.problems, ...problems];
  let spent = null, limit = null;
  try { spent = purse.spent(); limit = purse.limit(); } catch { all.push({ where: 'the book of voices', what: 'it can\'t be read, so no voice that costs money is asked', fix: `Look into ${folder}.` }); }
  const { voice, reserve } = v.settings;
  return {
    verdict: all.length ? 'fail' : 'pass', problems: all, voice, ...(reserve && { reserve }), ready: v.ready || voice === 'pretend', people, ...(spent !== null && { spent: Number(spent.toFixed(4)), limit }), hints: v.missing.map((m) => ({ where: voice, ...m })),
    lines: [voice === 'pretend' ? 'The voice only pretends: no key, no net, no cost.' : `Voice: ${voice}${reserve ? `, and ${reserve} when it can't` : ''}. ${v.ready ? 'It may speak in orc open.' : 'It doesn\'t speak yet, and orc open pretends.'}`, `Cards in talk/: ${people.join(', ') || 'none'}`, ...(spent === null ? [] : [`Counted for voices today, all games together: ${spent.toFixed(4)} of ${limit} dollars. Each answer counts as the dearest that it could have been, so you really pay less.`])],
    unchecked: voice === 'pretend' ? ['how a real voice would sound'] : ['whether the key is still good, and what the voice says: orc open shows it'],
  };
}
