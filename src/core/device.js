const ua = globalThis.navigator?.userAgent ?? '';
/** The browser on a Quest shares a few gigabytes with the system and every other open app, so it gets lighter assets. */
export const HEADSET = /OculusBrowser|\bQuest\b/i.test(ua);
/** Devices that load the smaller court textures. */
export const SMALL = HEADSET || /Android|iPhone|iPad|Mobile/i.test(ua);
