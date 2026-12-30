// orc move: puts movements from models/NAME.blood onto an existing .glb that already has a skeleton.
// Reads the source .glb once in Node (checked and capped), passes only binary rest numbers to Blood, and writes a new assets/NAME.glb.
import fs from 'node:fs';
import path from 'node:path';
import { apart, plainly, refusals } from './apart.mjs';
import { inLine } from './line.mjs';
import { CARVE, MOST, beyond, lay, ownTarget, structOf } from './make.mjs';
import { model } from './model.mjs';
import { move, removeFile } from './move.mjs';
import { filesIn, findGame, fromBlood } from './project.mjs';
import { options, stopped, tell } from './say.mjs';
import { MAX_GLB_BYTES, MOVE_GENERATOR, applyMoves, encodeRest, readSkeleton } from './skeleton.mjs';
import { BLOOD, clangHints, installs, runBlood, systemClang } from './tools.mjs';

export const help = `orc move NAME --onto FILE.glb [--json]
  Puts the movements from models/NAME.blood onto FILE.glb (a model that already has a skeleton) and writes assets/NAME.glb.
  Then it judges the new file as orc model does. Its sheet shows up to eight clips, starting with the new and
  replaced ones when they do not all fit. It never writes over FILE.glb and keeps what it says of its copyright, author and licence.
  The file has a struct with the file's name, Hero for hero.blood and GuardMan for guard_man.blood:
      @derive(Copy)
      pub struct Hero {}
      impl carve.Moves for Hero { fn figure(f: Self) -> Option<carve.Figure> { .. } }
  Use joints: ["thigh.L", "shin.L", "foot.L"] in each line instead of points.
  It runs what lies in models/ as a program on this computer: not in a game that you don't trust.
  --onto FILE.glb    the .glb with a skeleton to animate (read once, never overwritten)`;

const MAIN = (struct, rest, out) => `/// Written by orc move: reads one binary rest skeleton, runs one Moves impl, and writes one file, beside itself.
namespace made
pub fn main() -> u8 {
    let raw = provide { std.sys.SystemFs, std.sys.SystemStdio } {
        try { std.sys.Fs.read("${rest}")? } catch {
            std.sys.IoError { .. } => { std.sys.Stdio.eprintln("its skeleton can't be read") ; return 1u8 }
        }
    }
    // the game's movements are asked here, with no access to files, stdio, network or programs
    let it = try { carve.moved_onto(models.${struct} {}, raw.view_of())? } catch {
        carve.Error { detail, .. } => { provide { std.sys.SystemStdio } { std.sys.Stdio.eprintln(detail) } ; return 1u8 }
    }
    provide { std.sys.SystemFs, std.sys.SystemStdio } {
        try { std.sys.Fs.write_atomic("${out}", it.view_of())? ; 0u8 } catch {
            std.sys.IoError { .. } => { std.sys.Stdio.eprintln("its numbers can't be written: is there room on the disk?") ; 1u8 }
        }
    }
}
`;

