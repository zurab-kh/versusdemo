import * as THREE from 'three';
import { SkidMarks } from './SkidMarks.js';
import { Flipbook } from './Flipbook.js';
import { Particles } from './Particles.js';
import { Streaks } from './Streaks.js';
import { Debris } from './Debris.js';
import { Thrusters, NITRO, MOTOR } from './Thruster.js';
import { glowTexture } from '../textures.js';

const rnd = (spread) => (Math.random() - 0.5) * spread;

/**
 * Every combat visual in one place: bullet streaks, muzzle and impact flashes, lightning,
 * layered explosions (fireball, smoke, sparks, debris, shockwave, light, scorch) and the
 * smoke/fire that tells you how hurt a car is.
 */
export class Effects {
  constructor(scene, assets, track = null) {
    this.track = track;
    this.yo = 0;
    // Sparks and fire are rendered well above white so the bloom pass makes them glow.
    this.sparks = new Particles(scene, { capacity: 4200, gain: 3.2 });
    this.lastBlast = 0;
    // Painted effect sheets, played frame by frame.
    const sheet = (name) => assets.texture(name);
    this.booms = new Flipbook(scene, sheet('fxExplosion'), 4, 4, { mode: 'lum', gain: 2.6, capacity: 40, order: 5 });
    this.hits = new Flipbook(scene, sheet('fxImpact'), 4, 4, { mode: 'add', gain: 3.2, capacity: 90, order: 5 });
    this.puffs = new Flipbook(scene, sheet('fxSmoke'), 4, 4, { mode: 'mask', capacity: 360, order: 3 });
    this.flashes = new Flipbook(scene, sheet('fxMuzzle'), 4, 2, { mode: 'add', gain: 3.4, capacity: 70, order: 5 });
    this.plumes = new Flipbook(scene, sheet('fxPlume'), 4, 2, { mode: 'add', gain: 3, capacity: 60, order: 5 });
    this.beams = new Flipbook(scene, sheet('fxBeam'), 1, 4, { mode: 'add', gain: 3.2, capacity: 24, order: 5 });
    this.books = [this.booms, this.hits, this.puffs, this.flashes, this.plumes, this.beams];
    this.flames = new Particles(scene, { capacity: 1100, mode: 'fire', texture: assets.texture('vfxFire'), gain: 2.1 });
    this.smoke = new Particles(scene, { capacity: 900, mode: 'smoke', texture: assets.texture('vfxSmoke') });
    this.streaks = new Streaks(scene);
    this.debris = new Debris(scene, assets.texture('vfxScorch'));
    this.skids = new SkidMarks(scene);
    // Procedural engine flames: nitro afterburners and rocket motors, rebuilt every frame.
    const glow = glowTexture();
    this.nitroJets = new Thrusters(scene, NITRO, 24, glow);
    this.motors = new Thrusters(scene, MOTOR, 32, glow);
    this.shake = 0;
    /** 0..1 white-out requested by a close blast; the HUD fades it. */
    this.flash = 0;

    this.rings = [];
    const shock = assets.texture('fxShock');
    const ringGeo = shock ? new THREE.PlaneGeometry(2.1, 2.1).rotateX(-Math.PI / 2) : new THREE.RingGeometry(0.93, 1, 56).rotateX(-Math.PI / 2);
    for (let i = 0; i < 8; i++) {
      const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ map: shock, color: 0xffb060, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      ring.visible = false; ring.userData.life = 0;
      scene.add(ring); this.rings.push(ring);
    }
    this.lights = [];
    for (let i = 0; i < 3; i++) {
      const light = new THREE.PointLight(0xffa040, 0, 110, 1.5);
      light.userData.life = 0;
      scene.add(light); this.lights.push(light);
    }
    this.ringCursor = 0; this.lightCursor = 0;
  }

  setViewport(height) { for (const p of [this.sparks, this.flames, this.smoke, this.nitroJets, this.motors]) p.setViewport(height); }

  /** Engine flames are drawn fresh each frame: cars and rockets add theirs between these two calls. */
  beginFrame(time) { if (this.holdFlames) return; this.nitroJets.begin(time); this.motors.begin(time); }
  endFrame() { this.nitroJets.end(); this.motors.end(); }

