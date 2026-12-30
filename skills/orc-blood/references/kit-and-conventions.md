# Kit API, coordinates, and engine conventions

For a game with saves, run `orc play` through a checkpoint. It tries the save and damaged copies in memory. Check a LOOK about changed values.


Game code in ORC BLOOD is pure Blood (`caps: []`) implementing `impl kit.Game for Play` in `game/game.blood`. `kit/plain` turns a `kit.Picture` into a portable drawing command stream and WGSL shaders; neither `kit` nor `kit/plain` is tied to the browser. Leave `game/web.blood` untouched.

In-game canonical docs: `engine/docs/first-page.md` and `engine/kit/README.md`.

## Coordinates, units, and rendering rules

| Rule | Exact convention |
|---|---|
| **Axes** | Right-handed: **`+Y` is up (`kit.UP`)**, **`-Z` is ahead (`kit.AHEAD`)**, **`+X` is right (`kit.RIGHT`)**. Yaw `0` looks ahead (`-Z`), positive `yaw` turns **left**, positive `tilt`/`pitch` looks **up**. |
| **Units & angles** | **Metres, seconds, radians.** `kit.degrees(30.0)` converts degrees to radians. `kit.block(middle, size)` takes whole sizes; only a radius is a half. **Exception:** `kit.camera(from, to, lens)`, `Follow.lens`, `FirstPerson.lens` and `ShotKey.lens` take **`lens` in degrees** (`Camera.lens` itself is in radians). |
| **Winding & culling** | **Counter-clockwise (CCW)** front faces; back faces are culled (`cull: 1`, `clockwise: false`). |
| **Depth & camera** | Positions are shifted camera-relative before GPU upload. **Infinite reverse-Z:** `1.0` at `near` (`0.1` m), `0.0` at infinity. |
| **Colour & light** | `kit.rgb(0xRRGGBB)` stores sRGB bytes; `kit.Color.light()` converts to linear light (`0..1`). Shading is linear; `kit/plain` encodes sRGB on output. Avoid pure `0xFFFFFF` on large surfaces (`0xE9E4D8` looks better). |
| **Input signs** | `i.now.look_x` / `look_y` (rad/step) and `point_x` / `point_y` (`-1..1`) are positive **right** and **up**. With `.even()` in `about()`, `point_x` exceeds `1` in wide windows so `camera.ray_through(point_x, point_y, 1.0)` matches any aspect ratio. |
| **HUD (`p.words`)** | Anchor to corners/edges (`.TopLeft` .. `.BottomRight`, `.Middle`) in **hundredths of `min(width, height)`** — never pixels. Keep `size >= 4.0` (`5.0` for main numbers). Boxes `<= 3` high are bars/marks; dark boxes `>= 5` high are soft glass panels. |

## Determinism and contract rules

1. **Fixed `1/60` s step (`kit.STEP`).** Never read a clock.
2. **Seeded randomness only:** `kit.dice(seed, "name")`. `orc play` runs every script twice and fails on any mismatch.
3. **Pure `draw`:** `draw(g: Self, mut p: kit.Picture)` starts from an empty `kit.Picture` every frame and must never mutate game state.
4. **Clean `state`, `numbers`, and restart:**
   - `fn state(g: Self) -> kit.State` returns `.Menu`, `.Playing`, `.Won`, or `.Lost`.
   - `fn numbers(g: Self, mut n: kit.Numbers)` emits the same keys in the same order every step (`n.number`, `n.count`, `n.flag`, `n.word`, `n.place`). Non-finite numbers (`NaN`/infinity) become a problem report.
   - Include a restart action in `about()` so plays can test win, loss, and restart.
5. **Step order:** move level solids first (keep the same list order every step so `Walker` rides platforms), then `hero.step(...)`, then `eye.step(...)`, then actors (`actor.step(...)`), then rules/win/loss.

## `kit` modules at a glance

