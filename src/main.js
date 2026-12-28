import { App } from './app/App.js';
import { VERSION } from './core/layout.js';
import { XRSessionManager } from './xr/XRSessionManager.js';

const $ = (id) => document.getElementById(id);
const REASONS = {
  insecure: 'Mixed reality needs a secure address. Open this page over https.',
  'no-webxr': 'For mixed reality, open this page in the browser on your Meta Quest 3. You can still play here.',
  'no-ar': 'This device has no passthrough mixed reality. Open the page on your Meta Quest 3, or play here.',
  blocked: 'The browser blocked mixed reality. Allow it in the site permissions, then reload.',
};
const HELP = {
  natural: 'Grab a ball and swipe up to throw. Drag empty space to look around.',
  flick: 'Swipe up quickly through the ball on the tee.',
  assisted: 'Press a ball, drag to aim, let go to shoot.',
};

let app = null;
let errors = 0;

function problem(title, text, err, { go = true } = {}) {
  $('problem-title').textContent = title; $('problem-text').textContent = text;
  $('problem-detail').textContent = `Pocket Arena ${VERSION}\n${navigator.userAgent}\n${err?.stack ?? err ?? ''}`;
  $('problem-go').hidden = !go; $('problem').hidden = false; (go ? $('problem-go') : $('problem-reload')).focus();
}
$('problem-go').onclick = () => { $('problem').hidden = true; };
$('problem-reload').onclick = () => location.reload();
$('problem-reset').onclick = () => { try { const k = 'pocket-arena', d = JSON.parse(localStorage.getItem(k) ?? '{}'); delete d.settings; delete d.placement; localStorage.setItem(k, JSON.stringify(d)); } catch { /* storage blocked */ } location.reload(); };

function onError(err) {
  console.error(err);
  // A repeating per-frame error would otherwise trap someone inside a frozen headset view.
  if (++errors === 1 || errors === 30) { if (app?.inXR && errors >= 30) app.exitXR(); if (!app?.inXR || errors >= 30) problem('Something went wrong', 'Your progress is saved. Continue, or reload if the arena looks stuck.', err, { go: errors < 30 }); }
}
window.addEventListener('error', (e) => { if (e.error) onError(e.error); });
window.addEventListener('unhandledrejection', (e) => onError(e.reason));

function landing(show) {
  $('landing').classList.toggle('away', !show); $('landing').inert = !show; $('hud').hidden = show;
}

async function refreshSupport() {
  const s = await XRSessionManager.support(), b = $('enter');
  b.textContent = s.ok ? 'Enter mixed reality' : 'Mixed reality unavailable'; b.disabled = !s.ok;
  $('status').textContent = s.ok ? 'Sit comfortably with your desk in front of you. Hands and controllers both work.' : REASONS[s.reason];
  $('screen').classList.toggle('primary', !s.ok); b.classList.toggle('primary', s.ok);
}

async function boot() {
  $('version').textContent = `Version ${VERSION}`;
  try {
    app = await App.create($('stage'), (p) => { $('enter').textContent = `Loading ${Math.round(p * 100)}%`; });
  } catch (err) {
    const webgl = /webgl|context/i.test(String(err));
    problem(webgl ? '3D graphics are unavailable' : 'The arena could not load', webgl ? 'Turn on hardware acceleration in the browser, then reload.' : 'Check your connection and reload.', err, { go: false });
    console.error(err); return;
  }
  // Exposed for the developer console and the automated tests.
  window.pocketArena = app;
  $('screen').disabled = false;
  await refreshSupport();
  navigator.xr?.addEventListener?.('devicechange', refreshSupport);

  $('enter').onclick = async () => {
    $('enter').disabled = true; $('status').textContent = 'Starting mixed reality';
    try { await app.enterXR(); landing(false); } catch (err) {
      console.warn(err);
      $('status').textContent = err?.name === 'NotAllowedError' ? 'Permission was declined. Select Enter again and choose Allow.' : 'Mixed reality did not start. Close other immersive apps, then try again.';
    }
    $('enter').disabled = false;
  };
  app.onXREnd = () => { landing(true); refreshSupport(); };
  $('screen').onclick = () => { app.startScreen(); landing(false); help(); };
  $('hud-back').onclick = () => { app.stopScreen(); landing(true); };
  $('hud-menu').onclick = () => app.toggleMenu();
  let shown = '';
  const help = () => { const k = app.store.settings.mode; if (k !== shown) { shown = k; $('hud-help').textContent = HELP[k]; } };
  setInterval(help, 400);

  const canvas = $('stage');
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault(); app.paused = true; app.exitXR();
    problem('The graphics were interrupted', 'The headset took graphics memory back. Reload to carry on, your progress is saved.', 'webglcontextlost');
  });
  canvas.addEventListener('webglcontextrestored', () => { $('problem').hidden = true; app.paused = !app.desktop.enabled; app.rebuildEnvironment(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { app.store.save(true); if (!app.inXR) app.audio.suspend(); } else if (app.audio.ctx) app.audio.unlock(); });
  window.addEventListener('pagehide', () => app.store.save(true));
}
boot();
