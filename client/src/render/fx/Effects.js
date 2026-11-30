import * as THREE from 'three';
import { SkidMarks } from './SkidMarks.js';
import { Particles } from './Particles.js';
import { Streaks } from './Streaks.js';
import { Debris } from './Debris.js';

const rnd = (spread) => (Math.random() - 0.5) * spread;

/**
 * Every combat visual in one place: bullet streaks, muzzle and impact flashes, lightning,
 * layered explosions (fireball, smoke, sparks, debris, shockwave, light, scorch) and the
 * smoke/fire that tells you how hurt a car is.
 */
export class Effects {
  constructor(scene, assets) {
    this.sparks = new Particles(scene, { capacity: 3600 });
    this.flames = new Particles(scene, { capacity: 900, mode: 'fire', texture: assets.texture('vfxFire') });
    this.smoke = new Particles(scene, { capacity: 900, mode: 'smoke', texture: assets.texture('vfxSmoke') });
    this.streaks = new Streaks(scene);
    this.debris = new Debris(scene, assets.texture('vfxScorch'));
    this.skids = new SkidMarks(scene);
    this.shake = 0;
    /** 0..1 white-out requested by a close blast; the HUD fades it. */
    this.flash = 0;

    this.rings = [];
    const ringGeo = new THREE.RingGeometry(0.93, 1, 56).rotateX(-Math.PI / 2);
    for (let i = 0; i < 8; i++) {
      const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xffb060, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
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

  setViewport(height) { for (const p of [this.sparks, this.flames, this.smoke]) p.setViewport(height); }

  ring(x, z, size, color, duration = 0.45, y = 0.3) {
    const ring = this.rings[this.ringCursor++ % this.rings.length];
    ring.position.set(x, y, z);
    ring.material.color.setHex(color);
    Object.assign(ring.userData, { life: duration, duration, size });
    ring.visible = true;
  }

  light(x, y, z, color, power, duration = 0.3) {
    const light = this.lights[this.lightCursor++ % this.lights.length];
    light.position.set(x, y, z);
    light.color.setHex(color);
    Object.assign(light.userData, { life: duration, duration, power });
  }

  // ── Gunfire ───────────────────────────────────────────────────────────────

  /** One machine-gun round from (x1,z1) to (x2,z2); `hit` is true when it struck a car. */
  shot(x1, z1, x2, z2, color, hit, mine, gun = 'vulcan') {
    const y1 = 1.25, y2 = 1.1, dx = x2 - x1, dz = z2 - z1, len = Math.hypot(dx, dz) || 1, ux = dx / len, uz = dz / len;
    if (gun === 'rail') {
      // A standing beam that lingers, a muzzle ring and a hard flash where it lands.
      this.streaks.bolt(x1, y1, z1, x2, y2, z2, RAIL, 0.5, 0.28);
      this.streaks.bolt(x1, y1, z1, x2, y2, z2, WHITE, 0.16, 0.2);
      this.ring(x1, z1, 3.2, 0x8fdcff, 0.3, y1);
      this.light(x1, y1 + 1, z1, 0x8fdcff, 60, 0.18);
      for (let i = 0; i < 10; i++) this.sparks.spawn(x1 + dx * Math.random(), y1, z1 + dz * Math.random(), rnd(3), 1 + Math.random() * 2, rnd(3), 0.3, 1.2, 0.5, 0.8, 1, 0.8, 4);
      if (hit) { this.impact(x2, y2, z2, -ux, -uz); this.impact(x2, y2, z2, -ux, -uz); this.ring(x2, z2, 4, 0x8fdcff, 0.3, y2); }
      return;
    }
    if (gun === 'cannon') {
      this.streaks.bullet(x1, y1, z1, x2, y2, z2, CANNON, 0.5, 420, 12);
      this.flames.spawn(x1 + ux * 0.9, y1, z1 + uz * 0.9, ux * 12, 0.8, uz * 12, 0.1, 2.6, 0.7, 0.55, 0.35, 5, 0, 0.5, rnd(20));
      this.smoke.spawn(x1, y1 + 0.3, z1, ux * 4 + rnd(2), 2, uz * 4 + rnd(2), 0.6, 1.8, 0.45, 0.45, 0.5, 1.6, -1, 1.3, rnd(2));
      if (hit) {
        this.impact(x2, y2, z2, -ux, -uz);
        for (let i = 0; i < 5; i++) this.flames.spawn(x2 + rnd(1.5), y2 + Math.random(), z2 + rnd(1.5), rnd(5), 3 + Math.random() * 4, rnd(5), 0.3, 3, 0.7, 0.5, 0.3, 3, 0, 0.6, rnd(8));
        this.ring(x2, z2, 5.5, 0xffa860, 0.3, 0.4);
        this.light(x2, 2, z2, 0xff9a50, 45, 0.2);
      }
      return;
    }
    if (gun === 'scatter') {
      this.streaks.bullet(x1, y1, z1, x2, y2, z2, color, 0.13, 520, 7);
      if (Math.random() < 0.3) this.flames.spawn(x1 + ux * 0.8, y1, z1 + uz * 0.8, ux * 10, 0.6, uz * 10, 0.08, 2.4, 0.7, 0.55, 0.35, 5, 0, 0.5, rnd(20));
      if (hit) this.impact(x2, y2, z2, -ux, -uz);
      return;
    }
    this.streaks.bullet(x1, y1, z1, x2, y2, z2, color, mine ? 0.3 : 0.24);
    // Hot core so the round reads against bright scenery too.
    this.streaks.bullet(x1, y1, z1, x2, y2, z2, WHITE, 0.09, 620, 9);

    // Muzzle: flash puff, a lick of flame forward, a wisp of smoke and an ejected casing.
    this.flames.spawn(x1 + ux * 0.6, y1, z1 + uz * 0.6, ux * 9, 0.5, uz * 9, 0.06, 1.5, 0.6, 0.5, 0.35, 4, 0, 0.5, rnd(20));
    this.sparks.spawn(x1, y1, z1, 0, 0, 0, 0.04, 1.8, 0.8, 0.65, 0.35);
    if (Math.random() < 0.35) this.smoke.spawn(x1, y1 + 0.2, z1, ux * 3 + rnd(2), 1.5, uz * 3 + rnd(2), 0.45, 1.3, 0.5, 0.5, 0.55, 1.5, -1, 1.2, rnd(2));
    if (Math.random() < 0.5) this.sparks.spawn(x1 - uz * 0.4, y1, z1 + ux * 0.4, -uz * 5 + rnd(2), 4 + Math.random() * 3, ux * 5 + rnd(2), 0.5, 1.2, 1, 0.8, 0.35, 0.6, 26);

    if (hit) this.impact(x2, y2, z2, -ux, -uz);
    else if (Math.random() < 0.3) this.smoke.spawn(x2, 0.4, z2, rnd(2), 1.2, rnd(2), 0.5, 1.5, 0.4, 0.38, 0.45, 1.2, -0.5, 1.2, rnd(2));
  }

  /** Bullet striking armour: sparks sprayed back toward the shooter, a flash and grit. */
  impact(x, y, z, bx, bz) {
    for (let i = 0; i < 14; i++) {
      const s = 10 + Math.random() * 30;
      this.sparks.spawn(x, y, z, bx * s + rnd(16), 3 + Math.random() * 12, bz * s + rnd(16), 0.18 + Math.random() * 0.3, 1.6 + Math.random() * 1.6, 1, 0.78, 0.32, 2.6, 34);
    }
    this.flames.spawn(x, y, z, 0, 0, 0, 0.09, 2.3, 0.6, 0.5, 0.32, 0, 0, 0.5, rnd(20));
    this.sparks.spawn(x, y, z, 0, 0, 0, 0.05, 2.4, 0.9, 0.8, 0.6);
    if (Math.random() < 0.4) this.smoke.spawn(x, y, z, bx * 2 + rnd(2), 2, bz * 2 + rnd(2), 0.5, 1.2, 0.25, 0.25, 0.28, 1.4, -1, 1.3, rnd(3));
  }

  lightning(x1, z1, x2, z2, color) {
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
    const big = size > 1.5;
    // Fireball: a few large textured puffs that swell and roll.
    for (let i = 0; i < (big ? 7 : 5); i++) {
      const a = Math.random() * 6.283, s = (4 + Math.random() * 9) * size;
      this.flames.spawn(x + Math.cos(a) * 0.6, 1.2 + Math.random() * 1.5, z + Math.sin(a) * 0.6, Math.cos(a) * s, 3 + Math.random() * 7 * size, Math.sin(a) * s, 0.3 + Math.random() * 0.35, (3.2 + Math.random() * 2.4) * size, 0.34, 0.26, 0.18, 2.4, -2, 1.0, rnd(4));
    }
    // Smoke column that outlives the fire.
    for (let i = 0; i < (big ? 9 : 5); i++) {
      const a = Math.random() * 6.283, s = (2 + Math.random() * 5) * size, shade = 0.08 + Math.random() * 0.12;
      this.smoke.spawn(x + rnd(2), 1 + Math.random() * 2, z + rnd(2), Math.cos(a) * s, 4 + Math.random() * 6, Math.sin(a) * s, 1.3 + Math.random() * 1.4, (3.4 + Math.random() * 2.6) * size, shade, shade, shade + 0.03, 0.9, -1.5, 1.5, rnd(1.5));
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
    this.sparks.burst(x, 0.9, z, 18 + force * 34, 22 + force * 34, 0.45, 1.8, 1, 0.8, 0.4);
    this.flames.spawn(x, 1, z, 0, 0, 0, 0.1, 2 + force * 2, 0.55, 0.42, 0.28, 0, 0, 0.5, rnd(10));
    for (let i = 0; i < 3; i++) this.smoke.spawn(x + rnd(1.5), 0.8, z + rnd(1.5), rnd(5), 2 + Math.random() * 2, rnd(5), 0.7, 1.8 + force * 1.6, 0.3, 0.3, 0.33, 1.2, -0.8, 1.3, rnd(2));
    this.shake = Math.max(this.shake, force * 0.5);
  }

  /** Nitro kicking in: a blue pressure ring and a spray of cold sparks. */
  nitroKick(x, z) {
    this.ring(x, z, 9, 0x4fd8ff, 0.35, 0.4);
    this.sparks.burst(x, 0.7, z, 22, 24, 0.4, 1.8, 0.4, 0.8, 1, 0.3);
    this.light(x, 1.5, z, 0x4fd8ff, 90, 0.25);
  }

  pickup(x, z) {
    this.ring(x, z, 7, 0x7cff5b, 0.5, 0.4);
    this.sparks.burst(x, 1.2, z, 30, 16, 0.7, 2, 0.45, 1, 0.35);
  }

  /** Finish line confetti in every team colour. */
  confetti(x, z) {
    const colours = [[1, 0.24, 0.5], [0.13, 0.88, 1], [1, 0.82, 0.25], [0.49, 1, 0.36], [0.69, 0.42, 1]];
    for (const [r, g, b] of colours) this.sparks.burst(x, 3, z, 34, 22, 1.6, 2.2, r, g, b, 1.6);
    this.ring(x, z, 12, 0xffffff, 0.6, 0.5);
  }

  levelUp(x, z) {
    this.ring(x, z, 8, 0xffd23f, 0.6, 0.4);
    this.ring(x, z, 5, 0xffffff, 0.4, 1.4);
    this.sparks.burst(x, 1.5, z, 40, 14, 0.9, 2, 1, 0.82, 0.25, 1.4);
  }

  // ── Per-frame emitters driven by car state ────────────────────────────────

  /** Smoke and flames scaled to how damaged a car is (ratio 0..1). */
  damage(x, z, fx, fz, ratio) {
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
    if (Math.random() < 0.7) this.flames.spawn(x + rnd(2.4), 0.9 + Math.random(), z + rnd(1.6), rnd(1.5), 4 + Math.random() * 4, rnd(1.5), 0.32 + Math.random() * 0.22, 2.4, 0.5, 0.38, 0.26, 1, -1, 0.6, rnd(5));
    if (Math.random() < 0.5) this.smoke.spawn(x + rnd(2), 1.6, z + rnd(1.5), rnd(2), 5 + Math.random() * 4, rnd(2), 1.4 + Math.random(), 2.2, 0.07, 0.07, 0.09, 0.6, -1.2, 1.8, rnd(1.5));
  }

  rocketTrail(x, y, z, h) {
    const bx = -Math.cos(h), bz = -Math.sin(h);
    this.flames.spawn(x + bx * 1.2, y, z + bz * 1.2, bx * 14 + rnd(2), rnd(2), bz * 14 + rnd(2), 0.12, 2.1, 0.7, 0.5, 0.3, 2, 0, 0.4, rnd(12));
    // A dense pale contrail that hangs in the air and slowly widens: you can read the whole flight path.
    for (let i = 0; i < 2; i++) this.smoke.spawn(x + bx * (1.6 + i), y + rnd(0.2), z + bz * (1.6 + i), rnd(0.8), 0.3 + Math.random() * 0.5, rnd(0.8), 1.6 + Math.random() * 0.6, 0.9, 0.78, 0.76, 0.74, 0.9, -0.25, 2.2, rnd(1.5));
    if (Math.random() < 0.5) this.sparks.spawn(x + bx * 1.2, y, z + bz * 1.2, bx * 16 + rnd(8), rnd(6), bz * 16 + rnd(8), 0.25, 1.6, 1, 0.7, 0.3, 2, 8);
  }

  update(dt, camera) {
    this.sparks.update(dt); this.flames.update(dt); this.smoke.update(dt);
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
const RAIL = new THREE.Color(0.45, 0.8, 1), CANNON = new THREE.Color(1, 0.7, 0.35);
