/**
 * End-to-end checks in a real browser against the production build.
 * XR runs on IWER, Meta's WebXR emulator. It proves the code paths work; it does not
 * replace playing on a headset (tracking quality, comfort, passthrough and frame rate).
 *
 *   npm run test:e2e            all checks
 *   npm run test:e2e -- flick   only checks whose name contains "flick"
 */
import { chromium } from 'playwright';
import { existsSync, mkdirSync } from 'node:fs';
import { preview } from 'vite';

const root = new URL('../../', import.meta.url).pathname;
const only = process.argv[2];
const shots = process.env.SHOTS; if (shots) mkdirSync(shots, { recursive: true });
const tests = [];
const test = (name, fn, opts = {}) => tests.push({ name, fn, opts });
const ok = (cond, msg) => { if (!cond) throw new Error(msg); };

/** Load, enter XR, let the arena settle. */
const enter = async (p) => {
  await p.click('#enter');
  await p.waitForFunction(() => window.pocketArena.inXR, null, { polling: 100 });
  await p.evaluate(async () => { rig.away(); await rig.tick(80); rig.watch(); });
};
const snap = async (p, name) => { if (!shots) return; await p.evaluate(async () => { rig.draw = true; await rig.tick(1); rig.draw = false; }); await p.screenshot({ path: `${shots}/${name}.jpg`, type: 'jpeg', quality: 88 }); };

/** Pick a ready ball with the right hand and bring it to a shooting position. */
const pickUp = (p, to) => p.evaluate(async (to) => {
  const b = rig.ready(), at = rig.world(b.pos), above = [at[0], at[1] + 0.12, at[2] + 0.05];
  await rig.tick(12, (i, n) => rig.hand('right', rig.lerp([0.4, 0.95, -0.1], above, (i + 1) / n)));
  await rig.tick(14, (i, n) => rig.hand('right', rig.lerp(above, at, (i + 1) / n)));
  await rig.tick(8, (i, n) => rig.pinch('right', (i + 1) / n));
  const held = pocketArena.actors.right.holding;
  await rig.tick(30, (i, n) => rig.hand('right', rig.lerp(at, to, (i + 1) / n)));
  await rig.tick(12);
  return held;
}, to);

test('enters mixed reality with passthrough and a reachable arena', async (p) => {
  await enter(p);
  const r = await p.evaluate(async () => {
    const a = pocketArena, gl = a.renderer.getContext();
    // Read the framebuffer straight after a frame: empty space must be fully transparent.
    let px = null; const real = a.renderer.render.bind(a.renderer);
    a.renderer.render = (s, c) => { real(s, c); const d = new Uint8Array(4), v = gl.getParameter(gl.VIEWPORT); gl.readPixels(v[0] + 4, v[1] + v[3] - 6, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, d); px = [...d]; };
    rig.draw = true; await rig.tick(1); rig.draw = false; a.renderer.render = real;
    return { px, bg: a.scene.background, y: a.placement.position.y, d: a.placement.position.distanceTo(a.head), blend: a.xr.session.environmentBlendMode, rate: a.xr.session.frameRate, calls: a.renderer.info.render.calls, tris: a.renderer.info.render.triangles };
  });
  ok(r.blend === 'alpha-blend' && r.bg === null && r.px[3] === 0, `background not transparent: ${JSON.stringify(r)}`);
  ok(r.d > 0.4 && r.d < 0.95 && r.y > 0.5 && r.y < 0.9, `arena out of reach ${r.y} ${r.d}`);
  await snap(p, 'xr-start');
  return `${r.calls} draw calls, ${Math.round(r.tris / 1000)}k triangles for both eyes`;
});

test('natural throw keeps the speed of the hand and can score', async (p) => {
  await enter(p);
  const made = [];
  for (const k of [0.97, 1.0, 1.03]) {
    const start = [0.02, 0.86, -0.12];
    ok(await pickUp(p, start), 'ball was not picked up');
    if (k === 1) await snap(p, 'hand-hold');
    made.push(await p.evaluate(async ([start, k]) => {
      const a = pocketArena, b = a.actors.right.ball; rig.events = [];
      // Swing along a straight line at the speed a perfect shot needs, then open the fingers mid-swing.
      const g = a.sim.physics.g, H = rig.world({ x: 0, y: 0.272, z: -0.1 });
      const N = 16, hold = rig.lerp([b.pos.x, b.pos.y, b.pos.z], [0, 0, 0], 0);
      const bw = rig.world({ x: hold[0], y: hold[1], z: hold[2] });
      const T = 0.44, sim = [0, 1, 2].map((i) => (H[i] - bw[i]) / T); sim[1] += (g * T) / 2;
      let release = null; const v0 = sim.map((x) => x);
      // Account for the distance travelled before release.
      const travel = (N * 0.5 + 3) / 72; const from = bw.map((x, i) => x + v0[i] * travel);
      const v = [0, 1, 2].map((i) => (H[i] - from[i]) / T); v[1] += (g * T) / 2;
      let pos = [...start];
      await rig.tick(N + 10, (i) => {
        const e = Math.min(1, (i + 1) / 6);
        pos = pos.map((x, j) => x + (v[j] * k * e) / 72); rig.hand('right', pos);
        if (i >= N - 4) rig.pinch('right', Math.max(0, 1 - (i - (N - 5)) / 4));
        if (!a.actors.right.holding && !release) release = { ...b.vel };
      });
      const got = release && Math.hypot(release.x, release.y, release.z), want = Math.hypot(...v) * k;
      await rig.tick(4, () => rig.away()); await rig.tick(140);
      return { got, want, score: rig.count('score'), shots: rig.count('shot') };
    }, [start, k]));
  }
  for (const m of made) ok(m.got && Math.abs(m.got / m.want - 1) < 0.1, `release speed off: ${JSON.stringify(made)}`);
  ok(made.every((m) => m.shots === 1), 'throw was not registered once');
  return made.map((m) => `${m.got.toFixed(2)}/${m.want.toFixed(2)} m/s${m.score ? ' scored' : ''}`).join(', ');
});

test('assisted shot: pinch, aim, release scores with full help', async (p) => {
  await enter(p);
  const r = await p.evaluate(async () => {
    const a = pocketArena; a.set('mode', 'assisted'); a.set('assist', 1);
    let line = 0;
    for (let k = 0; k < 5; k++) {
      await rig.tick(40);
      rig.hand('right', [0.02 * (k - 2), 0.9, -0.15]); await rig.tick(6);
      await rig.tick(6, (i) => rig.pinch('right', (i + 1) / 6)); await rig.tick(14);
      if (!a.actors.right.holding) return { fail: `ball did not come to the pinch on try ${k}` };
      line += a.view.arc.visible ? 1 : 0;
      await rig.tick(8, (i) => rig.pinch('right', 1 - (i + 1) / 8)); await rig.tick(90, () => rig.hand('right', [0.35, 0.9, -0.05]));
    }
    return { score: rig.count('score'), line, made: a.mode.made, board: a.mode.board() };
  });
  ok(!r.fail, r.fail); ok(r.score >= 4 && r.line === 5, JSON.stringify(r));
  return `${r.score}/5 made`;
});

