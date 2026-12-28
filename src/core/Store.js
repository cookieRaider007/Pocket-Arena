import { HAND_SIZE, VERSION } from './layout.js';

const KEY = 'pocket-arena';
const SCHEMA = 1;

export const DEFAULTS = {
  schema: SCHEMA, version: VERSION,
  settings: {
    mode: 'natural',        // natural | flick | assisted
    sensitivity: 1, limit: 5, assist: 0.65, flickAssist: 0.55, trajectory: true, gravity: 7.5,
    hold: 'fingers', heldBall: 'through', guide: false, arena: 'full', // arena: full | hoop; hold: fingers | palm
    hand: 'right', gripEase: 1, menuWindow: 0.5, handView: 'real', collisions: true,
    spawn: 'cradle', respawn: 0.45, onTable: true,
    master: 0.8, effects: 1, crowd: 0.6, ui: 0.7, mute: false,
    preset: 'balanced', fps: 72, resolution: 1, foveation: 0.6, reflections: true, celebrate: true, depth: false, dev: false, tuned: false,
  },
  placement: { scale: 1, height: null, distance: 0.68, yaw: 0, ringDistance: null, ringHeight: null, ballSpot: null, anchor: null, locked: true },
  stats: { made: 0, attempts: 0, swishes: 0, points: 0, bestStreak: 0, longest: 0, rushBest: 0, rushGames: 0, playSeconds: 0 },
};

export const PRESETS = {
  performance: { resolution: 0.85, foveation: 1, reflections: false },
  balanced: { resolution: 1, foveation: 0.6, reflections: true },
  quality: { resolution: 1.2, foveation: 0.25, reflections: true },
};

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

/** Fill gaps from defaults and drop values of the wrong type, so old or damaged saves still load. */
export function mergeSave(def, saved) {
  if (!isObj(def)) return saved === undefined || (def !== null && saved !== null && typeof saved !== typeof def) || (typeof saved === 'number' && !Number.isFinite(saved)) ? def : saved;
  const out = {};
  for (const k of Object.keys(def)) out[k] = mergeSave(def[k], isObj(saved) ? saved[k] : undefined);
  return out;
}

/** Start a headset on the lightest preset once. Anyone who picks another preset afterwards keeps it. */
export function tuneForHeadset(settings) {
  if (settings.tuned) return;
  settings.tuned = true;
  if (settings.preset === 'balanced') Object.assign(settings, PRESETS.performance, { preset: 'performance' });
}

export class Store {
  constructor(storage = globalThis.localStorage) {
    this.storage = storage;
    let raw = null;
    try { raw = JSON.parse(storage?.getItem(KEY) ?? 'null'); } catch { /* unreadable save: start clean */ }
    const d = mergeSave(structuredClone(DEFAULTS), raw);
    // 0.1.1 grew the ball alone. Now everything grows together, so carry that size over to the whole arena.
    const old = raw?.settings?.ballSize;
    if (typeof old === 'number' && old > 1 && old <= 1.5) d.placement.scale *= old;
    if (typeof old === 'number' && d.settings.hold === 'palm') d.placement.scale = Math.max(d.placement.scale, HAND_SIZE);
    d.schema = SCHEMA; d.version = VERSION;
    this.settings = d.settings; this.placement = d.placement; this.stats = d.stats;
    this.timer = 0;
  }
  /** Writes are batched; pass true to flush now. */
  save(now = false) {
    clearTimeout(this.timer);
    const write = () => {
      try { this.storage?.setItem(KEY, JSON.stringify({ schema: SCHEMA, version: VERSION, settings: this.settings, placement: this.placement, stats: this.stats })); } catch { /* private mode or full: play on without saving */ }
    };
    if (now) write(); else this.timer = setTimeout(write, 400);
  }
  resetSettings() { Object.assign(this.settings, structuredClone(DEFAULTS.settings)); this.save(true); }
}
