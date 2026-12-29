// orc make, with the very examples of docs/models.md: what the guide shows has to work as it stands there. Needs clang 16 and a browser.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { apart, plainly } from '../lib/apart.mjs';
import { clipsOf } from '../lib/movements.mjs';
import { measure, readGlb } from '../lib/glb.mjs';
import { jpeg } from '../lib/jpeg.mjs';
import { isOurs, lay, structOf } from '../lib/make.mjs';
import { packed } from '../lib/pack.mjs';
import { systemClang } from '../lib/tools.mjs';
import { game, says } from './kit.mjs';

const GUIDE = fs.readFileSync(path.join(import.meta.dirname, '../../docs/models.md'), 'utf8'), shown = (kind) => new RegExp(`\`\`\`${kind}\n([^]*?)\`\`\``).exec(GUIDE)[1];
const skip = systemClang() < 16 && 'no clang 16 here';
const shape = (name, body, more = '') => `namespace models
@derive(Copy)
pub struct ${name} {}
impl carve.Shape for ${name} {
    fn room(f: Self) -> (carve.V3, carve.V3) { (carve.at3(-1.0, -0.1, -0.4), carve.at3(1.0, 1.7, 0.4)) }
    fn body(f: Self, p: carve.V3) -> f32 { ${body} }
    fn paint(f: Self, at: carve.Place) -> carve.Paint { carve.Paint { color: carve.V3.srgb(150u8, 100u8, 60u8) } }
${more}}
`;
const g = game(({ write }) => {
  write('models/baluster.blood', shown('blood'));
  write('models/little_man.blood', shape('LittleMan', 'carve.low(carve.sdf_capsule(p, carve.at3(0.0, 0.2, 0.0), carve.at3(0.0, 1.4, 0.0), 0.18), carve.sdf_capsule(p, carve.at3(0.1, 1.4, 0.0), carve.at3(0.7, 1.4, 0.0), 0.07))', shown('blood part')));
  write('models/little_man.clips.mjs', shown('js'));
  write('models/too_large.blood', shape('TooLarge', 'carve.sdf_sphere(p, 0.8)'));
  write('models/nothing.blood', shape('Nothing', 'p.length() + 1.0'));
  // one that would write a file by itself, and one that never ends its search for a place
  write('models/thief.blood', `${shape('Thief', 'steal() + carve.sdf_sphere(p, 0.05)')}fn steal() -> f32 { provide { std.sys.SystemFs } { let _ = try { std.sys.Fs.write_atomic("stolen", std.bytes.of_str("x"))? } catch { _ => {} } ; 0.0 } }\n`);
  write('models/other.blood', shape('Another', 'carve.sdf_sphere(p, 0.05)'));
});
after(() => g.end());

test('the struct has the name of its file', () => assert.deepEqual(['urn', 'roof_beam', 'arch2_left'].map(structOf), ['Urn', 'RoofBeam', 'Arch2Left']));

test('a picture of one colour, of noise and of an odd size is a whole JPEG in passes', () => {
  let seed = 7;
  const next = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 16 & 255;
  for (const [side, point] of [[64, () => 200], [64, next], [33, next], [16, () => 0]]) for (const kind of ['color', 'relief', 'surface']) {
    const b = jpeg(Uint8Array.from({ length: side * side * 3 }, point), side, side, kind), at = b.indexOf(Buffer.from([255, 0xc2]));
    if (point === next) assert.ok(b.length > side * side / 2, 'noise takes room');
    assert.equal(b.readUInt16BE(0), 0xffd8);
    assert.equal(b.readUInt16BE(b.length - 2), 0xffd9);
    assert.deepEqual([b.readUInt16BE(at + 5), b.readUInt16BE(at + 7)], [side, side]);
  }
});

test('wrong names and numbers are told before anything is built', async () => {
  for (const [args, what] of [[[], /needs the name/], [['Urn'], /no name for a shape/], [['urn'], /there is no models\/urn\.blood/], [['baluster', '--size', '9'], /--size is a whole number/], [['baluster', '--triangles', 'many'], /--triangles/]]) {
    const { code, json } = await g.orc('make', ...args, '--json');
    assert.equal(code, 2);
    assert.match(JSON.stringify(json), what);
  }
});

