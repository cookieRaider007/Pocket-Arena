import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace } from 'three';

export const FONT = '"Barlow Condensed", "Roboto Condensed", "Arial Narrow", sans-serif';

function canvasTexture(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearMipmapLinearFilter; texture.magFilter = LinearFilter; texture.anisotropy = 4;
  return { canvas, ctx: canvas.getContext('2d'), texture };
}

/** Punch the gaps between LEDs so panels read as real hardware up close. */
function ledMask(ctx, w, h, pitch) {
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = '#5a5a5a';
  for (let x = 0; x < w; x += pitch) ctx.fillRect(x, 0, 1.1, h);
  for (let y = 0; y < h; y += pitch) ctx.fillRect(0, y, w, 1.1);
  ctx.restore();
}

// All brands are fictional.
const ADS = [
  ['HALFTIME COFFEE', '#ffb867', '#1c0f05'], ['NORTHPAW SNEAKERS', '#f6efdf', '#0b2a33'], ['LUMEN AUDIO', '#8fe3e6', '#06161a'],
  ['BRASS & MAPLE CO.', '#e6b35c', '#171008'], ['TALLBOY SODA', '#ff8a5c', '#220a04'], ['QUIET MILE RUNNING', '#dfe9ec', '#132026'],
];

/** One scrolling strip shared by every courtside board. */
export class LedStrip {
  constructor() {
    const W = 2048, H = 64;
    const { ctx, texture } = canvasTexture(W, H);
    const seg = W / ADS.length;
    ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
    ADS.forEach(([t, fg, bg], i) => {
      ctx.fillStyle = bg; ctx.fillRect(i * seg, 0, seg + 1, H);
      ctx.fillStyle = fg; ctx.font = `700 44px ${FONT}`; ctx.fillText(t, (i + 0.5) * seg, H / 2 + 3);
      ctx.fillRect(i * seg, 12, 3, H - 24);
    });
    ledMask(ctx, W, H, 4);
    texture.wrapS = RepeatWrapping;
    this.texture = texture;
  }
  update(dt) { this.texture.offset.x = (this.texture.offset.x + dt * 0.022) % 1; }
}

/** Scoreboard face. Redraws only when something it shows has changed. */
export class ScoreboardFace {
  constructor() {
    Object.assign(this, canvasTexture(1024, 320));
    this.key = '';
  }
  /** @param {{title, left:[label,value], center:[label,value], right:[label,value], accent?:string}} s */
  set(s) {
    const key = JSON.stringify(s);
    if (key === this.key) return;
    this.key = key;
    const { ctx, canvas: { width: W, height: H } } = this;
    ctx.fillStyle = '#07090b'; ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#7fb6bd'; ctx.font = `700 40px ${FONT}`; ctx.fillText(s.title.toUpperCase(), W / 2, 50);
    ctx.fillStyle = '#16323a'; ctx.fillRect(40, 66, W - 80, 3); ctx.fillRect(W / 3, 92, 3, H - 124); ctx.fillRect((W * 2) / 3, 92, 3, H - 124);
    [s.left, s.center, s.right].forEach(([label, value], i) => {
      const x = (W * (i * 2 + 1)) / 6, v = String(value);
      ctx.fillStyle = i === 1 && s.accent ? s.accent : '#ffb347';
      ctx.font = `700 ${v.length > 4 ? 128 : 168}px ${FONT}`; ctx.fillText(v, x, 236);
      ctx.fillStyle = '#c9d4d6'; ctx.font = `700 36px ${FONT}`; ctx.fillText(label.toUpperCase(), x, 290);
    });
    ledMask(ctx, W, H, 4);
    this.texture.needsUpdate = true;
  }
}

/** Baskets made, lit on the glass above the target square. Shown with or without the scoreboard. */
export class BasketCount {
  constructor() {
    Object.assign(this, canvasTexture(384, 192));
    this.count = -1;
  }
  /** @returns {boolean} whether the count went up */
  set(count) {
    if (count === this.count) return false;
    const up = count > this.count && this.count >= 0; this.count = count;
    const { ctx, canvas: { width: W, height: H } } = this, x = W / 2;
    ctx.clearRect(0, 0, W, H);
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(6,14,17,.8)';
    ctx.font = `700 156px ${FONT}`; ctx.lineWidth = 14; ctx.strokeText(count, x, 130); ctx.fillStyle = '#ffb347'; ctx.fillText(count, x, 130);
    ctx.font = `700 38px ${FONT}`; ctx.letterSpacing = '5px'; ctx.lineWidth = 9; ctx.strokeText('BASKETS', x + 2, 176); ctx.fillStyle = '#f4f6f5'; ctx.fillText('BASKETS', x + 2, 176); ctx.letterSpacing = '0px';
    this.texture.needsUpdate = true;
    return up;
  }
}

/** Static engraved or printed label. */
export function labelTexture(text, { w = 512, h = 128, bg = '#c8963e', fg = '#2a1a08', size = 70, spacing = '8px' } = {}) {
  const { ctx, texture } = canvasTexture(w, h);
  if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h); }
  ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `700 ${size}px ${FONT}`; ctx.letterSpacing = spacing; ctx.fillText(text, w / 2, h / 2 + size * 0.05);
  return texture;
}
