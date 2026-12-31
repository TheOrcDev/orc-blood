// Forge a coat of scales, a crested closed helm, a cloak and a long pike over the test figure's walking skeleton.
// The joint order and centimetres follow figure/files/make.mjs. The two tail joints become ankles and the walk is authored below.
import fs from 'node:fs';
const rig = fs.readFileSync(new URL('../../../figure/files/strider.glb', import.meta.url));
const end = 20 + rig.readUInt32LE(12);
const doc = JSON.parse(rig.subarray(20, end));
const parts = [rig.subarray(end + 8)];
// guard, shield and company fill the crowd. The others lead the column one by one.
const kind = process.argv[3] ?? 'guard';
const shield = kind === 'shield' || kind === 'veteran';
const helmet = kind === 'guard' || kind === 'shield' || kind === 'bearer';
const xyz = [], normal = [], rgba = [], joints = [], weights = [], indices = [];
const iron = [0.19, 0.235, 0.30], mail = [0.087, 0.11, 0.16], dark = [0.026, 0.019, 0.024];
const gold = [0.92, 0.52, 0.15], copper = [0.55, 0.24, 0.06], red = {shield:[0.055,0.15,0.24],scout:[0.10,0.15,0.055],heavy:[0.20,0.11,0.06],veteran:[0.30,0.26,0.20],bearer:[0.62,0.34,0.03]}[kind] ?? [0.48, 0.022, 0.014], wine = [0.19, 0.006, 0.008];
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
      for (const [k, point] of [ring(a,i), ring(a,i+1), ring(b,i+1), ring(b,i)].entries()) {
        xyz.push(...point);
        const around = angle + (k === 0 || k === 3 ? -1 : 1) * Math.PI / n;
        normal.push(Math.sin(around)*Math.cos(slope), Math.sin(slope), Math.cos(around)*Math.cos(slope));
        rgba.push(...tint(b[3], 0.98 + 0.02 * Math.sin(i*7)), 1);
        joints.push(joint,0,0,0);
        weights.push(1,0,0,0);
      }
      if (a[1]) indices.push(first,first+1,first+2);
      if (b[1]) indices.push(first,first+2,first+3);
    }
  }
}
// The cloak hangs on the shoulders. Two joints down its back carry the folds a
// little later than the shoulders turn. Give both faces a hem and a gold stripe.
const long = {heavy:0.42,scout:0.66,veteran:0.9}[kind] ?? 1;
const cloth = (i,j) => {
  const x = (i-5)/5, v = long*j/5, fold = Math.cos(i*Math.PI);
  const scallop = j === 5 ? (i%3)*3+Math.abs(x)*9 : 0;
  const point = [x*(26+6*v), 155-109*v+scallop, -17-(kind === 'heavy' ? 16 : 0)-15*v+7*x*x + fold*(2+3*v)];
  const outward = [(i%2===0 ? -1 : 1)*0.46, -0.4, -0.79];
  const color = j === 0 || j === 4 ? (kind === 'company' ? wine : copper) : i === 1 || i === 8 ? gold : red;
  const index = xyz.length/3, a = Math.min(1,v*2), b = Math.max(0,2*v-1);
  xyz.push(...point);
  normal.push(...outward);
  rgba.push(...tint(color,fold===1 ? 0.6 : 1),1);
  joints.push(1,16,17,0);
  weights.push(1-a,a-b,b,0);
  return index;
};
// The wings of the column stay well back. Give them the same joints and
// colours, with a single band for each limb and a folded mantle.
function company() {
  for (const s of [1,-1]) {
    const thigh = s===1 ? 10 : 12, arm = s===1 ? 4 : 7;
    shell(thigh,s*11,0,4,[[46,8,9],[70,13,14,iron],[94,12,14,red]]);
    shell(thigh+1,s*11,0,4,[[7,7,9],[52,10,11,mail]]);
    shell(s===1?14:15,s*11,6,4,[[0,10,19],[15,9,13,dark]]);
    shell(arm,s*29,0,4,[[114,7,8],[143,15,16,iron],[156,0,0,copper]]);
    shell(arm+1,s*29,3,4,[[84,7,7],[121,9,10,mail]]);
  }
  shell(1,0,0,6,[[86,20,14],[110,18,16,mail],[142,26,19,iron],[154,14,13,copper]]);
  shell(3,0,5,6,[[155,12,14],[175,15,17,mail],[182,17,18,gold],[198,0,0,iron]]);
  shell(9,-29,3,3,[[12,3,3],[236,3,3,dark],[248,7,7,copper],[267,0,0,iron]]);
  for (let i=0; i<10; i+=5) {
    const a=cloth(i,0), b=cloth(i+5,0), c=cloth(i+5,5), d=cloth(i,5);
    indices.push(a,b,c, a,c,d, a,c,b, a,d,c);
  }
}
if (kind === 'company') company();
else parade();

