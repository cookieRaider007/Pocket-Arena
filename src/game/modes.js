/**
 * Game modes. A mode receives simulation events and exposes what the scoreboard shows.
 * Adding a mode means adding a class here and a button in ui/pages.js.
 */
class Mode {
  constructor(game) { this.game = game; this.score = 0; this.streak = 0; this.made = 0; this.attempts = 0; this.best = 0; }
  start() {}
  update() {}
  onShot() { this.attempts++; }
  onMiss() { this.streak = 0; }
  onScore(e) {
    // A ball that rattled out, bounced and still dropped was already logged as a miss.
    if (!e.attempt) this.attempts++;
    this.made++; this.streak++; this.best = Math.max(this.best, this.streak);
    this.score += e.points;
    return { points: e.points, sub: caption(e, this.streak) };
  }
  get accuracy() { return this.attempts ? Math.min(1, this.made / this.attempts) : 0; }
}

export function caption(e, streak) {
  const tags = [];
  if (e.dunk) tags.push('DUNK'); else if (e.swish) tags.push('SWISH'); else if (e.bank) tags.push('BANK');
  if (streak >= 3) tags.push(`${streak} IN A ROW`);
  return tags.join('  ');
}

export class FreePlay extends Mode {
  static id = 'free';
  title = 'Free Play';
  board() { return { title: 'Free Play', left: ['Points', this.score], center: ['Streak', this.streak], right: ['Made', `${Math.round(this.accuracy * 100)}%`] }; }
}

export class ArcadeRush extends Mode {
  static id = 'rush';
  static LENGTH = 60;
  title = 'Arcade Rush';
  start() { this.phase = 'countdown'; this.time = 3; this.shown = 4; }
  update(dt) {
    const { game } = this;
    this.time -= dt;
    if (this.phase === 'countdown') {
      const n = Math.ceil(this.time);
      if (n < this.shown && n > 0) { this.shown = n; game.announce(String(n), 'beep'); }
      if (this.time <= 0) { this.phase = 'play'; this.time = ArcadeRush.LENGTH; this.shown = 11; game.announce('GO', 'go'); }
    } else if (this.phase === 'play') {
      const n = Math.ceil(this.time);
      if (n <= 10 && n < this.shown && n > 0) { this.shown = n; game.cue('beep', n <= 3 ? 1.25 : 1); }
      if (this.time <= 0) { this.phase = 'buzzer'; this.time = 1.6; game.cue('buzzer'); }
    } else if (this.phase === 'buzzer' && this.time <= 0) {
      // Shots released before the buzzer were allowed to land.
      this.phase = 'over'; game.finish(this);
    }
  }
  get live() { return this.phase === 'play' || this.phase === 'buzzer'; }
  onShot(e) { e.shot.late = this.phase !== 'play'; if (!e.shot.late) super.onShot(); }
  onMiss(e) { if (this.live && !e.shot.late) super.onMiss(); }
  onScore(e) {
    if (!this.live || e.shot.late || (this.phase === 'buzzer' && e.shot.kind === 'loose')) return null;
    const r = super.onScore(e);
    if (e.swish) { this.score += 1; r.points += 1; }
    if (this.phase === 'buzzer') r.sub = 'BUZZER BEATER';
    return r;
  }
  board() {
    const t = this.phase === 'countdown' ? ArcadeRush.LENGTH : this.phase === 'play' ? this.time : 0;
    return {
      title: 'Arcade Rush', left: ['Points', this.score], center: ['Time', t > 10 ? Math.ceil(t) : t.toFixed(1)], right: ['Best', this.game.store.stats.rushBest],
      accent: t <= 10 ? '#ff5a3c' : undefined,
    };
  }
}

export const MODES = { free: FreePlay, rush: ArcadeRush };