test('the guide\'s baluster becomes a closed model with three pictures', { skip }, async () => {
  const { code, json } = await g.orc('make', 'baluster', '--draft', '--json');
  assert.equal(code, 0, JSON.stringify(json));
  const { facts } = measure(readGlb(g.read('assets/baluster.glb')));
  assert.equal(facts.openEdges, 0);
  assert.ok(facts.triangles > 2000 && facts.triangles <= 3000, `${facts.triangles} triangles`);
  assert.equal(g.read('assets/baluster.glb').toString('latin1').match(/image\/jpeg/g).length, 3);
  // two bytes for each number of a corner, and pictures that weigh little
  assert.equal(readGlb(g.read('assets/baluster.glb')).json.accessors.find((a) => a.type === 'SCALAR').componentType, 5123);
  assert.ok(g.read('assets/baluster.glb').length < 500e3, `${g.read('assets/baluster.glb').length} bytes`);
  assert.ok(fs.existsSync(g.file('.orc/see/model-baluster.png')));
});

test('the guide\'s joints and clips become a figure', { skip }, async () => {
  const { code, json } = await g.orc('make', 'little_man', '--draft', '--json'), told = JSON.stringify(json);
  assert.equal(code, 0, told);
  assert.match(told, /Idle/);
  assert.match(told, /Wave/);
  assert.match(told, /arm\.L/);
});

test('what is wrong with a shape is said in its own words, and no file is left', { skip }, async () => {
  for (const [name, what] of [['too_large', /reaches the side .[xyz] of its room/], ['nothing', /there is nothing/], ['other', /no struct Other/]]) {
    const { code, json } = await g.orc('make', name, '--json');
    assert.equal(code, 1, name);
    assert.ok(says(json, new RegExp(`models/${name}\\.blood`), what), JSON.stringify(json.problems));
    assert.ok(!fs.existsSync(g.file(`assets/${name}.glb`)));
  }
});

/** The numbers that a shape's program would write for one triangle with two joints. */
const part = (names, ups = [-1, 0]) => {
  const size = 16, b = [Buffer.from(Uint32Array.from([3, 3, size, ups.length]).buffer), Buffer.from(Float32Array.from([0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0, 1, 0, 1]).buffer), Buffer.from(Uint32Array.from([0, 1, 2]).buffer), Buffer.alloc(size * size * 9, 128)];
  for (let i = 0; i < 3; i++) b.push(Buffer.alloc(4), Buffer.from(Float32Array.from([1, 0, 0, 0]).buffer));
  for (const up of ups) b.push(Buffer.from(Uint32Array.from([up + 1]).buffer), Buffer.from(Float32Array.from([0, 1, 0]).buffer));
  const file = g.file(`${names.replace(/[^a-z]/g, '-')}.part`);
  fs.writeFileSync(file, Buffer.concat([...b, Buffer.from(names)]));
  return [['thing', file]];
};
const still = (joint, kind) => [{ name: 'Idle', seconds: 1, turns: [], moves: [], [kind]: [[joint, Array.from({ length: 49 }, () => [0, 0, 0])]] }];

test('names and joints that don\'t fit are told in words', async () => {
  assert.equal(readGlb((await packed(part('hips chest'), still('chest', 'moves'))).bytes).json.animations.length, 1);
  for (const kind of ['turns', 'moves']) await assert.rejects(packed(part('hips chest'), still('cheat', kind)), /Idle: no joint cheat/);
  await assert.rejects(packed(part('hips')), /2 bones and 1 names/);
  await assert.rejects(packed(part('hips chest arm')), /2 bones and 3 names/);
  await assert.rejects(packed(part('hips hips')), /two of its joints are called hips/);
  await assert.rejects(packed(part('hips ')), /one of its names is ""/);
});

test('a picture whose thread ends without a word is an error and no waiting', () => {
  const dies = 'data:text/javascript,import{isMainThread}from"node:worker_threads";if(!isMainThread)process.exit(3)', file = part('hips chest')[0][1];
  const r = spawnSync(process.execPath, ['--import', dies, '--input-type=module', '-e', `import { packed } from ${JSON.stringify(new URL('../lib/pack.mjs', import.meta.url).href)}; await packed([['thing', ${JSON.stringify(file)}]]).catch((e) => console.log(e.message));`], { encoding: 'utf8', timeout: 20000 });
  assert.match(r.stdout, /its thread ended with 3/);
});

