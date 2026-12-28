import { BALL, HAND_SIZE, HOOP, REAL_SCALE } from '../core/layout.js';
import { PRESETS } from '../core/Store.js';

const btn = (x, y, w, h, label, press, o = {}) => ({ type: 'button', x, y, w, h, label, press, ...o });
const slider = (x, y, w, label, get, set, min, max, step, format) => ({ type: 'slider', x, y, w, h: 84, label, get, set, min, max, step, format });
const toggle = (x, y, w, label, get, set) => ({ type: 'toggle', x, y, w, h: 76, label, get, set });
const text = (x, y, w, t, o = {}) => ({ type: 'text', x, y, w, h: 40, text: t, ...o });
const cm = (k) => k * BALL.radius * 200;
const SIZES = [[1, 'Mini', '4 cm ball'], [2, 'Desk', '7 cm ball'], [HAND_SIZE, 'Hand-size', '14 cm ball'], [REAL_SCALE, 'Real', '24 cm ball']];
const pct = (v) => `${Math.round(v * 100)}%`;
const close = (app) => btn(1130, 28, 102, 72, '✕', () => app.closeMenu(), { size: 40 });
const back = (app, to = 'home') => btn(1130, 28, 102, 72, '←', () => app.openPage(to), { size: 46 });

const MODE_OPTIONS = [['natural', 'Natural', 'grab and throw'], ['flick', 'Finger flick', 'flick off the tee'], ['assisted', 'Assisted', 'pinch, aim, let go']];
const styles = (app) => MODE_OPTIONS.slice(0, app.handful ? 1 : app.bigBall ? 2 : 3);
const TABS = [['ball', 'Size & ball'], ['shooting', 'Shooting'], ['hands', 'Hands'], ['arena', 'Arena'], ['sound', 'Sound'], ['graphics', 'Graphics']];