test('assisted preview matches where the ball goes', async (p) => {
  await enter(p);
  const err = await p.evaluate(async () => {
    const a = pocketArena; a.set('mode', 'assisted'); a.set('assist', 0);
    rig.hand('right', [0.05, 0.9, -0.15]); await rig.tick(6); await rig.tick(6, (i) => rig.pinch('right', (i + 1) / 6)); await rig.tick(20);
    const b = a.actors.right.ball, last = a.view.arc.count - 1, pts = [...a.arc].slice((last - 12) * 3, (last - 12) * 3 + 3);
    await rig.tick(3, () => rig.pinch('right', 0));
    let best = 1;
    await rig.tick(60, () => { best = Math.min(best, Math.hypot(b.renderPos.x - pts[0], b.renderPos.y - pts[1], b.renderPos.z - pts[2])); });
    return best;
  });
  ok(err < 0.02, `ball missed the preview by ${(err * 1000).toFixed(0)} mm`);
  return `within ${(err * 1000).toFixed(0)} mm`;
});

test('reaching for a waiting ball never knocks it down, and a big one stays in the hand', async (p) => {
  await enter(p);
  const r = await p.evaluate(async () => {
    const a = pocketArena, act = a.actors.right, out = [];
    // Where the hand comes to rest, as a direction from the middle of the ball to the hand.
    const ways = { side: [1, 0, 0.25], down: [0, 1, 0.15], play: [0, 0.75, 0.65], palmUp: [0, -1, 0.1], up: [0, 0, 1] };
    for (const [size, hold] of [[6.7, 'fingers'], [6.7, 'palm'], [4, 'palm'], [4, 'fingers'], [1.8, 'fingers'], [1, 'fingers']]) for (const [pose, d] of Object.entries(ways)) for (const speed of [0.5, 1.6]) {
      a.setSize(size); a.set('hold', hold); a.set('spawn', 'float'); a.sim.clearBalls(); xrDevice.hands.right.poseId = a.hold === 'palm' ? 'open' : 'default'; rig.away(); await rig.tick(110); rig.events = [];
      const b = rig.ready(), c = rig.world(b.pos), l = Math.hypot(...d), R = 0.01806 * a.placement.scale;
      const end = c.map((x, i) => x + (d[i] / l) * (a.hold === 'palm' ? R - 0.03 : 0)), from = end.map((x, i) => x + (d[i] / l) * 0.3 + [0.05, 0, 0.1][i]);
      rig.hand('right', from, pose, 'wrist'); await rig.tick(3); const h = act.hand, k = (a.hold === 'palm' ? h.palm : h.pinchPoint).toArray(), off = h.world[0].toArray().map((x, i) => x - k[i]);
      const put = (p) => rig.hand('right', p.map((x, i) => x + off[i]), pose, 'wrist'); put(from); await rig.tick(8);
      const n = Math.max(6, Math.round((0.33 / speed) * 72 * 1.6)); let fell = false; const watch = () => { if (b.state === 'live' || b.state === 'pool') fell = true; };
      await rig.tick(n, (i) => { const t = (i + 1) / n; put(rig.lerp(from, end, t * t * (3 - 2 * t))); watch(); });
      await rig.tick(90, watch); const o = { size, hold, pose, speed, fell, held: act.ball === b };
      if (o.held) { // carry it off as it was taken, then turn the palm up
        await rig.tick(60, (i, m) => { put(rig.lerp(end, [0.1, 0.95, -0.2], (i + 1) / m)); watch(); }); await rig.tick(20, watch); o.carried = act.ball === b && !fell; o.shots = rig.count('shot');
      }
      out.push(o); act.cancel();
    }
    return out;
  });
  const bad = r.filter((o) => o.fell || (o.size >= 4 && !(o.held && o.carried && !o.shots)));
  ok(!bad.length, `${bad.length} of ${r.length}: ${bad.map((o) => `${o.size}x ${o.hold} ${o.pose} ${o.speed} ${o.fell ? 'FELL' : o.held ? 'lost/shot' : 'not taken'}`).join('; ')}`);
  return `${r.length} approaches, ${r.filter((o) => o.held).length} picked up`;
});

test('ball stays visible: the shot one in flight, and every next one at full size', async (p) => {
  await enter(p);
  const r = await p.evaluate(async () => {
    const a = pocketArena, out = [];
    for (const [size, arena] of [[6.7, 'full'], [4, 'full'], [1, 'hoop'], [1, 'full']]) {
      a.set('arena', arena); a.setSize(size); await rig.tick(110); let shown = 0, wait = 0;
      for (let i = 0; i < 6; i++) {
        const b = rig.ready(); a.sim.grab(b, 't'); a.sim.moveHeld(b, { x: 0, y: 0.2, z: 0.24 }, b.quat); await rig.tick(3);
        const T = 0.45 * Math.sqrt(7.5 / a.sim.physics.g), g = a.sim.physics.g; a.sim.release(b, { x: i % 2 ? 0.4 : 0, y: (0.072 + 0.5 * g * T * T) / T, z: -0.34 / T }, { x: 9, y: 0, z: 0 });
        let t = 0; await rig.tick(330, () => { t++; if (!wait && rig.ready()) wait = t; }); if (rig.ready()) shown++;
      }
      out.push({ size, arena, shown, wait, broken: rig.broken });
    }
    return out;
  });
  ok(r.every((o) => o.shown === 6 && !o.broken && o.wait < 72), JSON.stringify(r));
  return `next ball ready after ${(r[0].wait / 72).toFixed(1)} s`;
});

test('spring ring and basket count: the ring tips and settles, the board counts every basket in both modes', async (p) => {
  await enter(p);
  const r = await p.evaluate(async () => {
    const a = pocketArena, rim = a.sim.physics.rim, out = [];
    const shoot = async (z, n = 200) => {
      const b = rig.ready(), g = a.sim.physics.g, T = 0.45 * Math.sqrt(7.5 / g); a.sim.grab(b, 't'); a.sim.moveHeld(b, { x: 0, y: 0.2, z: 0.24 }, b.quat); await rig.tick(3);
      a.sim.release(b, { x: 0, y: (0.072 + 0.5 * g * T * T) / T, z: z / T }, { x: 9, y: 0, z: 0 }); let most = 0, seen = 0;
      await rig.tick(n, () => { most = Math.max(most, rim.angle); seen = Math.max(seen, a.view.rimHinge.rotation.x); }); return { most, seen };
    };
    for (const size of [1, 6.7]) {
      a.setSize(size); a.startMode('free'); await rig.tick(110); const o = { size, zero: a.view.baskets.count };
      for (let i = 0; i < 3; i++) await shoot(-0.34); o.three = a.view.baskets.count;
      const hit = await shoot(-0.34 + 0.0365, 300); o.tip = hit.most; o.seen = hit.seen; o.level = !rim.moving && a.view.rimHinge.rotation.x === 0;
      o.made = a.mode.made; o.shown = a.view.baskets.count;
      a.startMode('rush'); await rig.tick(72 * 3 + 10); o.reset = a.view.baskets.count; await shoot(-0.34); o.rush = a.view.baskets.count; out.push(o);
    }
    return out;
  });
  ok(r.every((o) => o.zero === 0 && o.three === 3 && o.tip > 0.05 && o.seen > 0.04 && o.level && o.shown === o.made && o.reset === 0 && o.rush === 1), JSON.stringify(r));
  return r.map((o) => `${o.size}x tips ${(o.tip * 57.3).toFixed(0)} degrees`).join(', ');
});

