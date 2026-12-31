// Check the exported tracks and weights, including the planted half of both steps.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const top = {guard:267, shield:267, company:267, bearer:267, heavy:228, scout:226, veteran:178};
for (const kind of Object.keys(top)) test(kind + ' plants each boot and keeps the weapon in hand', t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'march-'));
  const file = path.join(temp, 'guard.glb');
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  execFileSync(process.execPath, [path.join(import.meta.dirname, 'guard.mjs'), file, kind]);
  const glb = fs.readFileSync(file);
  const end = 20 + glb.readUInt32LE(12);
  const doc = JSON.parse(glb.subarray(20, end));
  const read = index => {
    const a = doc.accessors[index];
    const v = doc.bufferViews[a.bufferView];
    const start = glb.byteOffset + end + 8 + (v.byteOffset ?? 0);
    return a.componentType === 5121 ? new Uint8Array(glb.buffer, start, v.byteLength)
      : new Float32Array(glb.buffer, start, v.byteLength / 4);
  };
  const walk = doc.animations.find(a => a.name === 'Walk');
  const curves = walk.channels.map(c => [c.target.node, read(walk.samplers[c.sampler].output)]);
  const track = (node,path) => curves.find(([n],i) =>
    node === n && (!path || walk.channels[i].target.path === path))[1];
  const frame = read(walk.samplers[0].input);
  const shape = doc.meshes[0].primitives[0];
  assert.ok(doc.accessors[shape.indices].count <= (kind === 'company' ? 720 : 6000));
  const skin = doc.skins[0];
  assert.equal(doc.accessors[skin.inverseBindMatrices].count, skin.joints.length);
  for (const name of ['cloak','hem']) {
    const node = doc.nodes.findIndex(n => n.name === name);
    assert.ok(skin.joints.includes(node));
    const rotation = track(node);
    assert.ok(rotation.some((v,i) => Math.abs(v - rotation[i%4]) > 0.05));
  }
  // Every joint ends the round where it began.
  for (const [,v] of curves) {
    const n = v.length/frame.length;
    for (let i=0; i<n; i++) assert.ok(Math.abs(v[i]-v[v.length-n+i]) < 1e-5);
  }
  // The arm swings while the pike stays almost upright.
  const tilt = (node,k) => 2*Math.atan2(track(node)[4*k],track(node)[4*k+3]);
  assert.ok(tilt(7,24)-tilt(7,0) > 0.4);
  for (let k=0; k<frame.length; k++) {
    const pike = tilt(7,k)+tilt(8,k)+tilt(9,k);
    assert.ok(pike > -0.08 && pike < 0.23);
  }
  const shoulders = track(1,'rotation');
  const sway = track(1,'translation');
  for (let k=0; k<frame.length; k++) {
    assert.ok(Math.abs(Math.hypot(...shoulders.slice(k*4,k*4+4))-1) < 1e-6);
  }
  assert.ok(sway[3*12] > 3 && sway[3*36] < -3);
  assert.ok(shoulders[1] > 0.1 && shoulders[4*24+1] < -0.1);
  const vertices = read(shape.attributes.POSITION);
  const joints = read(shape.attributes.JOINTS_0);
  const weights = read(shape.attributes.WEIGHTS_0);
  const tip = vertices.findIndex((v,i) => i%3 === 1 && v === top[kind] && doc.nodes[skin.joints[joints[4*((i-1)/3)]]].name === 'hand.R');
  assert.ok(tip >= 0);
  const first = 4*((tip-1)/3);
  assert.equal(doc.nodes[skin.joints[joints[first]]].name, 'hand.R');
  assert.equal(weights[first], 1);
  for (const [phase, hip, knee, ankle] of [[0,10,11,14],[0.5,12,13,15]]) {
    for (let k=0; k<frame.length; k++) {
      assert.equal(track(0)[3*k], 0);
      let y = track(0)[3*k+1] + doc.nodes[hip].translation[1], z = 0, angle = 0;
      for (const [a,b] of [[hip,knee],[knee,ankle]]) {
        const q = track(a);
        angle += 2*Math.atan2(q[4*k],q[4*k+3]);
        const [,dy,dz] = doc.nodes[b].translation;
        y += dy*Math.cos(angle) - dz*Math.sin(angle);
        z += dy*Math.sin(angle) + dz*Math.cos(angle);
      }
      const u = (frame[k]+phase)%1;
      const roll = angle + 2*Math.atan2(track(ankle)[4*k],track(ankle)[4*k+3]);
      for (const zEdge of [-11,23]) {
        assert.ok(y - 9*Math.cos(roll) - zEdge*Math.sin(roll) >= -0.001);
      }
      if (u < 0.5) {
        const edge = roll>0 ? 23 : -11;
        const height = y-9*Math.cos(roll)-edge*Math.sin(roll);
        const point = z-9*Math.sin(roll)+edge*Math.cos(roll);
        assert.ok(Math.abs(height) < 0.001);
        assert.ok(Math.abs(point+150*u-37.5-edge) < 0.001);
        if (u===0) assert.ok(roll < -0.15);
        if (u>0.46) assert.ok(roll > 0.2);
      }
    }
  }
});

