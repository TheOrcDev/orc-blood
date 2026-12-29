# In motion

From the top of the repo, make the figures and try them in a small game.

```sh
node carve/example/build.mjs
cd build/motion
node ../../cli/orc.mjs play crane
node ../../cli/orc.mjs see --strip 12 --for 7s
node ../../cli/orc.mjs open
```

Press R to play it again. Keep your changes in `carve/example`. Building again writes over the copies in `build/motion`.

In [the crane](models/crane.blood), start at `figure`. The first point of each stiff line is its pivot. The wheel turns ten times as far as the jib. They have separate zones so neither bends the other. The chain hangs from the jib. Give it `.Follow` and it swings on its own, even after the jib stops.
