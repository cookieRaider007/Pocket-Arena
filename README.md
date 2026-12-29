# Pocket Arena

A miniature basketball arena that sits on your real desk, for the Meta Quest 3 browser. Version 0.4.0.

## Put it online with GitHub Pages

The `docs` folder is the finished game. Nothing has to be built or installed.

1. Create a **public** repository on GitHub, for example `pocket-arena`. (Pages on private repositories needs a paid plan.)
2. Choose **Add file > Upload files**, drag in everything from this project except `node_modules`, and commit.
3. Open **Settings > Pages**. Under **Build and deployment** choose **Deploy from a branch**, then branch `main` and folder `/docs`. Save.
4. After a minute or two the page shows your address: `https://YOUR-NAME.github.io/pocket-arena/`.
5. Open that address in the browser on your Quest 3 and choose **Enter mixed reality**.

Any other static host with https works too: upload the contents of `docs`. Mixed reality never starts on a plain `http://` address or from a file opened directly.

## First time on the headset

- Allow hand tracking when asked. The browser may also ask about spatial data. That lets the arena find your desk and stay put between sessions. The game still works if you decline.
- Sit at your desk before you enter. The arena appears in front of you at about desk height.
- To seat it exactly: menu > **Move arena** > **Touch my desk**, then rest a fingertip on the desk for a second. Choose **Done, lock in place**.

## Controls

| | Hands | Controllers |
|---|---|---|
| Pick up | Pinch the ball, or grip it between thumb and finger | Squeeze near the ball |
| Natural throw | Swing and open your fingers | Swing and let go of the squeeze |
| Palm shot (Settings > Size & ball > Palm) | Turn an open hand up and a ball comes to it. Push up and towards the hoop. Tip your hand over to drop it | Not used |
| Finger flick | Flick the ball off the brass tee | Tap it with the controller |
| Assisted shot | Pinch anywhere to call a ball, turn or tilt your hand to aim, let go | Hold the trigger, aim, let go. Squeeze to cancel |
| Menu | Left palm facing you, two quick pinches, or press the red button on the arena | B or Y |
| Move the arena | Menu > Move arena. Pinch to move and turn, both hands to resize | The same with squeeze. Left stick moves, right stick turns and lifts, press the right stick and push to resize |

On a computer: drag a ball upwards to throw, drag empty space to look around, scroll to zoom. Keys: `1` `2` `3` shooting style, `M` menu, `C` clear balls, `R` reset view, `D` developer panel.

**Settings > Size & ball** sets one size for the ball, ring, board and court, from a miniature up to a real 24 cm ball and 47 cm ring. Choosing **Palm** grows the ball to 14 cm so you can see it in your hand. Above an 8 cm ball only the board and ring are shown, because the court would not fit a room. The same page has the way a held ball shows behind your hand, the throw guide, and **Board and ring only** for smaller sizes. Anything above mini size is unassisted. Size is set inside mixed reality.

At real size, clear some space: you will be swinging your arms, and the board is 1.7 m wide.

If the ball waits somewhere awkward, or inside your desk: menu > **Move ball**, then pinch where you want it.

The backboard counts your baskets. Select Free Play in the menu to start again from zero.

Make five in a row and the arena celebrates. The rim keeps burning until you miss.

If the headset browser struggles, close other tabs and apps, keep **Settings > Graphics** on **Performance**, and try **Board and ring only**.

If throws feel wrong, start with **Settings > Shooting > Throw strength** and **Settings > Hands > Release gap**.

## Work on the code

Needs Node 22 or newer.

```
npm install
npm run dev         local server
npm run build       rebuild docs/
npm test            physics, input and save tests
npm run test:e2e    plays the built game in Chrome on an emulated Quest 3
npm run bake        regenerate textures after changing src/core/layout.js
```

`npm run test:e2e` needs Chrome: run `npx playwright install chromium` once, or set `CHROME_PATH`.

| Folder | What lives there |
|---|---|
| `src/core` | Arena dimensions (one source for visuals and physics), save data |
| `src/physics` | Rapier world, net, scoring gates, hand colliders, shot maths |
| `src/game` | Simulation and ball supply, game modes |
| `src/input`, `src/shooting` | Hands, controllers, mouse and touch, release estimation, shooting styles |
| `src/arena` | Everything you see on the arena |
| `src/xr` | Session lifecycle, anchors, surfaces, placement |
| `src/ui`, `src/audio`, `src/dev` | Panels and pages, synthesised sound, developer panel |

New game modes are a class in `src/game/modes.js` plus a button in `src/ui/pages.js`.

See `TESTING.md` for what has and has not been verified, and `CHANGELOG.md` for changes.
