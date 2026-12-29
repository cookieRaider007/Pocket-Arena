import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { PhysicsWorld } from '../../src/physics/PhysicsWorld.js';
import { Simulation } from '../../src/game/Simulation.js';
import { shotVelocity } from '../../src/physics/ballistics.js';
import { HOOP, BALL, ARENA, BOARD, REAL_SCALE } from '../../src/core/layout.js';

const DT = 1 / 72;
const zero = { x: 0, y: 0, z: 0 };
let sim, log;

beforeEach(async () => {
  const p = await PhysicsWorld.create();
  sim = new Simulation(p);
  sim.serving = false;
  log = { score: [], miss: [], impact: [] };
  for (const k of Object.keys(log)) sim.on(k, (e) => log[k].push(k === 'impact' ? { surface: e.surface, strength: e.strength, t: sim.time, pos: { ...e.pos } } : e));
});

function launch(pos, vel, ang = zero, i = 0, kind = 'throw') {
  const b = sim.balls[i];
  b.state = 'held';
  b.body.setEnabled(true);
  b.body.setTranslation(pos, true);
  Object.assign(b.pos, pos); Object.assign(b.prev, pos);
  b.score.reset();
  sim.release(b, vel, ang, kind);
  return b;
}
const run = (s, each) => { for (let t = 0; t < s; t += DT) { sim.update(DT); each?.(); } };
const surfaces = () => log.impact.map((i) => i.surface);
const start = { x: 0, y: ARENA.floorY + 0.12, z: 0.27 };

describe('ball', () => {
  it('bounces back to a believable height on hardwood', () => {
    const b = launch({ x: 0.1, y: ARENA.floorY + BALL.radius + 0.2, z: 0.1 }, zero);
    let hit = false, apex = 0;
    run(0.75, () => { if (surfaces().includes('floor')) hit = true; if (hit && log.impact.filter((i) => i.strength > 0.5).length === 1) apex = Math.max(apex, b.pos.y - ARENA.floorY - BALL.radius); });
    const ratio = apex / 0.2;
    console.log('bounce ratio', ratio.toFixed(3));
    expect(ratio).toBeGreaterThan(0.5); expect(ratio).toBeLessThan(0.7); // e = 0.77 -> 0.6
  });
  it('never tunnels through the floor or board at the speed limit', () => {
    for (let i = 0; i < 6; i++) {
      const b = launch({ x: -0.05 + i * 0.02, y: 0.33, z: 0.1 }, { x: 0, y: 0, z: -7 }, zero, i);
      let minZ = 1;
      run(0.12, () => { minZ = Math.min(minZ, b.pos.z); });
      expect(minZ).toBeGreaterThan(BOARD.faceZ);
      const c = launch({ x: 0.05, y: 0.3, z: 0.1 }, { x: 0, y: -7, z: 0 }, zero, i + 6);
      let minY = 1;
      run(0.12, () => { minY = Math.min(minY, c.pos.y); });
      expect(minY).toBeGreaterThan(ARENA.floorY);
      sim.resetAll();
    }
  });
  it('spin changes the bounce', () => {
    const a = launch({ x: -0.1, y: 0.2, z: 0 }, zero, { x: 60, y: 0, z: 0 }, 0);
    const b = launch({ x: 0.1, y: 0.2, z: 0 }, zero, { x: -60, y: 0, z: 0 }, 1);
    run(0.3);
    expect(a.vel.z).toBeGreaterThan(0.1); expect(b.vel.z).toBeLessThan(-0.1);
  });
  it('collides with other balls', () => {
    const a = launch({ x: 0, y: ARENA.floorY + BALL.radius, z: 0.1 }, zero, zero, 0);
    launch({ x: 0.15, y: ARENA.floorY + BALL.radius, z: 0.1 }, { x: -1, y: 0, z: 0 }, zero, 1);
    run(0.4);
    expect(surfaces()).toContain('ball'); expect(a.pos.x).toBeLessThan(-0.05);
  });
  it('comes to rest instead of rolling or jittering forever', () => {
    const b = launch({ x: 0, y: 0.15, z: 0.05 }, { x: 0.1, y: 0, z: 0 });
    run(5);
    expect(Math.hypot(b.vel.x, b.vel.y, b.vel.z)).toBeLessThan(0.05);
  });
});