test('finger flick launches from the tee', async (p) => {
  await enter(p);
  const r = await p.evaluate(async () => {
    const a = pocketArena; a.set('mode', 'flick'); a.set('flickAssist', 0.8);
    const out = [];
    for (const speed of [1.0, 1.3, 1.7]) {
      await rig.tick(70); rig.events = [];
      const b = a.sim.slots[0].ball, c = rig.world(b.pos);
      const from = [c[0], c[1] - 0.012, c[2] + 0.12];
      rig.hand('right', from, 'play', 'index-tip'); await rig.tick(8);
      let z = from[2]; await rig.tick(12, () => { z -= speed / 72; rig.hand('right', [from[0], from[1], z], 'play', 'index-tip'); });
      const v = { ...b.vel }; rig.away(); await rig.tick(110);
      out.push({ speed, v: Math.hypot(v.x, v.y, v.z), shot: rig.events.find((e) => e.k === 'shot')?.kind, score: rig.count('score') });
    }
    return out;
  });
  ok(r.every((x) => x.shot === 'flick'), JSON.stringify(r)); ok(r[2].v !== r[0].v && r.some((x) => x.score), JSON.stringify(r));
  return r.map((x) => `${x.speed} m/s${x.score ? ' scored' : ''}`).join(', ');
});

test('gentle tap moves a ball a little, a slap moves it a lot', async (p) => {
  await enter(p);
  const r = await p.evaluate(async () => {
    const a = pocketArena, out = [];
    for (const speed of [0.12, 1.2]) {
      a.sim.clearBalls(); await rig.tick(5);
      const b = rig.ready(); a.sim.grab(b, 'test'); a.sim.moveHeld(b, { x: 0, y: 0.0505, z: 0.05 }, b.quat); await rig.tick(3);
      a.sim.release(b, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, 'drop'); await rig.tick(50);
      const c = rig.world(b.pos), z0 = b.pos.z; let z = c[2] + 0.07, peak = 0;
      rig.hand('right', [c[0], c[1] + 0.006, z], 'up', 'index-tip'); await rig.tick(6);
      await rig.tick(Math.ceil((0.075 / speed) * 72), () => { z -= speed / 72; rig.hand('right', [c[0], c[1] + 0.006, z], 'up', 'index-tip'); peak = Math.max(peak, Math.hypot(b.vel.x, b.vel.y, b.vel.z)); });
      await rig.tick(3, () => { peak = Math.max(peak, Math.hypot(b.vel.x, b.vel.y, b.vel.z)); });
      out.push({ peak, moved: Math.abs(b.pos.z - z0) }); rig.away(); await rig.tick(20);
    }
    return out;
  });
  ok(r[0].peak > 0.04 && r[0].peak < 0.45, `tap ${JSON.stringify(r)}`); ok(r[1].peak > r[0].peak * 3, `slap ${JSON.stringify(r)}`);
  return `tap ${r[0].peak.toFixed(2)} m/s, slap ${r[1].peak.toFixed(2)} m/s`;
});

test('hand-to-hand transfer', async (p) => {
  await enter(p);
  ok(await pickUp(p, [0, 0.95, -0.25]), 'no pick up');
  const r = await p.evaluate(async () => {
    const a = pocketArena, b = a.actors.right.ball;
    const c = rig.world(b.pos); rig.hand('left', [c[0], c[1], c[2] + 0.01]); await rig.tick(4); await rig.tick(8, (i) => rig.pinch('left', (i + 1) / 8)); await rig.tick(4);
    const left = a.actors.left.ball === b, right = a.actors.right.holding;
    rig.pinch('right', 0); await rig.tick(12);
    return { left, right, still: a.actors.left.ball === b };
  });
  ok(r.left && !r.right && r.still, JSON.stringify(r));
});

test('tracking loss and spikes never launch the ball', async (p) => {
  await enter(p);
  ok(await pickUp(p, [0, 0.95, -0.25]), 'no pick up');
  const r = await p.evaluate(async () => {
    const a = pocketArena, b = a.actors.right.ball; let peak = 0; const watch = () => { if (b.state === 'live') peak = Math.max(peak, Math.hypot(b.vel.x, b.vel.z)); };
    let z = -0.25; await rig.tick(8, () => { z -= 2 / 72; rig.hand('right', [0, 0.95, z]); });
    xrDevice.hands.right.connected = false; await rig.tick(12, watch);
    const kept = a.actors.right.holding; await rig.tick(50, watch); const dropped = !a.actors.right.holding;
    // A one-frame teleport while holding, followed by letting go
    xrDevice.hands.right.connected = true; rig.pinch('right', 0); await rig.tick(60);
    return { kept, dropped, peak };
  });
  ok(r.kept && r.dropped && r.peak < 0.3, JSON.stringify(r));
  ok(await pickUp(p, [0, 0.95, -0.25]), 'no second pick up');
  const s = await p.evaluate(async () => {
    const a = pocketArena, b = a.actors.right.ball; let peak = 0;
    await rig.tick(1, () => rig.hand('right', [0.3, 1.2, -0.6])); await rig.tick(1, () => rig.hand('right', [0, 0.95, -0.25]));
    await rig.tick(14, (i) => { rig.pinch('right', Math.max(0, 1 - i / 4)); if (b.state === 'live') peak = Math.max(peak, Math.hypot(b.vel.x, b.vel.z)); });
    return { peak, free: !a.actors.right.holding };
  });
  ok(s.free && s.peak < 0.6, `spike ${JSON.stringify(s)}`);
  return `sideways speed after loss ${r.peak.toFixed(2)}, after spike ${s.peak.toFixed(2)} m/s`;
});

test('menu opens only on the deliberate left-hand gesture', async (p) => {
  await enter(p);
  const r = await p.evaluate(async () => {
    const a = pocketArena, at = [-0.12, 1.08, -0.3], out = {};
    const pinches = async (side, n, gap = 7) => { for (let i = 0; i < n; i++) { rig.pinch(side, 1); await rig.tick(gap); rig.pinch(side, 0); await rig.tick(gap); } };
    const calm = async () => { a.closeMenu(); rig.away(); await rig.tick(130); };
    rig.hand('left', at, 'palmToFace', 'wrist'); await rig.tick(80); out.raised = a.panel.open; await calm();
    rig.hand('left', at, 'palmToFace', 'wrist'); await rig.tick(30); await pinches('left', 1); await rig.tick(60); out.single = a.panel.open; await calm();
    rig.hand('left', at, 'palmToFace', 'wrist'); await rig.tick(30); await pinches('left', 1); await rig.tick(45); await pinches('left', 1); await rig.tick(20); out.slow = a.panel.open; await calm();
    rig.hand('left', at, 'palmAway', 'wrist'); await rig.tick(30); await pinches('left', 2); out.away = a.panel.open; await calm();
    rig.hand('right', [0.12, 1.08, -0.3], 'palmToFace', 'wrist'); await rig.tick(30); await pinches('right', 2); out.right = a.panel.open; await calm();
    rig.hand('left', at, 'palmToFace', 'wrist'); await rig.tick(30); await pinches('left', 2); out.double = a.panel.open;
    await pinches('left', 2); out.cooldown = a.panel.open; // immediately again: must not toggle back
    return out;
  });
  ok(!r.raised && !r.single && !r.slow && !r.away && !r.right, `false trigger ${JSON.stringify(r)}`); ok(r.double && r.cooldown, JSON.stringify(r));
  await snap(p, 'menu');
});

