import * as THREE from 'three';
import { launchRocket, leadPoint, stepRocket } from '@shared/combat/rocket.js';
import { glowTexture } from '../textures.js';

const DOTS = 34, STEPS = 200, DT = 1 / 60;
const aim = { x: 0, y: 0, z: 0 };

/**
 * The flight path a rocket would take right now, drawn as a chain of glowing beads from the roof
 * pod to the target while a lock is held. It runs the very same flight model as the server, so
 * what you see is where the rocket goes. Amber while the lock builds, red once it is solid; the
 * beads stream towards the target.
 */
export class LockArc {
  constructor(scene) {
    this.path = new Float32Array(STEPS * 3);
    this.lengths = new Float32Array(STEPS);
    this.count = 0;
    this.positions = new Float32Array(DOTS * 3);
    this.colors = new Float32Array(DOTS * 3);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('color', new THREE.BufferAttribute(this.colors, 3).setUsage(THREE.DynamicDrawUsage));
    this.material = new THREE.PointsMaterial({ map: glowTexture(), size: 1.15, sizeAttenuation: true, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    this.points = new THREE.Points(geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
    this.points.visible = false;
    scene.add(this.points);
    this.frame = 0;
    this.alpha = 0;
    this.phase = 0;
  }

  update(car, target, progress, podHeight = 2.4) {
    this.alpha += ((target && progress > 0.15 ? Math.min(1, progress * 1.25) : 0) - this.alpha) * 0.2;
    this.points.visible = this.alpha > 0.02 && !!target && !!car;
    if (!this.points.visible) return;
    // Recompute the path a few times a second; streaming the beads along it is cheap every frame.
    if (this.frame++ % 4 === 0 || !this.count) {
      const r = launchRocket(car, podHeight + (car.y || 0), 0);
      const p = this.path, len = this.lengths;
      let n = 0, total = 0;
      for (let i = 0; i < STEPS; i++) {
        p[n * 3] = r.x; p[n * 3 + 1] = r.y; p[n * 3 + 2] = r.z;
        if (n) total += Math.hypot(r.x - p[n * 3 - 3], r.y - p[n * 3 - 2], r.z - p[n * 3 - 1]);
        len[n++] = total;
        if (Math.hypot(r.x - target.x, r.z - target.z) < 2.5 || r.y < 0.3) break;
        leadPoint(r, target, aim);
        stepRocket(r, aim.x, aim.y, aim.z, DT);
      }
      this.count = n;
    }
    const n = this.count, total = this.lengths[n - 1] || 1, locked = progress >= 1;
    this.phase = (this.phase + (locked ? 0.012 : 0.006)) % 1;
    const [cr, cg, cb] = locked ? [3, 0.42, 0.3] : [2.6, 1.45, 0.12]; // HDR: the beads bloom
    let seg = 1;
    for (let d = 0; d < DOTS; d++) {
      // Even spacing along the arc, the whole chain sliding forward with `phase`.
      const at = ((d + this.phase) / DOTS) * total;
      while (seg < n - 1 && this.lengths[seg] < at) seg++;
      const a = seg - 1, span = this.lengths[seg] - this.lengths[a] || 1, f = Math.min(1, Math.max(0, (at - this.lengths[a]) / span));
      const o = d * 3, p = this.path;
      this.positions[o] = p[a * 3] + (p[seg * 3] - p[a * 3]) * f;
      this.positions[o + 1] = p[a * 3 + 1] + (p[seg * 3 + 1] - p[a * 3 + 1]) * f;
      this.positions[o + 2] = p[a * 3 + 2] + (p[seg * 3 + 2] - p[a * 3 + 2]) * f;
      // Fade in from the pod, strongest towards the target; overall brightness follows the lock.
      const k = this.alpha * Math.min(1, (at / total) * 4) * (locked ? 1 : 0.6);
      this.colors[o] = cr * k; this.colors[o + 1] = cg * k; this.colors[o + 2] = cb * k;
      if (seg === 1) seg = 1;
    }
    const attrs = this.points.geometry.attributes;
    attrs.position.needsUpdate = attrs.color.needsUpdate = true;
  }
}