describe('hoop', () => {
  it('is hollow: a centred drop is a swish that scores once', () => {
    launch({ x: 0, y: HOOP.center.y + 0.1, z: HOOP.center.z }, zero);
    run(3);
    expect(log.score.length).toBe(1);
    expect(surfaces().slice(0, 1)).not.toContain('rim');
  });
  it('a computed shot swishes cleanly', () => {
    launch(start, shotVelocity(start, HOOP.center, sim.physics.g), { x: 20, y: 0, z: 0 });
    run(2);
    expect(log.score.length).toBe(1); expect(log.score[0].swish).toBe(true); expect(log.score[0].points).toBe(3);
    expect(log.miss.length).toBe(0);
  });
  it('front rim sends the ball back towards the shooter', () => {
    const b = launch({ x: 0, y: HOOP.center.y + 0.002, z: 0.1 }, { x: 0, y: 0.35, z: -1.8 });
    let vz = 0;
    run(0.4, () => { if (surfaces()[0] === 'rim' && !vz) vz = b.vel.z; });
    expect(surfaces()[0]).toBe('rim'); expect(vz).toBeGreaterThan(0.1); expect(log.score.length).toBe(0);
  });
  it('back rim kicks the ball upwards', () => {
    const top = { x: 0, y: HOOP.center.y + 0.12, z: HOOP.center.z + 0.06 };
    const b = launch(top, { x: 0, y: 0, z: -0.62 });
    let up = false;
    run(0.35, () => { if (surfaces()[0] === 'rim' && b.vel.y > 0.2) up = true; });
    expect(up).toBe(true);
  });
  it('banks in off the glass', () => {
    // Aim at the mirror image of the hoop behind the board.
    let made = 0;
    for (let k = 0; k < 24; k++) {
      log.score.length = 0;
      const from = { x: 0.16, y: 0.2, z: 0.12 };
      const mirror = { x: 0, y: HOOP.center.y + (k % 8) * 0.008, z: 2 * (BOARD.faceZ + BALL.radius) - HOOP.center.z - 0.02 * Math.floor(k / 8) };
      launch(from, shotVelocity(from, mirror, sim.physics.g));
      run(1.5);
      if (log.score[0]?.bank) made++;
      sim.resetAll();
    }
    expect(made).toBeGreaterThan(0);
  });
  it('can roll around the rim', () => {
    const r = HOOP.radius;
    let best = 0;
    for (const v of [0.25, 0.35, 0.45, 0.55]) for (const off of [0.004, 0.008, 0.012]) {
      log.impact.length = 0;
      launch({ x: r - off, y: HOOP.center.y + BALL.radius + 0.006, z: HOOP.center.z }, { x: 0, y: 0, z: v });
      run(1);
      const rim = log.impact.filter((i) => i.surface === 'rim');
      let sweep = 0;
      for (let i = 1; i < rim.length; i++) {
        const a = Math.atan2(rim[i].pos.z - HOOP.center.z, rim[i].pos.x), b = Math.atan2(rim[i - 1].pos.z - HOOP.center.z, rim[i - 1].pos.x);
        sweep += Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
      }
      best = Math.max(best, sweep);
      sim.resetAll();
    }
    console.log('longest rim roll (deg)', (best * 57.3).toFixed(0));
    expect(best).toBeGreaterThan(0.8);
  });
});

