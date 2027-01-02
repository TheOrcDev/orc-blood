# The long stride

Two walkers made of boxes cross one heightfield. The blue one starts 22 m ahead. Both have pace 1. The two-metre posts are as tall as one walker and come nowhere near the ankle of the other.

From the engine checkout run `node kit/example/build-gait.mjs`. In the fresh game folder it prints, run:

```sh
orc play crossing
orc check
orc open
```

V changes the view, S changes whom the camera follows, Space stops or starts both walkers, and K kneels or stands. Let the current step finish. The big walker takes eight seconds per step.

```sh
orc see --scene side --film --for 16s --out side.webm
orc see --scene front --film --for 16s --out front.webm
orc see --scene "small side" --film --for 2s --out small-side.webm
orc see --scene "small front" --film --for 2s --out small-front.webm
```

[The play](plays/crossing.play) checks 33 footfalls for the 2 m walker and two for the 120 m one in the same 960 ticks. [The game](game/game.blood) draws each foot from its sole, two boxes from hip to knee to ankle, and the rest from the hip and chest poses. Only the arms have their own lag. The previous step is kept for pictures in between.