test('fingertip menu, Arcade Rush runs to results and can be replayed', async (p) => {
  await enter(p);
  const r = await p.evaluate(async () => {
    const a = pocketArena, out = {};
    const poke = async (find) => {
      const w = a.panel.widgets.find(find); if (!w) return false;
      const g = a.panel.group, V = a.head.clone().constructor, S = 0.44 / 1280;
      const at = (z) => { const v = new V((w.x + w.w / 2) * S - 0.22, 0.44 * 880 / 1280 / 2 - (w.y + w.h / 2) * S, z); g.updateWorldMatrix(true, false); return g.localToWorld(v).toArray(); };
      await rig.tick(20); for (let i = 0; i < 16; i++) { rig.hand('right', at(0.06 - i * 0.0045), 'up', 'index-tip'); await rig.tick(1); }
      rig.away(); await rig.tick(6); return true;
    };
    // The red dome on the arena opens the menu.
    const M = a.view.menuButton.position; for (let i = 0; i < 20; i++) { rig.hand('left', rig.world({ x: M.x, y: M.y + 0.05 - i * 0.003, z: M.z }), 'play', 'index-tip'); await rig.tick(1); }
    out.dome = a.panel.open; rig.away(); await rig.tick(10);
    await poke((w) => w.label === 'Arcade Rush'); out.mode = a.modeId; out.phase = a.mode.phase;
    await rig.tick(72 * 3 + 10); out.playing = a.mode.phase;
    // Score a few with computed shots while the clock runs.
    for (let k = 0; k < 6; k++) { const b = rig.ready(); a.sim.grab(b, 'test'); const s = { x: 0, y: 0.2, z: 0.24 }; a.sim.moveHeld(b, s, b.quat); await rig.tick(4); const T = 0.45, g = a.sim.physics.g; a.sim.release(b, { x: 0, y: (0.072 + 0.5 * g * T * T) / T, z: -0.34 / T }, { x: 15, y: 0, z: 0 }); await rig.tick(60); }
    out.score = a.mode.score; out.made = a.mode.made;
    a.openMenu(); const t0 = a.mode.time; await rig.tick(72); out.pausedInMenu = a.mode.time === t0; a.closeMenu();
    await rig.tick(72 * 59); out.over = a.mode.phase; out.page = a.pageId; out.best = a.store.stats.rushBest; out.result = a.result;
    return out;
  });
  ok(r.dome, 'arena button did not open the menu'); ok(r.mode === 'rush' && r.phase === 'countdown' && r.playing === 'play', JSON.stringify(r));
  ok(r.made === 6 && r.score === 24, `expected 6 swishes worth 24, got ${JSON.stringify(r)}`); ok(r.pausedInMenu, 'clock ran while the menu was open');
  ok(r.over === 'over' && r.page === 'results' && r.best === 24, JSON.stringify(r));
  await snap(p, 'results');
  const again = await p.evaluate(async () => { const a = pocketArena; a.panel.widgets.find((w) => w.label === 'Play again').press(); await rig.tick(250); const x = a.mode.phase; a.startMode('free'); await rig.tick(10); return [x, a.modeId]; });
  ok(again[0] === 'play' && again[1] === 'free', JSON.stringify(again));
});

test('placement: move, turn, resize with two hands, lock, touch the desk', async (p) => {
  await enter(p);
  const r = await p.evaluate(async () => {
    const a = pocketArena, P = a.placement, out = {}, p0 = P.position.clone();
    const grab = async (s, v) => { rig.pinch(s, v); await rig.tick(3); };
    // Locked: pinching and dragging does nothing.
    rig.hand('left', [-0.2, 0.85, -0.45]); await grab('left', 1); await rig.tick(20, (i) => rig.hand('left', [-0.2 + i * 0.01, 0.85, -0.45])); await grab('left', 0);
    out.locked = P.position.distanceTo(p0);
    a.beginPlacement(); rig.away(); await rig.tick(10);
    rig.hand('left', [-0.2, 0.85, -0.45]); await rig.tick(3); await grab('left', 1); await rig.tick(20, (i) => rig.hand('left', [-0.2, 0.85 + (i + 1) * 0.002, -0.45 + (i + 1) * 0.003])); await rig.tick(30); await grab('left', 0);
    out.moved = [P.position.x - p0.x, P.position.y - p0.y, P.position.z - p0.z];
    rig.hand('left', [-0.15, 0.85, -0.45]); rig.hand('right', [0.0, 0.85, -0.45]); await rig.tick(3); rig.pinch('left', 1); await grab('right', 1);
    await rig.tick(20, (i, n) => { const k = (i + 1) / n; rig.hand('left', [-0.15 - 0.03 * k, 0.85, -0.45]); rig.hand('right', [0.045 * k, 0.85, -0.45 + 0.05 * k]); }); await rig.tick(30);
    out.scale = P.scale; out.yaw = P.yaw; out.gravity = a.sim.physics.g;
    rig.pinch('left', 0); await grab('right', 0); rig.away(); await rig.tick(10);
    P.startTouch(); rig.hand('right', [0.1, 0.7, -0.4], 'play', 'index-tip'); await rig.tick(130); out.touchY = P.position.y;
    rig.away(); await a.endPlacement(); await rig.tick(20); out.active = P.active; out.saved = { ...a.store.placement };
    return out;
  });
  ok(r.locked < 0.001, `moved while locked by ${r.locked}`);
  ok(Math.abs(r.moved[1] - 0.04) < 0.012 && Math.abs(r.moved[2] - 0.06) < 0.015, `moved ${r.moved}`);
  ok(r.scale > 1.25 && r.scale < 1.75 && Math.abs(r.yaw) > 0.1, `resize ${JSON.stringify(r)}`);
  ok(Math.abs(r.touchY - 0.692) < 0.01, `desk height ${r.touchY}`); ok(!r.active && r.saved.anchor && r.saved.scale > 1.25, JSON.stringify(r.saved));
  return `resized to ${(r.scale * 70).toFixed(0)} cm`;
});

test('controllers: switch over, throw, trigger shot, menu button', async (p) => {
  await enter(p);
  const r = await p.evaluate(async () => {
    const a = pocketArena, C = xrDevice.controllers.right, out = {};
    xrDevice.primaryInputMode = 'controller'; await rig.tick(10); out.input = a.input;
    const pose = (x, y, z) => { C.position.set(x, y, z); C.quaternion.set(0, 0, 0, 1); };
    const b = rig.ready(), w = rig.world(b.pos); pose(w[0], w[1], w[2] + 0.04); await rig.tick(5);
    C.updateButtonValue('squeeze', 1); await rig.tick(12); out.held = a.pads.right.holding;
    let q = [0.05, 0.9, -0.1]; pose(...q); await rig.tick(20);
    await rig.tick(14, (i) => { q = [q[0], q[1] + 1.4 / 72, q[2] - 0.9 / 72]; pose(...q); if (i === 11) C.updateButtonValue('squeeze', 0); });
    out.speed = Math.hypot(b.vel.x, b.vel.y, b.vel.z); out.thrown = rig.count('shot'); await rig.tick(120);
    a.set('assist', 1); rig.events = []; pose(0.03, 0.92, -0.12); await rig.tick(6); C.updateButtonValue('trigger', 1); await rig.tick(25); out.line = a.view.arc.visible;
    C.updateButtonValue('trigger', 0); await rig.tick(110); out.scored = rig.count('score');
    C.updateButtonValue('b-button', 1); await rig.tick(4); C.updateButtonValue('b-button', 0); await rig.tick(4); out.menu = a.panel.open; a.closeMenu();
    xrDevice.primaryInputMode = 'hand'; await rig.tick(12); out.back = a.input;
    return out;
  });
  ok(r.input === 'controllers' && r.held && r.thrown === 1 && r.speed > 1, JSON.stringify(r)); ok(r.line && r.scored === 1 && r.menu && r.back === 'hands', JSON.stringify(r));
  return `throw ${r.speed.toFixed(2)} m/s`;
});

