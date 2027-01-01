// What an agent reads first has to be true: every command is named, every link leads somewhere, every way in ends at AGENTS.md.
// The static checks need no tools; the bundled example play runs when `orc doctor --install` has brought Blood and LLVM.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { cardsOf } from '../lib/cards.mjs';
import { throwAway } from '../lib/cache.mjs';
import { wrong } from '../lib/tools.mjs';
import { readPlay } from '../web/play.js';

const repo = path.join(import.meta.dirname, '../..'), read = (f) => fs.readFileSync(path.join(repo, f), 'utf8'), SKILL = 'skills/orc-blood/SKILL.md', SKILL_DIR = path.dirname(SKILL);
const ORC = path.join(repo, 'cli/orc.mjs');
const commands = JSON.parse(spawnSync(process.execPath, [ORC, 'help', '--json'], { encoding: 'utf8' }).stdout).commands.map((c) => c.command);

function walkFiles(dir, base = dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walkFiles(p, base));
    else out.push(path.relative(base, p).split(path.sep).join('/'));
  }
  return out.toSorted();
}

test('CLAUDE.md and GEMINI.md only lead to AGENTS.md', () => {
  assert.equal(read('CLAUDE.md'), '@AGENTS.md\n');
  assert.equal(read('GEMINI.md'), '@./AGENTS.md\n');
});

test('the skill has the head that agents look for', () => {
  const [, head, body] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(read(SKILL)), is = Object.fromEntries(head.split('\n').map((l) => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 1).trim()]));
  assert.deepEqual(Object.keys(is), ['name', 'description', 'license']);
  assert.equal(is.name, path.basename(SKILL_DIR));
  assert.equal(is.license, 'MIT OR Apache-2.0');
  assert.ok(is.description.length <= 1024 && !/: |[<>]/.test(is.description), 'one plain line of YAML');
  assert.ok(body.split('\n').length < 250);
});

test('skill and llms.txt name every command of orc and no other', () => {
  assert.ok(commands.length >= 10);
  const skill = read(SKILL), rows = [...skill.matchAll(/^\| `(\w+)` \|/gm)].map((m) => m[1]).slice(1);      // the first is the table's head
  assert.deepEqual(rows.toSorted(), commands.toSorted());
  assert.deepEqual(/The commands are ([^.]*)\./.exec(read('llms.txt'))[1].split(/, | and /).toSorted(), commands.toSorted());
  const skillDocs = walkFiles(path.join(repo, SKILL_DIR)).filter((f) => f.endsWith('.md')).map((f) => `${SKILL_DIR}/${f}`);
  for (const f of [...skillDocs, 'llms.txt']) for (const [, c] of read(f).matchAll(/\borc(?:\.mjs)? ([a-z]+)\b/g)) if (c !== 'help') assert.ok(commands.includes(c), `${f} speaks of orc ${c}`);
});

