# The red watch

A column of spearmen and shield bearers advances as the mountain gate rises. The same guard appears as an actor, a mesh animated on the card and a moving silhouette. Its height includes the tip of the pike. The game loops after fifteen seconds.

One round covers 1.5 metres at the original height of 2.67 metres. The game scales this distance with the guard. Each boot lands on the heel, lies flat and pushes off over the toe. While planted it travels back half that far. The two leg plates follow the thighs, the pike follows the wrist and the hem swings behind the shoulders.

The camera follows four files down the causeway in one shot. The first 120 guards have detailed armour. The escort marches at 1.6 metres a second. The three nearest companies on each side, 6,000 guards, stand facing the road. The others march past behind them at 1.9 metres a second. All of them wear a lighter mesh on the same bones. Each footpath follows the two triangles of the ground beneath it. The game lays the army out once and then only moves it. Once the camera turns to the wall, it skips the troops beside the road that are well behind the camera. One moving torch casts shadows. For your own game, check the cost with and without that lamp at the closest point of the shot. The scene never asks for more than the twelve lamps that medium quality has: with more, the flicker would change which ones count, and pools of light would jump. Where the engine lowers the quality to keep up its pace, fewer have room and that can still happen. The other fires only glow.

The guards in line use a second clip of the same file, `Salute`. Its first half shifts the weight from side to side, and the second half lowers the pike towards the road and stamps. `Picture.crowd` takes the phase of each guard from the game, so `game.blood` runs to and fro in the first half and all the way round when the salute arrives. That moves a wave through thousands with one clip and one number each.

Check the exported motion with `node --test kit/example/march/guard.test.mjs`.

From the checkout run `node kit/example/build-march.mjs`. In the folder it prints, try

```sh
orc check
orc see --at 2s --size 1920x1080
orc see --at 7s --size 1920x1080
orc see --at 13s --size 1920x1080
orc see --film --for 15s
orc open
```

For the separate street scene try `orc open --scene street`. The camera turns while people walk by. The game recycles those who leave the view. They turn round before the wall and take no notice of each other. The army is not in this scene.
