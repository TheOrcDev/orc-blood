<p align="center">
  <img src="docs/readme/header.webp" width="838" alt="ORC BLOOD: the head of an orc beside the name, on black, with blood dripping from the lower edge">
</p>

<h3 align="center">You say one sentence.<br>Your coding agent builds 3D games.</h3>

<p align="center">
  <a href="https://blood-lang.org/"><img alt="Made with Blood" src="https://shieldcn.dev/badge/made_with-Blood-a80f16.svg?size=xs&amp;mode=dark&amp;split=true&amp;labelColor=26262b&amp;labelTextColor=f2ede4&amp;valueColor=ffffff&amp;labelOpacity=1&amp;logo=lu:Droplet&amp;logoColor=ff6b63"></a>
  <a href="https://caniuse.com/webgpu"><img alt="Ships with a WebGPU browser runner" src="https://shieldcn.dev/badge/ships_with-WebGPU_browser-a80f16.svg?size=xs&amp;mode=dark&amp;split=true&amp;labelColor=26262b&amp;labelTextColor=f2ede4&amp;valueColor=ffffff&amp;labelOpacity=1&amp;logo=lu:Gamepad2&amp;logoColor=ff6b63"></a>
  <a href="#from-nothing-to-a-game"><img alt="Works on Linux, Mac and Windows" src="https://shieldcn.dev/badge/works_on-Linux%2C_Mac_and_Windows-a80f16.svg?size=xs&amp;mode=dark&amp;split=true&amp;labelColor=26262b&amp;labelTextColor=f2ede4&amp;valueColor=ffffff&amp;labelOpacity=1&amp;logo=lu:Monitor&amp;logoColor=ff6b63"></a>
  <a href="#what-doesnt-yet"><img alt="State: early" src="https://shieldcn.dev/badge/state-early-a80f16.svg?size=xs&amp;mode=dark&amp;split=true&amp;labelColor=26262b&amp;labelTextColor=f2ede4&amp;valueColor=ffffff&amp;labelOpacity=1&amp;logo=lu:Sprout&amp;logoColor=ff6b63"></a>
  <a href="#licence"><img alt="Licence: MIT or Apache 2.0" src="https://shieldcn.dev/badge/licence-MIT_or_Apache_2.0-a80f16.svg?size=xs&amp;mode=dark&amp;split=true&amp;labelColor=26262b&amp;labelTextColor=f2ede4&amp;valueColor=ffffff&amp;labelOpacity=1&amp;logo=lu:Scale&amp;logoColor=ff6b63"></a>
  <a href="https://github.com/TheOrcDev/orc-blood"><img alt="Stars on GitHub" src="https://shieldcn.dev/github/stars/TheOrcDev/orc-blood.svg?color=a80f16&amp;size=xs&amp;mode=dark&amp;split=true&amp;labelColor=26262b&amp;labelTextColor=f2ede4&amp;valueColor=ffffff&amp;labelOpacity=1&amp;logo=lu:Star&amp;logoColor=ff6b63"></a>
  <a href="https://github.com/TheOrcDev/orc-blood/commits/main"><img alt="Last commit" src="https://shieldcn.dev/github/last-commit/TheOrcDev/orc-blood.svg?color=a80f16&amp;size=xs&amp;mode=dark&amp;split=true&amp;labelColor=26262b&amp;labelTextColor=f2ede4&amp;valueColor=ffffff&amp;labelOpacity=1&amp;logo=lu:History&amp;logoColor=ff6b63"></a>
</p>

<p align="center"><b>Early version.</b> ORC BLOOD is experimental and not stable yet, and its graphics are still growing.</p>

