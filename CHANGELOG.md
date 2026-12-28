# Changelog

Versions follow semantic versioning. Saves carry a schema number, and new settings are filled in so progress survives updates.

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
