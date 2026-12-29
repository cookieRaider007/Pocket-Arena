/* Runs inside the page before the game. Installs Meta's WebXR emulator (IWER) as a Quest 3
 * and replaces requestAnimationFrame with a hand-cranked clock, so every run is repeatable
 * at exactly 72 Hz however slow the test machine is. */
(() => {
  const opts = window.__rigOptions ?? {};
  let queue = new Map(), id = 0, now = 1000;
  window.requestAnimationFrame = (f) => { queue.set(++id, f); return id; };
  window.cancelAnimationFrame = (k) => queue.delete(k);
  performance.now = () => now; // the emulator stamps XR frames with this
  const frame = (ms) => { now += ms; const q = queue; queue = new Map(); for (const f of q.values()) f(now); };

  if (!opts.noXR) {
    const cfg = { ...IWER.metaQuest3 };
    if (opts.features) cfg.supportedFeatures = opts.features;
    const device = (window.xrDevice = new IWER.XRDevice(cfg, { stereoEnabled: true }));
    device.installRuntime({ forceInstall: true });
    device.position.set(0, 1.18, 0);
    device.primaryInputMode = 'hand';
  }

  const quat = (fingers, back) => { // wrist: -Z along the fingers, +Y out of the back of the hand
    const z = fingers.map((a) => -a), y = back, x = [y[1] * z[2] - y[2] * z[1], y[2] * z[0] - y[0] * z[2], y[0] * z[1] - y[1] * z[0]];
    const m = [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]], t = m[0] + m[4] + m[8];
    let q;
    if (t > 0) { const s = Math.sqrt(t + 1) * 2; q = [(m[7] - m[5]) / s, (m[2] - m[6]) / s, (m[3] - m[1]) / s, s / 4]; } else if (m[0] > m[4] && m[0] > m[8]) { const s = Math.sqrt(1 + m[0] - m[4] - m[8]) * 2; q = [s / 4, (m[1] + m[3]) / s, (m[2] + m[6]) / s, (m[7] - m[5]) / s]; } else if (m[4] > m[8]) { const s = Math.sqrt(1 + m[4] - m[0] - m[8]) * 2; q = [(m[1] + m[3]) / s, s / 4, (m[5] + m[7]) / s, (m[2] - m[6]) / s]; } else { const s = Math.sqrt(1 + m[8] - m[0] - m[4]) * 2; q = [(m[2] + m[6]) / s, (m[5] + m[7]) / s, s / 4, (m[3] - m[1]) / s]; }
    return q;
  };
  const POSE = {
    play: quat([0, -0.35, -0.9367], [0, 0.9367, -0.35]), // reaching forward, palm down
    palmToFace: quat([0, 1, 0], [0, 0, -1]),
    palmAway: quat([0, 1, 0], [0, 0, 1]),
    palmUp: quat([0, 0.2588, -0.9659], [0, -0.9659, -0.2588]), // hand flat, palm to the ceiling
    up: quat([0, 0.6, -0.8], [0, 0.8, 0.6]),
    side: quat([-0.3, 0, -0.954], [0.954, 0, -0.3]), // right hand reaching forward, palm to the left
    down: quat([0, -0.05, -0.9987], [0, 0.9987, -0.05]),
  };

  window.rig = {
    draw: false, POSE,
    async tick(n = 1, each) {
      const app = window.pocketArena, r = app?.renderer;
      const real = r?.render;
      if (r && !this.draw) r.render = () => {};
      try { for (let i = 0; i < n; i++) { each?.(i, n); frame(1000 / 72); this.checkBalls(app); if (i % 6 === 5) await 0; } } finally { if (r) r.render = real; }
      await new Promise((f) => { setTimeout(f, 0); });
    },
    /** Every ball in play must have a drawable pose: a bad rotation makes it vanish without any error. */
    checkBalls(app) { for (const b of app?.sim.balls ?? []) if (b.state !== 'pool' && ![b.renderPos, b.renderQuat].every((o) => Object.values(o).every(Number.isFinite))) this.broken ??= `${b.state} ball has no valid pose`; this.checkSizes(app); },
    /** What is drawn, not what is simulated: a ball that waits, is held or was just shot must have its full size. */
    checkSizes(app) {
      const m = app?.view?.ballMesh?.instanceMatrix.array; if (!m || !app.inXR) return;
      let i = 0;
      for (const b of app.sim.balls) {
        if (b.state === 'pool') continue;
        const o = i++ * 16, k = Math.hypot(m[o], m[o + 1], m[o + 2]);
        if (((b.state === 'parked' && b.serveT >= 1) || b.state === 'held' || (b.state === 'live' && b.age < 1 && b.landed < 0 && b.pos.y - b.sink > 0.12)) && k < 0.99) this.broken ??= `${b.state} ball drawn at ${(k * 100).toFixed(0)}% of its size`;
      }
    },
    hand(side, pos, pose = 'play', anchor = 'grasp') { xrDevice.hands[side].setPin({ anchor, target: pos, wristRotation: POSE[pose] ?? pose }); },
    pinch(side, v) { xrDevice.hands[side].setPinchValueImmediate(v); },
    away() { this.hand('left', [-0.5, 0.7, 0.1]); this.hand('right', [0.5, 0.7, 0.1]); this.pinch('left', 0); this.pinch('right', 0); },
    world(p) { const v = pocketArena.view.root.position.clone().set(p.x, p.y, p.z); pocketArena.view.root.localToWorld(v); return [v.x, v.y, v.z]; },
    events: [],
    watch() { this.events = []; if (this.off) return; this.off = ['score', 'miss', 'shot'].map((k) => pocketArena.sim.on(k, (e) => this.events.push({ k, kind: e.shot?.kind, swish: e.swish, points: e.points, pos: { ...e.ball.pos }, vel: { ...e.ball.vel } }))); },
    count(k) { return this.events.filter((e) => e.k === k).length; },
    ready() { return pocketArena.sim.slots.find((s) => s.ball && s.ball.serveT >= 1)?.ball; },
    lerp: (a, b, t) => a.map((x, i) => x + (b[i] - x) * t),
  };
})();
