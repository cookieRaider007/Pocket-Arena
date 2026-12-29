/**
 * Arena layout in arena-local metres at scale 1.
 *
 * Origin: centre of the underside of the plinth (the point that rests on your desk).
 * +Y is up, +Z points at the player, the hoop is at -Z.
 * Rendering, physics, scoring and input all read from this one file, so what you
 * see is always what the ball hits.
 */
export const VERSION = '0.3.2';

/** Arena scale at which the ball is 24 cm across: the ring, net and board then have real dimensions too. */
export const REAL_SCALE = 6.7;

/** Scale at which the ball is 14 cm across and fills an open hand, so you can see it while you shoot from the palm. */
export const HAND_SIZE = 4;

/** Baskets in a row that set off the celebration, and again at every multiple. */
export const HOT_STREAK = 5;

export const ARENA = {
  width: 0.70,
  depth: 0.45,
  floorY: 0.032, // top of the hardwood
  minScale: 0.5,
  maxScale: REAL_SCALE,
  courtScale: 2.2, // beyond this (1.5 m wide) the court no longer fits a room, so only board and ring remain
};

/** Physics step in seconds, and air drag on a ball. Aim maths uses both so predictions match the simulation. */
export const STEP = 1 / 240;
export const DRAG = 0.04;

export const BALL = { radius: 0.018, mass: 0.012 };
/** How far a scale is on the way from miniature (0) to real size (1). */
export const realness = (scale) => Math.min(1, Math.max(0, (scale - 1) / (REAL_SCALE - 1)));
/** Height of a ball's centre above the ring it rests on. */
export const seat = (ring) => Math.sqrt(BALL.radius ** 2 - ring ** 2) - 0.0012;

const rimR = 0.0365; // centre line of the tube
const rimTube = 0.0016;
const rimY = ARENA.floorY + 0.24;
const rimZ = -0.1;
const boardFace = rimZ - rimR - rimTube - 0.01;

export const HOOP = {
  center: { x: 0, y: rimY, z: rimZ },
  radius: rimR,
  tube: rimTube,
  inner: rimR - rimTube,
  segments: 48,
};

export const BOARD = {
  faceZ: boardFace,
  width: 0.25,
  height: 0.15,
  thickness: 0.006,
  bottomY: rimY - 0.018,
};
BOARD.centerY = BOARD.bottomY + BOARD.height / 2;
BOARD.centerZ = BOARD.faceZ - BOARD.thickness / 2;

export const SCOREBOARD = { width: 0.21, height: 0.066, depth: 0.018, y: BOARD.bottomY + BOARD.height + 0.045, z: BOARD.faceZ - 0.02 };

export const SUPPORT = {
  pole: { x: 0, z: -0.205, w: 0.018, d: 0.018, top: BOARD.centerY },
  base: { w: 0.075, h: 0.05, d: 0.034, z: -0.2 },
};

/** Regulation half-court dimensions multiplied by this give the painted markings. */
export const COURT_SCALE = 0.025;
const k = COURT_SCALE;
export const COURT = {
  halfWidth: 7.62 * k,
  baselineZ: rimZ - 1.6 * k,
  halfCourtZ: rimZ - 1.6 * k + 14.325 * k,
  keyHalfWidth: 2.44 * k,
  freeThrowZ: rimZ - 1.6 * k + 5.8 * k,
  circleR: 1.83 * k,
  threeR: 7.24 * k,
  threeCornerX: 6.7 * k,
  restrictedR: 1.22 * k,
  line: 0.0016,
  floorHalfWidth: 0.23, // extent of the hardwood slab
};

export const LED = { x: 0.226, h: 0.022, t: 0.006, z0: -0.2, z1: 0.085 };

export const STANDS = { x0: 0.236, x1: 0.342, z0: -0.2, z1: 0.085, rows: 4, rowH: 0.0155 };

/** Side of the arena: +1 right-handed, -1 left-handed. Cradles hold ready balls. */
export const DISPENSER = {
  x: 0.288, z: 0.128, w: 0.112, d: 0.046, h: 0.1,
  cradles: [-0.041, 0, 0.041],
  cradleZ: 0.19,
  cradleY: ARENA.floorY + 0.012,
  ringY: ARENA.floorY + 0.0185, ringR: 0.0125,
};

export const FLICK_TEE = { x: 0, y: ARENA.floorY + 0.1, z: 0.195, ringY: ARENA.floorY + 0.0865, ringR: 0.0115 };
export const FLOAT_SPAWN = { x: 0.1, y: ARENA.floorY + 0.17, z: 0.3 };

export const MENU_BUTTON = { x: -0.285, y: ARENA.floorY + 0.006, z: 0.19, r: 0.015 };