describe('spring ring', () => {
  const swing = (scale, height, z = HOOP.center.z + HOOP.radius) => {
    sim.physics.setGravity(9.81, scale); sim.resetAll(); const { rim } = sim.physics; let most = 0, least = 0, top = 0, hit = false, stretch = 0;
    const b = launch({ x: 0.004, y: HOOP.center.y + BALL.radius + height, z }, zero);
    run(0.6 * Math.sqrt(scale), () => { most = Math.max(most, rim.angle); least = Math.min(least, rim.angle); hit ||= rim.moving; stretch = Math.max(stretch, sim.net.maxStretch()); if (hit && b.vel.y > 0) top = Math.max(top, b.pos.y - HOOP.center.y - BALL.radius); });
    run(5 * Math.sqrt(scale)); return { most, least, top, height, stretch, still: !rim.moving, asleep: sim.net.asleep };
  };
  it('tips down under a hit, shivers, comes back level, and the net follows', () => {
    for (const scale of [1, 4, REAL_SCALE]) {
      const soft = swing(scale, 0.03), hard = swing(scale, 0.15), back = swing(scale, 0.15, HOOP.center.z - HOOP.radius);
      console.log(`x${scale} soft ${(soft.most * 57.3).toFixed(1)} hard ${(hard.most * 57.3).toFixed(1)} back ${(back.most * 57.3).toFixed(1)} deg, stretch ${hard.stretch.toFixed(2)}, bounce ${(hard.top / hard.height).toFixed(2)}`);
      expect(hard.most).toBeGreaterThan(0.08); expect(hard.most).toBeLessThan(0.301); expect(soft.most).toBeLessThan(hard.most); expect(back.most).toBeLessThan(hard.most);
      expect(hard.least).toBeLessThan(-0.01); expect([hard.still, hard.asleep]).toEqual([true, true]); expect(hard.top).toBeLessThan(hard.height); expect(hard.stretch).toBeLessThan(1.6);
    }
  });
});

describe('scoring', () => {
  it('rejects a ball that comes up through the ring and falls back', () => {
    launch({ x: 0, y: HOOP.center.y - 0.06, z: HOOP.center.z }, { x: 0, y: 1.6, z: 0 });
    run(1.5);
    expect(log.score.length).toBe(0);
  });
  it('rejects a ball falling just outside the ring', () => {
    launch({ x: 0.065, y: HOOP.center.y + 0.1, z: HOOP.center.z }, zero);
    run(1.5);
    expect(log.score.length).toBe(0); 
  });
  it('counts a dunk released in the ring, worth two', () => {
    launch({ x: 0, y: HOOP.center.y + 0.012, z: HOOP.center.z }, { x: 0, y: -0.8, z: 0 });
    run(1);
    expect(log.score.length).toBe(1); expect(log.score[0].dunk).toBe(true); expect(log.score[0].points).toBe(2);
  });
  it('scores each ball once when several drop together', () => {
    for (let i = 0; i < 4; i++) launch({ x: 0, y: HOOP.center.y + 0.05 + i * 0.045, z: HOOP.center.z }, zero, zero, i);
    run(3);
    expect(log.score.length).toBe(4);
  });
  it('agrees with an independent geometric check over 400 random shots', () => {
    let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    let makes = 0, rim = 0, stuck = 0;
    for (let k = 0; k < 400; k++) {
      log.score.length = 0; log.impact.length = 0;
      const from = { x: (rnd() - 0.5) * 0.4, y: 0.12 + rnd() * 0.15, z: 0.15 + rnd() * 0.2 };
      const v = shotVelocity(from, HOOP.center, sim.physics.g);
      const e = () => 1 + (rnd() - 0.5) * 0.12;
      const b = launch(from, { x: v.x * e() + (rnd() - 0.5) * 0.08, y: v.y * e(), z: v.z * e() }, { x: rnd() * 40, y: (rnd() - 0.5) * 20, z: 0 });
      let through = 0, above = false;
      for (let t = 0; t < 2.2; t += 1 / 240) {
        sim.update(1 / 240);
        const d = Math.hypot(b.pos.x, b.pos.z - HOOP.center.z);
        if (b.pos.y > HOOP.center.y) above = d < HOOP.radius;
        else if (above && d < HOOP.radius && b.pos.y < HOOP.center.y - BALL.radius * 1.3) { through++; above = false; }
        else if (d > HOOP.radius) above = false;
      }
      expect(log.score.length).toBeLessThanOrEqual(1);
      expect(log.score.length).toBe(through);
      if (log.score.length) makes++;
      if (surfaces().includes('rim')) rim++;
      if (b.state === 'live' && b.pos.y > HOOP.center.y - 0.03 && b.restTime > 0.5) stuck++; // on the hoop; a ball in the stands is cleared by the game;
      sim.resetAll();
    }
    console.log(`random shots: ${makes}/400 made, ${rim} touched rim, ${stuck} stuck`);
    expect(makes).toBeGreaterThan(80); expect(makes).toBeLessThan(380); expect(stuck).toBe(0);
  }, 60000);
});

