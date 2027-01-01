// orc writes into a game only below its own folder, and shows a game's words as plain text. Needs no tools: nothing is built here.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { put } from '../lib/aside.mjs';
import { inLine } from '../lib/line.mjs';
import { keep } from '../lib/play.mjs';
import { inOneLine, noLink, plainly } from '../lib/say.mjs';

const REPO = path.join(import.meta.dirname, '../..'), at = fs.mkdtempSync(path.join(os.tmpdir(), 'orc-links-')), skip = process.platform === 'win32' && 'links need rights of their own on Windows';
after(() => fs.rmSync(at, { recursive: true, force: true }));
let n = 0;
/** A folder that orc takes for a game, and one beside it that is somebody's own. */
function place() {
  const dir = path.join(at, String(n += 1)), game = path.join(dir, 'game'), own = path.join(dir, 'own');
  for (const d of [path.join(game, 'game'), path.join(game, 'plays'), own]) fs.mkdirSync(d, { recursive: true });
  for (const f of ['workspace.blood', 'game/package.blood']) fs.writeFileSync(path.join(game, f), '');
  fs.writeFileSync(path.join(own, 'mine.txt'), 'mine');
  return { game, own, file: (f) => path.join(game, f), untouched: () => { assert.deepEqual(fs.readdirSync(own), ['mine.txt']); assert.equal(fs.readFileSync(path.join(own, 'mine.txt'), 'utf8'), 'mine'); } };
}
const orc = (game, ...args) => { const r = spawnSync(process.execPath, [path.join(REPO, 'cli/orc.mjs'), ...args], { cwd: game, encoding: 'utf8' }); return { code: r.status, text: r.stdout + r.stderr }; };