/** Reads the --onto .glb once with O_NOFOLLOW, refusing links out of the game folder, oversized files, and target clobbering. */
function readOnto(game, ontoArg, target) {
  const ontoPath = path.resolve(ontoArg);
  const gameReal = fs.realpathSync(game);
  // If the path starts inside the game folder, no component along it may be a link.
  const rel = path.relative(game, ontoPath);
  const insideGame = !rel.startsWith('..') && !path.isAbsolute(rel);
  if (insideGame) {
    let cur = game;
    for (const seg of rel.split(path.sep)) {
      if (!seg || seg === '.') continue;
      cur = path.join(cur, seg);
      const st = fs.lstatSync(cur, { throwIfNoEntry: false });
      if (st?.isSymbolicLink()) throw stopped(`${path.relative(game, cur)} is a link to somewhere else`, 'Put the file itself there instead of a link.', ontoArg);
    }
  }
  const st0 = fs.lstatSync(ontoPath, { throwIfNoEntry: false });
  if (!st0) throw stopped(`there is no file ${ontoArg}`, 'Give an existing .glb file with --onto FILE.glb.', ontoArg);
  if (st0.isSymbolicLink()) throw stopped(`${ontoArg} is a link to somewhere else`, 'Give the .glb file itself, not a link.', ontoArg);
  if (!st0.isFile()) throw stopped(`${ontoArg} is not a file`, 'Give a .glb file with --onto FILE.glb.', ontoArg);
  const ontoReal = fs.realpathSync(ontoPath);
  if (insideGame && ontoReal !== gameReal && !ontoReal.startsWith(gameReal + path.sep)) {
    throw stopped(`${ontoArg} leads outside the game folder`, 'Put the file itself inside the game folder without links.', ontoArg);
  }
  const targetReal = path.join(gameReal, 'assets', path.basename(target));
  if (path.resolve(ontoPath) === path.resolve(target) || ontoReal === path.resolve(target) || ontoReal === targetReal) {
    throw stopped('it will not write over the file it read', 'Give NAME a different name from the source file, or keep the source outside assets/NAME.glb.', `assets/${path.basename(target)}`);
  }

  const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0);
  let fd;
  try { fd = fs.openSync(ontoPath, flags); } catch (e) {
    if (e.code === 'ELOOP') throw stopped(`${ontoArg} is a link to somewhere else`, 'Give the .glb file itself, not a link.', ontoArg);
    throw stopped(`can't read ${ontoArg}: ${plainly(e.message)}`, 'Check that the file exists and is readable.', ontoArg);
  }
  let bytes, srcStat;
  try {
    srcStat = fs.fstatSync(fd);
    if (!srcStat.isFile()) throw stopped(`${ontoArg} is not a regular file`, 'Give a .glb file with --onto FILE.glb.', ontoArg);
    if (srcStat.size > MAX_GLB_BYTES) {
      throw stopped(`${ontoArg} is ${(srcStat.size / 1048576).toFixed(1)} MB, over the ${MAX_GLB_BYTES / 1048576} MB limit`, 'Make the model or its textures smaller.', ontoArg);
    }
    const dstStat = fs.lstatSync(target, { throwIfNoEntry: false });
    if (dstStat && dstStat.dev === srcStat.dev && dstStat.ino === srcStat.ino) {
      throw stopped('it will not write over the file it read', 'Give NAME a different name from the source file.', `assets/${path.basename(target)}`);
    }
    bytes = Buffer.alloc(srcStat.size);
    let got = 0;
    while (got < srcStat.size) {
      const n = fs.readSync(fd, bytes, got, srcStat.size - got, got);
      if (n === 0) break;
      got += n;
    }
    bytes = bytes.subarray(0, got);
  } finally { fs.closeSync(fd); }
  return { bytes, srcStat, ontoReal };
}