describe('net', () => {
  it('reacts, stays within stretch limits, releases the ball and settles', () => {
    launch({ x: 0, y: HOOP.center.y + 0.1, z: HOOP.center.z }, { x: 0, y: -1, z: 0 });
    let disp = 0, stretch = 0, inNet = 0;
    const b = sim.balls[0];
    run(3, () => { disp = Math.max(disp, sim.net.maxDisplacement()); stretch = Math.max(stretch, sim.net.maxStretch()); if (b.pos.y < HOOP.center.y && b.pos.y > HOOP.center.y - 0.08) inNet++; });
    console.log('net displacement mm', (disp * 1000).toFixed(1), 'stretch', stretch.toFixed(2), 'frames in net', inNet);
    expect(disp).toBeGreaterThan(0.004); expect(stretch).toBeLessThan(1.6); expect(inNet).toBeLessThan(30);
    expect(sim.net.maxDisplacement()).toBeLessThan(0.0005);
  });
  it('swings towards the entry direction', () => {
    const lean = (vx) => {
      sim.net.reset();
      launch({ x: -Math.sign(vx) * 0.03, y: HOOP.center.y + 0.06, z: HOOP.center.z }, { x: vx, y: -0.8, z: 0 });
      let m = 0;
      run(0.4, () => { let s = 0; for (let i = 72; i < 84; i++) s += sim.net.pos[i * 3]; s /= 12; if (Math.abs(s) > Math.abs(m)) m = s; });
      sim.resetAll();
      return m;
    };
    expect(lean(0.5)).toBeGreaterThan(0.001); expect(lean(-0.5)).toBeLessThan(-0.001);
  });
});

describe('arena scale', () => {
  it('keeps real-world fall time at every size', () => {
    for (const s of [0.5, 1, 2]) {
      sim.physics.setGravity(9.81, s);
      log.impact.length = 0;
      const drop = 0.2; // local metres
      launch({ x: 0.1, y: ARENA.floorY + BALL.radius + drop, z: 0.1 }, zero);
      const t0 = sim.time;
      run(1);
      const t = log.impact[0].t - t0;
      expect(t).toBeCloseTo(Math.sqrt((2 * drop * s) / 9.81), 1);
      sim.resetAll();
    }
  });
  it('a correct shot still scores at half and double size', () => {
    for (const s of [0.5, 1, 2]) {
      sim.physics.setGravity(9.81, s); log.score.length = 0;
      launch(start, shotVelocity(start, HOOP.center, sim.physics.g));
      run(2.5);
      expect(log.score.length).toBe(1);
      sim.resetAll();
    }
  });
});

describe('replenishment', () => {
  it('always refills the cradles through 200 straight shots', () => {
    sim.serving = true;
    run(1);
    for (let k = 0; k < 200; k++) {
      const b = sim.slots.find((s) => s.ball)?.ball;
      expect(b, `ball available on shot ${k}`).toBeTruthy();
      sim.grab(b, 'test'); sim.moveHeld(b, start, b.quat); run(0.05);
      sim.release(b, shotVelocity(start, { ...HOOP.center, x: (k % 5) * 0.02 - 0.04 }, sim.physics.g), zero);
      run(0.35);
    }
    run(1);
    expect(sim.slots.every((s) => s.ball)).toBe(true);
    expect(log.score.length).toBeGreaterThan(40);
  });
});