ORC BLOOD is a game engine for coding agents, written in [Blood](https://blood-lang.org/). Your agent writes the game, looks at pictures of it, plays it and checks it. There is no editor: everything goes through files and one command, `orc`. Today you play in your browser and say what should be different.

The engine core and your game are pure Blood (`caps: []`): they write a portable drawing command stream and WGSL shaders, and are not tied to the browser. What ships in `orc` today is the built-in WebGPU browser runner (`cli/web/`) and a headless software renderer (`orc see`). A native desktop or other host is meant to run the same games by reading [`cli/CONTRACT.md`](cli/CONTRACT.md), without changing game code; no native desktop runner ships in `orc` yet.

<p align="center">
  <a href="docs/readme/our-game.webp"><img src="docs/readme/our-game.webp" width="804" alt="An orc in furs, seen from behind, walks over a snowy shore towards the sea, where low sun lies on the water and a rock arch stands in the haze"></a><br>
  <a href="https://long-thaw-blood.vercel.app">The Long Thaw, early demo</a>: the game this engine comes out of, not made with it or from one sentence
</p>

<p align="center">
  <a href="docs/readme/slipstream.webp"><img src="docs/readme/slipstream.webp" width="400" alt="Slipstream: a red spaceship flies through a glowing gate between rocks, with a ringed planet behind them"></a>
  <a href="docs/readme/sun-court.webp"><img src="docs/readme/sun-court.webp" width="400" alt="Sun Court: a fox in a blue coat runs over a tiled court by the sea, between two red beams"></a>
</p>

Two games come with the engine, for you to play and to build on: **Slipstream**, a ship that flies through 24 gates between rocks, and **Sun Court**, a fox that lights four pads and jumps the beams. `orc see` took their pictures.

## First prompt to give your agent
In an empty folder, start your coding agent and paste this to set up Blood, ORC BLOOD, and Bloodshot before you say what to build:

```text
Work in this empty folder with Blood, ORC BLOOD, and Bloodshot. Set up first; what we build is up to me.

1. Get the official skill with `npx skills add TheOrcDev/orc-blood`, or read `../orc-blood/skills/orc-blood/SKILL.md` after cloning.
2. Clone the engine beside this folder (`git clone https://github.com/TheOrcDev/orc-blood ../orc-blood` if it is missing) and run `node ../orc-blood/cli/orc.mjs doctor --install`. Ask first if your sandbox blocks network access or writing outside this folder.

- Blood is the language we write in. Never guess its syntax; read `../orc-blood/docs/blood.md` and ask `orc blood`.
- ORC BLOOD is the 3D engine, worked from files through one command, `orc` (here: `node ../orc-blood/cli/orc.mjs`). Read the skill first, and inside a project read `AGENTS.md` and `engine/kit/README.md`.
- Bloodshot (https://github.com/anomalyco/bloodshot) is the separate Blood tool for making detailed 3D models from code. Read `../orc-blood/docs/looks.md` and `../orc-blood/starters/art/README.md` for models and figures.

Before you say something is finished, look at your own pictures of the models and the scene and fix what still looks rough.

Once setup is ready, ask me what I want to build.
```

The prompt teaches your agent the stack first and waits for your idea. Want a hundred ready-made game ideas to pick from? Visit [orcblood.dev](https://www.orcblood.dev).

If you make games more often, install the official skill once (it lives in `skills/orc-blood/` with bundled references and examples):

```sh
npx skills add TheOrcDev/orc-blood                   # Claude Code, Codex, Cursor, Gemini CLI, OpenCode
```

Or copy it from a local clone of this repo:

```sh
mkdir -p ~/.claude/skills ~/.agents/skills
cp -r orc-blood/skills/orc-blood ~/.claude/skills/   # Claude Code
cp -r orc-blood/skills/orc-blood ~/.agents/skills/   # Codex, Cursor, Gemini CLI
```

## From nothing to a game
You need Linux on x86-64, a Mac with Apple silicon, or Windows 10 or 11 on x86-64. You also need Node 22 or newer, and Git.

```sh
git clone https://github.com/TheOrcDev/orc-blood
cd orc-blood
npm install -g ./cli             # makes the command `orc`; keep this folder
orc doctor --install             # fetches 480 MB into one folder of yours, 1 GB unpacked (Windows: 950 MB, 1.2 GB)
cd ..
orc new my-game --from space     # or: --from arena
orc open my-game                 # play it in your browser, Ctrl+C ends it
```

ORC BLOOD comes from this repo only, not from npm: `npm install -g ./cli` just puts the command on your own computer. If npm may not write there (EACCES), leave that line out and write `node orc-blood/cli/orc.mjs` wherever it says `orc`, or `node cli/orc.mjs` inside the repo. If PowerShell says that running scripts is disabled, write `orc.cmd` instead of `orc`.

`orc doctor --install` also tries everything once. If something is missing, it says what, and the command that brings it. To play with the built-in browser runner (`orc open` or `orc publish`), you need a browser with WebGPU, such as a current Chrome or Edge. Slipstream also ran well in Safari 26.5 on a Mac, with picture and sound; Firefox is untried. Without WebGPU the page says what to do.

Then start your agent in `my-game` and tell it what the game should become. It finds its rules in `AGENTS.md` there.

A game keeps the engine it was made with. For a newer one, run `git pull` in `orc-blood`, then `orc upgrade` in the game's folder. [CHANGELOG.md](CHANGELOG.md) says what changed.

## What works
| `orc` | What it does |
|---|---|
| `new` | Begins a game from a starter: `space` is Slipstream, `arena` is Sun Court |
| `check` | Types, files, shaders, sounds, unit tests, and every play that passed once. Says what to do about each mistake, and what it did not check |
| `see` | A picture, a strip of pictures or a film, without a window or a graphics card |
| `play` | Plays written input, the same every time, and says whether what you expect came true |
| `sound` | Makes a game's sounds and measures them: silent, clipped, a tick, a beep. With a sound's name also a picture of it, and a `.wav` for a person to listen to |
| `open` | The game in your own browser, built again when a file changes |
| `speed` | Pictures a second on this computer's own graphics card, and how much of the processor the game takes. On a Mac, leaves out what other programs disturbed |
| `make` | A model, machine, or animated figure (`fn figure`) out of a shape written as formulas: triangles, baked pictures, joints and clips. Needs clang 16 or newer |
| `move` | Puts movements written in `models/` onto an existing `.glb` with a skeleton, without overwriting the source file. Needs clang 16 or newer |
| `model` | Measures a `.glb` model or figure, finds its faults (including movement checks for sliding or slipping feet or hands, hanging or sunk feet, stretched, squeezed, folded or coarse skin, arms that flip or are wrung, or loop jumps), and shows it from eight sides and its clips moment by moment |
| `upgrade` | Brings a newer engine into a game: shows first what would change, then checks and goes back if it fails |
| `publish` | The finished game as a plain folder with its licences, the game and its models packed. Asks whose each model, picture, sound and font is. You put it online yourself |
| `doctor` | What is missing on this computer, and brings it. How much disk the builds take, and clears it |
| `blood` | The guide to the language, for your agent |

Games have models, figures that move by the clips in their file, light and shadows, also from lamps, wet floors that mirror, beams of light in dusty air, sounds, text and bars on the screen, walking and jumping, also on ramps and hills, a camera that follows, and solids to bump into. A game can save and go on later. On the live page, Controls lets the player choose keys and gamepad buttons and change how words look. The kit makes fourteen sounds by numbers, and a game can bring files of its own, `.wav` or `.mp3`, also for music. Both starters have sounds and music, and M mutes them. `orc help` says more about each command.

## What doesn't, yet
- **No native desktop runner ships in `orc` yet.** The engine core and game code are pure Blood and not tied to the browser, so a native runner is meant to read the same [`cli/CONTRACT.md`](cli/CONTRACT.md) stream without changing game code, but today `orc` ships only the WebGPU browser runner (`cli/web/`) and headless software rendering (`orc see`).
- **How far an agent gets alone, from one sentence to a good game, isn't shown yet.**
- **Speed is hardly measured.** Our tests draw in software and say nothing about it. The only real graphics chip we have tried is in an Apple M4. It drew both games and our figures, and 203 light figures at once at 60 pictures a second. Dense models, weaker chips and Safari are not measured; `orc speed` tells you about yours.
- **We have tried it on one Mac only**, that one, with macOS 26, **and on one Windows computer only**, with Windows 11: there `orc doctor`, the tests and both games run in software, and Slipstream has been played in Brave on a real graphics card, where it ran smoothly. Its speed is not measured.
- **A program can measure sounds, but whether they are beautiful takes ears.**
- `.thumbs([JUMP, FIRE])` puts a stick and action keys on a phone's screen. The stick and a key were tried on one real phone, the finger that turns the view only in a browser that plays a phone.
- There is no endless landscape, and nothing that falls and stacks.
- Everything may still change, and Blood itself is young.

## Where to read on
- [skills/orc-blood/SKILL.md](skills/orc-blood/SKILL.md): the official skill for coding agents, with bundled references and examples
- [docs/first-page.md](docs/first-page.md): what can't be guessed, such as which way is up and ahead
- [docs/blood.md](docs/blood.md): the language, for those who know Rust or TypeScript
- [docs/models.md](docs/models.md): how a shape written as formulas becomes a model or a figure
- [kit/README.md](kit/README.md): what games are made of, with a whole game as an example
- [docs/AGENTS.template.md](docs/AGENTS.template.md): the rules that every new game brings along for its agent
- [cli/README.md](cli/README.md): the command itself
- [AGENTS.md](AGENTS.md): for those who want to change the engine

## Licence
Our code is under [MIT](LICENSE-MIT) or [Apache 2.0](LICENSE-APACHE), as you like. You can sell your game and keep it closed. Parts taken from others keep their own licence: [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). One picture on this page is under neither licence: the orc in the snow, at the top, belongs to OrcDev. Who made the logo and the pictures here: [docs/readme/CREDITS.md](docs/readme/CREDITS.md).

What you contribute is under both licences too, unless you say otherwise. Changes reach `main` through pull requests only; we run the full tests and review each one before merging.
