# What has been tested

**Version 0.4.0 has not been verified on a physical headset by its developer.** Everything below ran on a computer.

## Verified automatically

`npm test` (physics runs headless, no graphics):
- Bounce height, spin off the floor, ball-to-ball contact, no tunnelling at the speed limit.
- Hollow rim: clean swish, front-rim rejection, back-rim kick, rolling on the rim, bank shots.
- Scoring agrees with a separate geometric check over 400 random shots. No double scores, none from below or outside.
- Net deforms, leans with the shot, stays within stretch limits, never holds a ball.
- Correct fall times and scoring at half, normal and double size. 200 shots without running out of balls.
- Real size: true ball and ring dimensions, drop bounce, 100 varied shots, none stuck, no tunnelling. Growing and shrinking returns the hoop to where it was. Board and ring only: scoring, misses fall away, the floor returns.
- Release estimate against tracking spikes and jitter, menu gesture, flick response, damaged save files, every sound.

`npm run test:e2e` (the built game in Chrome, on IWER, Meta's WebXR emulator set up as a Quest 3):
- Enter, exit and re-enter five times without leaking memory. Transparent background for passthrough.
- Grab, throw, flick, assisted shot, tap, slap and hand-to-hand transfer with simulated hand joints.
- Tracking loss and one-frame jumps never launch a ball. The menu opens only on the full gesture.
- Placement, two-hand resize, desk touch, saved position, controllers, switching between hands and controllers.
- Palm hold and palm shot at mini and real size. Held balls always have a drawable pose. No assist above mini size.
- Size from mini to real and back after re-entry, seated ring position, bounce on the room floor.
- Board and ring only: placed 1.5 m away, resized, missed, menu button, timed game.
- Move ball: rescued from below desk height, stays put through size changes, remembered, put back. Kept clear of a detected desk.
- Five in a row: fires once at the fifth basket at mini and real size, rim burns until a miss, everything is cleared afterwards, and the setting turns it off.
- Reaching for the waiting ball: 60 approaches (sizes, hold styles, hand angles, slow and fast). It never falls, and big balls are always picked up and carried.
- Every waiting, held or just-shot ball is drawn at full size. This is checked on every frame of every headset test.
- Spring ring: tips by how hard and where it is hit, settles level, net stays attached, 400 random shots still agree with a geometric check.
- Basket count: right in both modes at mini and real size, back to zero in a new game.
- Quest browser identity: light preset, small textures, chosen preset kept after reload.
- Arcade Rush from countdown to results. 900 shots of continuous play. A device with no optional features.
- Desktop and phone modes.

## Needs your Quest 3

1. **Throw feel.** Real tracking lags and drops out in ways an emulator does not. Defaults for throw strength (100%), release gap (16 mm) and gravity (77% of Earth) are informed guesses.
2. **Frame rate.** Target is 72 FPS. Both eyes together measured 66 draw calls and about 166,000 triangles, or 28 and 63,000 with board and ring only. Menu > Settings > Graphics > Developer panel shows the real figure.
3. **Memory.** Whether the browser stays up with other apps and tabs open.
4. **Palm shot at real size.** When the ball should leave a real hand, and whether tracking keeps up with a hard push.
5. **Passthrough and occlusion.** Whether your real hands cover the ball cleanly.
6. **Menu gesture next to the Quest system gesture,** which also uses a palm pinch. If they clash, use the red button on the arena.
7. **Surface detection, spatial anchors** and the arena staying put after leaving and returning.
8. **Sound balance, haptics and text comfort.**

## Known limits in 0.2

- The arena turns fully around but always stays level, so gravity remains believable.
- "Real objects cover arena" (depth occlusion) is off by default and experimental. Depth from the headset is coarse, and the desk itself can hide the base of the arena.
- Surface detection depends on a room set up in the headset. Without it, use Touch my desk or place by hand.
- Browser data holds your progress. Clearing it erases stats and placement.
- Textures are WebP, not GPU-compressed yet.
- Free Play and Arcade Rush only. Stands are empty until the crowd arrives in a later version.