describe('board and ring only', () => {
  afterEach(() => { sim.physics.setRoomFloor(null); sim.setHoopOnly(false); sim.physics.setGravity(9.81, 1); });
  it('scores, lets misses fall away instead of bouncing, and brings a ball back', () => {
    sim.setHoopOnly(true, false); sim.serving = true; run(1);
    expect(sim.slots.length).toBe(1);
    const spot = { x: 0.1, y: -0.2, z: 0.9 }; sim.configure({ spawnAt: spot }); run(0.1);
    const waiting = sim.slots[0].ball; expect(waiting.pos.z).toBeCloseTo(spot.z, 3);
    const impacts = []; const off = sim.on('impact', (e) => impacts.push(e.surface));
    log.score.length = 0; sim.serving = false;
    launch(spot, shotVelocity(spot, HOOP.center, sim.physics.g)); run(2.5); expect(log.score.length).toBe(1);
    const b = launch({ x: 0, y: 0.1, z: 0.2 }, { x: 0.6, y: 1, z: -0.2 }); run(1.5);
    expect(b.state).toBe('pool'); expect(impacts.every((s) => s === 'rim' || s === 'board')).toBe(true); off();
    sim.setHoopOnly(false); sim.serving = true; run(1.5); expect(sim.slots.length).toBe(3);
    const c = launch({ x: 0, y: 0.2, z: 0.1 }, { x: 0, y: 0, z: 0 }); run(1.5); expect(c.pos.y).toBeGreaterThan(ARENA.floorY); // the floor is back
  });

  it('plays at real size: true dimensions, honest scoring, a floor to bounce on', () => {
    const K = REAL_SCALE, m = (x) => x / K; // real metres to arena units
    expect(BALL.radius * 2 * K).toBeCloseTo(0.24, 2); expect(HOOP.inner * 2 * K).toBeGreaterThan(0.44); expect(HOOP.inner * 2 * K).toBeLessThan(0.48);
    sim.setHoopOnly(true, false); sim.physics.setGravity(9.81, K); sim.configure({ maxSpeed: 12 });
    const floor = HOOP.center.y - m(1.6); sim.physics.setRoomFloor(floor);
    // A ball dropped from 1.8 m (measured to its underside) should come back to about 1.1 m or a little more.
    const d = launch({ x: 0.3, y: floor + m(1.8) + BALL.radius, z: 0.3 }, zero); let low = false, top = 0;
    run(1.6, () => { if (d.vel.y > 0) low = true; if (low) top = Math.max(top, (d.pos.y - BALL.radius - floor) * K); });
    expect(top).toBeGreaterThan(0.95); expect(top).toBeLessThan(1.5); run(2); expect(d.state).toBe('pool');
    let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), e = () => 1 + (rnd() - 0.5) * 0.08;
    let made = 0, stretch = 0; const speeds = [];
    for (let i = 0; i < 100; i++) {
      log.score.length = 0;
      const from = { x: m((rnd() - 0.5) * 1.2), y: HOOP.center.y - m(0.2 + rnd() * 0.5), z: HOOP.center.z + m(1.2 + rnd() * 1.2) }, v = shotVelocity(from, HOOP.center, sim.physics.g);
      speeds.push(Math.hypot(v.x, v.y, v.z) * K);
      const k = i < 10 ? () => 1 : e, b = launch(from, { x: v.x * k(), y: v.y * k(), z: v.z * k() }, { x: 8, y: 0, z: 0 });
      run(7, () => { stretch = Math.max(stretch, sim.net.maxStretch()); if (b.state !== 'pool' && b.pos.y <= floor) throw new Error(`below the floor: ${JSON.stringify([i, b.pos, b.vel, floor, b.landed])}`); });
      expect(log.score.length).toBeLessThanOrEqual(1); if (i < 10) expect(log.score.length, `perfect shot ${i}`).toBe(1);
      expect(b.state).toBe('pool'); made += log.score.length; sim.resetAll();
    }
    console.log(`real size: ${made}/100, speeds ${Math.min(...speeds).toFixed(1)}-${Math.max(...speeds).toFixed(1)} m/s, stretch ${stretch.toFixed(2)}, bounce ${top.toFixed(2)} m`);
    expect(made).toBeGreaterThan(40); expect(stretch).toBeLessThan(2);
  }, 60000);
});
