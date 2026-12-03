/**
 * Render quality presets and the logic that picks one. The game starts on the saved (or
 * highest) preset and steps down by itself if the device cannot hold a smooth frame rate;
 * the player can also cycle presets by hand.
 */
export const PRESETS = [
  { id: 'low', pixelRatio: 0.75, msaa: 0, bloom: false, vignette: true, shadows: 0 },
  { id: 'medium', pixelRatio: 1, msaa: 2, bloom: true, vignette: true, shadows: 1024 },
  // High is the desktop default: crisp, but without ambient occlusion (the single most expensive pass).
  { id: 'high', pixelRatio: 1.35, msaa: 2, bloom: true, vignette: true, shadows: 2048 },
  { id: 'ultra', pixelRatio: 2, supersample: 1.5, msaa: 4, bloom: true, vignette: true, shadows: 4096, ao: true },
];
const KEY = 'wreckline.quality';
const SLOW_FRAME = 1 / 42, WINDOW = 150;

export class Quality {
  constructor(onChange) {
    this.onChange = onChange;
    const forced = new URLSearchParams(location.search).get('quality');
    let saved = null;
    try { saved = localStorage.getItem(KEY); } catch { /* storage unavailable */ }
    const start = PRESETS.findIndex((p) => p.id === (forced || saved));
    // Handhelds start one step down: their screens are dense and their GPUs run hot.
    const handheld = window.matchMedia?.('(pointer: coarse)').matches;
    // Ultra is opt-in (key G or ?quality=ultra): it is meant for strong desktop GPUs and 4K screens.
    this.index = start >= 0 ? start : handheld ? 1 : 2;
    /** A hand-picked or forced preset is never overridden by the automatic step-down. */
    this.locked = !!forced;
    this.slow = 0;
  }

  get preset() { return PRESETS[this.index]; }

  set(index, byPlayer) {
    this.index = Math.max(0, Math.min(PRESETS.length - 1, index));
    this.slow = 0;
    if (byPlayer) { this.locked = true; try { localStorage.setItem(KEY, this.preset.id); } catch { /* ignore */ } }
    this.onChange(this.preset);
  }

  /** Player shortcut: low → medium → high → ultra → low. */
  cycle() { this.set((this.index + 1) % PRESETS.length, true); return this.preset.id; }

  /**
   * Feed every frame's duration. The renderer first trades resolution for speed on its own
   * (dynamic resolution); only when that is already at its floor (`floored`) does a sustained
   * run of slow frames drop a whole preset.
   */
  sample(dt, floored = true) {
    if (this.locked || this.index === 0 || !floored) { this.slow = 0; return; }
    this.slow = dt > SLOW_FRAME ? this.slow + 1 : Math.max(0, this.slow - 2);
    if (this.slow >= WINDOW) this.set(this.index - 1, false);
  }
}
