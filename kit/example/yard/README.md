# The practice yard

Six sentries share a map. The middle ones come down five steps and through the arch. The others have room to go round the sides. Press Space to swing the sword. The same figure plays every part.

From the engine folder, with the tools from `orc doctor --install` in place, run

```sh
node kit/example/build-yard.mjs
```

The script prints the game folder under `build/`, makes the figure from [models/sentry.blood](models/sentry.blood), runs both plays, then runs `orc check`. Each run gets a fresh folder. From that folder try

```sh
orc see crowd --at 6s
orc see blow --at 26
orc see --scene "behind the arch" --at 1s
```

- [crowd](plays/crowd.play) follows one of the middle sentries from the platform. It checks all six get within three metres and that a press of Space lands a blow.
- [blow](plays/blow.play) begins with a sentry in reach and a swing under way. The blade leaves a trail where the hand takes it. At step 26 the blow lands. The fight clock stands still for six steps and moves again on step 33.
- **Behind the arch** puts the player behind the lintel. `p.see` follows the player at chest height. Only the lintel has `opens` set, so you can see the player through it while its shadow stays whole.

In [game/game.blood](game/game.blood), `step` takes the places of all six before moving any of them. That way each one sees the others at the same instant. `pose` gives the swing the same count that times the hit.