export async function moveOnto(argv) {
  const { named, plain } = options(argv, { onto: true }), game = findGame(), [name] = plain;
  const there = filesIn(path.join(game, 'models')).filter((f) => /^[a-z][a-z0-9_]*\.blood$/.test(f)).map((f) => f.slice(0, -6));
  if (plain.length !== 1) throw stopped('it needs the name of one figure', there.length ? `models/ has: ${there.join(', ')}. For example: orc move ${there[0]} --onto FILE.glb` : 'Write one first: models/hero.blood. engine/docs/models.md shows how.');
  if (!named.onto) throw stopped('it needs --onto FILE.glb', `For example: orc move ${name} --onto raw/${name}.glb`);
  if (!/^[a-z][a-z0-9_]*$/.test(name) || /__|_$/.test(name)) throw stopped(`${name} is no name for a figure`, 'Small letters, digits and _, as in guard_man. Without .blood.');
  if (there.includes('package')) throw stopped('models/package.blood can\'t be there', 'orc move writes that file itself. A figure needs another name.', 'models/package.blood');
  if (!there.includes(name)) throw stopped(`there is no models/${name}.blood`, there.length ? `models/ has: ${there.join(', ')}.` : 'Write it first. engine/docs/models.md shows how.');
  if (systemClang() < 16) throw stopped('moving a model needs clang 16 or newer, and this computer has none', `Install it: ${installs('clang')}`, 'clang');

  const target = path.join(game, 'assets', `${name}.glb`);
  const own = () => ownTarget(game, name, { workDir: '.orc/move', generator: MOVE_GENERATOR, command: 'orc move' });
  // Read and validate the external .glb once before queuing or building anything.
  const { bytes: srcBytes, srcStat, ontoReal } = readOnto(game, named.onto, target);
  own();
  let skeleton;
  try { skeleton = readSkeleton(srcBytes); } catch (e) {
    if (e.name !== 'Stopped') throw e;
    return { verdict: 'fail', problems: [{ where: named.onto, what: e.message, fix: e.fix }], lines: [] };
  }

  const gameReal = fs.realpathSync(game);
  const targetReal = path.join(gameReal, 'assets', path.basename(target));
  const checkSame = () => {
    const dstStat = fs.lstatSync(target, { throwIfNoEntry: false });
    if ((dstStat && dstStat.dev === srcStat.dev && dstStat.ino === srcStat.ino) || ontoReal === path.resolve(target) || ontoReal === targetReal) {
      throw stopped('it will not write over the file it read', 'Give NAME a different name from the source file.', `assets/${name}.glb`);
    }
  };

  const made = await inLine(game, 'orc move', async () => {
    own();
    checkSame();
    const at = path.join(game, '.orc/move');
    const program = path.join(at, process.platform === 'win32' ? 'moves.exe' : 'moves');
    const restFile = path.join(at, `${name}.rest`), outFile = path.join(at, `${name}.moves`);
    // Refuse symlinks on every file in models/ before reading them
    for (const n of there) {
      const p = path.join(game, 'models', `${n}.blood`);
      if (fs.lstatSync(p, { throwIfNoEntry: false })?.isSymbolicLink()) {
        throw stopped(`models/${n}.blood is a link to somewhere else`, 'Put the file itself there.', `models/${n}.blood`);
      }
    }
    const sources = there.map((n) => [`models/${n}.blood`, fs.readFileSync(path.join(game, 'models', `${n}.blood`), 'utf8')]);
    for (const [where, text] of sources) {
      const wrong = beyond(text);
      if (wrong) return { problems: [{ where, what: wrong[0], fix: wrong[1] }] };
    }
    lay(at, {
      'workspace.blood': `Workspace {\n    toolchain: "${BLOOD}"\n    members: ["carve", "models", "made"]\n}\n`,
      ...Object.fromEntries(filesIn(CARVE).filter((f) => /^\w+\.blood$/.test(f) && !f.endsWith('_tests.blood')).map((f) => [`carve/${f}`, fs.readFileSync(path.join(CARVE, f))])),
      'models/package.blood': 'Package {\n    name: "models"\n    caps: [.Clock, .Scheduler]\n    deps: [Dep { name: "carve", caps: [.Clock, .Scheduler] }]\n}\n',
      ...Object.fromEntries(sources),
      'made/package.blood': 'Package {\n    name: "made"\n    caps: [.Fs, .Stdio, .Clock, .Scheduler]\n    deps: [Dep { name: "carve", caps: [.Clock, .Scheduler] }, Dep { name: "models", caps: [.Clock, .Scheduler] }]\n}\n',
      'made/main.blood': MAIN(structOf(name), `${name}.rest`, `${name}.moves`),
    });
    for (const f of [program, restFile, outFile]) removeFile(f);
    const r = await runBlood(['--json', 'build', 'made.main', '--release', '-o', program], { cwd: at });
    if (r.code !== 0 || !fs.existsSync(program)) {
      const said = fromBlood(at, r);
      if (!new RegExp(`struct ${structOf(name)}\\b`).test(fs.readFileSync(path.join(game, 'models', `${name}.blood`), 'utf8'))) {
        return { problems: [{ where: `models/${name}.blood`, what: `it has no struct ${structOf(name)}`, fix: `Write: @derive(Copy) pub struct ${structOf(name)} {} and impl carve.Moves for ${structOf(name)}. See engine/docs/models.md.` }] };
      }
      return { problems: said };
    }
    try {
      fs.writeFileSync(restFile, encodeRest(skeleton));
      const from = performance.now(), ran = await apart(program, [], { cwd: at, seconds: MOST });
      if (ran.late) return { problems: [{ where: `models/${name}.blood`, what: `its program wasn't through after ${MOST / 60} minutes, so orc ended it`, fix: 'Look for a loop without an end in the movements.' }] };
      if (ran.code !== 0) {
        const said = refusals(ran), mend = (what) => / is too (slow|fast) at /.test(what)
          ? 'Check that the source .glb uses metres. For centimetres, export at 0.01 scale. If the size is right, change the speed.'
          : 'Mend the lines, joints, clips or pose. engine/docs/models.md shows how.';
        return { problems: (said.length ? said : [`the movements program ended with ${ran.code ?? ran.signal}`]).map((what) => ({ where: `models/${name}.blood`, what, fix: mend(what) })) };
      }
      let glb;
      try {
        const outStat = fs.lstatSync(outFile, { throwIfNoEntry: false });
        if (!outStat || !outStat.isFile()) throw Error('the movements program wrote no output file');
        if (outStat.size > MAX_GLB_BYTES) throw Error(`its movements data is ${(outStat.size / 1048576).toFixed(1)} MB, over the ${MAX_GLB_BYTES / 1048576} MB limit`);
        glb = applyMoves(skeleton, fs.readFileSync(outFile));
      } catch (e) {
        return { problems: [{ where: `models/${name}.blood`, what: plainly(e.message.split('\n')[0]), fix: 'Mend its lines, joints, clips or pose. engine/docs/models.md shows how.' }] };
      }
      own();
      checkSame();
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const fresh = path.join(at, `${name}.glb`);
      removeFile(fresh);
      fs.writeFileSync(fresh, glb.bytes);
      move(fresh, target);
      tell(`moved onto assets/${name}.glb in ${((performance.now() - from) / 1000).toFixed(1)}s`);
      return { file: target, moved: glb.moved, speeds: glb.speeds, replaced: glb.replaced, clipMeta: glb.clipMeta, clips: glb.clips, hints: clangHints(`${r.err}\n${r.out}`), lines: [...glb.told] };
    } finally {
      removeFile(restFile);
      removeFile(outFile);
    }
  });
  if (made.problems) return { verdict: 'fail', problems: made.problems, lines: [] };
  const answer = await model([made.file], { clips: made.clips });
  // The actor's front only changes playback. The movement was built in the source axes.
  const front = answer.hints?.find((h) => h.where === 'front');
  if (front) {
    front.what = `the figure seems to face ${answer.figure.faces}, but orc move takes +z as forward`;
    front.fix = 'Check the source model. If it faces another way, turn it to +z, export it again and rerun orc move.';
  }
  const tall = answer.figure?.tall ?? 0;
  const strides = Object.create(null);
  const short = (x) => String(+x.toFixed(3)).replace(/^\d+$/, '$&.0');
  const strideLines = [];
  if (tall > 0) {
    for (const c of made.clipMeta) {
      if (c.speed && /^[\w .-]+$/.test(c.name)) {
        strides[c.name] = `g.${name}.stride("${c.name}", ${[c.speed / tall, c.seconds, c.lands * c.seconds].map(short).join(', ')})`;
        strideLines.push(`  in every step, so that ${c.held.some((h) => h.on === undefined) ? 'its feet keep up with the ground' : 'it moves as fast as it goes'}: ${strides[c.name]}`);
      }
    }
  }
  return {
    ...answer,
    hints: [...made.hints, ...(answer.hints ?? [])],
    file: `assets/${name}.glb`,
    ...(Object.keys(made.moved).length && { moves: made.moved }),
    ...(Object.keys(made.speeds).length && { speeds: made.speeds }),
    ...(made.replaced.length && { replaced: made.replaced }),
    ...(Object.keys(strides).length && { strides }),
    lines: [...made.lines, ...strideLines, ...(answer.lines ?? [])],
  };
}