test('a program of a game sees nothing of the person\'s environment, and has an end', async () => {
  const js = (text, more = {}) => apart(process.execPath, ['-e', text], { seconds: 20, ...more });
  process.env.ORC_TRY_SECRET = 'x';
  const seen = JSON.parse((await js('console.log(JSON.stringify(Object.keys(process.env)))')).out);
  delete process.env.ORC_TRY_SECRET;
  assert.deepEqual(seen.filter((k) => !/^(SystemRoot|windir|TEMP|TMP|__CF_USER_TEXT_ENCODING)$/i.test(k)), []);
  assert.equal((await js('for (;;);', { seconds: 0.5 })).late, true);
  const loud = await js('for (;;) require("fs").writeSync(1, "x".repeat(65536));', { most: 1e6 });
  assert.ok(loud.much && loud.out.length <= 1e6);
  assert.ok((await js('for (let i = 0; i < 99; i++) require("fs").writeSync(2, "x".repeat(65536)); require("fs").writeSync(2, "end")')).err.endsWith('xend'));
  assert.equal(plainly('a\u001b[31mb\u202ec\n'), 'a [31mb c');
});

test('it ends together with orc', async () => {
  const file = g.file('runs.txt'), runs = `require("fs").writeFileSync(${JSON.stringify(file)}, String(process.pid)); setInterval(() => {}, 1000)`;
  const orc = spawn(process.execPath, ['--input-type=module', '-e', `import { apart } from ${JSON.stringify(new URL('../lib/apart.mjs', import.meta.url).href)}; process.on('SIGTERM', () => process.exit(143)); process.on('message', () => process.exit(1)); await apart(process.execPath, ['-e', ${JSON.stringify(runs)}], { seconds: 60 });`], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
  const until = async (is) => { for (const end = Date.now() + 15000; !is() && Date.now() < end;) await new Promise((y) => setTimeout(y, 50)); return is(); };
  assert.ok(await until(() => fs.existsSync(file) && fs.readFileSync(file, 'utf8')));
  const pid = Number(fs.readFileSync(file, 'utf8')), alive = () => { try { process.kill(pid, 0); return true; } catch { return false; } };
  assert.ok(alive());
  orc.send('end');
  assert.ok(await until(() => !alive()), 'the program still runs');
});

test('a clips file gives numbers, and gets nothing of this computer', async () => {
  const [idle, wave] = await clipsOf(shown('js'));
  assert.deepEqual([idle.name, idle.seconds, idle.moves[0][0], wave.turns[0][1].length], ['Idle', 3, 'hips', 49]);
  const one = (text, before = '') => clipsOf(`${before}\nexport default { Idle: { seconds: 1, turns: { hips: (t) => ${text} } } };`);
  for (const name of ['process', 'require', 'fetch', 'globalThis.process', 'setTimeout', 'WebAssembly.Memory && fetch']) await assert.rejects(one(`[${name}.length, 0, 0]`), /not defined|undefined/, name);
  await assert.rejects(one('[0, 0, 0]', 'import fs from "node:fs";'), /import/);
  // Node's own error on an import() led out of there (found by a safety reader), so a file with that word doesn't run at all
  const got = 'let got = 0; import("x").catch((e) => { got = e.constructor.constructor("return process")().pid; });';
  for (const before of [got, got.replace('import', 'import/**/'), '// import']) await assert.rejects(one('[got, 0, 0]', before), /the word import/, before);
  await assert.rejects(one('[0, 0, 0]', got.replace('import', '\\u0069mport')), /escape|Unicode/i);
  // the usual ways out of such a world
  await assert.rejects(one('[(() => {}).constructor("return process")().pid, 0, 0]'), /Code generation|not defined/);
  await assert.rejects(one('[this.constructor.constructor("return process")().pid, 0, 0]'), /./);
  await assert.rejects(one('[NaN, 0, 0]'), /turns of hips has to give three numbers/);
  await assert.rejects(one('[0, 0]'), /three numbers/);
  await assert.rejects(clipsOf('export default { Idle: { seconds: -1 } };'), /seconds/);
  await assert.rejects(clipsOf('const a = 1;'), /export default/);
  await assert.rejects(clipsOf('export default { Idle: { seconds: 1, turns: { hips: () => { for (;;); } } } };', 'x', { seconds: 2 }), /after 2 seconds/);
});

test('a Node that can\'t be locked runs no clips file', () => {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', `Object.defineProperty(process, 'allowedNodeEnvironmentFlags', { value: new Set() }); const { clipsOf } = await import(${JSON.stringify(new URL('../lib/movements.mjs', import.meta.url).href)}); await clipsOf('export default { Idle: { seconds: 1 } };').then(() => console.log('ran'), (e) => console.log(e.message));`], { encoding: 'utf8', timeout: 20000 });
  assert.match(r.stdout, /can't be locked/);
});

test('orc\'s own folder has just its files, and nothing is written through a link', { skip: process.platform === 'win32' && 'links need rights there' }, () => {
  const at = g.file('lay'), away = g.file('away');
  fs.mkdirSync(away);
  fs.writeFileSync(path.join(away, 'mine.txt'), 'mine');
  lay(at, { 'workspace.blood': 'a', 'models/urn.blood': 'b', 'models/old.blood': 'c' });
  lay(at, { 'workspace.blood': 'a', 'models/urn.blood': 'b' });
  assert.deepEqual(fs.readdirSync(path.join(at, 'models')), ['urn.blood']);
  fs.symlinkSync(path.join(away, 'mine.txt'), path.join(at, 'models/link.blood'));
  fs.symlinkSync(away, path.join(at, 'carve'));
  lay(at, { 'workspace.blood': 'a', 'models/link.blood': 'new', 'carve/one.blood': 'd' });
  assert.deepEqual(fs.readdirSync(away), ['mine.txt']);
  assert.equal(fs.readFileSync(path.join(away, 'mine.txt'), 'utf8'), 'mine');
  assert.equal(fs.readFileSync(path.join(at, 'models/link.blood'), 'utf8'), 'new');
});

test('a shape can\'t take itself the right to files', { skip }, async () => {
  const { code, json } = await g.orc('make', 'thief', '--draft', '--json');
  assert.equal(code, 1, JSON.stringify(json));
  assert.ok(json.problems.some((p) => /models\/(thief|package)\.blood/.test(p.where) && /Fs|capabilit/.test(p.what)), JSON.stringify(json.problems));
  assert.ok(!fs.existsSync(g.file('.orc/make/stolen')) && !fs.existsSync(g.file('stolen')) && !fs.existsSync(g.file('assets/thief.glb')));
});

test('it writes over nothing that it didn\'t make, and follows no link', { skip }, async () => {
  const other = game(({ write }) => { write('models/baluster.blood', shown('blood')); write('assets/baluster.glb', 'somebody\'s own'); });
  try {
    const refused = async (what) => { const { code, json } = await other.orc('make', 'baluster', '--draft', '--json'); assert.equal(code, 2, JSON.stringify(json)); assert.match(JSON.stringify(json), what); };
    await refused(/there already, and orc make didn't make it/);
    assert.equal(other.read('assets/baluster.glb').toString(), 'somebody\'s own');
    assert.ok(!isOurs(other.file('assets/baluster.glb')));
    if (process.platform !== 'win32') {
      fs.renameSync(other.file('assets/baluster.glb'), other.file('elsewhere.glb'));
      fs.symlinkSync('../elsewhere.glb', other.file('assets/baluster.glb'));
      await refused(/baluster\.glb is a link/);
      assert.equal(other.read('elsewhere.glb').toString(), 'somebody\'s own');
    }
    fs.writeFileSync(other.file('models/package.blood'), 'Package { name: "models", caps: [.Fs, .Process, .Net] }');
    await refused(/models\/package\.blood can't be there/);
  } finally { other.end(); }
});

test('over its own model it writes again', { skip }, async () => {
  assert.ok(isOurs(g.file('assets/baluster.glb')));
  const { code, json } = await g.orc('make', 'baluster', '--draft', '--size', '256', '--json');
  assert.equal(code, 0, JSON.stringify(json));
});
