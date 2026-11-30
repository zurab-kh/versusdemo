/**
 * Game audio. Recorded-quality samples (engine and tyre loops, weapons, impacts, stingers,
 * music) come from the asset store; small UI blips are synthesised. Every call is safe before
 * the first user gesture and when a sample is missing — it simply stays silent.
 */
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.raw = new Map();       // name → encoded ArrayBuffer
    this.buffers = new Map();   // name → decoded AudioBuffer
    this.loops = {};
    this.lastPlayed = new Map();
    this.wasBoosting = false;
    /** Player-set levels, 0..1, remembered between sessions. */
    this.volume = { music: 0.6, sfx: 0.8 };
    try { Object.assign(this.volume, JSON.parse(localStorage.getItem('wreckline.volume')) || {}); } catch { /* defaults */ }
  }

  /** kind: 'music' | 'sfx', value 0..1. */
  setVolume(kind, value) {
    this.volume[kind] = Math.max(0, Math.min(1, value));
    try { localStorage.setItem('wreckline.volume', JSON.stringify(this.volume)); } catch { /* ignore */ }
    this.applyVolume();
  }

  applyVolume() {
    if (!this.ctx) return;
    this.sfx.gain.value = this.volume.sfx * 1.25;
    this.musicGain.gain.value = this.volume.music * 0.42;
  }

  /** Hand over the encoded samples loaded by the AssetStore. */
  setSamples(samples) { this.raw = samples; if (this.ctx) this.decodeAll(); } // safe to call again as more arrive

  /** Must be called from a user gesture (browser autoplay policy). */
  unlock() {
    if (this.ctx) { this.ctx.resume(); return; }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = this.ctx = new Ctx();
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.85;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -14; limiter.ratio.value = 6;
    this.master.connect(limiter).connect(ctx.destination);
    this.sfx = ctx.createGain(); this.sfx.gain.value = 1; this.sfx.connect(this.master);
    this.musicGain = ctx.createGain(); this.musicGain.gain.value = 0.26; this.musicGain.connect(this.master);

    const len = ctx.sampleRate;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.applyVolume();
    this.decodeAll();
  }

  decodeAll() {
    for (const [name, encoded] of this.raw) {
      if (this.buffers.has(name)) continue;
      this.buffers.set(name, null);
      // decodeAudioData detaches its input, so decode a copy and keep the original.
      this.ctx.decodeAudioData(encoded.slice(0)).then((buffer) => {
        this.buffers.set(name, buffer);
        if (name === 'engine') this.startLoop('engine', this.sfx, 0);
        if (name === 'skid') this.startLoop('skid', this.sfx, 0);
        if (name === 'music') this.startLoop('music', this.musicGain, 1);
      }).catch(() => {});
    }
  }

  startLoop(name, destination, volume) {
    if (this.loops[name]) return;
    const source = this.ctx.createBufferSource();
    source.buffer = this.buffers.get(name);
    source.loop = true;
    const gain = this.ctx.createGain();
    gain.gain.value = volume;
    source.connect(gain).connect(destination);
    source.start();
    this.loops[name] = { source, gain };
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.85;
    return this.muted;
  }

  /** One-shot sample. `gap` (ms) rate-limits rapid repeats of the same sound. */
  play(name, volume = 1, rate = 1, gap = 0) {
    const buffer = this.ctx && this.buffers.get(name);
    if (!buffer || volume < 0.03) return false;
    const now = performance.now();
    if (gap && now - (this.lastPlayed.get(name) || 0) < gap) return true;
    this.lastPlayed.set(name, now);
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    const gain = this.ctx.createGain();
    gain.gain.value = Math.min(1.2, volume);
    source.connect(gain).connect(this.sfx);
    source.start();
    return true;
  }

  /** Continuous driving sounds for the local car. slip: 0..1 tyre scrub. */
  engine(speedRatio, throttle, boosting, active, slip = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, engine = this.loops.engine, skid = this.loops.skid;
    if (engine) {
      engine.source.playbackRate.setTargetAtTime(0.62 + speedRatio * 0.95 + (throttle > 0 ? 0.08 : 0) + (boosting ? 0.18 : 0), t, 0.09);
      engine.gain.gain.setTargetAtTime(active ? 0.2 + speedRatio * 0.22 + (throttle > 0 ? 0.06 : 0) : 0, t, 0.12);
    }
    if (skid) {
      skid.source.playbackRate.setTargetAtTime(0.85 + slip * 0.3, t, 0.1);
      skid.gain.gain.setTargetAtTime(active ? Math.min(0.5, slip * 0.6) : 0, t, 0.08);
    }
    if (boosting && !this.wasBoosting && active) this.play('nitro', 0.7);
    this.wasBoosting = boosting;
  }

  // ── Synth helpers for UI blips and fallbacks ──────────────────────────────

  burst({ type = 'bandpass', freq = 1200, q = 1, dur = 0.1, gain = 0.3, slide = 1 }) {
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noise;
    src.playbackRate.value = 0.7 + Math.random() * 0.6;
    const filter = ctx.createBiquadFilter(); filter.type = type; filter.Q.value = q;
    filter.frequency.setValueAtTime(freq, t);
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, freq * slide), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(filter).connect(g).connect(this.sfx);
    src.start(t, Math.random() * 0.5, dur + 0.05);
  }

  tone(freq, dur, gain = 0.15, type = 'sine', slideTo = freq, delay = 0) {
    const ctx = this.ctx, t = ctx.currentTime + delay;
    const osc = ctx.createOscillator(); osc.type = type;
    osc.frequency.setValueAtTime(freq, t); osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(this.sfx);
    osc.start(t); osc.stop(t + dur + 0.02);
  }

  // ── Game events. volume is a 0..1 distance attenuation from the caller ────

  shot(volume, gun = 'vulcan') {
    if (!this.ctx) return;
    if (gun === 'scatter') { this.play('shotgun', 0.75 * volume, 0.95 + Math.random() * 0.1, 240); return; }
    if (gun === 'rail') { this.play('rail', 0.85 * volume, 0.96 + Math.random() * 0.08, 200); return; }
    if (gun === 'cannon') { this.play('cannon', 0.7 * volume, 0.94 + Math.random() * 0.12, 120); return; }
    if (!this.play('shot', 0.5 * volume, 0.9 + Math.random() * 0.22, 55) && volume > 0.03) this.burst({ freq: 1900, dur: 0.07, gain: 0.2 * volume, slide: 0.4 });
  }
  explosion(volume) {
    if (!this.ctx) return;
    if (!this.play('explosion', 1.1 * volume, 0.85 + Math.random() * 0.3) && volume > 0.03) this.burst({ type: 'lowpass', freq: 900, dur: 0.7, gain: 0.7 * volume, slide: 0.08 });
  }
  rocket(volume) { if (this.ctx) this.play('rocket', 0.8 * volume, 0.95 + Math.random() * 0.1); }
  crash(volume) { if (this.ctx) this.play('crash', 0.9 * volume, 0.9 + Math.random() * 0.2, 120); }
  hit() { if (this.ctx && !this.play('ricochet', 0.32, 0.85 + Math.random() * 0.4, 90)) this.tone(880, 0.05, 0.08, 'square', 660); }
  hurt() { if (this.ctx) this.burst({ type: 'lowpass', freq: 500, dur: 0.12, gain: 0.3, slide: 0.3 }); }
  zap(volume) { if (this.ctx) this.play('zap', 0.6 * volume, 0.9 + Math.random() * 0.2, 80); }
  pickup() { if (this.ctx && !this.play('pickup', 0.7)) this.tone(660, 0.1, 0.15, 'triangle'); }
  levelUp() { if (this.ctx && !this.play('levelup', 0.7)) [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.18, 0.14, 'triangle', f, i * 0.07)); }
  upgrade() { if (this.ctx) { this.tone(392, 0.12, 0.15, 'sawtooth', 784); this.tone(1175, 0.25, 0.1, 'triangle', 1175, 0.1); } }
  beep(final) { if (this.ctx) this.tone(final ? 880 : 440, final ? 0.5 : 0.14, 0.22, 'square'); }
  click() { if (this.ctx) this.tone(700, 0.04, 0.08, 'square', 500); }
  coin() { if (this.ctx && !this.play('win', 0.8)) { this.tone(1318, 0.08, 0.14, 'square'); this.tone(1760, 0.3, 0.14, 'square', 1760, 0.07); } }
  lose() { if (this.ctx) this.tone(300, 0.5, 0.15, 'sawtooth', 110); }
}
