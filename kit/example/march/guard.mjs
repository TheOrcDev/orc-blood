// Forge a coat of scales, a crested closed helm, a cloak and a long pike over the test figure's walking skeleton.
// The joint order and centimetres follow figure/files/make.mjs. Only the rig and the tracks are kept.
import fs from 'node:fs';
const rig = fs.readFileSync(new URL('../../../figure/files/strider.glb', import.meta.url));
const end = 20 + rig.readUInt32LE(12);
const doc = JSON.parse(rig.subarray(20, end));
const parts = [rig.subarray(end + 8)];
const xyz = [], normal = [], rgba = [], joints = [], weights = [], indices = [];
const iron = [0.19, 0.235, 0.30], mail = [0.087, 0.11, 0.16], dark = [0.026, 0.019, 0.024];
const gold = [0.92, 0.52, 0.15], copper = [0.55, 0.24, 0.06], red = [0.48, 0.022, 0.014], wine = [0.19, 0.006, 0.008];
const tint = (c, a) => c.map(x => x * a);
// Rings of an oval, bottom to top. Each band has its own colour, so the polished edges can catch moonlight.
function shell(joint, x, z, n, rings) {
  const ring = ([y, w, d, , shift = 0], i) => {
    const a = (i + 0.5) * 2 * Math.PI / n;
    return [x + w * Math.sin(a), y, z + d * Math.cos(a) + shift];
  };
  for (let k = 1; k < rings.length; ++k) {
    for (let i = 0; i < n; ++i) {
      const first = xyz.length / 3;
      const a = rings[k - 1], b = rings[k], angle = (i + 1) * 2 * Math.PI / n;
      const slope = Math.atan2(a[1] - b[1], b[0] - a[0]);
      for (const point of [ring(a,i), ring(a,i+1), ring(b,i+1), ring(b,i)]) {
        xyz.push(...point);
        normal.push(Math.sin(angle)*Math.cos(slope), Math.sin(slope), Math.cos(angle)*Math.cos(slope));
        rgba.push(...tint(b[3], 0.94 + 0.06 * Math.sin(i*7)), 1);
        joints.push(joint,0,0,0);
        weights.push(1,0,0,0);
      }
      if (a[1]) indices.push(first,first+1,first+2);
      if (b[1]) indices.push(first,first+2,first+3);
    }
  }
}
for (const s of [1,-1]) {
  const thigh = s === 1 ? 10 : 12, arm = s === 1 ? 4 : 7;
  shell(thigh, s*11, 0, 6, [[42,8,9],[64,9,10,iron],[94,11,12,mail]]);
  shell(thigh+1,s*11,1,6, [[0,10,18,null,6],[9,9,16,dark,5],[14,7,9,mail],[39,9,10,iron],[42,10,10,copper],[51,8,9,mail],[54,0,0,iron]]);
  shell(arm,s*29,0,6, [[111,7,7],[135,9,10,mail],[143,14,15,gold],[156,12,14,iron],[162,0,0,iron]]);
  shell(arm+1,s*29,2,6, [[85,0,0],[89,7,8,dark],[100,7,7,dark],[104,8,9,copper],[122,8,8,iron]]);
}
shell(0,0,0,10,[[65,27,19],[68,27,19,gold],[100,19,15,wine],[107,20,16,dark],[110,20,16,copper]]);
shell(1,0,1,10,[[108,19,16],[132,25,18,iron],[145,26,17,iron],[152,18,15,copper],[161,10,11,mail]]);
shell(1,0,-12,12,[[64,34,10,null,-17],[68,34,10,gold,-17],[126,27,10,red,-5],[153,31,11,wine],[159,13,9,red,4]]);
shell(3,0,5,12,[[153,12,11],[157,13,14,copper],[172,14,16,iron],[176,14,16,dark],[179,16,18,gold],[181,15,17,mail],[191,11,13,iron],[195,0,0,iron]]);
shell(3,0,20,4,[[160,0,0],[179,3,3,gold],[188,0,0,copper]]);
shell(3,0,2,6,[[187,4,13],[198,4,14,red,-3],[204,2,12,red,-9],[205,0,0,red,-14]]);
// The shaft is shouldered against the cuirass, so the tip does not swing with the wrist.
shell(1,-36,3,5,[[12,1.5,1.5],[228,1.5,1.5,dark],[233,3,3,gold],[238,2,2,copper],[244,5,3,iron],[267,0,0,[0.65,0.72,0.81]]]);
shell(1,-36,3,5,[[207,2,2],[228,2,2,red]]);
let offset = parts[0].length;
function add(data,type,componentType,more={}) {
  const bufferView = doc.bufferViews.push({buffer:0,byteOffset:offset,byteLength:data.byteLength}) - 1;
  offset += data.byteLength;
  parts.push(Buffer.from(data.buffer));
  const count = data.length / ({VEC3:3,VEC4:4,SCALAR:1})[type];
  return doc.accessors.push({bufferView,type,componentType,count,...more}) - 1;
}
const range = f => [0,1,2].map(k=>f(...xyz.filter((_,i)=>i%3===k)));
const attributes = {
  POSITION:add(Float32Array.from(xyz),'VEC3',5126,{min:range(Math.min),max:range(Math.max)}),
  NORMAL:add(Float32Array.from(normal),'VEC3',5126),
  COLOR_0:add(Float32Array.from(rgba),'VEC4',5126),
  JOINTS_0:add(Uint8Array.from(joints),'VEC4',5121),
  WEIGHTS_0:add(Float32Array.from(weights),'VEC4',5126),
};
doc.meshes = [{name:'guard',primitives:[{attributes,indices:add(Uint32Array.from(indices),'SCALAR',5125),material:0}]}];
doc.materials = [{name:'scales',pbrMetallicRoughness:{metallicFactor:0.23,roughnessFactor:0.51}}];
doc.asset.generator = 'guard.mjs';
doc.buffers[0].byteLength = offset;
const text = JSON.stringify(doc);
const json = Buffer.from(text.padEnd(Math.ceil(text.length/4)*4));
const words = (...values) => Buffer.from(Uint32Array.from(values).buffer);
fs.writeFileSync(process.argv[2], Buffer.concat([words(0x46546c67,2,28+json.length+offset,json.length,0x4e4f534a),json,words(offset,0x004e4942),...parts]));