/** Move the open right hand so the ball on it sits at `at` (arena-local), pushing along `v` (real m/s) with a rise and fall in speed. */
const palmPush = `async (v, steps = [0.15, 0.35, 0.6, 0.85, 1, 1, 1, 1, 0.7, 0.4, 0.15, 0, 0, 0]) => {
  let p = [...window.__wrist]; await rig.tick(steps.length, (i) => { p = p.map((x, j) => x + (v[j] * steps[i]) / 72); rig.hand('right', p, window.__pose, 'wrist'); }); window.__wrist = p; }`;
const palmSetup = (p, o = {}) => p.evaluate(async (o) => {
  const a = pocketArena; a.setSize(o.size ?? 1); a.set('hold', 'palm'); if (o.mode) a.set('mode', o.mode); if (o.guide) a.set('guide', true);
  xrDevice.hands.right.poseId = 'open';
  await rig.tick(60); rig.events = [];
  // Palm up in front of the arena, and still: a ball comes to it.
  window.__pose = rig.POSE.palmUp; window.__wrist = [0.03, 0.86, -0.02]; rig.hand('right', __wrist, __pose, 'wrist'); await rig.tick(60);
  return a.actors.right.palmed;
}, o);

test('palm hold: a ball comes to the open hand, stays through slow moves, drops when tipped', async (p) => {
  await enter(p); ok(await palmSetup(p, { size: 6.7 }), 'no ball came to the open palm');
  await snap(p, 'palm-hold');
  const r = await p.evaluate(async (push) => {
    const a = pocketArena, act = a.actors.right, b = act.ball, move = eval(`(${push})`), out = {};
    const c = rig.world(b.pos), palm = act.hand.palm; out.gap = Math.hypot(c[0] - palm.x, c[1] - palm.y, c[2] - palm.z); out.above = c[1] > palm.y;
    await move([0.3, 0.25, -0.3]); await move([-0.4, 0.3, 0.2]); await move([0, -0.5, 0]); out.kept = act.ball === b;
    await move([0.9, 0.9, 0.5]); out.keptAway = act.ball === b; // quick, but not towards the hoop
    rig.hand('right', __wrist, 'play', 'wrist'); await rig.tick(40); out.dropped = !act.holding; out.shots = rig.count('shot');
    return out;
  }, palmPush);
  ok(r.kept && r.keptAway && r.dropped && r.above && r.shots === 0 && r.gap > 0.11 && r.gap < 0.16, JSON.stringify(r));
});

test('palm shot: leaves as the hand slows, with the speed of the push, and can score', async (p) => {
  await enter(p); const out = [];
  for (const size of [1, 6.7]) for (const k of [0.94, 1, 1.06]) {
    ok(await palmSetup(p, { size }), 'no ball in palm');
    out.push(await p.evaluate(async ([push, k]) => {
      const a = pocketArena, act = a.actors.right, b = act.ball, move = eval(`(${push})`), g = a.sim.physics.g;
      const from = [b.pos.x, b.pos.y, b.pos.z], H = [0, 0.272, -0.1], K = a.placement.scale, gain = 1 + 0.25 * (K - 1) / 5.7, T = K > 2 ? 0.85 : 0.5; let v = null;
      // The ball leaves about 7 frames of travel into the push.
      let at = from; for (let i = 0; i < 4; i++) { v = H.map((h, j) => (h - at[j]) / T); v[1] += (g * (T + 1 / 1440)) / 2; v = v.map((x) => x * (1 + 0.02 * T)); at = from.map((x, j) => x + (v[j] * 7.6) / 72 / gain); }
      let got = null, off = a.sim.on('shot', (e) => { got = { ...e.ball.vel, kind: e.shot.kind }; });
      await move(v.map((x) => (x * k * K) / gain)); off(); rig.away(); await rig.tick(110);
      return { k, want: Math.hypot(...v) * k * K, got: got && Math.hypot(got.x, got.y, got.z) * K, kind: got?.kind, score: rig.count('score') };
    }, [palmPush, k])); out.at(-1).size = size;
  }
  ok(out.every((o) => o.kind === 'palm' && Math.abs(o.got / o.want - 1) < 0.12), JSON.stringify(out)); ok(out.some((o) => o.score && o.size === 1) && out.some((o) => o.score && o.size === 6.7), `none scored ${JSON.stringify(out)}`);
  return out.map((o) => `${o.size}x: ${o.got.toFixed(2)}/${o.want.toFixed(2)}${o.score ? ' scored' : ''}`).join(', ');
});

test('bigger ball has no assist or guide, and the normal ball keeps both', async (p) => {
  await enter(p);
  const look = async (o) => { const held = await palmSetup(p, o); return { held, ...await p.evaluate(async () => { const a = pocketArena, r = { arc: a.view.arc.visible, mode: a.shotMode, ghost: a.view.heldMesh.count }; a.openMenu(); await rig.tick(2); r.styles = a.panel.widgets.find((w) => w.type === 'choice').options.length; a.closeMenu(); a.actors.right.cancel(); rig.away(); await rig.tick(20); return r; }) }; };
  const big = await look({ size: 1.3, mode: 'assisted', guide: true }), normal = await look({ size: 1, mode: 'natural', guide: true }), back = await look({ size: 1, mode: 'assisted' });
  ok(big.held && !big.arc && big.mode === 'natural' && big.styles === 2 && big.ghost === 1, `big ${JSON.stringify(big)}`);
  ok(normal.arc && normal.styles === 3 && back.mode === 'assisted', JSON.stringify([normal, back]));
});

test('fingertip throw and controller trigger work with the biggest court', async (p) => {
  await enter(p); await p.evaluate(async () => { pocketArena.setSize(2.2); await rig.tick(60); });
  ok(await pickUp(p, [0.02, 0.95, -0.12]), 'big ball was not picked up');
  const r = await p.evaluate(async () => {
    const a = pocketArena, C = xrDevice.controllers.right, out = {}; rig.pinch('right', 0); await rig.tick(12); out.free = !a.actors.right.holding; rig.away(); await rig.tick(80);
    xrDevice.primaryInputMode = 'controller'; await rig.tick(10); const w = rig.world(rig.ready().pos); C.position.set(w[0], w[1], w[2] + 0.05); C.quaternion.set(0, 0, 0, 1); await rig.tick(5);
    C.updateButtonValue('trigger', 1); await rig.tick(12); out.held = a.pads.right.holding; out.aiming = a.pads.right.aiming; C.updateButtonValue('trigger', 0); await rig.tick(4); out.let = !a.pads.right.holding; return out;
  });
  ok(r.free && r.held && !r.aiming && r.let, JSON.stringify(r));
});

