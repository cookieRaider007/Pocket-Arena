import { Emitter } from '../core/Emitter.js';

const withTimeout = (p, ms) => Promise.race([p, new Promise((_, r) => { setTimeout(() => r(new Error('timeout')), ms); })]);

/**
 * Session lifecycle and optional features. Everything beyond an immersive-ar session with
 * a reference space is optional: if a feature is missing or refused, play goes on without it.
 *
 * Events: start, end, visibility, reset
 */
export class XRSessionManager extends Emitter {
  constructor(renderer) {
    super();
    this.renderer = renderer; this.session = null; this.busy = false;
    this.features = []; this.anchor = null; this.planeKey = '';
  }

  static async support() {
    if (!window.isSecureContext) return { ok: false, reason: 'insecure' };
    if (!navigator.xr) return { ok: false, reason: 'no-webxr' };
    try { return (await withTimeout(navigator.xr.isSessionSupported('immersive-ar'), 5000)) ? { ok: true } : { ok: false, reason: 'no-ar' }; } catch { return { ok: false, reason: 'blocked' }; }
  }

  /** Call directly from a click handler. */
  async enter({ resolution, foveation, fps, depth }) {
    if (this.session || this.busy) return;
    this.busy = true;
    let session = null;
    try {
      const xr = this.renderer.xr;
      xr.setFramebufferScaleFactor(resolution); xr.setFoveation(foveation);
      const optional = ['hand-tracking', 'anchors', 'plane-detection', 'layers'];
      const init = { requiredFeatures: ['local-floor'], optionalFeatures: optional };
      if (depth) { optional.push('depth-sensing'); init.depthSensing = { usagePreference: ['gpu-optimized'], dataFormatPreference: ['unsigned-short', 'luminance-alpha', 'float32'] }; }
      try { session = await navigator.xr.requestSession('immersive-ar', init); } catch (err) {
        if (err?.name === 'NotAllowedError' || err?.name === 'InvalidStateError') throw err;
        console.warn('Full feature request refused, retrying with the essentials', err);
        session = await navigator.xr.requestSession('immersive-ar', { optionalFeatures: ['local-floor', 'hand-tracking', 'layers'] });
      }
      this.session = session;
      this.features = [...(session.enabledFeatures ?? [])];
      session.addEventListener('end', () => this.#ended(session), { once: true });
      session.addEventListener('visibilitychange', () => this.emit('visibility', session.visibilityState));
      xr.setReferenceSpaceType('local-floor');
      try { await xr.setSession(session); } catch (err) {
        if (this.session !== session) throw err;
        console.warn('local-floor unavailable, using local', err);
        xr.setReferenceSpaceType('local'); await xr.setSession(session);
        this.noFloor = true;
      }
      xr.getReferenceSpace()?.addEventListener?.('reset', () => this.emit('reset'));
      this.setFrameRate(fps);
      this.emit('start', session);
    } catch (err) {
      try { await session?.end(); } catch { /* already gone */ }
      this.session = null;
      throw err;
    } finally { this.busy = false; }
  }

  #ended(session) {
    if (this.session !== session) return;
    this.session = null; this.anchor = null; this.features = []; this.planeKey = ''; this.noFloor = false;
    this.emit('end');
  }

  async exit() { try { await this.session?.end(); } catch { /* already ending */ } }

  setFrameRate(fps) {
    const s = this.session, rates = s?.supportedFrameRates;
    if (!s?.updateTargetFrameRate || !rates?.length) return;
    const best = [...rates].filter((r) => r <= fps + 0.5).sort((x, y) => y - x)[0];
    if (best) s.updateTargetFrameRate(best).catch(() => {});
  }

  // ------------------------------------------------------------- anchors

  async restoreAnchor(uuid) {
    if (!uuid || !this.session?.restorePersistentAnchor) return false;
    try { this.anchor = await withTimeout(this.session.restorePersistentAnchor(uuid), 3000); return true; } catch { return false; }
  }

  /** @returns {Promise<string|null>} a persistent id when the browser supports one */
  async setAnchor(frame, position, quaternion) {
    if (!this.features.includes('anchors') || !frame?.createAnchor) return null;
    try {
      const pending = frame.createAnchor(new XRRigidTransform({ x: position.x, y: position.y, z: position.z }, { x: quaternion.x, y: quaternion.y, z: quaternion.z, w: quaternion.w }), this.renderer.xr.getReferenceSpace());
      this.clearAnchor();
      const token = (this.anchorToken = {});
      const anchor = await pending;
      if (this.anchorToken !== token) { anchor.delete?.(); return null; } // moved again meanwhile
      this.anchor = anchor;
      return anchor.requestPersistentHandle ? await anchor.requestPersistentHandle().catch(() => null) : null;
    } catch (e) { console.warn('Anchor unavailable', e); return null; }
  }

  clearAnchor(oldId) {
    this.anchorToken = null;
    try { this.anchor?.delete?.(); } catch { /* already removed */ }
    this.anchor = null;
    if (oldId) this.session?.deletePersistentAnchor?.(oldId)?.catch?.(() => {});
  }

  anchorPose(frame) {
    if (!this.anchor || !frame) return null;
    try { return frame.getPose(this.anchor.anchorSpace, this.renderer.xr.getReferenceSpace())?.transform ?? null; } catch { this.anchor = null; return null; }
  }

  // ------------------------------------------------------------- surfaces

  /** Horizontal planes as world-space rectangles. */
  readPlanes(frame) {
    const out = [], set = frame?.detectedPlanes;
    if (!set) return out;
    const ref = this.renderer.xr.getReferenceSpace();
    for (const p of set) {
      if (p.orientation && p.orientation.toLowerCase() !== 'horizontal') continue;
      if (/ceiling/i.test(p.semanticLabel ?? '')) continue;
      const pose = frame.getPose(p.planeSpace, ref);
      if (!pose) continue;
      const m = pose.transform.matrix, r = { y: m[13], minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity, label: p.semanticLabel ?? '' };
      for (const v of p.polygon) {
        const x = m[0] * v.x + m[8] * v.z + m[12], z = m[2] * v.x + m[10] * v.z + m[14];
        r.minX = Math.min(r.minX, x); r.maxX = Math.max(r.maxX, x); r.minZ = Math.min(r.minZ, z); r.maxZ = Math.max(r.maxZ, z);
      }
      out.push(r);
    }
    return out;
  }
}
