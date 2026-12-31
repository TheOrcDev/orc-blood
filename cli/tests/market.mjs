// For the tests: a real game with two people who talk, one key each, a key that begins anew, and an action that asks without a
// written line. That one has no key: orc publish tries them all, and stops there, as it should.
import fs from 'node:fs';
import path from 'node:path';
import { assemble } from '../lib/new.mjs';

const REPO = path.join(import.meta.dirname, '../..');
const GAME = `namespace game
pub struct Play { baker: kit.Talk, smith: kit.Talk, heard: u32 = 0, voiced: u32 = 0, last: u32 = 0, clock: u32 = 0, shown: str = "" }
impl kit.Game for Play {
    fn about() -> kit.About { kit.about("Market").saves("market", 1).action("bread", ["KeyB"]).action("iron", ["KeyI"]).action("again", ["KeyR"]).action("wrong", []) }
    fn meshes(_level: u32) -> Vec<kit.Mesh> { [] }
    fn start(_seed: u64, _level: u32) -> Self { Play { baker: kit.talk("baker"), smith: kit.talk("smith") } }
    fn step(mut g: Self, i: kit.Input, mut _s: kit.Sound) {
        if i.pressed(2) { g = Play.start(1, 0) }
        g.clock += 1
        if i.pressed(0) { g.baker.ask("bread", "Any bread left?", "One loaf.") }
        if i.pressed(1) { g.smith.ask("iron", "Can you mend it?", "By noon.") }
        if i.pressed(3) { g.smith.ask("iron", "Can you mend it?", "") }
        g.baker.step()
        g.smith.step()
        if g.baker.says() is .Some(line) { g.heard += 1 ; g.shown = line ; g.last = g.clock ; if g.baker.voiced() { g.voiced += 1 } }
        if g.smith.says() is .Some(line) { g.heard += 10 ; g.shown = line ; g.last = g.clock ; if g.smith.voiced() { g.voiced += 10 } }
    }
    fn told(mut g: Self, text: str) { g.baker.told(text) ; g.smith.told(text) }
    fn asks(g: Self) -> str { "\${g.baker.question()}\${g.smith.question()}" }
    fn save(g: Self, mut s: kit.Save) { g.baker.save("baker", mut s) ; g.smith.save("smith", mut s) ; s.count("heard", g.heard.to_i64()) }
    fn load(mut g: Self, s: kit.Saved) -> bool { g.baker.load("baker", s) ; g.smith.load("smith", s) ; g.heard = (s.count("heard", 0, 9999) ?? 0).to_u32() ; true }
    fn draw(g: Self, mut p: kit.Picture) { if !g.shown.is_empty() { p.words.text(.Bottom, 0.0, 6.0, 5.0, kit.rgb(0xFFFFFF), g.shown) } }
    fn numbers(g: Self, mut n: kit.Numbers) { n.count("heard", g.heard.to_i64()) ; n.count("voiced", g.voiced.to_i64()) ; n.count("last", g.last.to_i64()) ; n.count("letters", g.shown.char_count().to_i64()) ; n.flag("waits", g.baker.waiting() || g.smith.waiting()) }
    fn state(_g: Self) -> kit.State { .Playing }
    fn auto(g: Self) -> Option<kit.Moves> { .Some(kit.Moves { held: if g.clock % 200 == 10 { kit.holding([0]) } else { 0 } }) }
}
`;
/** Puts it together below `at`, with the engine as it is here, and gives its folder. */
export function marketIn(at) {
  const from = path.join(at, 'from'), game = path.join(at, 'game');
  fs.mkdirSync(path.join(from, 'game'), { recursive: true });
  for (const f of ['package.blood', 'web.blood']) fs.copyFileSync(path.join(REPO, 'kit/example/game', f), path.join(from, 'game', f));
  fs.writeFileSync(path.join(from, 'game/game.blood'), GAME);
  assemble(from, game, 'market');
  return game;
}