test('board and ring only: place it far away, shoot from the palm, miss, menu button, timed game', async (p) => {
  await enter(p);
  const r = await p.evaluate(async () => {
    const a = pocketArena, out = {}, P = a.placement, draw = async () => { rig.draw = true; await rig.tick(1); rig.draw = false; return a.renderer.info.render.triangles; };
    const full = await draw(); a.setSize(1.4); a.set('arena', 'hoop'); await rig.tick(80); out.saving = 1 - (await draw()) / full;
    a.beginPlacement(); a.nudge({ distance: 0.8, height: 0.2 }); await rig.tick(60); const y0 = P.ring(); a.nudge({ scale: 0.6 }); await rig.tick(60);
    out.ringMoved = P.ring().distanceTo(y0); await a.endPlacement(); await rig.tick(80);
    out.hoop = P.position.distanceTo(a.head); const near = (q) => Math.hypot(...rig.world(q).map((x, i) => x - a.head.getComponent(i)));
    out.ball = near(rig.ready().pos); out.button = near(a.view.menuButton.position); out.scoreboard = a.view.scoreGroup.visible;
    rig.events = []; const b = rig.ready(); a.sim.grab(b, 't'); a.sim.release(b, { x: 0.5, y: 0.9, z: -0.6 }, { x: 0, y: 0, z: 0 }); await rig.tick(150);
    out.gone = b.state !== 'live'; out.miss = rig.count('miss'); out.back = !!rig.ready();
    const M = a.view.menuButton.position; for (let i = 0; i < 20; i++) { rig.hand('left', rig.world({ x: M.x, y: M.y + 0.05 - i * 0.003, z: M.z }), 'play', 'index-tip'); await rig.tick(1); }
    out.menu = a.panel.open; rig.away(); a.startMode('rush'); await rig.tick(5); out.clock = a.view.scoreGroup.visible; a.startMode('free'); await rig.tick(40);
    return out;
  });
  ok(r.saving > 0.4 && r.ringMoved < 0.004 && r.hoop > 1.2 && r.ball < 0.65 && r.button < 0.7 && !r.scoreboard && r.gone && r.miss === 1 && r.back && r.menu && r.clock, JSON.stringify(r));
  await snap(p, 'hoop-only');
  await p.evaluate(async () => { pocketArena.set('arena', 'full'); pocketArena.setSize(1); await rig.tick(60); }); ok(await p.evaluate(() => pocketArena.sim.slots.length === 3 && pocketArena.view.stage.visible), 'the arena did not come back');
  return `${Math.round(r.saving * 100)}% fewer triangles`;
});

test('size: everything grows together to a real ball and hoop, and is remembered', async (p) => {
  await enter(p);
  const r = await p.evaluate(async () => {
    const a = pocketArena, P = a.placement, out = {}, state = () => ({ court: a.view.stage.visible, g: a.sim.physics.g * P.scale, hold: a.hold, styles: 0 });
    a.openMenu(); a.openPage('ball'); await rig.tick(5); const choose = (k) => a.panel.widgets.find((w) => w.type === 'choice' && w.options.some((o) => o[1] === 'Real')).set(k);
    const y = P.position.y; choose(2); await rig.tick(3); out.desk = state(); out.table = Math.abs(P.position.y - y);
    a.setSize(1); a.panel.widgets.find((w) => w.options?.[1]?.[0] === 'palm').set('palm'); await rig.tick(3); out.palmBall = 0.036 * P.scale;
    choose(6.7); await rig.tick(3); out.real = state(); a.closeMenu(); await rig.tick(90);
    const near = (q) => Math.hypot(...rig.world(q).map((x, i) => x - a.head.getComponent(i))), ring = P.ring(); out.ringUp = ring.y - a.head.y; out.ringAway = Math.hypot(ring.x - a.head.x, ring.z - a.head.z);
    const b = rig.ready(); out.ball = near(b.pos); out.button = near(a.view.menuButton.position); out.buttonSize = a.view.menuButton.scale.x * P.scale;
    const heights = []; a.sim.grab(b, 't'); a.sim.release(b, { x: 0.08, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }); await rig.tick(100, () => { if (b.state === 'live') heights.push(rig.world(b.pos)[1]); });
    const hit = heights.findIndex((h, i) => i && heights[i + 1] > h); out.lowest = heights[hit]; out.bounced = Math.max(...heights.slice(hit)) - out.lowest; await rig.tick(200); out.back = b.state !== 'live' && !!rig.ready();
    const M = a.view.menuButton.position, k = 1 / P.scale; for (let i = 0; i < 20; i++) { rig.hand('left', rig.world({ x: M.x, y: M.y + (0.05 - i * 0.003) * k, z: M.z }), 'play', 'index-tip'); await rig.tick(1); }
    out.menu = a.panel.open; a.closeMenu(); rig.away(); out.ring = ring.toArray(); return out;
  });
  ok(r.palmBall > 0.12, `palm ball ${r.palmBall}`); ok(r.desk.court && r.table < 1e-6 && !r.real.court && r.real.hold === 'palm' && Math.abs(r.real.g - 9.81) < 0.01, JSON.stringify(r));
  ok(r.ringUp > 0.1 && r.ringUp < 0.4 && r.ringAway > 1.3 && r.ringAway < 1.9 && r.ball < 0.75 && r.button < 0.7 && Math.abs(r.buttonSize - 1) < 1e-6, JSON.stringify(r));
  ok(Math.abs(r.lowest - 0.12) < 0.05 && r.bounced > 0.3 && r.back && r.menu, `floor ${JSON.stringify(r)}`);
  await p.evaluate(async () => { await rig.tick(20); await pocketArena.exitXR(); await rig.tick(5); }); await p.waitForFunction(() => !document.getElementById('enter').disabled, null, { polling: 50 }); await enter(p);
  const again = await p.evaluate(() => [pocketArena.placement.scale, pocketArena.placement.ring().y]);
  ok(Math.abs(again[0] - 6.7) < 1e-6 && Math.abs(again[1] - r.ring[1]) < 0.02, `not remembered ${JSON.stringify([again, r.ring])}`);
  return `ring ${(r.ringAway).toFixed(2)} m away, ${(r.ringUp * 100).toFixed(0)} cm above the eyes, bounce ${r.bounced.toFixed(2)} m`;
});