function parade() {
  for (const s of [1,-1]) {
    const thigh = s === 1 ? 10 : 12, arm = s === 1 ? 4 : 7;
    shell(thigh,s*11,0,8,[[42,8,9],[64,9,10,iron],[94,11,12,mail]]);
    // Separate tassets move with each thigh.
    shell(thigh,s*11,0,8,[[63,12,14],[66,12,14,gold],[78,12,14,red],[80,12,14,copper],[95,12,13,red]]);
    shell(thigh+1,s*11,1,7,[[8,7,8],[14,7,9,mail],[39,9,10,iron],[42,10,10,copper],[51,8,9,mail],[54,0,0,iron]]);
    shell(s === 1 ? 14 : 15,s*11,1,8,[[0,9,17,null,6],[3,9,17,dark,6],[8,8,14,mail,4],[16,7,9,dark],[18,0,0,iron]]);
    shell(arm,s*29,0,8,[[111,6,8],[135,10,11,mail],[138,15,16,copper],[148,16,17,iron],[154,11,13,gold],[162,0,0,iron]]);
    shell(arm+1,s*29,2,7,[[91,7,7],[100,7,7,dark],[104,8,9,copper],[122,8,8,iron]]);
    shell(arm+2,s*29,3,7,[[81,0,0],[84,7,7,dark],[92,8,8,mail],[97,0,0,dark]]);
  }
  shell(0,0,0,12,[[86,22,15],[96,22,15,wine],[105,21,17,dark],[109,21,17,copper]]);
  shell(0,0,17,6,[[95,0,0],[99,6,3,gold],[104,6,3,copper],[108,0,0,gold]]);
  shell(1,0,1,12,[[105,20,16],[118,20,16,mail],[121,21,17,copper],[141,28,21,iron],[145,27,17,copper],[152,18,15,copper],[161,10,11,mail]]);
  for (let j=0; j<5; j++) for (let i=0; i<10; i++) {
    const a=cloth(i,j), b=cloth(i+1,j), c=cloth(i+1,j+1), d=cloth(i,j+1);
    indices.push(a,b,c, a,c,d, a,c,b, a,d,c);
  }
  // Two bronze cheek plates framing the slit under the brow.
  if (helmet) for (const sign of [-1,1]) {
    shell(3,sign*7.7,19,4,[[160,0,0],[165,4.7,3.8,copper],[171,5,3.1,iron],[173,0,0,mail]]);
  }
  // Raised rivets, a brow above the eye slit and a vertical ridge on the cuirass.
  shell(1,0,18,5,[[108,0,0],[129,4,4,copper,4],[147,2,3,gold],[151,0,0,copper]]);
  if (helmet) shell(3,0,7,10,[[173,14,17],[175,16,19,gold],[177,14,17,copper]]);
  for (const s of [1,-1]) {
    const arm = s===1 ? 4 : 7, shin = s===1 ? 11 : 13;
    shell(arm,s*32,0,7,[[132,14,15],[134,15,16,copper],[140,12,15,iron],[148,9,9,mail]]);
    shell(arm+2,s*25,8,5,[[84,0,0],[87,4,4,copper],[95,3,3,iron],[96,0,0,gold]]);
    shell(shin,s*11,10,6,[[39,0,0],[47,9,5,copper],[55,6,3,iron],[59,0,0,gold]]);
    if (helmet) shell(3,s*10,13,5,[[155,0,0],[161,5,7,copper],[172,5,6,iron],[173,0,0,gold]]);
    shell(1,s*18,16,6,[[138,0,0],[144,5,5,gold],[150,0,0,copper]]);
  }
  if (helmet) shell(3,0,5,14,[[154,6,10],[160,11,14,mail],[168,13,17,iron],[173,12,15,dark],[177,14,17,iron],[181,13,16,mail],[189,9,11,iron],[198,0,0,iron]]);
  if (helmet) shell(3,0,20,5,[[160,0,0],[179,3,3,gold],[188,0,0,copper]]);
  if (!helmet) head();
  if (shield) {
    if (helmet) shell(3,0,4,8,[[190,8,8],[197,5,5,gold],[206,0,0,iron]]);
    // Drawn down to a point below its boss. Turn its axis from up to outward.
    const start = xyz.length;
    shell(6,0,0,16,[[-4,0,0],[-3,33,33,dark],[1,34,34,gold],[3,30,30,copper],[6,9,9,red],[11,7,7,gold],[14,0,0,copper]]);
    for (let k=start; k<xyz.length; k+=3) {
      const [x,y,z] = xyz.slice(k,k+3);
      xyz.splice(k,3, 39+y,91-x*(x>0 ? 1.41 : 0.96),3+z*(x>0 ? 1-0.017*x : 0.88));
      [normal[k],normal[k+1]]=[normal[k+1],-normal[k]];
    }
  } else if (helmet) {
    shell(3,0,2,8,[[187,5,12],[201,4,19,red,-4],[211,3,14,red,-14],[218,0,0,red,-27]]);
  }
  // Both the spear and glove belong to the wrist. The local shaft goes through its pivot.
  if (!helmet) return weapon();
  shell(9,-29,3,6,[[12,1.5,1.5],[228,1.5,1.5,dark],[233,3,3,gold],[238,2,2,copper],[244,5,3,iron],[267,0,0,[0.65,0.72,0.81]]]);
  shell(9,-29,3,6,[[207,2,2],[228,2,2,red]]);
}
// A great helm with horns, a hood, or a bare head with a grey beard.
function head() {
  const skin = [0.42,0.23,0.14], grey = [0.40,0.39,0.37], horn = [0.55,0.46,0.31], hide = [0.13,0.075,0.04];
  if (kind === 'heavy') {
    shell(3,0,5,10,[[152,10,12],[160,15,17,mail],[176,16,18,iron],[180,17,19,copper],[194,15,16,iron],[197,0,0,dark]]);
    shell(3,0,20,6,[[172,0,0],[174,11,4,dark],[177,0,0,dark]]);
    for (const s of [1,-1]) shell(3,s*19,5,6,[[180,6,6],[190,5,5,horn],[204,3.4,3.4,horn],[218,0,0,horn]]);
    // Fur across the shoulders makes this one the widest.
    shell(1,0,-2,11,[[138,30,20],[146,37,24,hide],[154,30,20,tint(hide,1.6)],[163,14,12,hide]]);
  } else if (kind === 'scout') {
    shell(3,0,8,9,[[155,7,9],[163,11,13,skin],[176,11,13,skin],[184,0,0,skin]]);
    shell(3,0,3,10,[[150,17,15],[160,16,16,red,-3],[178,15,16,red,-3],[191,10,13,tint(red,1.3),-6],[200,0,0,red,-16]]);
    // A quiver across the back.
    shell(1,9,-23,7,[[104,6,6],[108,7,7,copper],[146,8,8,hide],[150,8,8,gold]]);
    for (const a of [-3,0,3]) shell(1,9+a,-23+a*0.6,4,[[146,1,1],[163,1,1,dark],[165,3,3,[0.7,0.66,0.55]],[176,0,0,[0.7,0.66,0.55]]]);
  } else {
    shell(3,0,6,10,[[154,8,9],[162,12,13,skin],[176,13,15,skin],[186,11,13,skin],[195,0,0,skin]]);
    shell(3,0,3,10,[[172,14,14],[182,14.5,15,grey,-2],[192,11,12,grey,-2],[200,0,0,grey,-3]]);
    shell(3,0,14,8,[[143,0,0],[150,7,5,grey],[162,11,8,grey],[169,9,6,grey],[172,0,0,grey]]);
  }
}
// An axe as tall as its bearer, a short spear, or a drawn sword held upright.
function weapon() {
  const steel = [0.62,0.69,0.78];
  if (kind === 'heavy') {
    shell(9,-29,3,6,[[14,2.2,2.2],[222,2.2,2.2,dark],[228,0,0,gold]]);
    for (const s of [1,-1]) shell(9,-29,3+s*13,6,[[180,0,0],[184,1.6,5,steel,s*6],[199,2.4,12,steel],[214,1.6,5,steel,s*6],[218,0,0,steel]]);
    shell(9,-29,3,6,[[190,3.4,3.4],[208,3.4,3.4,gold]]);
  } else if (kind === 'scout') {
    shell(9,-29,3,6,[[32,1.4,1.4],[196,1.4,1.4,dark],[199,2.4,2.4,copper],[208,1.4,5,steel],[226,0,0,steel]]);
  } else {
    shell(9,-29,3,6,[[74,3,3],[79,2,2,gold],[93,1.8,1.8,dark],[94,3,13,gold],[97,3,13,gold]]);
    shell(9,-29,3,4,[[97,1.2,4.6],[165,1.2,3.8,steel],[178,0,0,steel]]);
  }
}
if (indices.length > 6000 || xyz.length > 18000) throw Error('Guard exceeds the crowd mesh budget');
// Shape each armour plate across the body. A tapered skirt, pointed visor,
// swept pauldrons and flutes give the guards a different outline from each side.
if (kind !== 'company') {
  for (let k=0; k<xyz.length/3; k++) {
    const j = joints[4*k], n = 3*k;
    const x = xyz[n], y = xyz[n+1], z = xyz[n+2];
    const centre = 1-Math.min(1,Math.abs(x)/24);
    if (j === 1 && y < 153 && z > -10 && !joints[k*4+1]) {
      xyz[n] *= 0.88;
      xyz[n+1] -= 8*centre*Math.max(0,z/20);
      xyz[n+2] += 4*centre*Math.max(0,z/20);
    }
    if (j === 3 && helmet && y < 198) {
      xyz[n] *= 0.8;
      if (y > 177) xyz[n+1] += (y-177)*0.26;
      if (y < 174 && z > 14) xyz[n+2] += 5*centre;
      xyz[n+1] += (y<173 ? -5 : 3)*centre*Math.max(0,z/21);
      xyz[n+2] = xyz[n+2]*0.89+2;
    }
    if (j === 4 || j === 7) {
      const axle = Math.sign(x)*29;
      xyz[n] = axle + ({heavy:1,scout:0.55}[kind] ?? 0.75)*(x-axle);
      xyz[n+1] += Math.max(0,Math.abs(x)-28)*(y<146 ? -0.65 : 0.29);
      xyz[n+2] *= 0.77;
    }
    if (j===5 || j===8 || ((j===6 || j===9) && y>=81 && y<=97 && Math.abs(x)<37)) {
      const axle = Math.sign(x)*29;
      xyz[n] = axle + (x-axle)*0.79;
      xyz[n+2] = 3+(z-3)*0.82;
    }
    if (j >= 10 && j <= 15) {
      const axle = Math.sign(x)*11;
      xyz[n] = axle + (x-axle)*(y>70 ? 0.82 : 0.76);
      if (j===11 || j===13) xyz[n+2] = 1 + (z-1)*(0.71+0.15*Math.sin((y-10)/13));
      if (j===14 || j===15) xyz[n+1] *= 1-0.24*Math.max(0,z/23);
      if (j===10 || j===12) xyz[n+1] -= 6*Math.max(0,z/14)*Math.max(0,1-Math.abs(y-67)/18);
    }
    // One is built like a door, another like a lath.
    const wide = {heavy:1.17,scout:0.86}[kind];
    if (wide && (j < 2 || j === 10 || j === 12) && !joints[k*4+1]) { xyz[n] *= wide; xyz[n+2] *= wide; }
  }
}
let offset = parts[0].length;
function add(data,type,componentType,more={}) {
  const bufferView = doc.bufferViews.push({buffer:0,byteOffset:offset,byteLength:data.byteLength}) - 1;
  offset += data.byteLength;
  parts.push(Buffer.from(data.buffer));
  const count = data.length / ({VEC3:3,VEC4:4,SCALAR:1,MAT4:16})[type];
  return doc.accessors.push({bufferView,type,componentType,count,...more}) - 1;
}
// Keep the bind positions of Strider's hips and knees. Add one independent boot on each leg.
const bind = doc.accessors[doc.skins[0].inverseBindMatrices];
const base = doc.bufferViews[bind.bufferView].byteOffset + (bind.byteOffset ?? 0);
doc.nodes[0].children = doc.nodes[0].children.filter(i => i !== 14);
for (const [ankle, knee, x] of [[14,11,11],[15,13,-11]]) {
  doc.nodes[ankle] = {name:x>0?'ankle.L':'ankle.R', translation:[0,-39,-2]};
  doc.nodes[knee].children = [ankle];
  for (const [i,v] of [-x,-9,0].entries()) parts[0].writeFloatLE(v,base + ankle*64 + (12+i)*4);
}
// Keep the mesh node last, after the two new joints. Bind matrices are in centimetres.
const body = doc.nodes.pop();
doc.nodes[1].children.push(16);
doc.nodes.push({name:'cloak',translation:[0,34,-16],children:[17]},
  {name:'hem',translation:[0,-52,-7]},body);
