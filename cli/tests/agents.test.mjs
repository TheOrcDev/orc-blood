// What an agent reads first has to be true: every command is named, every link leads somewhere, every way in ends at AGENTS.md. Needs no tools.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { readPlay } from '../web/play.js';

const repo = path.join(import.meta.dirname, '../..'), read = (f) => fs.readFileSync(path.join(repo, f), 'utf8'), SKILL = 'skills/orc-blood/SKILL.md', SKILL_DIR = path.dirname(SKILL);
const commands = JSON.parse(spawnSync(process.execPath, [path.join(repo, 'cli/orc.mjs'), 'help', '--json'], { encoding: 'utf8' }).stdout).commands.map((c) => c.command);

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

test('the skill bundles references and examples, every link resolves, and no bundled file is orphaned', () => {
  const skill = read(SKILL), links = [...new Set([...skill.matchAll(/\]\(([^)#]+)/g)].map((m) => m[1]).filter((l) => !/^https?:\/\//.test(l)))];
  assert.ok(links.some((l) => l.startsWith('references/')), 'SKILL.md links references/');
  assert.ok(links.some((l) => l.startsWith('examples/')), 'SKILL.md links examples/');
  for (const l of links) assert.ok(fs.existsSync(path.join(repo, SKILL_DIR, l)), `broken skill link: ${l}`);
  const bundled = walkFiles(path.join(repo, SKILL_DIR)).filter((f) => f !== 'SKILL.md');
  for (const f of bundled) assert.ok(links.includes(f), `unlinked file in ${SKILL_DIR}: ${f}`);
  const examplePlay = read(`${SKILL_DIR}/examples/win.play`), play = readPlay(examplePlay);
  assert.deepEqual(play.wrong, []);
  assert.ok(play.orders.some((o) => o.kind === 'expect'), 'example play has an expect line');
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
  assert.deepEqual([play.wrong, play.orders.map((o) => o.kind)], [[], ['wait', 'until', 'expect']]);
  assert.match(guide, /\n## Make the starter your own\n/);
  assert.match(read(SKILL), /"Make the starter your own"/);
  for (const c of commands) if (c !== 'new') assert.match(guide, new RegExp(`^orc ${c}\\b`, 'm'), `the guide doesn't name orc ${c}`);
});