/** Every page is a function of app state, evaluated each frame and drawn only when it changes. */
export const pages = {
  home: (app) => {
    const { settings: s, stats } = app.store;
    return {
      title: 'Pocket Arena', subtitle: `v${app.version}`,
      widgets: [
        close(app),
        btn(48, 146, 580, 170, 'Free Play', () => app.startMode('free'), { tone: 'primary', size: 62, hint: app.modeId === 'free' ? 'playing now, select to reset the score' : 'unlimited balls, no clock' }),
        btn(652, 146, 580, 170, 'Arcade Rush', () => app.startMode('rush'), { tone: 'primary', size: 62, hint: stats.rushBest ? `60 seconds, best ${stats.rushBest}` : '60 seconds on the clock' }),
        text(48, 346, 800, 'Shooting style', { bold: true, color: '#f6efdf' }),
        { type: 'choice', x: 48, y: 396, w: 1184, h: 116, options: styles(app), get: () => app.shotMode, set: (v) => app.set('mode', v), size: 42 },
        btn(48, 552, 278, 118, app.hoopOnly ? 'Move hoop' : 'Move arena', () => app.beginPlacement(), { hint: 'grab, turn, resize' }),
        btn(350, 552, 278, 118, 'Move ball', () => app.beginMoveBall(), { hint: app.inXR ? 'where the next one waits' : 'in mixed reality', disabled: !app.inXR }),
        btn(652, 552, 278, 118, 'Recenter', () => app.recenter(), { hint: 'in front of me' }),
        btn(954, 552, 278, 118, 'Clear balls', () => app.clearBalls(), { hint: 'sweep the court' }),
        btn(48, 702, 380, 118, 'Settings', () => app.openPage('ball'), { hint: 'size, palm hold, board only' }),
        btn(450, 702, 380, 118, 'Career', () => app.openPage('career')),
        app.inXR ? btn(852, 702, 380, 118, 'Exit mixed reality', () => app.exitXR()) : btn(852, 702, 380, 118, 'How to play', () => app.openPage('help')),
      ],
    };
  },

  help: (app) => ({
    title: 'How to play', widgets: [back(app),
      text(48, 150, 1180, 'Hands: pinch or grip a ball, swing towards the hoop and open your fingers. For a palm shot, choose Palm in Settings, turn your open hand up, then push up and towards the hoop.', { size: 38, color: '#dfe9ea' }),
      text(48, 320, 1180, 'Finger flick: the ball waits on a brass tee. Flick it with your index finger. Hitting below the middle lofts the shot.', { size: 38, color: '#dfe9ea' }),
      text(48, 460, 1180, 'Controllers: squeeze to pick up and throw. Hold the trigger to aim with the guide line, let go to shoot.', { size: 38, color: '#dfe9ea' }),
      text(48, 600, 1180, 'Menu: turn your left palm to your face and pinch index and thumb twice, press the red button on the arena, or press B or Y.', { size: 38, color: '#dfe9ea' }),
    ],
  }),

  career: (app) => {
    const k = app.store.stats, acc = k.attempts ? Math.min(1, k.made / k.attempts) : 0;
    const st = (i, label, value, hot) => ({ type: 'stat', x: 48 + (i % 4) * 302, y: 150 + Math.floor(i / 4) * 236, w: 278, h: 210, label, value: String(value), hot, size: 78 });
    const h = Math.floor(k.playSeconds / 3600), m = Math.floor((k.playSeconds % 3600) / 60);
    return {
      title: 'Career', widgets: [back(app),
        st(0, 'Baskets', k.made, true), st(1, 'Shooting', pct(acc)), st(2, 'Longest streak', k.bestStreak), st(3, 'Swishes', k.swishes),
        st(4, 'Rush best', k.rushBest, true), st(5, 'Rush games', k.rushGames), st(6, 'Longest shot', `${Math.round(k.longest * 100)} cm`), st(7, 'Time played', h ? `${h}h ${m}m` : `${m}m`),
        text(48, 660, 1180, 'Saved on this device, in this browser.'),
      ],
    };
  },

  results: (app) => {
    const r = app.result;
    const st = (i, label, value, hot) => ({ type: 'stat', x: 48 + i * 302, y: 340, w: 278, h: 190, label, value: String(value), hot });
    return {
      title: r.record ? 'New record' : 'Time', subtitle: 'Arcade Rush', widgets: [close(app),
        text(48, 140, 1184, String(r.score), { size: 150, bold: true, align: 'center', color: '#ffb347' }),
        st(0, 'Baskets', r.made), st(1, 'Shooting', pct(r.accuracy)), st(2, 'Best streak', r.streak), st(3, 'Rush best', app.store.stats.rushBest, r.record),
        btn(48, 590, 580, 130, 'Play again', () => app.startMode('rush'), { tone: 'primary', size: 54 }),
        btn(652, 590, 580, 130, 'Free Play', () => app.startMode('free'), { size: 54 }),
        btn(48, 744, 1184, 90, 'Main menu', () => app.openPage('home')),
      ],
    };
  },

  moveball: (app) => {
    const n = (...d) => () => app.nudgeBall(...d), row = (y, label, a, da, b, db) => [
      text(48, y + 26, 300, label, { size: 40, color: '#f6efdf' }), btn(340, y, 220, 88, a, n(...da), { size: 44 }), btn(580, y, 220, 88, b, n(...db), { size: 44 })];
    return {
      title: 'Move ball', wide: true, widgets: [
        text(48, 138, 1184, 'Pinch or squeeze where you want the ball. It comes to your hand, even from inside your desk, and stays where you let go.', { size: 36 }),
        ...row(262, 'Height', '↓', [0, -0.04, 0], '↑', [0, 0.04, 0]), ...row(372, 'Side', '←', [-0.04, 0, 0], '→', [0.04, 0, 0]), ...row(482, 'Distance', 'Closer', [0, 0, -0.04], 'Away', [0, 0, 0.04]),
        btn(48, 610, 752, 104, 'Put it back where it was', () => app.resetBallSpot(), { disabled: !app.store.placement.ballSpot }),
        btn(48, 748, 1184, 100, 'Done', () => app.closeMenu(), { tone: 'primary', size: 48 }),
      ],
    };
  },

  placement: (app) => {
    const p = app.placement, n = (o) => () => app.nudge(o);
    const pair = (y, label, value, minus, plus, a = '−', b = '+') => [
      text(48, y + 26, 300, label, { size: 40, color: '#f6efdf' }), text(300, y + 28, 200, value, { size: 38, bold: true, color: '#e6b35c' }),
      btn(520, y, 160, 88, a, minus, { size: 50 }), btn(696, y, 160, 88, b, plus, { size: 50 }),
    ];
    return {
      title: app.hoopOnly ? 'Move hoop' : 'Move arena', subtitle: p.touch ? 'Hold a fingertip still on the table' : p.snapped ? 'On a surface' : '', wide: true, widgets: [
        text(48, 138, 1184, 'Pinch or squeeze anywhere to move and turn it. Use both hands to resize.', { size: 36 }),
        ...pair(212, 'Height', `${Math.round((p.target.position.y + (app.hoopOnly ? HOOP.center.y * p.target.scale : 0)) * 100)} cm`, n({ height: -0.01 }), n({ height: 0.01 }), '↓', '↑'),
        ...pair(318, 'Distance', '', n({ distance: -0.03 }), n({ distance: 0.03 }), 'Closer', 'Away'),
        ...pair(424, 'Side', '', n({ side: -0.03 }), n({ side: 0.03 }), '←', '→'),
        ...pair(530, 'Turn', `${Math.round((((p.target.yaw * 180) / Math.PI) % 360 + 360) % 360)}°`, n({ yaw: 0.131 }), n({ yaw: -0.131 }), '↺', '↻'),
        ...pair(636, 'Size', `${cm(p.target.scale).toFixed(0)} cm ball`, () => app.nudge({ scale: -0.06 * p.target.scale }), () => app.nudge({ scale: 0.06 * p.target.scale })),
        ...(app.hoopOnly ? [text(892, 212, 340, 'Put the hoop anywhere: over your desk, or against a wall.', { size: 34 })] : [btn(892, 212, 340, 150, 'Touch my desk', () => p.startTouch(), { size: 42, hint: 'sets the exact height', on: !!p.touch })]),
        btn(892, 380, 340, 110, 'Recenter', () => app.recenter()),
        btn(892, 508, 340, 110, 'Original size', () => app.nudge({ scale: 1 - p.target.scale })),
        ...(app.hoopOnly ? [] : [{ type: 'toggle', x: 892, y: 636, w: 340, h: 88, label: 'On a table', get: () => app.store.settings.onTable, set: (v) => app.set('onTable', v) }]),
        btn(48, 762, 1184, 92, 'Done, lock in place', () => app.endPlacement(), { tone: 'primary', size: 48 }),
      ],
    };
  },
};

