# What has been tested

**No one has played version 0.1.0 on a physical headset yet.** Everything below ran on a computer.

## Verified automatically

`npm test` (physics runs headless, no graphics):
- Bounce height, spin off the floor, ball-to-ball contact, no tunnelling at the speed limit.
- Hollow rim: clean swish, front-rim rejection, back-rim kick, rolling on the rim, bank shots.
- Scoring agrees with a separate geometric check over 400 random shots. No double scores, none from below or outside.
- Net deforms, leans with the shot, stays within stretch limits, never holds a ball.
- Correct fall times and scoring at half, normal and double size. 200 shots without running out of balls.
- Release estimate against tracking spikes and jitter, menu gesture, flick response, damaged save files, every sound.

`npm run test:e2e` (the built game in Chrome, on IWER, Meta's WebXR emulator set up as a Quest 3):
- Enter, exit and re-enter five times without leaking memory. Transparent background for passthrough.
- Grab, throw, flick, assisted shot, tap, slap and hand-to-hand transfer with simulated hand joints.
- Tracking loss and one-frame jumps never launch a ball. The menu opens only on the full gesture.
- Placement, two-hand resize, desk touch, saved position, controllers, switching between hands and controllers.
- Arcade Rush from countdown to results. 900 shots of continuous play. A device with no optional features.
- Desktop and phone modes.

## Needs your Quest 3

1. **Throw feel.** Real tracking lags and drops out in ways an emulator does not. Defaults for throw strength (100%), release gap (16 mm) and gravity (77% of Earth) are informed guesses.
2. **Frame rate.** Target is 72 FPS. Both eyes together measured 54 draw calls and about 310,000 triangles. Menu > Settings > Graphics > Developer panel shows the real figure.
3. **Passthrough and occlusion.** Whether your real hands cover the ball cleanly.
4. **Menu gesture next to the Quest system gesture,** which also uses a palm pinch. If they clash, use the red button on the arena.
5. **Surface detection, spatial anchors** and the arena staying put after leaving and returning.
6. **Sound balance, haptics and text comfort.**

## Known limits in 0.1

- The arena turns fully around but always stays level, so gravity remains believable.
- "Real objects cover arena" (depth occlusion) is off by default and experimental. Depth from the headset is coarse, and the desk itself can hide the base of the arena.
- Surface detection depends on a room set up in the headset. Without it, use Touch my desk or place by hand.
- Browser data holds your progress. Clearing it erases stats and placement.
- Textures are WebP, not GPU-compressed yet.
- Free Play and Arcade Rush only. Stands are empty until the crowd arrives in 0.2.