  ring(x, z, size, color, duration = 0.45, y = 0.3) {
    const ring = this.rings[this.ringCursor++ % this.rings.length];
    ring.position.set(x, y + this.yo, z);
    ring.material.color.setHex(color);
    Object.assign(ring.userData, { life: duration, duration, size });
    ring.visible = true;
  }

  light(x, y, z, color, power, duration = 0.3) {
    const light = this.lights[this.lightCursor++ % this.lights.length];
    light.position.set(x, y + this.yo, z);
    light.color.setHex(color);
    Object.assign(light.userData, { life: duration, duration, power });
  }

  // ── Gunfire ───────────────────────────────────────────────────────────────

  /**
   * One round from a primary gun, from the muzzle (x1, y1, z1) to where it stopped.
   * Every tracer is two streaks: a needle-thin white-hot core and a wider coloured glow, both
   * far brighter than white so the bloom pass turns them into real tracer fire.
   */
  shot(x1, z1, x2, z2, color, hit, mine, gun = 'vulcan', y1 = 1.25) {
    // The muzzle height comes in absolute; the far end sits on the road where the round stops.
    this.abs();
    const g2 = this.groundAt(x2, z2);
    const y2 = g2 + 1.1, dx = x2 - x1, dz = z2 - z1, len = Math.hypot(dx, dz) || 1, ux = dx / len, uz = dz / len;
    const s = this.streaks;
    // Level of detail: rivals fighting far down the road are a thin line of tracer, not a show.
    const far = mine ? 0 : this.distance(x1, z1);
    if (far > 170) return;
    if (far > 80) {
      s.bullet(x1, y1, z1, x2, y2, z2, gun === 'rail' ? RAIL : TRACER, gun === 'rail' ? 0.5 : 0.3, 480, 12, 1.6);
      if (hit && Math.random() < 0.5) this.sparks.spawn(x2, y2, z2, 0, 0, 0, 0.07, 3, 1, 0.8, 0.5);
      return;
    }
    const now = performance.now();

    if (gun === 'rail') {
      // A standing lance of light: blinding core, electric sheath, and a wide ghost that fades first.
      s.bolt(x1, y1, z1, x2, y2, z2, WHITE, 0.32, 0.3, 16);
      s.bolt(x1, y1, z1, x2, y2, z2, RAIL, 1.1, 0.4, 5);
      s.bolt(x1, y1, z1, x2, y2, z2, RAIL, 1.9, 0.16, 1.1);
      // Crackling plasma drawn along the whole shot; two layers flicker out of step.
      this.beams.line({ x: x1, y: y1, z: z1, dx, dy: y2 - y1, dz, length: len, width: 5.5, life: 0.36, tile: Math.max(1, len / 22), fade: 0.7 });
      this.beams.line({ x: x1, y: y1, z: z1, dx, dy: y2 - y1, dz, length: len, width: 3.4, life: 0.22, tile: Math.max(1, len / 15), fade: 0.5 });
      // Ionised motes shaken off along the whole beam.
      for (let i = 0; i < 26; i++) {
        const t = Math.random();
        this.sparks.spawn(x1 + dx * t, y1 + (y2 - y1) * t + rnd(0.3), z1 + dz * t, rnd(5) - uz * rnd(6), rnd(5), rnd(5) + ux * rnd(6), 0.25 + Math.random() * 0.4, 0.9 + Math.random(), 0.45, 0.8, 1, 3, 2);
      }
      this.sparks.spawn(x1, y1, z1, 0, 0, 0, 0.1, 9, 0.6, 0.85, 1);
      this.ring(x1, z1, 4.5, 0x9fdcff, 0.28, y1);
      this.light(x1 + ux * 3, y1 + 1, z1 + uz * 3, 0x8fdcff, 60, 0.2);
      if (hit) {
        this.sparks.spawn(x2, y2, z2, 0, 0, 0, 0.12, 12, 0.7, 0.9, 1);
        for (let i = 0; i < 30; i++) this.sparks.spawn(x2, y2, z2, rnd(34), 4 + Math.random() * 18, rnd(34), 0.25 + Math.random() * 0.5, 1.2 + Math.random() * 1.4, 0.5, 0.85, 1, 2.4, 30);
        this.ring(x2, z2, 6, 0x9fdcff, 0.32, y2);
        this.impact(x2, y2, z2, -ux, -uz);
      }
      return;
    }

    if (gun === 'cannon') {
      // A heavy shell: you can follow it with your eyes.
      s.bullet(x1, y1, z1, x2, y2, z2, HOT, 0.26, 300, 9, 12);
      s.bullet(x1, y1, z1, x2, y2, z2, CANNON, 1.1, 300, 13, 3);
      this.round(x1, y1, z1, x2, y2, z2, 300, 1.1, 1, 0.6, 0.25);
      this.muzzle(x1, y1, z1, ux, uz, 2.2, true);
      if (hit) {
        this.impact(x2, y2, z2, -ux, -uz);
        this.sparks.spawn(x2, y2, z2, 0, 0, 0, 0.1, 13, 1, 0.85, 0.6);
        this.booms.spawn({ x: x2, y: y2 + 1.2, z: z2, size: 7, life: 0.7, grow: 0.3, vy: 1.5 });
        if (!this.booms.enabled) for (let i = 0; i < 6; i++) this.flames.spawn(x2 + rnd(1.5), y2 + Math.random(), z2 + rnd(1.5), rnd(6), 3 + Math.random() * 5, rnd(6), 0.3 + Math.random() * 0.15, 3.2, 0.5, 0.36, 0.22, 3, 0, 0.7, rnd(8));
        for (let i = 0; i < 3; i++) this.smoke.spawn(x2 + rnd(1), y2 + 0.5, z2 + rnd(1), rnd(3), 3 + Math.random() * 3, rnd(3), 0.9, 2.4, 0.16, 0.15, 0.15, 1, -1, 1.5, rnd(2));
        this.ring(x2, z2, 6.5, 0xffa860, 0.3, g2 + 0.4);
        this.light(x2, g2 + 2, z2, 0xff9a50, 45, 0.2);
      }
      return;
    }

    if (gun === 'scatter') {
      // Buckshot: a fan of short hard streaks, one fat blast at the muzzle per volley.
      s.bullet(x1, y1, z1, x2, y2, z2, HOT, 0.11, 420, 9, 9);
      s.bullet(x1, y1, z1, x2, y2, z2, TRACER, 0.42, 420, 7, 2.2);
      this.round(x1, y1, z1, x2, y2, z2, 420, 0.35, 1, 0.7, 0.35);
      if (now - this.lastBlast > 120) { this.lastBlast = now; this.muzzle(x1, y1, z1, ux, uz, 2.6, true); }
      if (hit) this.impact(x2, y2, z2, -ux, -uz);
      else if (Math.random() < 0.4) this.sparks.spawn(x2, g2 + 0.2, z2, rnd(8), 3 + Math.random() * 5, rnd(8), 0.25, 1.1, 1, 0.8, 0.5, 2, 30);
      return;
    }

    // Vulcan: a stream of tracers.
    // Slow enough to follow with the eye: a long white-hot needle inside an amber glow.
    s.bullet(x1, y1, z1, x2, y2, z2, HOT, 0.16, 330, 24, 12);
    s.bullet(x1, y1, z1, x2, y2, z2, TRACER, 0.75, 330, 18, 3);
    // A glowing head travels with the tracer, so every round reads as a projectile, not a line.
    this.round(x1, y1, z1, x2, y2, z2, 330, 0.55, 1, 0.78, 0.45);
    this.muzzle(x1, y1, z1, ux, uz, 1, false);
    // Brass spinning out of the breech.
    if (Math.random() < 0.6) this.sparks.spawn(x1 - uz * 0.4, y1, z1 + ux * 0.4, -uz * 5 + rnd(2), 4 + Math.random() * 3, ux * 5 + rnd(2), 0.5, 0.7, 1, 0.75, 0.3, 0.6, 26);
    if (hit) this.impact(x2, y2, z2, -ux, -uz);
    else {
      // A miss kicks grit off the road where it lands.
      this.sparks.spawn(x2, g2 + 0.2, z2, rnd(6), 4 + Math.random() * 6, rnd(6), 0.22, 1.2, 1, 0.8, 0.5, 2, 30);
      if (Math.random() < 0.35) this.smoke.spawn(x2, g2 + 0.4, z2, rnd(2), 1.2, rnd(2), 0.5, 1.5, 0.4, 0.38, 0.36, 1.2, -0.5, 1.2, rnd(2));
    }
  }

