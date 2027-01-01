// Shared helpers visual checks: Sea.foam 0/1/2 (with default == 1.0), Sea.surf and Words.key overrun checks across all 9 corners.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { throwAway } from '../lib/cache.mjs';
import { create } from '../lib/new.mjs';
import { build } from '../lib/project.mjs';
import { Stage } from '../lib/stage.mjs';

test('Sea.foam 0, 1 (default), and 2 render cleanly, default matches 1.0, and Words.key fits inside its box at all 9 corners', async () => {
  const src = `namespace game
pub struct Play { mode: u64 = 0 }
impl kit.Game for Play {
    fn about() -> kit.About { kit.about("Helpers Probe") }
    fn meshes(level: u32) -> Vec<kit.Mesh> { [] }
    fn pools() -> bool { true }
    fn start(seed: u64, level: u32) -> Self { Play { mode: seed } }
    fn step(mut g: Self, i: kit.Input, mut s: kit.Sound) {}
    fn draw(g: Self, mut p: kit.Picture) {
        p.camera = kit.camera(kit.vec3(0.0, 2.2, 5.5), kit.vec3(0.0, 0.0, 0.0), 50.0)
        p.sun = kit.vec3(0.5, 0.6, 0.5)
        p.sun_color = kit.rgb(0xFFF0D4)
        p.sky = kit.rgb(0x4E82BA)
        p.horizon = kit.rgb(0xB8D4EA)
        p.time = 1.5
        // a gentle slope entering the water so shore foam is broad and clearly visible
        p.add(kit.Thing { shape: .Box, at: kit.vec3(0.0, -0.15, 0.5), size: kit.vec3(8.0, 0.5, 4.0), turn: kit.turn_about(kit.RIGHT, kit.degrees(12.0)), color: kit.rgb(0x9A8B70), stuff: .Sand })
        p.add(kit.Thing { shape: .Cylinder, at: kit.vec3(-1.2, 0.3, 0.8), size: kit.vec3(1.0, 1.4, 1.0), color: kit.rgb(0x707276), stuff: .Stone })
        p.sea = match g.mode {
            1 => .Some(kit.Sea { level: 0.0, waves: 0.4, clear: 2.0 })
            2 => .Some(kit.Sea { level: 0.0, waves: 0.4, clear: 2.0, foam: 1.0 })
            3 => .Some(kit.Sea { level: 0.0, waves: 0.4, clear: 2.0, foam: 0.0 })
            5 | 6 => .Some(kit.Sea { level: 0.0, waves: 0.4, clear: 2.0, surf: 0.3 })
            _ => .Some(kit.Sea { level: 0.0, waves: 0.4, clear: 2.0, foam: 2.0 })
        }
        if g.mode == 6 { p.time = 3.5 }
        p.words.key(.TopLeft, 3.0, 3.0, 4.0, "Q")
        p.words.key(.Top, 0.0, 3.0, 4.0, "Space")
        p.words.key(.TopRight, 3.0, 3.0, 4.0, "Esc")
        p.words.key(.Left, 3.0, 0.0, 4.0, "Shift")
        p.words.key(.Middle, 0.0, 0.0, 4.0, "E")
        p.words.key(.Right, 3.0, 0.0, 4.0, "Tab")
        p.words.key(.BottomLeft, 3.0, 3.0, 4.0, "1")
        p.words.key(.Bottom, 0.0, 3.0, 4.0, "Enter")
        p.words.key(.BottomRight, 3.0, 3.0, 4.0, "F")
    }
    fn state(g: Self) -> kit.State { .Playing }
    fn numbers(g: Self, mut n: kit.Numbers) { n.count("mode", g.mode.to_i64()) }
    fn auto(g: Self) -> Option<kit.Moves> { .None }
}
`;
  const at = fs.mkdtempSync(path.join(os.tmpdir(), 'orc-helpers-probe-'));
  try {
    const mk = await create([at, '--from', 'space']);
    assert.equal(mk.verdict, 'pass', JSON.stringify(mk));
    const gameDir = path.join(at, 'game');
    for (const f of fs.readdirSync(gameDir)) if (f.endsWith('.blood') && f !== 'web.blood' && f !== 'package.blood') fs.rmSync(path.join(gameDir, f));
    fs.writeFileSync(path.join(gameDir, 'game.blood'), src);
    const made = await build(at);
    assert.ok(made.module, JSON.stringify(made.problems));
    const stage = await Stage.open(at, made.bytes, { width: 320, height: 180, seed: 1n, level: 'medium', card: false });
    try {
      const render = async (seed) => {
        assert.ok(await stage.reset({ seed: String(seed), level: 1 }));
        assert.ok(await stage.do('draw'));
        assert.deepEqual(await stage.problems(), []);
        return stage.bare();
      };
      const defPng = await render(1);
      assert.deepEqual(await stage.overrun(), [], 'Words.key must not overrun its box at any of the 9 corners');
      const onePng = await render(2);
      const zeroPng = await render(3);
      const twoPng = await render(4);
      assert.ok(defPng.equals(onePng), 'default Sea {} must match Sea { foam: 1.0 } pixel-for-pixel');
      assert.ok((await stage.differ(zeroPng, onePng)) > 0, 'foam 0.0 must visibly differ from foam 1.0');
      assert.ok((await stage.differ(onePng, twoPng)) > 0, 'foam 2.0 must visibly differ from foam 1.0');
      const surfPng = await render(5), laterPng = await render(6);
      assert.ok((await stage.differ(onePng, surfPng)) > 0, 'waves on the beach must be seen');
      assert.ok((await stage.differ(surfPng, laterPng)) > 0, 'and they must move');
      assert.ok((await render(1)).equals(defPng), 'after them a sea without waves on the beach is the same as before, pixel for pixel');
    } finally { await stage.close(); }
  } finally {
    throwAway(at);
  }
});