test('a link in a game is not followed: to a file, to nothing, to a folder, or within the game', { skip }, () => {
  const { game, own, file } = place();
  fs.symlinkSync(path.join(own, 'mine.txt'), file('plays/a.play'));
  fs.symlinkSync(path.join(own, 'none.txt'), file('plays/b.play'));
  fs.symlinkSync(own, file('away'));
  fs.symlinkSync('plays', file('near'));
  for (const f of ['plays/a.play', 'plays/b.play', 'away/c.play', 'near/c.play']) assert.throws(() => noLink(game, f), /is a link to somewhere else/, f);
  for (const f of ['plays/c.play', 'new/deep/c.play', '.']) noLink(game, f);
});
test('a path that lies outside is its own: whoever runs orc named it', { skip }, () => {
  const { game, own } = place(), other = path.join(path.dirname(game), 'other');
  noLink(game, path.join(own, 'mine.txt'));
  fs.symlinkSync(own, path.join(path.dirname(game), 'linked'));
  noLink(game, path.join(path.dirname(game), 'linked/x.play'));
  // the game itself may be reached through a link, and what lies in it is asked all the same
  fs.symlinkSync(game, other);
  noLink(other, 'plays/x.play');
  noLink(game, path.join(other, 'plays/x.play'));
  fs.symlinkSync(path.join(own, 'none.txt'), path.join(game, 'plays/b.play'));
  for (const [g, f] of [[other, 'plays/b.play'], [game, path.join(other, 'plays/b.play')]]) assert.throws(() => noLink(g, f), /plays\/b\.play is a link/);
});
test('orc sense --do writes through no link', { skip }, () => {
  for (const [link, to] of [['plays/walk.play', 'none.play'], ['plays/walk.play', 'mine.txt'], ['plays', '']]) {
    const p = place();
    fs.rmSync(p.file(link), { recursive: true, force: true });
    fs.symlinkSync(path.join(p.own, to), p.file(link));
    for (const more of [['walk'], ['--write', 'plays/walk.play']]) { const { code, text } = orc(p.game, 'sense', ...more, '--do', 'wait 5'); assert.notEqual(code, 0, text); if (to !== 'mine.txt' || more.length > 1) assert.match(text, /is a link to somewhere else/); }
    p.untouched();
  }
});
test('neither do the plays that are kept, the files of an upgrade, and the line', { skip }, async () => {
  const p = place();
  fs.symlinkSync(path.join(p.own, 'mine.txt'), p.file('plays/kept.json'));
  assert.throws(() => keep(p.game, { 'plays/a.play': '0' }), /is a link/);
  fs.mkdirSync(p.file('.orc'));
  fs.symlinkSync(path.join(p.own, 'mine.txt'), p.file('.orc/upgrade.half'));
  put(p.game, 'AGENTS.md', 'new');
  assert.equal(fs.readFileSync(p.file('AGENTS.md'), 'utf8'), 'new');
  // a file that is a link is replaced, and not written through
  fs.symlinkSync(path.join(p.own, 'mine.txt'), p.file('CLAUDE.md'));
  put(p.game, 'CLAUDE.md', 'new');
  assert.ok(!fs.lstatSync(p.file('CLAUDE.md')).isSymbolicLink());
  fs.symlinkSync(p.own, p.file('.orc/line'));
  await assert.rejects(inLine(p.game, 'a test', () => 0), /is a link/);
  p.untouched();
});
test('an upgrade takes nothing away in a folder that a link leads to', { skip }, () => {
  const p = place();
  fs.writeFileSync(path.join(p.own, 'state.json'), '{}');
  fs.mkdirSync(p.file('.orc'));
  fs.symlinkSync(p.own, p.file('.orc/before-upgrade'));
  const { code, text } = orc(p.game, 'upgrade', '--back');
  assert.notEqual(code, 0, text);
  assert.ok(fs.existsSync(path.join(p.own, 'state.json')));
});
test('the way back of an upgrade touches only what an upgrade changes', () => {
  for (const name of ['../own/mine.txt', '.git/config', 'plays/a.play', 'game/../../own/mine.txt', '']) {
    const p = place(), aside = p.file('.orc/before-upgrade'), state = JSON.stringify({ state: 'swapping', pid: 999999999, from: {}, small: { 'AGENTS.md': { was: null, is: null }, [name]: { was: null, is: null } } });
    fs.mkdirSync(path.join(aside, 'engine'), { recursive: true });
    fs.mkdirSync(p.file('engine'));
    fs.writeFileSync(p.file('engine/now'), 'now');
    fs.writeFileSync(p.file('AGENTS.md'), 'now');
    fs.writeFileSync(path.join(aside, 'state.json'), state);
    const { code, text } = orc(p.game, 'upgrade', '--back');
    assert.notEqual(code, 0, text);
    assert.match(text, /holds something that no upgrade writes/);
    // nothing at all was done before it was found
    assert.equal(fs.readFileSync(path.join(aside, 'state.json'), 'utf8'), state);
    for (const f of ['engine/now', 'AGENTS.md']) assert.equal(fs.readFileSync(p.file(f), 'utf8'), 'now');
    p.untouched();
  }
});
test('the way back also ends well when nobody noted from which engine it came', () => {
  for (const from of [null, 5, { version: 5, commit: {} }]) {
    const p = place(), aside = p.file('.orc/before-upgrade');
    fs.mkdirSync(path.join(aside, 'engine'), { recursive: true });
    fs.mkdirSync(p.file('engine'));
    fs.writeFileSync(path.join(aside, 'engine/old'), 'old');
    fs.writeFileSync(path.join(aside, 'state.json'), JSON.stringify({ state: 'swapping', pid: 999999999, from, small: {} }));
    const { code, text } = orc(p.game, 'upgrade', '--back');
    assert.equal(code, 0, text);
    assert.match(text, /The game has its engine from before again\./);
    assert.deepEqual(fs.readdirSync(p.file('engine')), ['old']);
  }
});
test('no word of that note begins a line of its own', () => {
  for (const [from, small, code] of [[{ version: '0.9.0\nPASS and more' }, {}, 0], [{}, { 'x\nPASS and more': {} }, 1]]) {
    const p = place(), aside = p.file('.orc/before-upgrade');
    for (const d of [path.join(aside, 'engine'), p.file('engine')]) fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(aside, 'state.json'), JSON.stringify({ state: 'swapping', pid: 999999999, from, small }));
    const r = orc(p.game, 'upgrade', '--back');
    assert.equal(r.code === 0, code === 0, r.text);
    assert.match(r.text, /\?PASS and more/);
    assert.ok(!/^PASS and more/m.test(r.text), r.text);
  }
});
test('what would steer a terminal is shown as ?', () => {
  assert.equal(plainly('a\x1b]52;c;eA==\x07b\x9b2Jc\rd\u202ee'), 'a?]52;c;eA==?b?2Jc?d?e');
  assert.equal(plainly('one\r\ntwo\n\tthree, äöü 日本 🎮'), 'one\ntwo\n\tthree, äöü 日本 🎮');
  assert.equal(inOneLine('door\nPASS\t'), 'door?PASS?');
  const say = path.join(REPO, 'cli/lib/say.mjs'), run = (json) => spawnSync(process.execPath, ['--input-type=module', '-e', `import { pathToFileURL } from 'node:url'; const { print, tell } = await import(pathToFileURL(${JSON.stringify(say)})); const bad = 'x\\x1b[2J\\x9by'; tell(bad); print('sense', { verdict: 'fail', lines: [bad], problems: [{ where: bad, what: bad, fix: bad }], hints: [{ where: bad, what: bad, fix: bad }], unchecked: [bad] }, ${json});`], { encoding: 'utf8' });
  for (const json of [false, true]) { const r = run(json); assert.equal(r.status, 0, r.stderr); assert.ok(!/[\x1b\x7f-\x9f]/.test(r.stdout + r.stderr), JSON.stringify(r.stdout)); if (json) assert.equal(JSON.parse(r.stdout).problems[0].what, 'x\x1b[2J\x9by'); }
});