  /** The hot head of a round flying from (x1..) to (x2..) at `speed`; it burns out where it stops. */
  round(x1, y1, z1, x2, y2, z2, speed, size, r, g, b) {
    const dx = x2 - x1, dy = y2 - y1, dz = z2 - z1, len = Math.hypot(dx, dy, dz) || 1, k = speed / len;
    this.sparks.spawn(x1, y1, z1, dx * k, dy * k, dz * k, len / speed, size, r, g, b, 0, 0);
  }

  /** Muzzle blast: a white flash, a tongue of flame down the line of fire, gas and smoke. */
  muzzle(x, y, z, ux, uz, power, heavy) {
    this.sparks.spawn(x + ux * 0.5, y, z + uz * 0.5, 0, 0, 0, 0.05, 3.2 * power, 1, 0.9, 0.7);
    // A different painted flash every shot, stretched down the line of fire.
    this.flashes.line({ x: x - ux * 0.3, y, z: z - uz * 0.3, dx: ux, dz: uz, length: 5 * power, width: 2.7 * power, life: 0.06 + power * 0.012, fade: 0.6 });
    for (let i = 0; !this.flashes.enabled && i < (heavy ? 4 : 2); i++) {
      const reach = 0.5 + i * 0.7 * power;
      this.flames.spawn(x + ux * reach, y, z + uz * reach, ux * 14 * power, rnd(1), uz * 14 * power, 0.05 + Math.random() * 0.04, (1.9 - i * 0.25) * power, 0.75, 0.55, 0.3, 6, 0, 0.6, rnd(20));
    }
    if (heavy) {
      for (let i = 0; i < 12; i++) this.sparks.spawn(x, y, z, ux * (20 + Math.random() * 30) + rnd(14), rnd(8), uz * (20 + Math.random() * 30) + rnd(14), 0.1 + Math.random() * 0.2, 0.9 + Math.random(), 1, 0.75, 0.4, 5, 6);
      for (let i = 0; i < 2; i++) this.smoke.spawn(x + ux, y + 0.2, z + uz, ux * 5 + rnd(3), 1.5 + Math.random(), uz * 5 + rnd(3), 0.7, 1.8 * power, 0.5, 0.48, 0.46, 1.8, -1, 1.4, rnd(2));
    } else if (Math.random() < 0.3) this.smoke.spawn(x, y + 0.2, z, ux * 3 + rnd(2), 1.5, uz * 3 + rnd(2), 0.45, 1.2, 0.5, 0.5, 0.5, 1.5, -1, 1.2, rnd(2));
  }