| File | Purpose | Key calls |
|---|---|---|
| `vec.blood` | Vectors, rotations, easing | `kit.vec3(x, y, z)`, `a.plus(b)`, `a.minus(b)`, `a.times(k)`, `a.on_plane(normal)`, `kit.way_of(yaw, tilt)`, `kit.turn_about(axis, angle)`, `kit.turn_from_to(from, to)`, `kit.soft(from, to, x)` |
| `solid.blood` | Collisions, rays, swept-sphere CCD | `kit.block`, `kit.ball`, `kit.cylinder`, `kit.capsule(at, radius, whole_height)`, `kit.ramp(from, to, wide, thick)`, `.turned(turn)`, `.facing(yaw)`, `.of(kit.Surface { tag: 1, grip: 0.1 })`, `hit.surface.bounce`, `.touches(...)`, `kit.ray(at, way).first(level, max)`, `.at_height(y)`, `.first_ball(...)`, `kit.walls(...)`, `kit.room(...)` |
| `zone.blood` | Trigger volumes | `kit.zone(solid)`, `z.look(id, body) == .Entered` |
| `sense.blood` | Sight, hearing and memory | `kit.Eyes`, `kit.Noise`, `kit.Memory`, `kit.lit_at(at, ambient, lamps, level)`, `kit.Prey.seen_scale` |
| `collider.blood` | Static triangles and heights | `kit.heightfield(origin, spacing, cols, rows, heights, surface)`, `hills.sample(x, z)`, `kit.mesh_collider(mesh, surface)`, `cave.ray(r, most)`, `cave.first_ball(r, radius, most)` |
| `walk.blood` | Character controller, swept-sphere slide | `hero.step_on(want, pressed, held, solids, hills)`, `hero.ground_surface`, `kit.slide_on`, `kit.slide(...)`, `kit.walker(feet)`, `hero.step(wish, pressed_jump, holds_jump, level)` (0.4 m radius, 0.2 m steps, ramps to about 45 degrees, banked corridors, coyote/jump buffer) |
| `trail.blood` | Footprints and wheel tracks | `kit.Trail`, `kit.trail(64, 720)`, `tracks.coat(tag, steps)`, `tracks.stamp(at, way, tag, left)`, `tracks.step()`, `tracks.marks()`, `tracks.seen_by(eyes, at, yaw, level)`, `tracks.clear()` |
| `ways.blood` | One map for a crowd | `g.ways = kit.ways(level, 0.4)` on a change of ground. Each step call `g.ways.lead_to(goal)` once, then `g.ways.from(at)` for each walker. Once in a step `let room = kit.apart_all(0.4, places)`, then add `room[k]` to spread them out. `g.ways.far(at)` is `.None` beyond `reach` or without a route. |
| `impact.blood` | Hit stop and camera shake | `kit.Impact.new()`, `let .Some(i) = g.hit.step(i) else { return }`, `g.hit.lands(1.0)`. For a following camera, use `let eye = g.eye.seen(g.hit.between(p))` before `p.camera = g.hit.seen(eye, mut p)`. |
| `ledge.blood` | Grab, shimmy, jump, climb and vault | `kit.LedgeMode`, `kit.Ledge`, `kit.ledge()`, `ledge.active()`, `ledge.try_grab`, `ledge.step` |
| `status.blood` | Timed effects | `kit.Statuses`, `kit.statuses()`, `fx.apply(kit.Effect { tag: 1, left: 60 })`, `fx.step()`, `fx.has(tag)`, `fx.left(tag)`, `fx.strength(tag)`, `fx.active()`, `fx.clear(tag)`, `fx.clear_all()`, `fx.save("fx", mut s)`, `fx.load("fx", saved, 16, 600, 5.0)` |
| `camera.blood` | Static, offset, follow cameras | `kit.camera(from, to, 50.0)`, `kit.camera_beside(from, to, 50.0, 0.5)`, `kit.follow(feet, level)`, `eye.step(...)`, `eye.jump_to(...)` |
| `mesh.blood` | Custom triangle meshes | `m.quad(a, b, c, d)`, `m.corner`, `m.painted`, `kit.ball_mesh(10)` |
| `leaves.blood` | Real leaf foliage | `kit.leaves_on(body, leaf, seed)`, `kit.ivy_along(...)`, `kit.tuft(...)` |
| `wind.blood` | Wind in gusts, for plants and for their sound | `p.wind = kit.Wind { strong: 0.6 }`, then `sway: 0.1` on grass from `kit.tuft`, 0.25 to 0.6 on a tree whose corners are marked (`Mesh.blown`, or the marks in a model without pictures: engine/kit/README.md, "Wind"). Without a mark or `sway` nothing moves. `p.wind.at(ears, p.time)` for its sound. |
| `clouds.blood` | Shadows of clouds that drift over the land | `p.cloud_shade = .Some(kit.CloudShade { much: 0.45, large: 60.0 })`: `much` how much of the land they cover, `large` metres, `fast` m/s, `dark` 0 to 1, `way` (the wind's if left out). Follows `p.sun` |
| `picture.blood` | Scene output, lights, joint attachments | `p.add(kit.Thing { ..., lights })`, `thing.point(local)`, `p.solid(...)`, `p.actor(...)`, `p.lamp(...)`, `kit.Lamp { casts, priority }`, `p.lamp_on`, `p.lamp_held`, `p.sprite_on`, `p.line_on`, `p.tether`, `kit.at_joint`, `p.sign(...)`, `p.label(...)`, `p.reflect`, `p.sea`, `p.wet`, `p.beams`, `p.sun`, `p.sky`, `p.haze`, `p.mist`, `p.vivid` |
| `actor.blood` | Skeleton figures (`.glb`) | `kit.actor("fox.glb", tall, place)`, `.play`, `.stride`, `.play_once`, `.act`, `.stay`, `.stay_between`, `.play_on`, `.play_on_once`, `.look`, `.point`, `.stop_point`, `.shape`, `.clear_shape`, `.step`, `.passes`, `.passes_on`, `.done_once`, `.done_on_once`, `.jump_to` |
| `words.blood` | Resolution-independent HUD | `p.words.text`, `.box`, `.bar`, `.key(corner, x, y, size, name)`, `.icon`, `.image`, `.width(size, text)`, `kit.over`, `kit.over_at` (needs `.mouse(.Point).even()`, landscape `width >= height`, `.Middle`/`.Top`/`.Bottom`) |
| `radar.blood` | Map and hit directions | `kit.Radar`, `radar.project(target, true)`, `kit.damage_angle(at, yaw, source)`, `kit.damage_offset(at, yaw, source, radius)` |
| `lock.blood` | Keypad, dial, and lockpick widgets | `kit.keypad("0451")`, `kit.dial_lock(40, [8, 32, 4])`, `kit.pin_lock(seed, "safe", 0.5, 3)` (`Keypad`, `DialLock`, `PinLock`, `LockState`) |
| `sound.blood`, `tone.blood` | Procedural + file audio | `s.play(.Hit, kit.How {})`, `s.hold(.Engine, kit.How { ... })`, `s.mix(.Music, 0.5)`, `.retune`, `.sound`, `.sound_file`, `.loop_file`, `.loop_part`, `.preload`, `.channel`. Also in `kit.How`: `side`, `below`, `above`, `ring`, `fade_in`, `fade_out`, `late`, `long`, `who`; `s.note(...)` for music and chords, `s.scatter(.Own(DROP), 20.0, kit.How {}, kit.Spread {})` for so many a second |
| `recipe.blood` | The game's own sounds out of numbers, no recording | `.recipe("motor", kit.loop_of(2.0).hum(kit.Hum { hz: 58.0 }).rush(kit.Rush { hz: 900.0, beat: 58.0 }))`, `kit.once(0.1).strike(kit.Strike { of: .Stone, hz: 900.0 })`, layers `slide`, `air`, `strike`, `grains`, `hum`, `rush`, then `.loud`, `.room`, `.seed`, `.rate(.Half)` |
| `tempo.blood` | Notes in time | `g.tempo = kit.tempo(92.0, 4)`; every step `if g.tempo.step() is .Some(t) { s.note(.Own(BASS), kit.How { late: t.late, pitch: kit.semitones(-5.0) }) }` |
| `effects.blood` | Deterministic VFX | `p.burst`, `p.stream`, `p.trail`, `p.ring`, `p.motes`, `p.debris` |
| `homing.blood` | Target lock and guided flight | `kit.LockOn`, `kit.lock_on(cone, range, seconds)`, `lock.step(aim, targets, level)`, `lock.clear()`, `kit.Missile`, `kit.missile(at, way, speed, rate, id)`, `shot.step(goal, level, radius)`, `shot.seen_at(t)`, `shot.seen_turn(t)` |
| `game.blood` | `kit.Game` trait | `about`, `meshes`, `figures`, `start`, `step`, `draw`, `state`, `numbers`, `auto`, `kit.EarlyPress` |
| `pack_grid.blood` | Rotating items in a bag | `kit.PackGrid`, `kit.pack_grid(cols, rows)`, `item.width()`, `item.height()`, `bag.fits`, `bag.place`, `bag.auto_place`, `bag.move_item`, `bag.remove`, `bag.at`, `bag.get`, `bag.items`, `bag.free_cells`, `bag.save`, `bag.load` |

For many copies of one walking figure, declare `fn crowds() -> Vec<(str, str)> { [("guard.glb", "Walk")] }` alongside `figures()`, then `p.crowd(0, move people)` with a `Vec<kit.Person>`. Phase counts whole cycles. Check the mesh limits and the level-street helper `kit.bystanders` in “Thousands of walkers” in `engine/kit/README.md`. Keep actors for individual actions.

## Models, figures, and sound pitfalls

- **Built-in SSAO and dynamic resolution:** half-resolution screen-space ambient occlusion (SSAO, `packages/lens/occlusion.blood`) runs automatically on `medium` and `high` (off on `low` and on the two lowest adaptive steps of `medium`), darkening corners, folds, and ground contact in ambient and diffuse lamp light, and to a lesser extent direct sunlight. On live `medium` pages without `?level=`, adaptive pacing (`kit/pace.blood`) scales internal 3D rendering height dynamically across 8 steps capped at up to `432p` to `1760p` (starting on step 3, up to `680p`; HUD `p.words` stays sharp at screen resolution; `orc see`, `orc check`, `orc speed`, and `?level=...` always use a fixed level).
- **Lamps, priority, and joint attachments:** `Lamp { casts: true }` enables point-light shadows and automatic priority (`clear` skips nearby geometry); `Lamp { priority: true }` protects key lights from eviction on `low` (4-light cap); `Thing { lights: false }` and `Actor { lights: false }` keep glow/bloom without taking a light slot. Attach lights, sparks, and beams to skeleton joints via `p.lamp_on`, `p.lamp_held`, `p.sprite_on`, `p.line_on`, and `p.tether` with `kit.at_joint`.
- **Continuous collision detection (CCD):** `Walker`, `kit.slide`, and `kit.ray(...).first_ball(...)` sweep the full step path as a sphere so nothing passes through static solids; only something that moves by itself more than a radius in a step (24 m/s for the default 0.4 m walker) can jump over a walker that isn't standing on it.
- **Animation events (`Actor.passes`):** after `actor.step(...)`, `actor.passes(clip, seconds, [times])` is true in the single step the clip crosses a listed timestamp — for the moment a blow lands, a cue, a spark, or footsteps (a moment, not a window; duration stays the game's own number of steps).
- **Static models (`.glb`):** declare in `about()` with `.model("name.glb")`, draw with `shape: .Model(index)`. Metres, `+Y` up, **`-Z` forward**, origin at pivot. Any moving sub-part (wheel, door, golem arm) is its own `.glb` with pivot at origin, or one `.glb` animated via `orc make` `fn figure` (`.Stiff` lines with separate `zone` numbers).
- For a blade held at a joint, call `p.sweep(g.man, "hand.R", base, tip, color, bright)` in `draw` with both ends in the axes of `p.held`. Only a quick swing in the newest body clip leaves a trail.
- **Skeleton figures (`.glb`):** declare in `fn figures() -> Vec<str>`. glTF front is `+Z` (run `orc model assets/FILE.glb` first; set `actor.front` if it walks backwards). Always call `play`/`stride` and `step` once in `start` and in every `step` (including win/loss), or the figure freezes in T-pose. Prefer `actor.stride("Walk", rate, round, lands)` (using the exact line printed by `orc make`/`orc move`; for any other figure the numbers from `orc model`) so steps match ground covered automatically across speed changes, turns, and fades between Walk and Run; use `actor.point("shoulder.R", "hand.R", place)` / `actor.stop_point("shoulder.R")` to aim limbs at world targets.
- Before `actor.step`, set floors with `actor.ground(solids)`, ramps and tilted blocks included, and add ground that is no solid with `actor.slope(place, up)`. The next `ground` replaces both. Use `actor.reach(root, tip, place)` for a hand in world metres, `actor.reach_on(root, tip, joint, offset)` for the other hand on a tool (same axes as `p.held`), `actor.bend(root, way)` for the elbow and `actor.stop_reach(root)` to let go.
- **Files that may come later:** `.later(["cave.glb", "troll.glb"])` in `about()` names models and figures that load while one plays, soonest needed first; the game begins without them and stands still ("Loading") if one is needed too early. `draw` must leave out what is far away or in another room, or it waits for everything. Replays are unaffected.
- **Procedural materials (`stuff`):** `.Stone`, `.Brick`, `.Tile`, `.Wood`, `.Metal`, `.Rust`, `.Sand`, `.Earth`, `.Grass`, `.Snow`, `.Cloth`, `.Limestone` (real texture; add `old: true` for weathered stone and `seed: n` to vary copies), `.Leaves` (real texture; use `thin: true`, `casts: false` on leaf meshes).
- **Sounds:** gate `s.play(...)` behind a 1-step condition (`jumped`, edge transition) or it fires 60 times/sec. Call `s.hold(...)` every step while a loop plays. Built-in oneshots: `Boost`, `Pass`, `Near`, `Hit`, `Break`, `Win`, `Lose`, `Step`, `Jump`, `Land`, `Click`; loops: `Engine`, `Wind`, `Sea`. Custom `.sound`/`.sound_file`/`.loop_file`/`.loop_part` entries are `.Own(0)`, `.Own(1)`, ... in declaration order. Use `.preload("name")` for critical cues (keep to at most 8 cues and 10 MB). Use `.channel("name", .Music | .Dialogue | .Ambient)` in `about()` and per-step `s.mix(.Music, g.music)` (`0..1`, defaults to `1` when omitted) to balance groups; `.Dialogue` voices are never evicted by other channels and duck `.Music`/`.Ambient` while audible.
- **Phones and crashes:** the page keeps edge words, stick and keys clear of a notch and home bar, and a published game restarts from its save after a crash or a lost graphics card (twice in a row at most; `orc open` stops at once and says why). Fix words that belong together to the same corner: `.Middle` doesn't move with the edges.
- **Saves:** `.saves("my-game", 1)` in `about()`, then `fn save(g: Self, mut s: kit.Save) { s.count("level", g.level.to_i64()) }` and `fn load(mut g: Self, s: kit.Saved) -> bool { g.level = (s.count("level", 1, 9) ?? 1).to_u32() ; true }`. The page keeps it in the player's browser. Never trust it: choose limits that the game can bear, and write values right after a restart too. Plays and all of `orc` begin without a save (`engine/kit/README.md`, "Saves").
- **Diagnosing black frames:** run `orc see --json` first to inspect shader/GPU errors, missing files, camera pose, light counts (`drawn.lights`), and draw count.

When model and figure textures exceed the graphics budget, the least recently seen files keep only a copy up to 64 pixels across. Returning to a room brings the full textures back automatically. If a file can't be loaded then, its small copy stays, the game goes on, and it is tried again later.
If the current picture alone goes over budget, the largest textures lose detail first, down to 512 pixels on the long side. A page at default quality may retry once at low before play if the card runs out of memory. It never restarts in play or with an explicit level.
