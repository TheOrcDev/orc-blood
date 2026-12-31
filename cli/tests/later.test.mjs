// Pipelines that are made beside the game (their shader says `// beside: -N` or `+N`), with a pretended card. Needs no tools.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Host } from '../web/host.js';

const kept = {};
before(() => {
  for (const [name, value] of Object.entries({ navigator: { gpu: { getPreferredCanvasFormat: () => 'bgra8unorm' } }, GPUTextureUsage: { COPY_DST: 2 } })) {
    kept[name] = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
  }
});
after(() => { for (const [name, was] of Object.entries(kept)) if (was) Object.defineProperty(globalThis, name, was); else delete globalThis[name]; });

const spec = (shader) => [shader, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
const words = (...all) => new Uint8Array(new Uint32Array(all.flatMap(([op, ...a]) => [op, a.length, ...a])).buffer);
const shader = (id, text = '') => { const b = Buffer.from(text), full = Buffer.concat([b, Buffer.alloc((4 - b.length % 4) % 4)]); return [8, id, b.length, ...new Uint32Array(new Uint8Array(full).buffer)]; };
const pipeline = (id, by) => [11, id, ...spec(by)];
const target = [4, 50, 8, 8, 1, 1, 1, 0x10], picture = (...ids) => [[12, 1, 0, 50, 0, 0, 0, 0, 0, 0, 0, 0], ...ids.map((id) => [13, id]), [19]];

/** A host whose card makes pipelines beside the game only when the test says so. */
function stage(beside) {
  const s = { used: [], waits: [], told: [] };
  const device = {
    addEventListener() {},
    createShaderModule: () => ({ getCompilationInfo: async () => ({ messages: [] }) }),
    createTexture: () => ({ depthOrArrayLayers: 1, mipLevelCount: 1, createView: () => ({}), destroy() {} }),
    createPipelineLayout: () => ({}),
    createRenderPipeline: ({ vertex }) => ({ at: 'once', module: vertex.module }),
    createRenderPipelineAsync: () => new Promise((ok, no) => { s.waits.push({ ok: () => ok({ at: 'beside', n: s.waits.length }), no }); }),
    createCommandEncoder: () => ({ beginRenderPass: () => ({ setPipeline: (p) => s.used.push(p.at), end() {} }), finish: () => ({}) }),
    queue: { submit() {} },
  };
  s.host = new Host(device, null, (p) => s.told.push(p));
  s.host.beside = beside;
  s.draw = (...ids) => { s.used = []; s.host.run(words(...picture(...ids))); return s.used; };
  s.host.run(words(target, shader(1), shader(2, '// beside: -10\nfn a() {}'), pipeline(10, 1), pipeline(11, 1), pipeline(20, 2), pipeline(21, 2)));
  return s;
}
const soon = () => new Promise((ok) => { setImmediate(ok); });

test('the game goes on with the usual pipelines until all are there, then they change together', async () => {
  const s = stage(true);
  assert.equal(s.waits.length, 2);
  assert.deepEqual(s.draw(20, 21), ['once', 'once']);
  s.waits[1].ok();
  await soon();
  assert.deepEqual(s.draw(20, 21), ['once', 'once']);
  s.waits[0].ok();
  await soon();
  assert.deepEqual(s.draw(20, 21, 10), ['beside', 'beside', 'once']);
  // one more that comes later waits for itself only
  s.host.run(words(pipeline(12, 1), pipeline(22, 2)));
  assert.deepEqual(s.draw(20, 22), ['beside', 'once']);
  s.waits[2].ok();
  await soon();
  assert.deepEqual(s.draw(20, 22), ['beside', 'beside']);
  assert.deepEqual(s.told, []);
});
test('it goes the other way round, too: the usual one made later, the painted one drawn meanwhile', async () => {
  const s = stage(true);
  s.host.run(words(shader(4, '// beside: +10\n'), pipeline(13, 1), pipeline(3, 4)));
  assert.deepEqual(s.draw(3), ['once']);
  for (const one of s.waits) one.ok();
  await soon();
  assert.deepEqual(s.draw(3), ['beside']);
});
test('the tools have them at once', () => {
  const s = stage(false);
  assert.equal(s.waits.length, 0);
  const made = s.host.objects.get(20).pipeline;
  assert.equal(made.module, s.host.objects.get(2).module);
  s.draw(20);
  assert.equal(s.host.missing, 0);
});
test('if one can not be made, the game keeps its usual light and the page hears of it', async () => {
  const s = stage(true);
  s.waits[0].ok();
  s.waits[1].no(new Error('no such entry point'));
  await soon();
  assert.deepEqual(s.draw(20, 21), ['once', 'once']);
  assert.deepEqual(s.told, [{ kind: 'card', text: 'no such entry point' }]);
});
test('what was still being made for a game that is over touches the next one in nothing', async () => {
  const s = stage(true), old = s.waits.slice();
  s.host.clear();
  s.host.run(words(target, shader(1), shader(2, '// beside: -10\n'), pipeline(10, 1), pipeline(20, 2)));
  old[0].ok();
  old[1].no(new Error('too late'));
  await soon();
  assert.deepEqual(s.draw(20), ['once']);
  assert.deepEqual(s.told, []);
  s.waits[2].ok();
  await soon();
  assert.deepEqual(s.draw(20), ['beside']);
});
test('only the first line of a shader counts', () => {
  const s = stage(true);
  s.host.run(words(shader(3, 'fn a() {}\n// beside: -10\n'), pipeline(23, 3)));
  assert.equal(s.waits.length, 2);
  assert.deepEqual(s.draw(23), ['once']);
});
test('a pipeline that has nothing to be drawn with meanwhile is refused', () => {
  const s = stage(true);
  assert.throws(() => s.host.run(words(pipeline(30, 2))), /pipeline can't be followed: pipeline 30 .* 20 meanwhile/);
  assert.throws(() => s.host.run(words(pipeline(29, 2))), /it uses the pipeline 19, and there is none/);
});
test('one that is described wrongly is refused before anything waits for it', async () => {
  const s = stage(true);
  assert.throws(() => s.host.run(words(pipeline(12, 1), [11, 22, 2, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 99])), /pipeline can't be followed/);
  assert.equal(s.host.missing, 2);
  assert.equal(s.host.objects.has(22), false);
  for (const one of s.waits) one.ok();
  await soon();
  assert.deepEqual(s.draw(20, 21), ['beside', 'beside']);
});
