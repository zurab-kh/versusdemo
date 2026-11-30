import { DT } from '@shared/constants.js';
import { lerp, lerpAngle } from '@shared/math.js';
import { createCarBody, copyCarBody, stepCar } from '@shared/physics/car.js';

/**
 * Client-side prediction for the local car: inputs are applied immediately with the shared
 * physics, and every authoritative update rewinds to the server state and replays the inputs
 * the server has not acknowledged yet. Residual error is blended out visually.
 */
export class Prediction {
  constructor(track) {
    this.track = track;
    this.body = createCarBody();
    this.prev = createCarBody();
    this.pending = [];
    this.seq = 0;
    this.active = false;
    this.error = { x: 0, z: 0, h: 0 };
  }

  stop() { this.active = false; this.pending.length = 0; }

  /** Advance one fixed step with a fresh input; returns the message to send. */
  step(input, stats) {
    const cmd = { q: ++this.seq, th: input.th, st: input.st, f: input.f };
    if (this.active) {
      this.pending.push(cmd);
      if (this.pending.length > 120) this.pending.shift();
      copyCarBody(this.body, this.prev);
      stepCar(this.body, cmd, stats, DT, this.track);
    }
    return cmd;
  }

  /** Apply the server's authoritative body `s` = [x, z, h, vx, vz, nitro, ti] at input `ack`. */
  reconcile(s, ack, stats) {
    const body = this.body;
    const before = { x: body.x, z: body.z, h: body.h };
    const wasActive = this.active;

    body.x = s[0]; body.z = s[1]; body.h = s[2]; body.vx = s[3]; body.vz = s[4]; body.nitro = s[5]; body.ti = s[6]; body.pad = s[7] || 0; body.drift = s[8] || 0; body.y = s[9] || 0; body.vy = s[10] || 0; body.nitroLock = s[11] || 0;
    while (this.pending.length && this.pending[0].q <= ack) this.pending.shift();
    for (const cmd of this.pending) stepCar(body, cmd, stats, DT, this.track);

    if (!wasActive) {
      this.active = true;
      copyCarBody(body, this.prev);
      this.error.x = this.error.z = this.error.h = 0;
      return;
    }
    const dx = body.x - before.x, dz = body.z - before.z, dh = body.h - before.h;
    this.prev.x += dx; this.prev.z += dz; this.prev.h += dh;
    this.error.x -= dx; this.error.z -= dz; this.error.h -= dh;
    if (Math.hypot(this.error.x, this.error.z) > 12) this.error.x = this.error.z = this.error.h = 0;
  }

  /** Smoothed render transform between the last two fixed steps. */
  view(alpha, frameDt, out) {
    const decay = Math.exp(-10 * frameDt);
    this.error.x *= decay; this.error.z *= decay; this.error.h *= decay;
    out.x = lerp(this.prev.x, this.body.x, alpha) + this.error.x;
    out.z = lerp(this.prev.z, this.body.z, alpha) + this.error.z;
    out.h = lerpAngle(this.prev.h, this.body.h, alpha) + this.error.h;
    out.y = lerp(this.prev.y, this.body.y, alpha);
    return out;
  }
}
