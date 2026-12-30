# A hammer in both hands

Copy [the shape](models/warrior.blood) to `models/warrior.blood` in a game and run `orc make warrior --triangles 34000 --size 1280`. See [the actor](game/warrior.blood) for the seven clips in order.

Read `figure` first. Give the hammer one zone so it stays stiff. Turn `swing` at the chest to carry it. The shaft runs along the x axis of `haft`, so both hands hold it by x alone.

```blood
.Hold("arm.R", "haft", (-0.20, 0.0, 0.0))
.Hold("arm.L", "haft", (0.15, 0.0, 0.0))
```

A running arm already bends. Give the forearms a similar bend in the other moves. This keeps both hands on the shaft as the run turns into a blow.

Use this grip in `.RestWith`, `.GoWith` and the first key of each act. After `.Stand`, set it again.

To strike, `.Put` the haft where the hands go and `.Turn` it to tip the head. Leave the right hand alone. Give the left hand another `.Hold` on the same shaft, at 0.34 on the lift and −0.025 on the hit. It slides between them. Point the elbows out with `.Elbow`. The shoulders follow the hands.

Lift the lower elbow clear of the ribs. Let the hips start down while the head of the hammer still trails behind the hands. Use `.Through` for keys the swing passes without stopping. Hold the hammer on the ground while the elbows bend. In the fall, `.Free` both arms before the hammer lands.

For a steady gaze, give the head the opposite `.Swing` to the chest. Let the hammer rise twice per stride, a little after the shoulders.

The last two points of each leg are the heel and the ball. Put them near the ground. At the file's own size, the walk covers 1.25 metres a second and the run 3.2. Leave the actor in place for the blow.
