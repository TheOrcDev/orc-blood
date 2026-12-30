// Needs clang and the software viewer, as orc make does.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { throwAway } from '../cli/lib/cache.mjs';
import { measure, numbers, readGlb } from '../cli/lib/glb.mjs';
import { assemble, ENTRY } from '../cli/lib/new.mjs';
import { REPO } from '../cli/lib/version.mjs';

const trial = fs.mkdtempSync(path.join(os.tmpdir(), 'orc-warrior-'));
const orc = (...args) => JSON.parse(execFileSync(process.execPath, [path.join(REPO, 'cli/orc.mjs'), ...args, '--json'], { cwd: trial }));
try {
  assemble(path.join(REPO, 'cli/viewer/figure'), trial, 'Warrior');
  fs.copyFileSync(path.join(REPO, ENTRY), path.join(trial, 'game/web.blood'));
  fs.mkdirSync(path.join(trial, 'models'), { recursive: true });
  for (const file of ['models/warrior.blood', 'game/warrior.blood', 'game/court.blood']) {
    fs.copyFileSync(path.join(REPO, 'carve/example', file), path.join(trial, file));
  }
  fs.copyFileSync(path.join(import.meta.dirname, 'warrior_tests.blood'), path.join(trial, 'game/warrior_tests.blood'));
  const made = orc('make', 'warrior', '--triangles', '34000', '--size', '1280');
  assert.deepEqual(made.speeds, { Walk: 1.25, Run: 3.2 });
  assert.deepEqual((made.hints ?? []).filter((hint) => hint.where === 'the clip Strike'), []);
  const file = readGlb(fs.readFileSync(path.join(trial, 'assets/warrior.glb')));
  assert.equal(measure(file).facts.openEdges, 0);
  check(file);
  fs.copyFileSync(path.join(trial, 'assets/warrior.glb'), path.join(trial, 'assets/figure.glb'));
  orc('check', '--tests');
} finally {
  throwAway(trial);
}

