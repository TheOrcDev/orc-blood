# Ferry

Jump from the orange ferry to the green shore and back. Hold **D + Space** together until you land, then release both. Hold **A + Space** to jump back and let go on the deck. Come to a stop there to win. The arrow keys work too. **R** starts again.

## Run it

From the engine checkout, with the tools from `orc doctor --install` in place, make a fresh game outside the checkout. `orc new` supplies the engine and web entry. Set the rest of the arena starter aside in the temporary folder.

```sh
engine="$PWD"
tmp=$(mktemp -d)
node cli/orc.mjs new "$tmp/ferry" --from arena
mv "$tmp/ferry/game" "$tmp/ferry/plays" "$tmp/ferry/assets" "$tmp/ferry/CREDITS.md" "$tmp/"
cp -R kit/example/ferry/game kit/example/ferry/plays "$tmp/ferry/"
cp "$tmp/game/web.blood" "$tmp/ferry/game/"
cd "$tmp/ferry"
node "$engine/cli/orc.mjs" play crossing --watch aboard,grounded,hero.z,deck_z,vz --every 1
node "$engine/cli/orc.mjs" check
node "$engine/cli/orc.mjs" see crossing --at 30 --at 60 --at 173
node "$engine/cli/orc.mjs" open
```

`play` runs [crossing.play](plays/crossing.play) twice and keeps it for `check`. The three pictures show the first jump, the landing on shore and the ride home. Stop `open` with Ctrl+C.

## Where the walker is

[game.blood](game/game.blood) advances the ferry first. The walker takes **one** step in **one** set of coordinates:

- Aboard, the deck is a fixed block at the identity `Pose`. Jumping or walking off it calls `leave` once. The walker now moves in the world with the ferry's speed added.
- Off the ferry, the walker sees the shore and a block at `ferry.now()`. Landing on that block calls `board` once. It subtracts the deck's motion, so the same world speed is now expressed relative to the deck.

Both crossings clear `stands_on`: the old solid number means nothing in the new list. On boarding, `aboard` is true but `grounded` stays false until the next local step. Drawing blends the feet in world metres across both crossings and uses `ferry.seen` for the deck.

The controls move only along x. Watch `vz`, the walker's speed along z in its current coordinates. It starts at zero even though `hero.z` follows `deck_z`. On takeoff it jumps to about 1.8 m/s. On the way back, the ferry is moving in the opposite direction: boarding gives about 1.6 m/s of local speed without a jump in world position. Once the walker stops, `vz` is zero again and the ferry keeps carrying it.