test('move ball: rescue it from inside the desk, keep it there, remember it, put it back', async (p) => {
  await enter(p);
  const r = await p.evaluate(async () => {
    const a = pocketArena, out = {}, at = () => { const s = a.sim.slots[0]; return rig.world(s); }, dist = (x, y) => Math.hypot(...x.map((c, i) => c - y[i]));
    a.setSize(6.7); await rig.tick(90); out.bottom = at()[1] - 0.12 - a.head.y; const usual = at();
    // A desk the headset can see, higher than the ball: the ball rises to sit clear of it.
    const planes = [{ y: 0.95, minX: -1, maxX: 1, minZ: -1.2, maxZ: 0 }]; a.xr.readPlanes = () => planes; await rig.tick(50); a.setSize(6.6); await rig.tick(5); out.clear = at()[1] - 0.018 * 6.6 - 0.95; out.button = rig.world(a.view.menuButton.position)[1] - 0.95;
    planes.length = 0; a.setSize(6.7); await rig.tick(50);
    // Pretend it is stuck low, then pinch somewhere else.
    a.putBall(a.head.clone().set(0.1, 0.6, -0.4)); await rig.tick(5); a.openMenu(); a.panel.widgets.find((w) => w.label === 'Move ball').press(); rig.away(); await rig.tick(20);
    const spot = [0.3, 0.95, -0.3]; rig.hand('right', spot); await rig.tick(8); await rig.tick(8, (i) => rig.pinch('right', (i + 1) / 8)); await rig.tick(10); out.follows = dist(at(), [0.3, 1.09, -0.3]);
    await rig.tick(12, (i) => rig.hand('right', [0.3 - 0.01 * (i + 1), 0.95, -0.3])); await rig.tick(5); await rig.tick(8, (i) => rig.pinch('right', 1 - (i + 1) / 8)); const put = at(); rig.away(); await rig.tick(20); out.stays = dist(at(), put);
    const y = at()[1]; a.panel.widgets.find((w) => w.label === '↑').press(); await rig.tick(3); out.up = at()[1] - y; out.none = !a.actors.right.holding; a.closeMenu(); await rig.tick(60); const final = at();
    out.shown = dist(rig.world(rig.ready().pos), final); a.setSize(4); await rig.tick(80); out.sizeKept = dist(at(), final); a.setSize(1); await rig.tick(80); out.mini = dist(at(), final); out.one = a.sim.slots.length; out.deck = a.view.menuButton.scale.x;
    a.setSize(6.7); await rig.tick(80); out.final = final; out.usual = usual; return out;
  });
  ok(r.bottom > -0.31, `default sits too low ${JSON.stringify(r)}`); ok(r.clear > 0.02 && r.button > 0.02, `in the desk ${JSON.stringify(r)}`);
  ok(r.follows < 0.05 && r.stays < 0.03 && Math.abs(r.up - 0.04) < 0.005 && r.none && r.shown < 0.01 && r.sizeKept < 0.01 && r.mini < 0.01 && r.one === 1 && r.deck === 1, JSON.stringify(r));
  await p.evaluate(async () => { await pocketArena.exitXR(); await rig.tick(5); }); await p.waitForFunction(() => !document.getElementById('enter').disabled, null, { polling: 50 }); await enter(p);
  const again = await p.evaluate(async () => { const a = pocketArena; await rig.tick(60); const w = rig.world(a.sim.slots[0]); a.resetBallSpot(); await rig.tick(60); return [w, rig.world(a.sim.slots[0])]; });
  const d = (x, y) => Math.hypot(...x.map((c, i) => c - y[i]));
  ok(d(again[0], r.final) < 0.05, `not remembered ${JSON.stringify([again, r])}`); ok(d(again[1], r.usual) < 0.05, `not put back ${JSON.stringify([again, r.usual])}`);
});

test('five in a row: celebration at every size, burning rim until a miss, nothing left behind', async (p) => {
  await enter(p);
  const r = await p.evaluate(async () => {
    const a = pocketArena, party = a.view.party, out = [], played = []; const real = a.audio.play.bind(a.audio); a.audio.play = (n, o) => { played.push(n); real(n, o); };
    const draw = async () => { rig.draw = true; await rig.tick(1); rig.draw = false; return { calls: a.renderer.info.render.calls, tris: a.renderer.info.render.triangles }; };
    const make = async (good = true) => {
      const b = rig.ready(), K = a.placement.scale, s = { x: 0, y: 0.2, z: 0.24 }, T = 0.45 * Math.sqrt(7.5 / a.sim.physics.g), g = a.sim.physics.g; a.sim.grab(b, 't'); a.sim.moveHeld(b, s, b.quat); await rig.tick(3);
      a.sim.release(b, { x: good ? 0 : 0.5, y: (0.072 + 0.5 * g * T * T) / T, z: -0.34 / T }, { x: 9, y: 0, z: 0 }); await rig.tick(Math.ceil(90 * Math.sqrt(K)));
    };
    for (const k of [1, 6.7]) {
      a.setSize(k); a.startMode('free'); await rig.tick(80); const o = { k }; played.length = 0; let bursts = 0; const burst = party.burst.bind(party); party.burst = () => { bursts++; burst(); };
      for (let i = 0; i < 4; i++) await make(); o.early = bursts; o.coldRim = party.flames.visible;
      const b5 = make(); await b5; o.streak = a.mode.streak; o.bursts = bursts; o.fanfare = played.filter((n) => n === 'fanfare').length;
      party.burst(); await rig.tick(20); const peak = await draw(); party.group.visible = false; const before = await draw(); party.group.visible = true; o.calls = peak.calls - before.calls; o.tris = peak.tris - before.tris; o.flames = party.flames.visible;
      await rig.tick(330); o.paperGone = !party.confetti.visible; await make(false); await rig.tick(260); o.out = !party.flames.visible && !party.embers.visible && a.mode.streak === 0;
      party.burst = burst; out.push(o);
    }
    a.set('celebrate', false); a.setSize(1); await rig.tick(80); for (let i = 0; i < 5; i++) await make(); out.push({ off: !party.confetti.visible && !party.flames.visible, streak: a.mode.streak }); return out;
  });
  for (const o of r.slice(0, 2)) ok(o.early === 0 && !o.coldRim && o.streak === 5 && o.bursts === 1 && o.fanfare === 1 && o.flames && o.paperGone && o.out && o.calls <= 8 && o.tris < 5000, JSON.stringify(r));
  ok(r[2].off && r[2].streak === 5, JSON.stringify(r[2]));
  return `adds ${r[1].calls} draw calls and ${r[1].tris} triangles for both eyes`;
});

test('Quest browser starts light, and a chosen preset is kept', async (p) => {
  const r = await p.evaluate(() => { const a = pocketArena, s = a.store.settings; return { p: s.preset, k: a.view.floor.material.map.image.width, dpr: a.renderer.getPixelRatio(), ref: s.reflections }; });
  ok(r.p === 'performance' && r.k === 1024 && r.dpr === 1 && !r.ref, JSON.stringify(r));
  await enter(p); await p.evaluate(async () => { rig.draw = true; await rig.tick(2); rig.draw = false; pocketArena.set('preset', 'quality'); pocketArena.store.save(true); await pocketArena.exitXR(); await rig.tick(5); });
  await p.waitForFunction(() => pocketArena.renderer.domElement.width === innerWidth, null, { polling: 50 });
  await p.reload(); await p.waitForFunction(() => window.pocketArena && !document.getElementById('enter').disabled, null, { polling: 100 });
  ok(await p.evaluate(() => pocketArena.store.settings.preset) === 'quality', 'the chosen preset was replaced');
}, { ua: 'Mozilla/5.0 (X11; Linux x86_64; Quest 3) AppleWebKit/537.36 (KHTML, like Gecko) OculusBrowser/41.0 Chrome/140.0.0.0 VR Safari/537.36' });

test('leaves and re-enters repeatedly without leaks, keeping the arena in place', async (p) => {
  await enter(p);
  const mem = () => p.evaluate(() => ({ ...pocketArena.renderer.info.memory, prog: pocketArena.renderer.info.programs.length, y: pocketArena.placement.position.y, s: pocketArena.store.placement.scale }));
  await p.evaluate(async () => { const a = pocketArena; a.beginPlacement(); a.placement.nudge({ height: 0.07, scale: 0.2 }, a.head); await rig.tick(40); await a.endPlacement(); rig.draw = true; await rig.tick(2); rig.draw = false; });
  const first = await mem(); let last;
  for (let i = 0; i < 4; i++) {
    await p.evaluate(async () => { await pocketArena.exitXR(); await rig.tick(5); });
    ok(await p.isVisible('#enter'), 'start screen did not come back');
    await p.waitForFunction(() => !document.getElementById('enter').disabled, null, { polling: 50 });
    await enter(p); await p.evaluate(async () => { rig.draw = true; await rig.tick(2); rig.draw = false; }); last = await mem();
  }
  ok(Math.abs(first.y - last.y) < 0.02 && Math.abs(last.s - 1.2) < 1e-6, `placement lost ${JSON.stringify([first, last])}`);
  ok(last.geometries <= first.geometries + 1 && last.textures <= first.textures + 2 && last.prog <= first.prog + 2, `leak ${JSON.stringify([first, last])}`);
  return `${last.geometries} geometries, ${last.textures} textures after 5 sessions`;
});

