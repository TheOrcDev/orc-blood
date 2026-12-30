# In motion

From the top of the repo, make the figures and try them in a small game.

```sh
node carve/example/build.mjs
cd build/motion
node ../../cli/orc.mjs play crane snake all
node ../../cli/orc.mjs see --strip 12 --for 7s
node ../../cli/orc.mjs open
```

Press Space to go from the crane to the snake, the warrior and the cat. R starts the same one again. Keep your changes in `carve/example`. Building again writes over the copies in `build/motion`.

For the whole round, try `node ../../cli/orc.mjs see all --strip 24` from the game folder.

In [the crane](models/crane.blood), start at `figure`. The first point of each stiff line is its pivot. The wheel turns ten times as far as the jib. They have separate zones so neither bends the other. The chain hangs from the jib. Give it `.Follow` and it swings on its own, even after the jib stops.

[The snake](models/snake.blood) uses one line from tail to nose. `.Swim` sends a wave through it. In [the game](game/snake.blood) move the actor at the speed in `.GoWith`, here 1.06 metres a second. For the coil, turn the first thirteen joints on the ground and raise the next nine. The strike starts and ends in that same S.

[The warrior](warrior.md) holds a hammer in both hands. Follow the grip through the run, the blow and the fall.

[The cat](models/cat.blood) walks, trots, sits and pounces. During the pounce, [the game](game/cat.blood) moves the cat forward from takeoff to landing.
