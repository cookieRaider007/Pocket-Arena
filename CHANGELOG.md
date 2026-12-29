# Changelog

Versions follow semantic versioning. Saves carry a schema number, and new settings are filled in so progress survives updates.

## 0.4.0 (2026-12-29)

- **Spring ring:** the ring is hinged at the backboard. A ball that hits it tips it down, and it snaps back and shivers. Harder hits near the front tip it further, dunks most of all. The net hangs from it and swings along, and hard hits add a springy twang.
- **Baskets on the backboard:** the number of shots made shows on the glass at every size, in Free Play and Arcade Rush. It starts again with a new game.

## 0.3.2 (2026-12-29)

- **Fixed: only a dot was left after a shot.** Without a floor, a shot ball shrinks away a few seconds after it lands. The same ball then came back as your next one, still shrunk to 2% of its size. Every waiting ball now has its full size.

## 0.3.1 (2026-12-28)

- **Fixed: the ball fell when you reached for it.** A hand arriving faster than about half a metre per second knocked the waiting ball loose, and a hand-size or real ball could only be picked up from underneath. A floating ball now stays put until a hand has it.
- Hand-size and real balls are picked up by touching them from any side: palm against the ball, or two fingertips.
- A ball taken from above stays with the hand until you have turned your palm up once. The reach itself no longer counts as a shot.
- A big ball survives a longer tracking dropout (1.2 s), and a fingertip grip no longer lets go when you relax your fingers slightly.
- Balls on the dispenser now need a real slap to be knocked off.

## 0.3.0 (2026-12-28)

- **Five in a row:** confetti from both corners of the backboard, a shock wave off the rim, a fanfare with a roaring crowd, controller vibration and a big "5 IN A ROW!". It happens again at ten, fifteen and so on.
- From the fifth basket until your next miss, the rim burns and every shot leaves a trail of embers.
- Works at every size, in every mode, with the full court or board and ring only. Settings can turn it off.
- Effects are animated on the graphics chip: at most four extra draw calls per eye, no new textures, and nothing drawn outside a run.

## 0.2.1 (2026-12-28)

- **Move ball** (main menu): pinch or squeeze where you want the next ball to wait. It comes to your hand even from inside your desk, stays where you let go, and is remembered. Buttons nudge it, or put it back.
- The ball and the menu button wait higher than before, and above any desk the headset has detected.
- Leaning forward no longer shifts the waiting ball. It follows only when you move to another seat.
- New ball: classic orange-brown pebbled leather, eight panels, black seams, no lettering. Seams are drawn per pixel, so they stay sharp at real size. It uses 1.4 MB of texture memory instead of 8 MB.

## 0.2.0 (2026-12-28)

- **One size for everything.** The size control now grows the ball, ring, net, board and court together. It runs from a 2 cm ball up to real size: a 24 cm ball and a 47 cm ring.
- Above 1.5 m wide (an 8 cm ball) the court no longer fits a room, so only the board and ring remain.
- **Choosing Palm grows the ball to 14 cm,** so it fills your hand and you can see it while you shoot. A save from 0.1.1 that used Palm starts at that size.
- Real size plays like real size: Earth gravity, a slower net, a deeper sound, faster throws allowed, and balls that bounce on your real floor before they fade.
- The hoop backs away and rises a little as it grows, to stay comfortable from a chair. Move hoop still puts it anywhere, and turning or resizing pivots on the ring.
- The next ball and the menu button float within reach once the arena is large. The button keeps its real size.
- Fixed: the arena came back at its original size after you left and re-entered mixed reality.
- Replaces the ball-only size from 0.1.1. As before, anything above mini size is unassisted.

## 0.1.1 (2026-12-28)

Fixed
- **The ball disappeared while you held it in the headset.** Its rotation was calculated wrongly from the moment of the grab. It now stays visible with hands and controllers.
- Predicted shot paths now match the physics engine to within a millimetre in free flight.

Added
- Ball size from 100% to 150%. Above 100% every shot is purely your own: no assisted style, no aim help, no guide.
- Palm hold: a ball comes to your open, upturned hand and leaves when your push towards the hoop slows down.
- Choice of how a held ball shows behind your hand: hidden, see-through or fully visible.
- Throw guide for the normal ball: the path to the hoop while you hold it, and where your last miss went.
- Board and ring only: hides the floor, stands and dispenser. Place the hoop anywhere. The next ball and the menu button float within reach, and missed balls fade away. Arcade Rush keeps the scoreboard for its clock.

Lighter on the Quest browser
- Arena textures use about 38 MB instead of 72 MB, and about 46% fewer triangles are drawn. Board and ring only draws about 80% fewer than 0.1.0.
- Headsets start on the Performance preset. A preset you choose yourself is kept.
- The start screen runs at half rate, and the page behind the headset view gives its picture memory back while you play.
- Simpler 3D sound processing on headsets, and silent voices no longer cost anything.

## 0.1.0 (2026-12-28)

First playable version.

- Mixed reality on Meta Quest 3 with passthrough, hand tracking and Touch Plus controllers. Desktop and phone modes.
- One court: planked maple with regulation-proportioned markings, glass backboard, hollow rim, cord net, stands, LED boards, scoreboard, ball dispenser, walnut plinth.
- Rapier physics at 240 steps a second with interpolation, spin, and correct behaviour at any arena size.
- Natural throws, finger flicks and assisted shots, each adjustable.
- Free Play and 60-second Arcade Rush, career stats.
- Arena placement: move, turn, resize, touch-the-desk height, lock, recenter, saved position.
- Synthesised spatial sound with separate volumes.
- Graphics presets, automatic quality reduction, developer panel, error recovery.