test('those in line keep both boots down but for the stamp and end where they began', t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'march-'));
  const file = path.join(temp, 'company.glb');
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  execFileSync(process.execPath, [path.join(import.meta.dirname, 'guard.mjs'), file, 'company']);
  const glb = fs.readFileSync(file), end = 20 + glb.readUInt32LE(12);
  const doc = JSON.parse(glb.subarray(20, end));
  assert.deepEqual(doc.animations.map(a => a.name), ['Walk', 'Salute']);
  const clip = doc.animations[1];
  const track = (node,path) => {
    const c = clip.channels.find(c => c.target.node === node && c.target.path === path);
    const a = doc.accessors[clip.samplers[c.sampler].output], v = doc.bufferViews[a.bufferView];
    return new Float32Array(glb.buffer, glb.byteOffset + end + 8 + v.byteOffset, v.byteLength/4);
  };
  for (const c of clip.channels) {
    const v = track(c.target.node,c.target.path), n = c.target.path === 'rotation' ? 4 : 3;
    for (let i=0; i<n; i++) assert.ok(Math.abs(v[i]-v[v.length-n+i]) < 1e-5);
  }
  let highest = 0;
  for (const [hip,knee,ankle,at] of [[10,11,14,7],[12,13,15,-6]]) for (let k=0; k<49; k++) {
    let y = track(0,'translation')[3*k+1] + doc.nodes[hip].translation[1], z = 0, angle = 0;
    for (const [a,b] of [[hip,knee],[knee,ankle]]) {
      const q = track(a,'rotation'), [,dy,dz] = doc.nodes[b].translation;
      angle += 2*Math.atan2(q[4*k],q[4*k+3]);
      y += dy*Math.cos(angle) - dz*Math.sin(angle);
      z += dy*Math.sin(angle) + dz*Math.cos(angle);
    }
    assert.ok(Math.abs(z-at) < 0.001);
    // The soles stay level.
    const foot = track(ankle,'rotation');
    assert.ok(Math.abs(angle + 2*Math.atan2(foot[4*k],foot[4*k+3])) < 0.001);
    if (hip === 10 || k <= 24 || k > 34) assert.ok(Math.abs(y-9) < 0.001);
    else { assert.ok(y > 8.999); highest = Math.max(highest,y-9); }
  }
  assert.ok(highest > 10);
  // The pike stays upright while the arm thrusts it from the hip to high above the head.
  const pike = k => [7,8,9].reduce((n,node) => n + 2*Math.atan2(track(node,'rotation')[4*k],track(node,'rotation')[4*k+3]),0);
  assert.ok(Math.abs(pike(0)-0.05) < 0.001 && Math.abs(pike(24)-0.05) < 0.001);
  assert.ok(Array.from({length:49},(_,k)=>pike(k)).every(a => a > 0 && a < 0.2));
  const angle = (node,k) => 2*Math.atan2(track(node,'rotation')[4*k],track(node,'rotation')[4*k+3]);
  const hand = k => -30*Math.cos(angle(7,k)) - 28*Math.cos(angle(7,k)+angle(8,k));
  assert.ok(hand(0) < -35 && Math.max(...Array.from({length:49},(_,k)=>hand(k))) > 45);
});

test('the leaders differ and let the cloak hang', t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'march-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const shapes = new Set();
  for (const [kind, top] of [['guard',267],['shield',267],['bearer',267],['heavy',228],['scout',226],['veteran',200]]) {
    const file = path.join(temp, kind + '.glb');
    execFileSync(process.execPath, [path.join(import.meta.dirname, 'guard.mjs'), file, kind]);
    const glb = fs.readFileSync(file), end = 20 + glb.readUInt32LE(12);
    const doc = JSON.parse(glb.subarray(20, end));
    const shape = doc.meshes[0].primitives[0];
    const read = index => {
      const a = doc.accessors[index], v = doc.bufferViews[a.bufferView], start = glb.byteOffset + end + 8 + v.byteOffset;
      return a.componentType === 5121 ? new Uint8Array(glb.buffer, start, v.byteLength) : new Float32Array(glb.buffer, start, v.byteLength/4);
    };
    const at = read(shape.attributes.POSITION), joints = read(shape.attributes.JOINTS_0), weights = read(shape.attributes.WEIGHTS_0);
    let highest = -1, lowest = 1e9;
    for (let i=0; i<at.length/3; i++) {
      if (highest < 0 || at[3*i+1] > at[3*highest+1]) highest = i;
      lowest = Math.min(lowest, at[3*i+1]);
      // At rest no cloth stands further out behind than a forearm is long.
      if (joints[4*i+1] === 16 && weights[4*i] < 1) assert.ok(at[3*i+2] > (kind === 'heavy' ? -52 : -40));
    }
    assert.ok(Math.abs(at[3*highest+1]-top) < 0.51 && Math.abs(lowest) < 0.51);
    assert.ok(doc.accessors[shape.indices].count <= 6000);
    assert.equal(doc.animations[0].name, 'Walk');
    shapes.add(doc.accessors[shape.indices].count + ':' + at[3*5+0]);
  }
  assert.ok(shapes.size >= 4);
});