test('the skill bundles references and examples, every link resolves, no file is orphaned, and .play docs parse', () => {
  const skill = read(SKILL), links = [...new Set([...skill.matchAll(/\]\(([^)#]+)/g)].map((m) => m[1]).filter((l) => !/^https?:\/\//.test(l)))];
  assert.ok(links.some((l) => l.startsWith('references/')), 'SKILL.md links references/');
  assert.ok(links.some((l) => l.startsWith('examples/')), 'SKILL.md links examples/');
  for (const l of links) assert.ok(fs.existsSync(path.join(repo, SKILL_DIR, l)), `broken skill link: ${l}`);
  const bundled = walkFiles(path.join(repo, SKILL_DIR)).filter((f) => f !== 'SKILL.md');
  for (const f of bundled) assert.ok(links.includes(f), `unlinked file in ${SKILL_DIR}: ${f}`);

  const examplePlay = read(`${SKILL_DIR}/examples/win.play`), play = readPlay(examplePlay);
  assert.deepEqual(play.wrong, []);
  assert.ok(play.orders.some((o) => o.kind === 'expect'), 'example play has an expect line');

  const cliRef = read(`${SKILL_DIR}/references/workflow-and-cli.md`);
  const syntaxBlock = /#### `\.play` syntax\n```text\n([\s\S]*?)```/.exec(cliRef)?.[1];
  assert.ok(syntaxBlock, 'workflow-and-cli.md has a .play syntax block');
  const parsed = readPlay(syntaxBlock);
  assert.deepEqual(parsed.wrong, [], JSON.stringify(parsed.wrong));
  assert.ok(parsed.orders.some((o) => o.point !== null), '.play syntax block exercises point');
});

const missingTools = ['blood', 'llvm'].filter((p) => wrong(p));
for (const [example, its] of [['minimal-game', 'win'], ['live-sound', 'live-sound'], ['talking-person', 'talking-person'], ['door-key-person', 'door-key-person'], ['pause', 'pause']]) test(`the bundled skill example ${example} compiles and its ${its}.play passes`, { skip: missingTools.length ? `needs orc doctor --install (${missingTools.join(', ')})` : false }, () => {
  const at = fs.mkdtempSync(path.join(os.tmpdir(), 'orc-skill-example-'));
  try {
    const mk = spawnSync(process.execPath, [ORC, 'new', at, '--from', 'space', '--json'], { cwd: repo, encoding: 'utf8' });
    assert.equal(mk.status, 0, mk.stdout || mk.stderr);
    const gameDir = path.join(at, 'game');
    for (const f of fs.readdirSync(gameDir)) if (f.endsWith('.blood') && f !== 'web.blood' && f !== 'package.blood') fs.rmSync(path.join(gameDir, f));
    fs.copyFileSync(path.join(repo, SKILL_DIR, 'examples', `${example}.blood`), path.join(gameDir, 'game.blood'));
    fs.copyFileSync(path.join(repo, SKILL_DIR, 'examples', `${its}.play`), path.join(at, 'plays/skill-win.play'));
    const run = spawnSync(process.execPath, [ORC, 'play', 'plays/skill-win.play', '--json'], { cwd: at, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stdout || run.stderr);
    const json = JSON.parse(run.stdout);
    assert.equal(json.verdict, 'pass', JSON.stringify(json));
    assert.equal(json.plays[0].verdict, 'pass', JSON.stringify(json.plays[0]));
    // a person's card has to be whole, and to have every moment that the example asks for
    const card = path.join(repo, SKILL_DIR, 'examples', `${example}.card.json`);
    if (fs.existsSync(card)) {
      const who = /kit\.talk\("(\w+)"\)/.exec(read(`${SKILL_DIR}/examples/${example}.blood`))[1];
      fs.mkdirSync(path.join(at, 'talk'));
      fs.copyFileSync(card, path.join(at, `talk/${who}.json`));
      const { cards, problems } = cardsOf(at);
      assert.deepEqual(problems, []);
      const code = read(`${SKILL_DIR}/examples/${example}.blood`);
      assert.deepEqual([...code.matchAll(/(?:moment: |ask_free\()"(\w+)"/g)].map((m) => m[1]).sort(), Object.keys(cards[who].moments).sort());
      assert.deepEqual([...code.matchAll(/\.remember\("(\w+)"\)/g)].map((m) => m[1]).sort(), Object.keys(cards[who].remembers).sort());
    }
  } finally {
    throwAway(at);
  }
});

test('every link in llms.txt leads to a file, every starter is there, and README + llms.txt advertise skill install', () => {
  const links = [...read('llms.txt').matchAll(/\]\(([^)]+)\)/g)].map((m) => m[1]);
  assert.ok(links.includes(SKILL) && links.includes('AGENTS.md'));
  for (const l of links) assert.ok(fs.existsSync(path.join(repo, l)), l);
  for (const f of [SKILL, 'llms.txt']) for (const [, s] of read(f).matchAll(/--from (\w+)/g)) assert.ok(fs.existsSync(path.join(repo, 'starters', s, 'game')), `${f}: ${s}`);
  for (const f of ['README.md', 'llms.txt']) {
    const text = read(f);
    assert.ok(text.includes(SKILL), `${f} links ${SKILL}`);
    assert.ok(text.includes('npx skills add TheOrcDev/orc-blood'), `${f} documents npx skills add`);
  }
});

test('the guide of a new game: its play can be read, and it says how a starter becomes another game', () => {
  const guide = read('docs/AGENTS.template.md'), example = /```\n(# plays\/win\.play\n[\s\S]*?)```/.exec(guide)[1], play = readPlay(example);
  assert.deepEqual([play.wrong, play.orders.map((o) => o.kind)], [[], ['wait', 'until', 'expect', 'see']]);
  assert.match(guide, /\n## Make the starter your own\n/);
  assert.match(read(SKILL), /"Make the starter your own"/);
  for (const c of commands) if (c !== 'new') assert.match(guide, new RegExp(`^orc ${c}\\b`, 'm'), `the guide doesn't name orc ${c}`);
});
