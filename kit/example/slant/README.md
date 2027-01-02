# Storm in a teacup

Run `node kit/example/build-slant.mjs` in the engine checkout. In the folder it prints:

```sh
orc play plays/storm.play
orc check
orc see --at 1s --at 3.75s --at 5.5s
orc open
```

The lamp swings as the deck sways by three degrees. At two seconds it leans eight degrees to the right. Both cups slide, one farther than the other. The top tin falls off the other two, then off the table. The loop begins again after eight seconds, or press R.

Everything, including the camera, stays in the deck's own space. `downhill` gives the extra acceleration along the deck in m/s². Replace it with the slant of your own moving ground. Leave the table level. The cups see it as a solid and the tins as a fixed box in the heap.

The two cups hold up to 1.05 and 0.89 m/s². The top two tins have grips 0.125 and 0.08, so the upper tin starts sliding at `9.81 * sqrt(0.125 * 0.08)`, about 0.98 m/s². The storm pulls at 1.36 m/s². The lower pair holds up to about 2.19 m/s².