test('still launches when every optional feature is missing', async (p) => {
  await enter(p);
  const r = await p.evaluate(async () => { xrDevice.primaryInputMode = 'controller'; await rig.tick(20); return { f: pocketArena.xr.features, input: pocketArena.input, ball: !!rig.ready() }; });
  ok(!r.f.includes('hand-tracking') && r.input === 'controllers' && r.ball, JSON.stringify(r));
}, { features: ['viewer', 'local', 'local-floor'] });

test('ten minutes of continuous play stays stable', async (p) => {
  await enter(p);
  const r = await p.evaluate(async () => {
    const a = pocketArena, T = 0.45; a.set('respawn', 0); let shots = 0, starved = 0, bad = 0;
    for (let k = 0; k < 900; k++) {
      const b = rig.ready();
      if (b) { a.sim.grab(b, 'soak'); a.sim.moveHeld(b, { x: 0, y: 0.2, z: 0.24 }, b.quat); await rig.tick(2); const g = a.sim.physics.g, j = () => (Math.random() - 0.5) * 0.25; a.sim.release(b, { x: j(), y: (0.072 + 0.5 * g * T * T) / T + j(), z: -0.34 / T + j() }, { x: 20, y: 0, z: 0 }); shots++; } else starved++;
      await rig.tick(46);
      for (const q of a.sim.balls) if (!Number.isFinite(q.pos.x + q.pos.y + q.pos.z)) bad++;
    }
    return { shots, starved, bad, made: a.mode.made, attempts: a.mode.attempts, bodies: a.sim.balls.length };
  });
  ok(r.bad === 0 && r.starved < 5 && r.made > 100 && r.attempts <= r.shots + 2, JSON.stringify(r));
  return `${r.shots} shots, ${r.made} made`;
});

// ------------------------------------------------------------- without XR

test('desktop: mouse throw, assisted aim, flick and menu', async (p) => {
  ok(await p.isDisabled('#enter'), 'XR offered on a device without it');
  await p.click('#screen'); await p.evaluate(async () => { rig.watch(); await rig.tick(90); });
  const at = (x, y, z) => p.evaluate(([x, y, z]) => { const v = pocketArena.head.clone().set(x, y, z).project(pocketArena.camera); return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]; }, [x, y, z]);
  const ball = async () => { const b = await p.evaluate(() => { const q = rig.ready().pos; return [q.x, q.y, q.z]; }); return at(...b); };
  await p.evaluate(() => pocketArena.set('mode', 'assisted'));
  let [x, y] = await ball(); await p.mouse.move(x, y); await p.mouse.down(); await p.evaluate(() => rig.tick(30));
  const line = await p.evaluate(() => pocketArena.view.arc.visible); await p.mouse.up(); await p.evaluate(() => rig.tick(100));
  ok(line && await p.evaluate(() => rig.count('score')) === 1, 'assisted mouse shot did not score');
  await p.evaluate(() => { pocketArena.set('mode', 'natural'); rig.events = []; });
  [x, y] = await ball(); await p.mouse.move(x, y); await p.mouse.down(); for (let i = 0; i < 9; i++) { await p.mouse.move(x - i * 9, y - i * 19); await p.evaluate(() => rig.tick(1)); } await p.mouse.up(); await p.evaluate(() => rig.tick(60));
  ok(await p.evaluate(() => rig.count('shot')) === 1, 'mouse throw did not register');
  await p.keyboard.press('m'); await p.evaluate(() => rig.tick(30)); await snap(p, 'desktop-menu');
  const c = await p.evaluate(() => { const a = pocketArena, w = a.panel.widgets.find((k) => k.label === 'Settings'), S = 0.44 / 1280; const v = a.head.clone().set((w.x + w.w / 2) * S - 0.22, 0.15125 - (w.y + w.h / 2) * S, 0); a.panel.group.localToWorld(v).project(a.camera); return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]; });
  await p.mouse.click(...c); await p.evaluate(() => rig.tick(3));
  ok(await p.evaluate(() => pocketArena.pageId) === 'ball', 'menu click missed'); await snap(p, 'desktop-settings');
  await p.click('#hud-back'); ok(await p.isVisible('#screen'), 'did not return to the start screen');
}, { noXR: true });

test('phone: loads, fits and plays by touch', async (p) => {
  await p.tap('#screen'); await p.evaluate(() => rig.tick(90)); await snap(p, 'phone');
  const r = await p.evaluate(() => { const v = pocketArena.head.clone(), P = (x, y, z) => v.set(x, y, z).project(pocketArena.camera).toArray(); return [P(-0.35, 0.03, 0.22), P(0.35, 0.03, 0.22), P(0, 0.48, -0.17)]; });
  ok(r.flat().every((_, i) => i % 3 === 2 || Math.abs(r.flat()[i]) <= 1), `arena is cut off: ${JSON.stringify(r)}`);
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'page scrolls sideways');
}, { noXR: true, phone: true });

test('damaged save data does not stop the game', async (p) => {
  const s = await p.evaluate(() => pocketArena.store.settings); ok(s.mode === 'natural' && s.sensitivity === 1 && s.assist === 0.3, JSON.stringify(s));
}, { noXR: true, save: '{"settings":{"sensitivity":"loud","mode":7,"assist":0.3},"stats":null}' });

// ------------------------------------------------------------- runner

const server = await preview({ root, preview: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
const url = server.resolvedUrls.local[0];
const local = '/opt/pw-browsers/chromium';
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? (existsSync(local) ? local : undefined),
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
});
const jobs = tests.filter((t) => !only || t.name.includes(only));
let failed = 0;
async function runOne({ name, fn, opts }) {
  const ctx = await browser.newContext(opts.phone ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : { viewport: { width: 1100, height: 760 }, userAgent: opts.ua });
  const p = await ctx.newPage(); p.setDefaultTimeout(15000);
  const problems = [];
  p.on('pageerror', (e) => problems.push(e.stack));
  p.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  await p.addInitScript((o) => { window.__rigOptions = o; if (o.save) localStorage.setItem('pocket-arena', o.save); }, opts);
  if (!opts.noXR) await p.addInitScript({ path: `${root}node_modules/iwer/build/iwer.min.js` });
  await p.addInitScript({ path: `${root}tests/e2e/rig.js` });
  const t0 = Date.now();
  try {
    await p.goto(url);
    await p.waitForFunction(() => window.pocketArena && !document.getElementById('screen').disabled && !/Loading/.test(document.getElementById('enter').textContent), null, { polling: 100 });
    const note = await fn(p);
    const broken = await p.evaluate(() => rig.broken); ok(!broken, broken);
    ok(!problems.length, `page errors:\n${problems.join('\n')}`);
    console.log(`  pass  ${name}${note ? `  (${note})` : ''}  ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  } catch (e) { failed++; console.log(`  FAIL  ${name}\n        ${String(e.message).slice(0, 900)}${problems.length ? `\n        page: ${problems.join('\n').slice(0, 900)}` : ''}`); }
  await ctx.close();
}
await Promise.all(Array.from({ length: 3 }, async () => { while (jobs.length) await runOne(jobs.shift()); }));
await browser.close(); await server.close();
console.log(failed ? `${failed} failed` : 'All browser checks passed');
process.exit(failed ? 1 : 0);
