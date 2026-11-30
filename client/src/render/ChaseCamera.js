import * as THREE from 'three';
import { lerp, lerpAngle } from '@shared/math.js';

/** Damped third-person chase camera with speed FOV, shake and a cinematic orbit mode. */
export class ChaseCamera {
  constructor(camera) {
    this.camera = camera;
    this.heading = 0;
    this.look = new THREE.Vector3();
    this.pos = new THREE.Vector3(0, 30, -40);
    this.fov = 62;
    this.snap = true;
    this.orbitAngle = 0;
    this.roll = 0;
  }

  /** Follow a car. speedRatio: 0..1.3, boosting widens the FOV further. */
  follow(x, z, h, speedRatio, boosting, shake, dt, steer = 0) {
    // Bank into corners a touch, like a camera car.
    this.roll = lerp(this.roll, -steer * Math.min(1, speedRatio) * 0.045, 1 - Math.exp(-4 * dt));
    if (this.snap) { this.heading = h; }
    this.heading = lerpAngle(this.heading, h, 1 - Math.exp(-6.5 * dt));
    const dist = 9 + speedRatio * 2.8, height = 3.9 + speedRatio * 0.6;
    const tx = x - Math.cos(this.heading) * dist, tz = z - Math.sin(this.heading) * dist;
    const k = this.snap ? 1 : 1 - Math.exp(-14 * dt);
    this.pos.x = lerp(this.pos.x, tx, k); this.pos.z = lerp(this.pos.z, tz, k); this.pos.y = lerp(this.pos.y, height, k);
    this.look.set(x + Math.cos(h) * 7, 1.4, z + Math.sin(h) * 7);
    this.apply(62 + speedRatio * 13 + (boosting ? 7 : 0), shake, dt);
    this.snap = false;
  }

  /**
   * Countdown fly-in: the camera sweeps from the car's front quarter round to the chase
   * position as `t` runs 0 → 1, so the race starts on a cinematic move rather than a cut.
   */
  flyIn(x, z, h, t, dt) {
    const e = t * t * (3 - 2 * t);
    const angle = h + Math.PI + (1 - e) * 2.5, dist = 9 + (1 - e) * 9, height = 3.9 + (1 - e) * 2.2;
    const k = this.snap ? 1 : 1 - Math.exp(-6 * dt);
    this.pos.x = lerp(this.pos.x, x + Math.cos(angle) * dist, k);
    this.pos.z = lerp(this.pos.z, z + Math.sin(angle) * dist, k);
    this.pos.y = lerp(this.pos.y, height, k);
    this.look.set(x + Math.cos(h) * 7 * e, 1.4, z + Math.sin(h) * 7 * e);
    this.heading = h;
    this.roll = 0;
    this.apply(56 + e * 6, 0, dt);
    this.snap = false;
  }

  /** Slow orbit around a point: lobby grid, podium, or a wreck while respawning. */
  orbit(x, z, radius, height, speed, dt) {
    this.orbitAngle += speed * dt;
    const tx = x + Math.cos(this.orbitAngle) * radius, tz = z + Math.sin(this.orbitAngle) * radius;
    const k = 1 - Math.exp(-2.5 * dt);
    this.pos.x = lerp(this.pos.x, tx, k); this.pos.z = lerp(this.pos.z, tz, k); this.pos.y = lerp(this.pos.y, height, k);
    this.look.lerp(new THREE.Vector3(x, 1, z), k);
    this.roll = 0;
    this.apply(52, 0, dt);
    this.snap = true;
  }

  apply(fov, shake, dt) {
    const cam = this.camera;
    this.fov = lerp(this.fov, fov, 1 - Math.exp(-5 * dt));
    if (Math.abs(cam.fov - this.fov) > 0.05) { cam.fov = this.fov; cam.updateProjectionMatrix(); }
    cam.position.copy(this.pos);
    if (shake > 0) {
      cam.position.x += (Math.random() - 0.5) * shake * 1.4;
      cam.position.y += (Math.random() - 0.5) * shake * 1.0;
      cam.position.z += (Math.random() - 0.5) * shake * 1.4;
    }
    cam.lookAt(this.look);
    if (this.roll) cam.rotateZ(this.roll);
  }
}