function settingsPage(id, body) {
  pages[id] = (app) => {
    const s = app.store.settings, bind = (k) => [() => s[k], (v) => app.set(k, v)];
    return {
      title: 'Settings', widgets: [back(app),
        { type: 'choice', x: 48, y: 138, w: 1184, h: 88, options: TABS, get: () => id, set: (v) => app.openPage(v) },
        ...body(app, s, bind)],
    };
  };
}
const L = 48, R = 652, W = 580;

settingsPage('ball', (app, s, b) => [
  ...(app.inXR ? [
    { type: 'choice', x: L, y: 240, w: 1184, h: 92, options: SIZES, get: () => SIZES.find(([k]) => Math.abs(k - app.placement.target.scale) < 0.02)?.[0], set: (k) => app.setSize(k) },
    slider(L, 344, 1184, 'Size of ball, ring, board and court', () => +cm(app.placement.target.scale).toFixed(1), (v) => app.setSize(v / cm(1)), 2, 24, 0.5, (v) => (v > 23.5 ? '24 cm ball, real size' : `${v.toFixed(1)} cm ball`)),
  ] : [text(L, 290, 1184, 'Size, up to a real ball and hoop, is set here once you are in mixed reality.', { size: 36 })]),
  ...(app.handful ? [text(L, 456, 1184, 'At this size only the board and ring fit in a room, and the ball rests on your palm.', { size: 34, color: '#e6b35c' })] : [text(L, 466, 300, 'I play on', { color: '#f6efdf', size: 38 }),
  { type: 'choice', x: L + 250, y: 448, w: 934, h: 88, options: [['full', 'Whole arena', 'court, stands, dispenser'], ['hoop', 'Board and ring only', 'no floor, put it anywhere']], get: () => s.arena, set: (v) => app.set('arena', v) },
  text(L, 566, 300, 'How I hold it', { color: '#f6efdf', size: 38 }),
  { type: 'choice', x: L + 250, y: 546, w: 934, h: 88, options: [['fingers', 'Fingertips', 'pinch, open to throw'], ['palm', 'Palm', app.inXR && app.placement.target.scale < HAND_SIZE - 0.01 ? 'grows the ball to fill my hand' : 'rests on my open hand']], get: () => s.hold, set: (v) => app.chooseHold(v) }]),
  text(L, 662, 300, 'Ball behind my hand', { color: '#f6efdf', size: 34 }),
  { type: 'choice', x: L + 250, y: 644, w: 934, h: 76, options: [['hidden', 'Hidden'], ['through', 'See through my hand'], ['solid', 'Fully visible']], get: () => s.heldBall, set: (v) => app.set('heldBall', v) },
  ...(app.bigBall ? [] : [toggle(L, 726, 1184, 'Throw guide: path to the hoop, and where I missed', ...b('guide'))]),
  text(L, app.bigBall ? 740 : 806, 1184, `Palm: turn your open hand up and a ball comes to it. Push up and towards the hoop to shoot.${app.bigBall ? ' Above mini size every shot is your own: no aim help, no guide.' : ''}`, { size: 29 }),
]);
settingsPage('shooting', (app, s, b) => [
  { type: 'choice', x: L, y: 256, w: 1184, h: 96, options: styles(app).map(([a, c]) => [a, c]), get: () => app.shotMode, set: (v) => app.set('mode', v) },
  slider(L, 384, W, 'Throw strength', ...b('sensitivity'), 0.5, 2, 0.05), slider(R, 384, W, 'Speed limit', ...b('limit'), 2, 8, 0.25, (v) => `${v.toFixed(1)} m/s`),
  ...(app.bigBall ? [text(L, 510, 1184, 'The bigger ball has no aim help. Set the size to Mini to use assisted shooting.', { size: 34, color: '#e6b35c' })]
    : [slider(L, 496, W, 'Aim help, assisted', ...b('assist'), 0, 1, 0.05), slider(R, 496, W, 'Aim help, flick', ...b('flickAssist'), 0, 1, 0.05)]),
  slider(L, 608, W, 'Gravity', ...b('gravity'), 4, 9.8, 0.1, (v) => (v > 9.75 ? 'Earth' : `${Math.round((v / 9.8) * 100)}% of Earth`)), toggle(R, 612, W, 'Show shot path', ...b('trajectory')),
  text(L, 730, 1184, 'Natural throws never bend towards the hoop. Lower gravity gives a miniature ball more hang time. It rises to Earth gravity as you grow to real size.', { size: 32 }),
]);
settingsPage('hands', (app, s, b) => [
  text(L, 262, 500, 'Balls on my', { color: '#f6efdf', size: 38 }), { type: 'choice', x: L + 250, y: 246, w: 330, h: 80, options: [['left', 'Left'], ['right', 'Right']], get: () => s.hand, set: (v) => app.set('hand', v) },
  toggle(R, 246, W, 'Hands push balls', ...b('collisions')),
  slider(L, 366, W, 'Release gap', ...b('gripEase'), 0.5, 2, 0.05, (v) => `${Math.round(v * 16)} mm`), slider(R, 366, W, 'Menu double-pinch time', ...b('menuWindow'), 0.3, 1, 0.05, (v) => `${v.toFixed(2)} s`),
  text(L, 486, 300, 'My hands', { color: '#f6efdf', size: 38 }),
  { type: 'choice', x: L + 250, y: 470, w: 934, h: 86, options: [['real', 'Real, cover the ball'], ['ghost', 'Show tracking'], ['off', 'Ball always on top']], get: () => s.handView, set: (v) => app.set('handView', v) },
  text(L, 600, 1184, 'Raise the release gap if the ball slips out early. Lower it if it sticks to your fingers.', { size: 32 }),
  text(L, 690, 1184, 'The menu only opens with your left palm facing you, two quick pinches, and nothing in that hand.', { size: 32 }),
]);
settingsPage('arena', (app, s, b) => [
  ...(app.nearButton || app.store.placement.ballSpot ? [text(L, 262, 740, app.store.placement.ballSpot ? 'The next ball waits where you put it.' : 'The next ball floats within your reach.', { size: 36 }), btn(R + 200, 240, 380, 92, 'Move ball', () => app.beginMoveBall())] : [text(L, 262, 500, 'Next ball', { color: '#f6efdf', size: 38 }),
  { type: 'choice', x: L + 250, y: 246, w: 934, h: 86, options: [['cradle', 'On the dispenser'], ['float', 'Floating in front of me']], get: () => s.spawn, set: (v) => app.set('spawn', v) }]),
  slider(L, 370, W, 'Refill delay', ...b('respawn'), 0, 3, 0.1, (v) => `${v.toFixed(1)} s`), ...(app.hoopOnly ? [] : [toggle(R, 376, W, 'Balls can land on my table', ...b('onTable'))]),
  btn(L, 500, W, 110, app.hoopOnly ? 'Move hoop' : 'Move arena', () => app.beginPlacement()), btn(R, 500, W, 110, 'Clear balls', () => app.clearBalls()),
  btn(L, 640, W, 110, 'Reset arena position', () => app.resetArena()), btn(R, 640, W, 110, 'Restore default settings', () => app.resetSettings()),
]);
settingsPage('sound', (app, s, b) => [
  slider(L, 266, 1184, 'Everything', ...b('master'), 0, 1, 0.05), slider(L, 378, 1184, 'Ball, hoop and buzzer', ...b('effects'), 0, 1, 0.05),
  slider(L, 490, 1184, 'Crowd', ...b('crowd'), 0, 1, 0.05), slider(L, 602, 1184, 'Menu', ...b('ui'), 0, 1, 0.05), toggle(L, 720, 1184, 'Mute all', ...b('mute')),
]);
settingsPage('graphics', (app, s, b) => {
  const custom = (k) => [() => s[k], (v) => { s.preset = 'custom'; app.set(k, v); }];
  return [
    { type: 'choice', x: L, y: 250, w: 1184, h: 96, options: [['performance', 'Performance'], ['balanced', 'Balanced'], ['quality', 'Quality'], ['custom', 'Custom']], get: () => s.preset, set: (v) => { if (PRESETS[v]) Object.assign(s, PRESETS[v]); app.set('preset', v); } },
    slider(L, 378, W, 'Sharpness, on next entry', ...custom('resolution'), 0.7, 1.4, 0.05), slider(R, 378, W, 'Soften edges of view', ...custom('foveation'), 0, 1, 0.05),
    toggle(L, 490, W, 'Floor reflections', ...custom('reflections')), toggle(R, 490, W, 'Real objects cover arena', ...b('depth')),
    text(L, 610, 300, 'Refresh rate', { color: '#f6efdf', size: 38 }),
    { type: 'choice', x: L + 250, y: 594, w: 330, h: 80, options: [[72, '72'], [90, '90'], [120, '120']], get: () => s.fps, set: (v) => app.set('fps', v) },
    toggle(R, 594, W, 'Developer panel', ...b('dev')),
    toggle(L, 694, 1184, 'Celebrate 5 in a row', ...b('celebrate')),
    text(L, 790, 1184, 'Real objects cover arena is experimental, costs frame rate, and starts the next time you enter.', { size: 30 }),
  ];
});
