import * as THREE from 'three';
import { lerp, lerpAngle } from '@shared/math.js';

/** Damped third-person chase camera with speed FOV, shake and a cinematic orbit mode. */
export class ChaseCamera {
  constructor(camera, track = null) {
    this.camera = camera;
    this.track = track;
    this.near = {};
    this.ti = -1;
    this.heading = 0;
    this.look = new THREE.Vector3();
    this.pos = new THREE.Vector3(0, 30, -40);
    this.fov = 62;
    this.snap = true;
    this.orbitAngle = 0;
    this.roll = 0;
    /** Height of the subject (the road or the car in the air), and a smoothed copy for the lens. */
    this.ty = 0;
    this.y = 0;
  }

  /** The subject's height this frame: the camera rises and falls with the hills (and jumps). */
  setGround(y, dt = 0) {
    this.ty = y;
    this.y = this.snap || !dt ? y : lerp(this.y, y, 1 - Math.exp(-6 * dt));
  }

  /** Follow a car. speedRatio: 0..1.3, boosting widens the FOV further. */
  follow(x, z, h, speedRatio, boosting, shake, dt, steer = 0) {
    this.carX = x; this.carZ = z;
    // Bank into corners a touch, like a camera car.
    this.roll = lerp(this.roll, -steer * Math.min(1, speedRatio) * 0.045, 1 - Math.exp(-4 * dt));
    if (this.snap) { this.heading = h; }
    this.heading = lerpAngle(this.heading, h, 1 - Math.exp(-6.5 * dt));
    const dist = 9 + speedRatio * 2.8, height = 3.9 + speedRatio * 0.6;
    const tx = x - Math.cos(this.heading) * dist, tz = z - Math.sin(this.heading) * dist;
    const k = this.snap ? 1 : 1 - Math.exp(-14 * dt);
    this.pos.x = lerp(this.pos.x, tx, k); this.pos.z = lerp(this.pos.z, tz, k); this.pos.y = lerp(this.pos.y, this.y + height, k);
    this.keepInside();
    this.look.set(x + Math.cos(h) * 7, this.ty + 1.4, z + Math.sin(h) * 7);
    this.apply(62 + speedRatio * 13 + (boosting ? 7 : 0), shake, dt);
    this.snap = false;
  }

  /**
   * Never let the camera swing out past a barrier: hugging a wall at speed would otherwise put
   * the lens behind the concrete. Above the fence line it may look over, so only low cameras clamp.
   */
  keepInside() {
    const { track, near, pos } = this;
    if (!track) return;
    track.nearest(pos.x, pos.z, this.ti, near);
    // The local search only looks a few samples around the last answer. After a jump (the start,
    // a respawn) it can lock onto the wrong stretch, so re-search the whole lap when the answer
    // is implausibly far away.
    const off = Math.hypot(pos.x - track.px[near.index], pos.z - track.pz[near.index]);
    if (this.ti < 0 || off > track.hw[near.index] + 25) track.nearest(pos.x, pos.z, -1, near);
    this.ti = near.index;
    const limit = track.hw[near.index] - 0.8;
    // Only when the car itself is on that stretch: never drag the camera across the map.
    if (Math.hypot(this.carX - track.px[near.index], this.carZ - track.pz[near.index]) > 40) return;
    if (pos.y < this.y + 6 && Math.abs(near.lateral) > limit) {
      const push = (Math.abs(near.lateral) - limit) * Math.sign(near.lateral);
      pos.x -= near.nx * push; pos.z -= near.nz * push;
    }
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
    this.pos.y = lerp(this.pos.y, this.y + height, k);
    this.look.set(x + Math.cos(h) * 7 * e, this.ty + 1.4, z + Math.sin(h) * 7 * e);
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
    this.pos.x = lerp(this.pos.x, tx, k); this.pos.z = lerp(this.pos.z, tz, k); this.pos.y = lerp(this.pos.y, this.y + height, k);
    this.look.lerp(new THREE.Vector3(x, this.ty + 1, z), k);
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
