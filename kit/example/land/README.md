# The post road

A first-person walk through the hills. Hold W or Up along the road. Use WASD or the arrows to leave it, the mouse to look and Space to jump. The red bands mark the road every 24 metres. Trees and posts are scenery, not obstacles.

In the engine checkout, after `orc doctor --install`:

```sh
node kit/example/build-land.mjs
```

The script prints a new game folder under `build/`, plays [walk](plays/walk.play) and runs `orc check`. From that game folder:

```sh
orc open
orc play walk --watch hero.z,tiles,air --every 60s
orc see walk --at 1s --at 300s --at 600s
```

The play walks north for 36,000 steps, about 1.8 km. It checks that the walker never lost the ground, went over hills and finished on the road with all 25 tiles present.

The second play, [streaming](plays/streaming.play), keeps the camera on the road but crosses a tile boundary with the ring's centre every five steps. It counts 1,200 new tiles in 20 seconds. Each has 33 by 33 corners and an extra row of samples all round for normals. In the game folder, with permission to use the real graphics card, run `orc speed streaming --at 4s --at 12s --level medium --size 1920x1080 --least 60`.

For a memory check, run `node kit/example/build-land.mjs --long` from the engine checkout. After the play and `orc check`, it walks without drawing for another test: 2,000 row crossings, 10,000 replacement tiles. Once the first 100 tiles have been replaced, WebAssembly memory must stay the same at each full row.

In [game.blood](game/game.blood) `hill` gives height and colour at the corners and marks the road's cells as earth. Each tile spans 48 m: 24 cells of 2 m. The game fills the square once at the start. A step then makes at most one tile, with 729 calls to `hill` and 1,152 triangles. No heights are stored outside the square. `draw` lays trees and posts on the actual triangles with `sample`; the same places have the same trees on the way back.