// Only for the file just made. Its joints begin with the root, and its rotation keys
// in adjacent frames lie on the same hemisphere. Halfway along it is the unit sum of the ends.
function check({ json, bin }) {
  const { nodes, animations, accessors } = json;
  const parents = nodes.map((_, i) => nodes.findIndex((n) => n.children?.includes(i)));
  const add = (a, b) => a.map((v, i) => v + b[i]);
  const gap = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
  const times = ([a, b, c, d], [x, y, z, w]) => [
    d*x + a*w + b*z - c*y, d*y + b*w + c*x - a*z, d*z + c*w + a*y - b*x, d*w - a*x - b*y - c*z,
  ];
  const rotate = (q, v) => times(times(q, [...v, 0]), [-q[0], -q[1], -q[2], q[3]]).slice(0, 3);

  function keys(index) {
    const { out, wide, count } = numbers({ json, bin }, index, 'warrior');
    return Array.from({ length: count }, (_, k) => Array.from(out.subarray(k * wide, (k + 1) * wide)));
  }

  // Follow the same point on the skin, even when it takes its place from several joints.
  // This figure has no turns at rest, so its inverse bind matrices are just offsets.
  const mesh = json.meshes[0].primitives[0].attributes, skin = json.skins[0];
  const vertices = keys(mesh.POSITION), joints = keys(mesh.JOINTS_0), weights = keys(mesh.WEIGHTS_0);
  const bind = keys(skin.inverseBindMatrices);
  // A share from the other leg pulled the inner knee guards into points in a wide stance.
  const sides = new Set();
  for (const [i, [x, y]] of vertices.entries()) {
    if (Math.abs(x) >= 0.095 || x === 0 || y <= 0.09 || y >= 0.725) continue;
    const side = x > 0 ? 'L' : 'R';
    const own = weights[i].reduce((sum, w, k) =>
      sum + (nodes[skin.joints[joints[i][k]]].name.startsWith(`leg.${side}.`) ? w : 0), 0);
    assert.ok(Math.abs(own - 1) < 1e-5, `inner leg ${side} at vertex ${i} has only ${own} of its own weight`);
    sides.add(side);
  }
  assert.equal(sides.size, 2);

  function pointOnSkin(target) {
    const i = vertices.reduce((best, v, k) => gap(v, target) < gap(vertices[best], target) ? k : best, 0);
    assert.ok(gap(vertices[i], target) < 0.04);
    return (pose) => weights[i].reduce((point, w, k) => {
      if (!w) return point;
      const slot = joints[i][k], { p, q } = pose.get(nodes[skin.joints[slot]].name);
      const local = add(vertices[i], bind[slot].slice(12, 15));
      return add(point, add(p, rotate(q, local)).map((v) => v * w));
    }, [0, 0, 0]);
  }

  function placed(local) {
    const world = [], pose = new Map();
    for (const [i, joint] of local.entries()) {
      const { translation: p = [0, 0, 0], rotation: q = [0, 0, 0, 1] } = joint;
      const up = world[parents[i]];
      const here = up ? { p: add(up.p, rotate(up.q, p)), q: times(up.q, q) } : { p, q };
      world.push(here);
      pose.set(joint.name, here);
    }
    return pose;
  }

  // The kit multiplies each turn from rest by its share of the fade, then composes them.
  function share(q = [0, 0, 0, 1], w) {
    const sign = q[3] < 0 ? -1 : 1;
    const half = Math.acos(Math.min(1, sign * q[3]));
    const scale = half < 1e-6 ? w : Math.sin(w * half) / Math.sin(half);
    return [...q.slice(0, 3).map((x) => sign * x * scale), Math.cos(w * half)];
  }
  function fade(out, into, w) {
    return placed(out.map((a, i) => {
      const b = into[i], from = a.translation ?? [0, 0, 0], to = b.translation ?? [0, 0, 0];
      return {
        name: a.name, translation: from.map((x, j) => x + (to[j] - x) * w),
        rotation: times(share(a.rotation, 1 - w), share(b.rotation, w)),
      };
    }));
  }

  // From the game, in ticks. Idle also plays at step zero.
  const starts = [0, 109, 204, 144, 114, 96, 84];
  let previous, move = 0;
  for (const name of ['Idle', 'Walk', 'Run', 'Strike', 'Jump', 'Hit', 'Fall']) {
    const clip = animations.find((a) => a.name === name);
    assert.ok(clip, name);
    const tracks = clip.channels.map(({ target, sampler }) => ({ ...target, values: keys(clip.samplers[sampler].output) }));
    const last = 2 * (tracks[0].values.length - 1);
    const frames = [], guide = [], poses = [];
    for (let k = 0; k <= last; k++) {
      const local = nodes.map((n) => ({ ...n }));
      for (const { node, path, values } of tracks) {
        const sum = add(values[Math.floor(k / 2)], values[Math.ceil(k / 2)]);
        const divisor = path === 'rotation' ? Math.hypot(...sum) : 2;
        local[node][path] = sum.map((v) => v / divisor);
      }
      poses.push(local);
      const pose = placed(local);
      const haft = pose.get('haft');
      // In the fall both hands open after the first fifth of a second.
      const seconds = accessors[clip.samplers[0].input].max[0];
      if (name !== 'Fall' || k * seconds / last <= 0.20) for (const [side, x] of [['L', 0.15], ['R', -0.20]]) {
        const hand = pose.get(`arm.${side}.hand`).p;
        // The guiding palm slides along the shaft. Measure its distance across it.
        const axis = rotate(haft.q, [1, 0, 0]);
        const slide = name === 'Strike' && side === 'L';
        const along = slide ? axis.reduce((sum, v, j) => sum + v * (hand[j] - haft.p[j]), 0) : x;
        if (slide) guide.push(along);
        const error = gap(hand, add(haft.p, axis.map((v) => v * along)));
        assert.ok(error < (name === 'Strike' ? 0.01 : 0.003), `${name} hand ${side} at sample ${k}, ${error} m`);
      }
      frames.push(pose);
    }
    if (previous) {
      const ticks = 60 * (name === 'Strike' ? 0.26 : 0.14);
      for (let k = 1; k < ticks; k++) {
        const elapsed = starts[move] + k;
        const i = move <= 3 ? elapsed % (previous.length - 1) : Math.min(elapsed, previous.length - 1);
        const pose = fade(previous[i], poses[k], k / ticks);
        const haft = pose.get('haft');
        for (const [side, x] of [['L', 0.15], ['R', -0.20]]) {
          const hand = pose.get(`arm.${side}.hand`).p;
          assert.ok(gap(hand, add(haft.p, rotate(haft.q, [x, 0, 0]))) < 0.01, `fade into ${name} hand ${side} at tick ${k}`);
        }
      }
    }
    previous = poses;
    move++;
    const heights = (joint) => frames.map((f) => f.get(joint).p[1]);
    const high = (joint) => Math.max(...heights(joint)), low = (joint) => Math.min(...heights(joint));
    if (name === 'Idle') assert.ok(high('head') - low('head') > 0.004);
    if (name === 'Walk' || name === 'Run') {
      const shoulder = frames.map((f) => f.get('arm.R.upper').p[2]);
      assert.ok(Math.max(...shoulder) - Math.min(...shoulder) > 0.08, name);
      const head = frames.map((f) => {
        const { p, q } = f.get('haft');
        return add(p, rotate(q, [0.72, 0, 0]))[1];
      });
      assert.ok(Math.max(...head) - Math.min(...head) > (name === 'Walk' ? 0.18 : 0.22), name);
      const [speed, stance] = name === 'Walk' ? [1.25, 0.61] : [3.2, 0.34];
      const seconds = accessors[clip.samplers[0].input].max[0];
      for (const side of ['L', 'R']) {
        assert.ok(high(`leg.${side}.heel`) > 0.09);
        assert.ok(high(`leg.${side}.foot`) > 0.05);
        // Heel first, then ball. Bring the actor forward as the game does.
        for (const [part, from, to] of [['heel', 0, 0.5], ['foot', 0.2, 1]]) {
          const joint = `leg.${side}.${part}`;
          const start = side === 'R' ? last / 2 : 0;
          const corner = pointOnSkin([side === 'R' ? -0.14 : 0.14, 0, part === 'heel' ? -0.067 : 0.175]);
          let print;
          for (let k = Math.ceil(from * stance * last); k <= to * stance * last; k++) {
            const [x, , z] = corner(frames[(start + k) % last]);
            const place = [x, z + speed * seconds * k / last];
            print ??= place;
            assert.ok(gap(print, place) < 0.005, `${name} ${joint} at sample ${k}`);
          }
        }
      }
    }
    if (name === 'Strike') {
      assert.ok(guide[39] > 0.26 && guide[60] < 0.04 && guide[96] > 0.13, 'slide and gather');
      // The upper hand comes down the shaft with the blow, not while the hammer is still up.
      assert.ok(guide[48] > 0.15 && guide[54] > 0.06, 'late slide');
      assert.ok(guide.slice(40, 61).every((x, k) => x < guide[39 + k]), 'one slide');
      assert.ok(guide.every((x) => x > -0.035 && x < 0.45), 'guide hand between butt hand and head');
      // Hips start down while the head of the hammer still hangs over the guard.
      const hammer = (k) => {
        const { p, q } = frames[k].get('haft');
        return add(p, rotate(q, [0.72, 0, 0]))[1];
      };
      assert.ok(heights('hips')[39] - heights('hips')[45] > 0.02 && hammer(45) > 2.2, 'hips first');
      const lift = frames[39];
      const behind = (k) => {
        const { p, q } = frames[k].get('haft');
        return add(p, rotate(q, [0.72, 0, 0]))[2] - p[2];
      };
      assert.ok(lift.get('arm.R.lower').p[1] > lift.get('arm.R.upper').p[1] + 0.15, 'elbow clear of ribs');
      assert.ok(behind(39) < -0.45 && behind(45) < -0.33 && behind(55) > 0.5, 'head trails the hands');
      assert.ok(lift.get('arm.L.lower').p[0] - lift.get('arm.R.lower').p[0] > 0.56, 'elbows apart');
      for (const side of ['L', 'R']) {
        const arm = `arm.${side}`;
        const reach = (k) => gap(frames[k].get(arm + '.upper').p, frames[k].get(arm + '.hand').p);
        // Longest at the hit, yet with a bend left in it: the arm is 0.71 long.
        for (let k = 40; k < 72; k++) assert.ok(reach(60) >= reach(k), `${arm} longest at the hit, not at ${k}`);
        assert.ok(reach(60) > 0.66 && reach(60) < 0.685 && reach(60) - reach(68) > 0.1, arm + ' takes the weight');
        const shoulder = (k) => frames[k].get(arm + '.upper').p;
        // It points ahead, away from the ribs, and doesn't hang down.
        const [, down, ahead] = add(frames[60].get(arm + '.hand').p, shoulder(60).map((v) => -v));
        assert.ok(ahead > 0.42 && -down < ahead, arm + ' reaches ahead');
        assert.ok(shoulder(60)[1] - shoulder(68)[1] > 0.085, arm + ' sinks after contact');
        assert.ok(shoulder(68)[1] - shoulder(70)[1] > 0.01, arm + ' goes on sinking');
        assert.ok(shoulder(39)[1] > shoulder(18)[1] + 0.06 && shoulder(51)[2] > shoulder(39)[2] + 0.18, 'shoulder drive');
        // A shoulder can rise against the chest. The cap must travel on that arm.
        const sign = side === 'R' ? -1 : 1;
        const chest = lift.get('chest');
        const rest = add(chest.p, rotate(chest.q, [sign * 0.29, 0.05, 0]));
        assert.ok(shoulder(39)[1] > rest[1] + 0.008, arm + ' shoulder lift');
        const cap = pointOnSkin([sign * 0.35, 1.615, 0]);
        // A half turn against the upper arm pinches the sleeve shut.
        for (const pose of frames) {
          const { p, q: a } = pose.get(arm + '.upper'), b = pose.get(arm + '.lower').q;
          assert.ok(gap(cap(pose), add(p, rotate(a, [sign * 0.06, 0.105, 0]))) < 0.03, arm + ' plate');
          assert.ok(Math.abs(a.reduce((sum, v, j) => sum + v * b[j], 0)) > 0.2, arm + ' elbow twist');
        }
      }
      const blow = frames[60];
      const { p } = blow.get('haft');
      // Keep the rear shin above the boot as the weight comes forward.
      assert.ok(blow.get('leg.R.lower').p[1] > 0.30, 'rear knee');
      assert.ok(gap(p, frames[70].get('haft').p) < 0.001, 'pause on impact');
      assert.ok(frames[18].get('leg.L.foot').p[2] - frames[18].get('leg.R.foot').p[2] > 0.45);
      assert.ok(high('haft') - low('haft') > 0.8);
      const rim = pointOnSkin([0.855, 1.07, 0.507]);
      for (const f of frames.slice(60, 71)) assert.ok(Math.abs(rim(f)[1]) < 0.015, 'hammer on the ground');
      assert.ok(gap(blow.get('leg.L.foot').p, blow.get('leg.R.foot').p) > 0.7);
    }
    if (name === 'Walk') {
      // A heavy hammer goes along with the body. It doesn't bob in the hands.
      for (const side of ['L', 'R']) assert.ok(high(`arm.${side}.hand`) - low(`arm.${side}.hand`) < 0.12, `carried hand ${side}`);
    }
    if (name === 'Jump') {
      // From the crouch to the landing the head of the hammer stays below the visor.
      for (const f of frames.slice(Math.round(0.2 / 1.6 * last), Math.round(1.36 / 1.6 * last))) {
        const { p, q } = f.get('haft');
        assert.ok(add(p, rotate(q, [0.72, 0, 0]))[1] < f.get('head').p[1], 'hammer below the visor');
      }
      // The body rises without a stop, and the hands swing the hammer up to the chest on the way.
      const at = (seconds) => Math.round(seconds / 1.6 * last), hips = heights('hips');
      for (let k = at(0.45); k < at(0.77); k++) assert.ok(hips[k + 1] > hips[k] + 0.001, `the leap stands still at sample ${k}`);
      for (const side of ['L', 'R']) {
        const under = (k) => frames[k].get(`arm.${side}.upper`).p[1] - frames[k].get(`arm.${side}.hand`).p[1];
        assert.ok(under(at(0.82)) < 0.18 && under(at(0.54)) > under(at(0.82)) + 0.04, `hand ${side} swings up in the leap`);
      }
      const top = frames[Math.round(0.82 / 1.6 * last)];
      for (const [side, x, z] of [['L', 0.19, 0.31], ['R', -0.19, -0.12]]) {
        const [across, up, ahead] = top.get(`leg.${side}.foot`).p;
        assert.ok(up > 0.5 && gap([across, ahead], [x, z]) < 0.01, `Jump foot ${side}`);
      }
    }
    if (name === 'Hit') {
      assert.ok(frames[26].get('leg.R.foot').p[2] < -0.4);
      assert.ok(frames[38].get('leg.L.foot').p[2] < -0.2, 'second stagger step');
      assert.ok(low('head') < 1.45 && heights('head').at(-1) > 1.58);
    }
    if (name === 'Fall') {
      // One hand reaches the ground while its shoulder is still up, and no arm falls as stiff as a stick.
      const caught = frames.filter((f) => f.get('arm.R.hand').p[1] < 0.13 && f.get('arm.R.upper').p[1] > 0.35);
      assert.ok(caught.length > 0, 'a hand catches the fall');
      for (const f of caught) assert.ok(rotate(f.get('arm.R.hand').q, [1, 0, 0])[1] < -0.9, 'the palm is on the ground, not the fist');
      for (const side of ['L', 'R']) for (const f of frames.slice(24, 68)) {
        const [top, elbow, hand] = ['upper', 'lower', 'hand'].map((part) => f.get(`arm.${side}.${part}`).p);
        assert.ok(gap(top, hand) < 0.98 * (gap(top, elbow) + gap(elbow, hand)), `bent arm ${side}`);
      }
      assert.ok(low('leg.L.lower') > 0.11 && low('leg.L.lower') < 0.23, 'buckling knee');
      const head = heights('head');
      assert.ok(head.slice(1).every((v, k) => head[k] - v < 0.08), 'gradual fall');
      const tipped = frames[25].get('haft');
      assert.ok(rotate(tipped.q, [0.72, 0, 0])[1] < -0.35, 'hammer falls head first');
      const end = frames.at(-1), grip = end.get('haft').p;
      assert.ok(heights('head').at(-1) < 0.26);
      const pommel = add(grip, rotate(end.get('haft').q, [-0.334, 0, 0]));
      assert.ok(Math.abs(pommel[1] - 0.06) < 0.005, 'pommel on the floor');
      assert.ok(grip[1] < 0.16 && gap(grip, frames.at(-17).get('haft').p) < 0.001);
      for (const side of ['L', 'R']) assert.ok(gap(grip, end.get(`arm.${side}.hand`).p) > 0.5);
    }
  }
}
