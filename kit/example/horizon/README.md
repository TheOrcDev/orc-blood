# Willow river

Look down from 110 m above a walker travelling at 5 m/s. Follow the river past hamlets, stone bridges, woods and a mountain pass. Hold W or Up for north, S or Down to turn back. Look with the mouse. This is a view and a walk, not a game with a win or loss.

From the engine checkout after `orc doctor --install`:

```sh
node kit/example/build-horizon.mjs --measure --film
```

The script prints a fresh game folder under `build/`. The basic run plays [river](plays/river.play), makes a 1920×1080 still, plays [hour](plays/hour.play) and runs `orc check` with both plays kept. `--quick` leaves out the kept hour play and the full check. `--film` adds ten seconds of 1920×1080 WebM at 30 pictures per second with wind. The film can take minutes in software.

`--measure` runs another hour without drawing. It checks 18 shifts and 990 steps making tiles, then reports their median, 95th percentile and worst time. Elapsed time includes waiting for the processor. Thread CPU time, where available, counts only the work on the simulation thread. Neither measures graphics card speed.

From the printed game folder:

```sh
orc open
orc play hour --watch north,shifts,air,pending --every 300s
orc see river --at 1s --size 1920x1080
orc see river --film --sound --for 10s --size 1920x1080
```

The still and film are `.orc/see/picture.png` and `.orc/see/film.webm`. The first shift is just before 5 s. Check the houses in front, the bridge, the crowns against the hills and the outline of the ridge while it goes by. The hour covers about 18 km and crosses 18 changes of zero. It checks the distance halfway and at the end and counts every step a foot lost the ground.

In [game.blood](game/game.blood), `valley` is the recipe at a grid address. [scenery.blood](game/scenery.blood) makes one mesh per inhabited tile. `ground.sample` puts each object on the actual triangle beneath it. The terrain and scenery stay in tile space. Only the tile placements move when `step_with` returns a translation. The walker, both ends of the camera movement and the source of the wind then use the new zero.

For a house following a 10 km route, keep its route in `LandPosition` addresses or count whole steps from the start. At 5 m/s that is 120,000 steps. Add the translation to both the previous and current world poses and any outside actors. Leave things **inside** in the house's own metres. `hills.origin().local(waypoint)` converts the next waypoint to the same local space as `hills.sample(x, z)`.