doc.scenes[0].nodes = [0,18];
const matrices = new Float32Array(18*16);
for (let i=0; i<16*16; i++) matrices[i] = parts[0].readFloatLE(base+4*i);
for (const [k,y,z] of [[16,152,-16],[17,100,-23]]) {
  doc.skins[0].joints.push(k);
  matrices.set([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,-y,-z,1],16*k);
}
doc.skins[0].inverseBindMatrices = add(matrices,'MAT4',5126);
const frames = Array.from({length:49}, (_,k) => k/48);
const input = add(Float32Array.from(frames),'SCALAR',5126,{min:[0],max:[1]});
const samplers = [], channels = [];
function track(node,path,values) {
  const output = add(Float32Array.from(values.flat()),path==='translation'?'VEC3':'VEC4',5126);
  channels.push({sampler:samplers.length,target:{node,path}});
  samplers.push({input,output,interpolation:'LINEAR'});
}
const turn = (node,axis,angle) => track(node,'rotation',frames.map(t=>{
  const h=angle(t)/2, q=[0,0,0,Math.cos(h)];
  q[axis]=Math.sin(h);
  return q;
}));
const beat = t => Math.cos(t*Math.PI*2);
const sink = t => -2.4 - 6.8*beat(t)**2;
track(0,'translation',frames.map(t=>[0,95+sink(t),0]));
// Shoulders move laterally over the supporting boot without shifting its sole.
track(1,'translation',frames.map(t=>[3.2*Math.sin(t*2*Math.PI), 23, 0]));
// One round covers 150 cm. The planted half travels back 75 cm at the speed of the
// road, and the return curve matches that speed at both ends. Solve thigh and shin
// angles in the sagittal plane.
const stride = 150, thigh = Math.hypot(44,2), shin = Math.hypot(39,2);
const smooth = x => { x = Math.min(1,Math.max(0,x)); return x*x*(3-2*x); };
function leg(t) {
  // The heel lands first with the toe up, the sole lies flat, then the heel
  // rises over the toe. The boot turns about whichever end is on the ground.
  const u = 2*t-1, planted = u<=0;
  const reach = stride*(planted ? 0.25-t : -0.25-0.5*u+smooth(u));
  const roll = planted ? -0.21*smooth(1-t*9) + 0.40*smooth(1-(0.5-t)*7)
    : 0.40 - 0.61*smooth(u) + 0.17*Math.sin(u*2*Math.PI);
  const edge = roll>0 ? 23 : -11;
  const z = reach + 9*Math.sin(roll) + edge*(1-Math.cos(roll));
  // In the air the turn passes from toe to heel without a jerk. Never lower than the sole.
  const round = planted ? 0 : 0.14*Math.sin(Math.PI*u);
  const lift = (planted ? 0 : 9*Math.sin(Math.PI*u)**2) + 6*Math.sin(roll)
    + 17*Math.hypot(Math.sin(roll),round) + 9*(Math.cos(roll)-1);
  return bend(83 + sink(t) - lift, z, roll);
}
// Hip, knee and ankle for an ankle this far below the hip and in front of it.
function bend(down,z,roll) {
  const d = Math.hypot(down,z);
  if (d>=thigh+shin) throw Error('Unreachable step');
  const fold = Math.acos((d*d-thigh*thigh-shin*shin)/(2*thigh*shin));
  const top = Math.atan2(-z,down) - Math.atan2(shin*Math.sin(fold),thigh+shin*Math.cos(fold));
  const hip = top + Math.atan2(2,44);
  const knee = fold - Math.atan2(2,39) - Math.atan2(2,44);
  return [hip,knee,-hip-knee+roll];
}
for (const [offset,bones] of [[0,[10,11,14]],[0.5,[12,13,15]]]) {
  bones.forEach((node,i)=>turn(node,0,t=>leg((t+offset)%1)[i]));
}
// Yaw, forward lean and weight over the supporting leg, in that order
// from parent to child. The torch follows these same three rotations.
track(1,'rotation',frames.map(t=>{
  const y=0.315*beat(t)/2;
  const x=(0.185+0.068*Math.cos(t*4*Math.PI-0.72))/2;
  const z=0.11*Math.sin(t*2*Math.PI)/2;
  const c=Math.cos, s=Math.sin;
  return [c(y)*s(x)*c(z)+s(y)*c(x)*s(z), s(y)*c(x)*c(z)-c(y)*s(x)*s(z),
    c(y)*c(x)*s(z)-s(y)*s(x)*c(z), c(y)*c(x)*c(z)+s(y)*s(x)*s(z)];
}));
turn(6,1,t=>shield ? -0.39+0.22*Math.sin(t*2*Math.PI) : 0.04*beat(t));
turn(3,1,t=>-0.22*beat(t)+0.06*Math.sin(t*2*Math.PI));
turn(2,0,t=>0.055*Math.sin(t*4*Math.PI)-0.18);
// The cloak hangs from leaning shoulders, so it turns back by their lean. It swings
// to the side with each round and to the back with each step, the hem a little later.
track(16,'rotation',frames.map(t=>{
  const x=(-0.13+0.05*Math.sin(t*4*Math.PI-0.9))/2, z=0.13*Math.sin(t*2*Math.PI-0.6)/2;
  return [Math.sin(x)*Math.cos(z),-Math.sin(x)*Math.sin(z),Math.cos(x)*Math.sin(z),Math.cos(x)*Math.cos(z)];
}));
turn(17,0,t=>0.10+0.15*Math.sin(t*4*Math.PI-1.9));
turn(4,0,t=>(shield?0.39:0.62)*beat(t));
turn(5,0,t=>(shield?-0.59:-0.23)+0.08*beat(t));
const upper=t=>-0.09-0.21*beat(t);
const lower=t=>-1.04+0.07*Math.sin(t*2*Math.PI);
turn(7,0,upper);
turn(8,0,lower);
turn(9,0,t=>-upper(t)-lower(t)+0.075+0.135*beat(t));
doc.animations=[{name:'Walk',samplers:samplers.splice(0),channels:channels.splice(0)}];
if (kind === 'company') doc.animations.push(salute());
// The troops beside the road. The first half of the clip moves the weight, shoulders
// and gaze from one side to the other. The second half thrusts the pike high above the head and stamps,
// and ends where the first began. The game runs to and fro in the first half and
// all the way round when the salute passes.
function salute() {
  const part = t => Math.max(0,2*t-1);
  const side = t => t<0.5 ? 1-4*t : 2*smooth(part(t))-1;
  const up = t => smooth(part(t)*3.2)*smooth((1-part(t))*2.6);
  const stamp = t => 13*Math.sin(Math.PI*Math.min(1,part(t)*2.6))**2;
  const dip = t => -2.6 - 5*Math.sin(Math.PI*smooth((part(t)-0.3)*2.2))**2;
  track(0,'translation',frames.map(t=>[0,95+dip(t),0]));
  track(1,'translation',frames.map(t=>[3.4*side(t),23,0]));
  for (const [bones,z,lift] of [[[10,11,14],7,()=>0],[[12,13,15],-6,stamp]]) {
    bones.forEach((node,i)=>turn(node,0,t=>bend(83+dip(t)-lift(t),z,0)[i]));
  }
  turn(1,1,t=>0.24*side(t)*(1-up(t)));
  turn(2,0,t=>-0.05-0.16*up(t));
  turn(3,1,t=>0.42*side(t)*(1-up(t)));
  turn(16,2,t=>-0.07*side(t));
  turn(17,0,t=>0.1+0.2*up(t));
  turn(4,0,t=>-0.05-0.35*up(t));
  turn(5,0,t=>-0.2-1.25*up(t));
  const upper = t => -0.09-2.5*up(t), lower = t => -1.04+0.86*up(t);
  turn(7,0,upper);
  turn(8,0,lower);
  turn(9,0,t=>-upper(t)-lower(t)+0.05+0.1*up(t));
  return {name:'Salute',samplers:samplers.splice(0),channels:channels.splice(0)};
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
