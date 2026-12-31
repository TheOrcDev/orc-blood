// Optional Firefox and WebKit (Safari's engine) browser-host checks: tooling, opt-in install isolation, symlink unzip safety,
// missing-library hints, and running the six host check parts on the installed headless Chrome.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import zlib from 'node:zlib';
import { bringsEngineLibrary, webkitEnv } from '../lib/browser.mjs';
import { ENGINES, PARTS, pins } from '../lib/tools.mjs';
import { unzip } from '../lib/unzip.mjs';
import { WINDOWS } from './windows.mjs';

const CLI = path.join(import.meta.dirname, '..');
const ORC = path.join(CLI, 'orc.mjs');
const RUN = path.join(CLI, 'tests/engines/run.mjs');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'orc-other-browsers-'));
after(() => fs.rmSync(root, { recursive: true, force: true }));
let seq = 0;
const temp = () => { const d = path.join(root, String(seq++)); fs.mkdirSync(d); return d; };

/** Builds a minimal zip containing the given entries: [{ name, data, mode }]. */
function buildZip(entries) {
  const locals = [], centrals = [];
  let offset = 0;
  for (const { name, data, mode = 0o100644 } of entries) {
    const raw = Buffer.from(data), body = zlib.deflateRawSync(raw), f = Buffer.from(name);
    const local = Buffer.alloc(30), central = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(body.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(f.length, 26);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(0x0314, 4); central.writeUInt16LE(8, 10); central.writeUInt32LE(body.length, 20); central.writeUInt32LE(raw.length, 24); central.writeUInt16LE(f.length, 28); central.writeUInt32LE((mode << 16) >>> 0, 38); central.writeUInt32LE(offset, 42);
    locals.push(local, f, body);
    centrals.push(central, f);
    offset += 30 + f.length + body.length;
  }
  const centralBuf = Buffer.concat(centrals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(centralBuf.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBuf, end]);
}

function fakeCoreHome() {
  const at = temp();
  for (const [part, p] of Object.entries(PARTS)) {
    const files = {};
    for (const f of [...p.programs, ...(p.needs ?? [])]) {
      const full = path.join(at, p.folder, f);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
      files[f] = 17;
    }
    fs.writeFileSync(path.join(at, p.folder, '.orc.json'), JSON.stringify({ sha: pins[part].sha, files }));
  }
  return at;
}

test('unzip: relative in-tree symlinks allowed only with links: true, and escaping links are always refused', { skip: WINDOWS && 'links need rights there' }, async () => {
  const at = temp(), goodZip = path.join(at, 'good.zip'), out = path.join(at, 'out');
  fs.writeFileSync(goodZip, buildZip([
    { name: 'lib/libdemo.so.1.0', data: 'real-lib', mode: 0o100644 },
    { name: 'lib/libdemo.so.1', data: 'libdemo.so.1.0', mode: 0o120777 },
  ]));
  await assert.rejects(unzip(goodZip, out), /no plain file inside/);
  await unzip(goodZip, out, (f) => f, { links: true });
  assert.equal(fs.lstatSync(path.join(out, 'lib/libdemo.so.1')).isSymbolicLink(), true);
  assert.equal(fs.readFileSync(path.join(out, 'lib/libdemo.so.1'), 'utf8'), 'real-lib');

  for (const [label, target] of [['absolute', '/etc/passwd'], ['parent escape', '../../outside']]) {
    const badZip = path.join(at, `${label.replace(' ', '-')}.zip`);
    fs.writeFileSync(badZip, buildZip([{ name: 'lib/bad', data: target, mode: 0o120777 }]));
    await assert.rejects(unzip(badZip, temp(), (f) => f, { links: true }), /links outside the folder/, label);
  }

  // Symlink chain that resolves inside textually yet escapes through the first link on disk (and reversed zip order).
  for (const [label, entries] of [
    ['chain escape', [
      { name: 'z/x', data: 'x', mode: 0o100644 },
      { name: 'p/q/k', data: 'k', mode: 0o100644 },
      { name: 'p/q/l', data: '../../z', mode: 0o120777 },
      { name: 'm', data: 'p/q/l/../../got', mode: 0o120777 },
    ]],
    ['reversed chain escape', [
      { name: 'm', data: 'p/q/l/../../got', mode: 0o120777 },
      { name: 'p/q/l', data: '../../z', mode: 0o120777 },
      { name: 'z/x', data: 'x', mode: 0o100644 },
      { name: 'p/q/k', data: 'k', mode: 0o100644 },
    ]],
    ['symlink loop', [
      { name: 'a', data: 'b', mode: 0o120777 },
      { name: 'b', data: 'a', mode: 0o120777 },
    ]],
  ]) {
    const z = path.join(at, `${label.replace(/\s+/g, '-')}.zip`), dst = temp();
    fs.writeFileSync(z, buildZip(entries));
    await assert.rejects(unzip(z, dst, (f) => f, { links: true }), /links (outside the folder|in a circle)/, label);
    assert.equal(fs.existsSync(path.join(dst, 'm')), false, `${label} must not leave escaping link behind`);
  }

  // Plain file whose parent folder is already a symlink on disk must be refused.
  const pre = temp(), outside = temp(), throughZip = path.join(at, 'through.zip');
  fs.symlinkSync(outside, path.join(pre, 'dir'));
  fs.writeFileSync(throughZip, buildZip([{ name: 'dir/evil.txt', data: 'nope', mode: 0o100644 }]));
  await assert.rejects(unzip(throughZip, pre, (f) => f, { links: true }), /goes through a link/);
  assert.equal(fs.existsSync(path.join(outside, 'evil.txt')), false);
});

test('doctor stays untouched without --engines, and reports missing optional engines only when asked', () => {
  const at = fakeCoreHome();
  const plain = spawnSync(process.execPath, [ORC, 'doctor', '--json'], { encoding: 'utf8', env: { ...process.env, ORC_HOME: at } });
  const plainJson = JSON.parse(plain.stdout);
  for (const name of Object.keys(ENGINES)) {
    assert.ok(!plainJson.checks.some((c) => c.name === name), `doctor without --engines must not check ${name}`);
    assert.ok(!plainJson.problems.some((p) => p.where === name), `doctor without --engines must not fail on ${name}`);
  }

  const withEng = spawnSync(process.execPath, [ORC, 'doctor', '--engines', '--json'], { encoding: 'utf8', env: { ...process.env, ORC_HOME: at } });
  const withJson = JSON.parse(withEng.stdout);
  assert.equal(withEng.status, 1);
  if (process.platform === 'linux' && process.arch === 'x64') {
    for (const name of Object.keys(ENGINES)) {
      const p = withJson.problems.find((x) => x.where === name);
      assert.ok(p, `expected missing problem for ${name}`);
      assert.equal(p.fix, 'Run: orc doctor --install --engines');
    }
  } else {
    assert.ok(withJson.problems.some((p) => p.where === 'engines'));
  }

  const badAgain = spawnSync(process.execPath, [ORC, 'doctor', '--engines', '--again', '--json'], { encoding: 'utf8', env: { ...process.env, ORC_HOME: at } });
  assert.equal(badAgain.status, 2);
});

test('missing-library hints and webkitEnv cover apt, dnf, pacman, ORC_WEBKIT_LIBS and quiet audio sinks', () => {
  const only = (f) => (x) => x === f;
  assert.match(bringsEngineLibrary('firefox', 'libgtk-3.so.0', only('/usr/bin/apt-get')), /install-deps firefox$/);
  assert.match(bringsEngineLibrary('webkit', 'libicudata.so.74', only('/usr/bin/apt-get')), /install-deps webkit$/);
  assert.match(bringsEngineLibrary('webkit', 'libicudata.so.74', only('/usr/bin/pacman'), '/tmp/fake-home'), /pacman -F libicudata\.so\.74.*ORC_WEBKIT_LIBS/);
  assert.match(bringsEngineLibrary('webkit', 'libxml2.so.2', only('/usr/bin/dnf'), '/tmp/fake-home'), /dnf provides '\*\/libxml2\.so\.2'.*webkit-libs/);

  const home = temp(), extra = temp();
  fs.mkdirSync(path.join(home, 'webkit-libs'));
  const env = webkitEnv('/opt/webkit', { ORC_WEBKIT_LIBS: extra }, home);
  assert.equal(env.WEBKIT_FORCE_COMPLEX_TEXT, '1');
  assert.match(env.GST_PLUGIN_FEATURE_RANK, /pulsesink:NONE/);
  assert.deepEqual(env.LD_LIBRARY_PATH.split(path.delimiter), [
    '/opt/webkit/minibrowser-wpe/lib',
    '/opt/webkit/minibrowser-wpe/sys/lib',
    extra,
    path.join(home, 'webkit-libs'),
  ]);
});

test('engine check runner refuses to download missing engines and returns exit 2 (void)', () => {
  const at = fakeCoreHome();
  const r = spawnSync(process.execPath, [RUN, '--engine', 'firefox', '--json'], { encoding: 'utf8', env: { ...process.env, ORC_HOME: at } });
  const j = JSON.parse(r.stdout);
  assert.equal(r.status, 2);
  assert.equal(j.verdict, 'void');
  if (process.platform === 'linux' && process.arch === 'x64') {
    assert.equal(j.problems[0].fix, 'Run: orc doctor --install --engines');
  }
  assert.equal(fs.existsSync(path.join(at, ENGINES.firefox.folder)), false, 'must never download unasked');
});

test('all six browser-host check parts pass against the installed headless Chrome', () => {
  const r = spawnSync(process.execPath, [RUN, '--engine', 'chrome', '--json'], { encoding: 'utf8' });
  const j = JSON.parse(r.stdout || '{}');
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.equal(j.verdict, 'pass');
  assert.equal(j.engines.length, 1);
  assert.equal(j.engines[0].engine, 'chrome');
  assert.equal(j.engines[0].parts.length, 6);
  assert.ok(j.engines[0].parts.every((p) => p.ok));
});