  /** Bullet striking armour: sparks sprayed back toward the shooter, a flash and grit. */
  impact(x, y, z, bx, bz) {
    this.hits.spawn({ x, y, z, size: 5 + Math.random() * 2, life: 0.42, fade: 0.2 });
    for (let i = 0; i < (this.hits.enabled ? 6 : 14); i++) {
      const s = 10 + Math.random() * 30;
      this.sparks.spawn(x, y, z, bx * s + rnd(16), 3 + Math.random() * 12, bz * s + rnd(16), 0.18 + Math.random() * 0.3, 1.6 + Math.random() * 1.6, 1, 0.78, 0.32, 2.6, 34);
    }
    this.flames.spawn(x, y, z, 0, 0, 0, 0.09, 2.3, 0.6, 0.5, 0.32, 0, 0, 0.5, rnd(20));
    this.sparks.spawn(x, y, z, 0, 0, 0, 0.05, 2.4, 0.9, 0.8, 0.6);
    if (Math.random() < 0.4) this.smoke.spawn(x, y, z, bx * 2 + rnd(2), 2, bz * 2 + rnd(2), 0.5, 1.2, 0.25, 0.25, 0.28, 1.4, -1, 1.3, rnd(3));
  }

  lightning(x1, z1, x2, z2, color) {
    this.at(x2, z2);
    let px = x1, pz = z1, py = 2.1;
    const steps = 8;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps, j = i === steps ? 0 : 2.2;
      const nx = x1 + (x2 - x1) * t + rnd(j), nz = z1 + (z2 - z1) * t + rnd(j), ny = 2.1 - 0.9 * t + rnd(j);
      this.streaks.bolt(px, py, pz, nx, ny, nz, color, 0.55, 0.16);
      this.streaks.bolt(px, py, pz, nx, ny, nz, WHITE, 0.16, 0.12);
      px = nx; pz = nz; py = ny;
    }
    this.sparks.burst(x2, 1.2, z2, 14, 18, 0.3, 1.7, 0.5, 0.9, 1);
    this.light(x2, 2, z2, 0x7fdcff, 110, 0.15);
  }

  // ── Explosions ────────────────────────────────────────────────────────────

  /** size 1 = rocket or mine, 2 = a car going up. */
  explosion(x, z, size, cameraDistance) {
    this.at(x, z);
    const big = size > 1.5;
    if (cameraDistance > 140) {
      // Distant: one fireball and the scorch it leaves, no sparks, rings, lights or smoke column.
      this.booms.spawn({ x, y: 3.2 * size, z, size: 14 * size, life: 1, grow: 0.2, vy: 2 });
      this.debris.scorch(x, z, (big ? 15 : 10) * 0.9);
      return;
    }
    // The instant of detonation: a blinding core that is gone in a couple of frames.
    this.sparks.spawn(x, 1.6, z, 0, 0, 0, 0.09, 30 * size, 1, 0.9, 0.7);
    this.sparks.spawn(x, 1.6, z, 0, 0, 0, 0.16, 16 * size, 1, 0.7, 0.35);
    this.ring(x, z, 22 * size, 0xfff0d0, 0.22, 0.6);
    // Fireball: the painted sequence, one main burst and two smaller ones a beat behind it.
    this.booms.spawn({ x, y: 3.6 * size, z, size: 19 * size, life: 1.15, grow: 0.25, vy: 2.2, spin: rnd(0.3) });
    for (let i = 0; i < 2; i++) this.booms.spawn({ x: x + rnd(5) * size, y: (2 + Math.random() * 2.5) * size, z: z + rnd(5) * size, size: (7 + Math.random() * 4) * size, life: 0.85 + Math.random() * 0.25, grow: 0.3, vy: 3, delay: 0.05 + i * 0.07 });
    // Lingering smoke column.
    for (let i = 0; i < (big ? 7 : 4); i++) this.puffs.spawn({ x: x + rnd(3), y: 2 + Math.random() * 3, z: z + rnd(3), size: (5 + Math.random() * 4) * size, life: 2.2 + Math.random() * 1.2, grow: 0.8, vx: rnd(1.5), vy: 2.5 + Math.random() * 2.5, vz: rnd(1.5), r: 0.1, g: 0.1, b: 0.11, a: 0.85, delay: 0.25 + i * 0.08, spin: rnd(0.4) });
    for (let i = 0; !this.booms.enabled && i < (big ? 7 : 5); i++) {
      const a = Math.random() * 6.283, s = (4 + Math.random() * 9) * size;
      this.flames.spawn(x + Math.cos(a) * 0.6, 1.2 + Math.random() * 1.5, z + Math.sin(a) * 0.6, Math.cos(a) * s, 3 + Math.random() * 7 * size, Math.sin(a) * s, 0.3 + Math.random() * 0.35, (3.2 + Math.random() * 2.4) * size, 0.34, 0.26, 0.18, 2.4, -2, 1.0, rnd(4));
    }
    // Smoke column that outlives the fire.
    for (let i = 0; !this.puffs.enabled && i < (big ? 9 : 5); i++) {
      const a = Math.random() * 6.283, s = (2 + Math.random() * 5) * size, shade = 0.08 + Math.random() * 0.12;
      this.smoke.spawn(x + rnd(2), 1 + Math.random() * 2, z + rnd(2), Math.cos(a) * s, 4 + Math.random() * 6, Math.sin(a) * s, 1.3 + Math.random() * 1.4, (3.4 + Math.random() * 2.6) * size, shade, shade, shade + 0.03, 0.9, -1.5, 1.5, rnd(1.5));
    }
    // A skirt of dust thrown out along the ground by the blast wave.
    for (let i = 0, n = big ? 12 : 8; i < n; i++) {
      const a = (i / n) * 6.283 + rnd(0.4), v = (9 + Math.random() * 5) * size;
      this.puffs.spawn({ x: x + Math.cos(a) * 1.5, y: 0.8, z: z + Math.sin(a) * 1.5, size: (2.2 + Math.random()) * size, life: 1.1 + Math.random() * 0.5, grow: 1.4, vx: Math.cos(a) * v, vy: 0.6, vz: Math.sin(a) * v, r: 0.42, g: 0.36, b: 0.3, a: 0.5, delay: 0.03, spin: rnd(0.6) });
    }
    this.sparks.burst(x, 1, z, big ? 60 : 36, 60 * size, 0.9, 1.9, 1, 0.7, 0.28, 0.9);
    this.ring(x, z, 13 * size, 0xffb060);
    this.light(x, 4, z, 0xffa040, 70 * size, 0.3);
    this.debris.scatter(x, z, big ? 14 : 5, 16 * size);
    this.debris.scorch(x, z, (big ? 15 : 10) * (0.9 + Math.random() * 0.3));
    const near = Math.min(1, (size * 60) / Math.max(12, cameraDistance));
    this.shake = Math.max(this.shake, near);
    if (cameraDistance < 25) this.flash = Math.max(this.flash, (1 - cameraDistance / 25) * (big ? 0.16 : 0.1));
  }

  /** Metal-on-metal: a fan of sparks plus grit. */
  crash(x, z, force) {
    this.at(x, z);
    this.sparks.burst(x, 0.9, z, 18 + force * 34, 22 + force * 34, 0.45, 1.8, 1, 0.8, 0.4);
    this.flames.spawn(x, 1, z, 0, 0, 0, 0.1, 2 + force * 2, 0.55, 0.42, 0.28, 0, 0, 0.5, rnd(10));
    for (let i = 0; i < 3; i++) this.smoke.spawn(x + rnd(1.5), 0.8, z + rnd(1.5), rnd(5), 2 + Math.random() * 2, rnd(5), 0.7, 1.8 + force * 1.6, 0.3, 0.3, 0.33, 1.2, -0.8, 1.3, rnd(2));
    this.shake = Math.max(this.shake, force * 0.5);
  }

  /** Nitro kicking in: a blue pressure ring and a spray of cold sparks. */
  nitroKick(x, z) {
    this.at(x, z);
    // Only worth a flourish close to the camera; a whole grid lighting up nitro at once is noise.
    if (this.distance(x, z) > 45) return;
    this.ring(x, z, 7, 0x4fd8ff, 0.32, 0.5);
    this.ring(x, z, 3.5, 0xd8f4ff, 0.18, 0.7);
    this.sparks.burst(x, 0.7, z, 10, 18, 0.35, 1.4, 0.3, 0.6, 1, 0.3);
    this.light(x, 1.5, z, 0x5fc8ff, 30, 0.25);
  }

  pickup(x, z) {
    this.at(x, z);
    this.ring(x, z, 7, 0x7cff5b, 0.5, 0.4);
    this.sparks.burst(x, 1.2, z, 30, 16, 0.7, 2, 0.45, 1, 0.35);
  }

  /** Finish line confetti in every team colour. */
  confetti(x, z) {
    this.at(x, z);
    const colours = [[1, 0.24, 0.5], [0.13, 0.88, 1], [1, 0.82, 0.25], [0.49, 1, 0.36], [0.69, 0.42, 1]];
    for (const [r, g, b] of colours) this.sparks.burst(x, 3, z, 34, 22, 1.6, 2.2, r, g, b, 1.6);
    this.ring(x, z, 12, 0xffffff, 0.6, 0.5);
  }

  levelUp(x, z) {
    this.at(x, z);
    this.ring(x, z, 8, 0xffd23f, 0.6, 0.4);
    this.ring(x, z, 5, 0xffffff, 0.4, 1.4);
    this.sparks.burst(x, 1.5, z, 40, 14, 0.9, 2, 1, 0.82, 0.25, 1.4);
  }

  // ── Per-frame emitters driven by car state ────────────────────────────────

  /** Smoke and flames scaled to how damaged a car is (ratio 0..1). */
  damage(x, z, fx, fz, ratio) {
    this.at(x, z);
    if (ratio > 0.6) return;
    const hx = x + fx * 1.3, hz = z + fz * 1.3;
    if (Math.random() < (ratio < 0.35 ? 0.55 : 0.22)) {
      const shade = ratio < 0.35 ? 0.09 : 0.42;
      this.smoke.spawn(hx + rnd(0.6), 1.4, hz + rnd(0.6), rnd(1.5), 3.5 + Math.random() * 2.5, rnd(1.5), 0.8 + Math.random() * 0.5, 1.5, shade, shade, shade + 0.02, 0.7, -1, 1.6, rnd(2));
    }
    if (ratio < 0.2 && Math.random() < 0.6) this.flames.spawn(hx + rnd(0.8), 1.3, hz + rnd(0.8), rnd(1), 3 + Math.random() * 3, rnd(1), 0.26, 1.7, 0.55, 0.4, 0.26, 1, -1, 0.5, rnd(6));
    if (ratio < 0.35 && Math.random() < 0.08) this.sparks.burst(hx, 1.2, hz, 4, 9, 0.35, 1.8, 1, 0.8, 0.4);
  }

  /** A burning husk until the car respawns. */
  wreck(x, z) {
    this.at(x, z);
    if (Math.random() < 0.7) this.flames.spawn(x + rnd(2.4), 0.9 + Math.random(), z + rnd(1.6), rnd(1.5), 4 + Math.random() * 4, rnd(1.5), 0.32 + Math.random() * 0.22, 2.4, 0.5, 0.38, 0.26, 1, -1, 0.6, rnd(5));
    if (Math.random() < 0.5) this.smoke.spawn(x + rnd(2), 1.6, z + rnd(1.5), rnd(2), 5 + Math.random() * 4, rnd(2), 1.4 + Math.random(), 2.2, 0.07, 0.07, 0.09, 0.6, -1.2, 1.8, rnd(1.5));
  }

  /** Laser charging: motes of light drawn into the muzzle; k is how full the charge is. */
  chargeSpark(x, y, z, k) {
    this.abs();
    const a = Math.random() * 6.283, e = (Math.random() - 0.5) * 2, r = 1.6 - k * 0.6;
    const ox = Math.cos(a) * r, oy = e * 0.6, oz = Math.sin(a) * r;
    this.sparks.spawn(x + ox, y + oy, z + oz, -ox * 7, -oy * 7, -oz * 7, 0.14, 0.7 + k * 0.6, 0.55, 0.85, 1, 0, 0);
  }

  /** Launch: a back-blast of flame and smoke out of the pod, and a hard flash. */
  rocketLaunch(x, y, z, h, pitch = 0.7) {
    this.abs();
    if (this.distance(x, z) > 140) return;
    // Exhaust blasts out of the back of the tube: backwards and down, against the climb.
    const cp = Math.cos(pitch), bx = -Math.cos(h) * cp, by = -Math.sin(pitch), bz = -Math.sin(h) * cp;
    this.flashes.line({ x, y, z, dx: bx, dy: by, dz: bz, length: 3.2, width: 1.6, life: 0.08, fade: 0.6 });
    this.sparks.spawn(x, y, z, 0, 0, 0, 0.08, 7, 1, 0.85, 0.6);
    // A short puff of back-blast: enough to read the launch, never a curtain over the car.
    for (let i = 0; i < 3; i++) this.puffs.spawn({ x: x + bx * (1 + i * 0.5), y: Math.max(0.4, y + by * (1 + i * 0.5)) + rnd(0.2), z: z + bz * (1 + i * 0.5), size: 0.6 + Math.random() * 0.3, life: 0.7 + Math.random() * 0.3, grow: 1.6, vx: bx * (3 + Math.random() * 3) + rnd(1), vy: 0.6 + Math.random() * 0.5, vz: bz * (3 + Math.random() * 3) + rnd(1), r: 0.66, g: 0.65, b: 0.63, a: 0.38, spin: rnd(0.8) });
    for (let i = 0; i < 10; i++) this.sparks.spawn(x, y, z, bx * (14 + Math.random() * 16) + rnd(8), rnd(6), bz * (14 + Math.random() * 16) + rnd(8), 0.2 + Math.random() * 0.2, 1, 1, 0.75, 0.4, 3, 8);
  }

  /**
   * One frame of a rocket in flight. The contrail is laid evenly along the path flown since the
   * last frame (px, pz), so it stays a continuous ribbon of smoke at any frame rate.
   */
  rocketTrail(x, y, z, h, pitch = 0, px = x, py = y, pz = z) {
    this.abs();
    const cp = Math.cos(pitch), bx = -Math.cos(h) * cp, by = -Math.sin(pitch), bz = -Math.sin(h) * cp;
    // The motor: a white-hot procedural flame from the nozzle, flickering in length.
    this.motors.add(x + bx * 0.74, y + by * 0.74, z + bz * 0.74, bx, by, bz, 2.1 + Math.random() * 0.7, 0.19, 1.9);
    if (this.plumes.enabled) {
      const step = Math.hypot(x - px, y - py, z - pz), n = Math.min(18, Math.floor(step / 0.7));
      for (let i = 0; i <= n; i++) {
        const f = n ? i / n : 0, sx = px + (x - px) * f + bx * 2.4, sy = py + (y - py) * f + by * 2.4, sz = pz + (z - pz) * f + bz * 2.4;
        // A thin pale contrail that widens and thins out behind the missile.
        this.puffs.spawn({ x: sx, y: Math.max(0.3, sy) + rnd(0.08), z: sz, size: 0.4 + Math.random() * 0.16, life: 1.1 + Math.random() * 0.5, grow: 3.4, vx: rnd(0.3), vy: 0.15 + Math.random() * 0.2, vz: rnd(0.3), r: 0.9, g: 0.89, b: 0.87, a: 0.34, spin: rnd(0.6) });
      }
      if (Math.random() < 0.5) this.sparks.spawn(x + bx * 1.2, y, z + bz * 1.2, bx * 16 + rnd(8), rnd(6), bz * 16 + rnd(8), 0.25, 1.4, 1, 0.7, 0.3, 2, 8);
      return;
    }
    this.flames.spawn(x + bx * 1.2, y, z + bz * 1.2, bx * 14 + rnd(2), rnd(2), bz * 14 + rnd(2), 0.12, 2.1, 0.7, 0.5, 0.3, 2, 0, 0.4, rnd(12));
    // A dense pale contrail that hangs in the air and slowly widens: you can read the whole flight path.
    for (let i = 0; i < 2; i++) this.smoke.spawn(x + bx * (1.6 + i), y + rnd(0.2), z + bz * (1.6 + i), rnd(0.8), 0.3 + Math.random() * 0.5, rnd(0.8), 1.6 + Math.random() * 0.6, 0.9, 0.78, 0.76, 0.74, 0.9, -0.25, 2.2, rnd(1.5));
    if (Math.random() < 0.5) this.sparks.spawn(x + bx * 1.2, y, z + bz * 1.2, bx * 16 + rnd(8), rnd(6), bz * 16 + rnd(8), 0.25, 1.6, 1, 0.7, 0.3, 2, 8);
  }

  /** Ground distance from the camera; effects use it to decide how much detail to draw. */
  distance(x, z) { return this.eye ? Math.hypot(x - this.eye.x, z - this.eye.z) : 0; }

  /** Road/terrain height under a point (0 on a flat circuit). */
  groundAt(x, z) { return this.track ? this.track.heightAt(x, z) : 0; }

  /** Effects that follow use heights relative to the ground at (x, z). */
  at(x, z) { this.setOffset(this.groundAt(x, z)); }

  /** Effects that follow use absolute heights. */
  abs() { this.setOffset(0); }

  setOffset(y) {
    this.yo = y;
    for (const system of [this.sparks, this.flames, this.smoke, this.streaks, this.debris, this.skids, ...this.books]) system.yo = y;
  }

  update(dt, camera) {
    this.eye = camera.position;
    this.sparks.update(dt); this.flames.update(dt); this.smoke.update(dt);
    for (const book of this.books) book.update(dt, camera);
    this.streaks.update(dt, camera);
    this.debris.update(dt);
    for (const ring of this.rings) {
      if (!ring.visible) continue;
      const u = ring.userData;
      u.life -= dt;
      const k = Math.max(0, u.life / u.duration);
      ring.scale.setScalar(u.size * (1.05 - k));
      ring.material.opacity = k * k * 0.55;
      if (k <= 0) ring.visible = false;
    }
    for (const light of this.lights) {
      const u = light.userData;
      u.life = Math.max(0, u.life - dt);
      light.intensity = u.duration ? (u.life / u.duration) * (u.power || 0) : 0;
    }
    this.shake = Math.max(0, this.shake - dt * 2.4);
    this.flash = Math.max(0, this.flash - dt * 2.2);
  }
}

const WHITE = new THREE.Color(1, 1, 1);
const RAIL = new THREE.Color(0.4, 0.75, 1), CANNON = new THREE.Color(1, 0.55, 0.18);
const HOT = new THREE.Color(1, 0.92, 0.72), TRACER = new THREE.Color(1, 0.5, 0.12);
