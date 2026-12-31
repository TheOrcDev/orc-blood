# The red watch

A pike column marches on a mountain gate. The same guard appears as an actor, a mesh animated on the card and a moving silhouette. Its height includes the tip of the pike. The game loops after fifteen seconds.

From the checkout run `node kit/example/build-march.mjs`. In the folder it prints, try

```sh
orc check
orc see --at 2s --size 1920x1080
orc see --at 7s --size 1920x1080
orc see --at 13s --size 1920x1080
orc see --film --for 15s
orc open
```

For the separate street scene try `orc open --scene street`. The camera turns while people walk by. The game recycles those who leave the view. Their paths have no bearing on the army.
