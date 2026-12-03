import { CAR_COLORS, CAR_FLAG, RAMP } from '@shared/constants.js';
import { lerp } from '@shared/math.js';
import { CHASSIS } from '@shared/garage/loadout.js';
import * as THREE from 'three';
import { createCarModel } from './CarModel.js';
import { Trail } from '../fx/Trail.js';

/** Keeps one 3D model per car in sync with the game state and drives its per-car effects. */
export class CarViews {
  constructor(scene, effects, assets, track) {
    this.track = track;
    this.near = {};
    this.muzzle = new THREE.Vector3();
    this.scene = scene;
    this.effects = effects;
    this.assets = assets;
    this.models = new Map();
  }

  get(id) { return this.models.get(id); }

  /** A rocket just left this car's pod. */
  launched(id) { const model = this.models.get(id); if (model) model.podKick = 1; }

  /** White-hot flicker on the bodywork when a round lands. */
  hit(id) { const model = this.models.get(id); if (model) model.hit = Math.min(1, model.hit + 0.6); }

  remove(id) {
    const model = this.models.get(id);
    if (!model) return;
    this.scene.remove(model.root);
    model.trails?.forEach((trail) => trail.dispose(this.scene));
    this.models.delete(id);
  }

  sync(state, dt, time) {
    for (const id of [...this.models.keys()]) if (!state.cars.has(id)) this.remove(id);

    for (const car of state.cars.values()) {
      const info = state.roster.get(car.id);
      if (!info) continue;
      let model = this.models.get(car.id);
      const chassis = CHASSIS[info.ch] || CHASSIS.brawler;
      if (!model || model.colorHex !== CAR_COLORS[info.color] || model.chassis !== chassis) {
        this.remove(car.id);
        model = createCarModel(this.assets, CAR_COLORS[info.color], chassis.body);
        model.chassis = chassis;
        model.trails = [new Trail(this.scene), new Trail(this.scene)];
        this.models.set(car.id, model);
        this.scene.add(model.root);
      }

      const alive = (car.flags & CAR_FLAG.ALIVE) !== 0;
      // Height: the road under the car (hills), the climb up a ramp from where the car is, and
      // flight from the simulation (car.y is absolute).
      const ground = this.track.heightAt(car.x, car.z);
      const ramp = alive ? this.rampLift(car, model) : 0;
      const lift = alive ? Math.max(car.y ?? ground, ground + ramp) : ground;
      const air = lift - ground; // height above the road
      const climb = dt > 0 && model.lift != null ? (lift - model.lift) / dt : 0;
      if (model.up > 0.5 && air <= 0.05) this.land(car, car.id === state.myId);
      model.lift = lift; model.up = air; model.ground = ground;
      model.root.position.set(car.x, lift, car.z);
      // Ground-hugging decals stay on the road while the body is in the air.
      model.shadow.position.y = 0.035 - air; model.glow.position.y = 0.05 - air; model.beam.position.y = 0.07 - air;
      model.shadow.material.opacity = 0.5 / (1 + air * 0.5);
      model.root.rotation.y = -car.h;
      if (!alive) { this.showWreck(model, car); continue; }
      if (model.wrecked) this.restore(model);

      const shielded = (car.flags & CAR_FLAG.PROTECTED) !== 0 && !(car.flags & CAR_FLAG.FINISHED);
      model.root.visible = !shielded || Math.floor(time * 14) % 2 === 0;

      // Body language: lean into corners, squat under power, dive under braking.
      const fx = Math.cos(car.h), fz = Math.sin(car.h);
      const forward = car.vx * fx + car.vz * fz, slip = -car.vx * fz + car.vz * fx;
      const k = 1 - Math.exp(-8 * dt);
      model.roll = lerp(model.roll, car.steer * Math.min(1, Math.abs(forward) / 40) * 0.11, k);
      const accel = dt > 0 ? (forward - model.lastForward) / dt : 0;
      model.lastForward = forward;
      model.pitch = lerp(model.pitch, Math.max(-0.05, Math.min(0.05, accel * 0.0016)), k);
      // Brake lights flare when the car is shedding speed.
      const braking = accel < -9 && forward > 4;
      // Tail lamps are small and dim until the driver is on the brakes.
      model.lamps[1].scale.set(braking ? 2.6 : 1.35, braking ? 1.3 : 0.75, 1);
      model.lamps[1].material.opacity = braking ? 0.95 : 0.45;
      model.body.rotation.x = model.roll;
      // Nose follows the trajectory: up the ramp, level at the top of the arc, down into the landing.
      model.tilt = lerp(model.tilt, Math.max(-0.3, Math.min(0.3, Math.atan2(climb, Math.max(12, Math.abs(forward))))), Math.min(1, dt * 10));
      model.body.rotation.z = model.pitch + model.tilt;
      if (model.wheels) { model.wheels.spin(forward * dt); model.wheels.steer(car.steer * 0.42); }
      model.body.position.y = Math.abs(forward) > 4 ? Math.sin(time * 31 + car.id) * 0.018 : 0;

      if (model.hit > 0) {
        model.hit = Math.max(0, model.hit - dt * 9);
        const glow = model.hit * 0.16;
        for (const paint of model.paints) paint.emissive.setRGB(glow, glow * 0.85, glow * 0.7);
      }

      const up = info.up || {};
      // Roof rocket pod at the height the server launches from, with recoil after each launch.
      model.pod.visible = (up.rockets || 0) > 0;
      if (model.pod.visible) {
        model.podKick = Math.max(0, model.podKick - dt * 5);
        model.pod.position.set(-1.1 - model.podKick * 0.35, (model.chassis?.pod || 2.4) - 0.22, 0);
      }
      model.coil.visible = !!up.tesla;
      if (model.coil.visible) model.coil.rotation.y += dt * 6;
      model.shield.visible = car.shield > 0;
      if (model.shield.visible) model.shield.material.opacity = 0.05 + 0.09 * (car.shield / (info.shieldMax || 1)) + Math.sin(time * 6) * 0.015 + model.hit * 0.18;

      const firing = (car.flags & CAR_FLAG.FIRING) !== 0;
      // The laser charges a glowing orb instead of spitting fire; other guns flash as before.
      const laser = (car.flags & CAR_FLAG.LASER) !== 0, charging = (car.flags & CAR_FLAG.CHARGING) !== 0;
      model.chargeT = charging ? model.chargeT + dt : Math.max(0, model.chargeT - dt * 6);
      model.charge.visible = laser && model.chargeT > 0;
      if (model.charge.visible) {
        const k = Math.min(1, model.chargeT / 0.4);
        model.charge.scale.setScalar(0.4 + k * 2.2 + Math.random() * 0.25 * k);
        model.charge.material.opacity = 0.5 + k * 0.5;
        if (charging && Math.random() < 0.6) { model.charge.getWorldPosition(this.muzzle); this.effects.chargeSpark(this.muzzle.x, this.muzzle.y, this.muzzle.z, k); }
      }
      model.flash.visible = firing && !laser && Math.random() > 0.3;
      if (model.flash.visible) {
        model.flash.scale.setScalar(1.0 + Math.random() * 0.8);
        model.flash.material.rotation = Math.random() * 6.283;
      }

      const boosting = (car.flags & CAR_FLAG.NITRO) !== 0 || (this.effects.forceNitro && car.id === state.myId);
      model.jets.visible = boosting;
      if (boosting) {
        // Afterburners blow straight back out of each tailpipe, wherever the body is pitched.
        model.root.updateMatrixWorld();
        const jet = this.muzzle, back = this.back || (this.back = new THREE.Vector3());
        back.set(-1, -0.04, 0).transformDirection(model.body.matrixWorld);
        model.boostT = (model.boostT || 0) + dt;
        const surge = 1 + Math.max(0, 0.5 - model.boostT) * 1.1; // longer flames as it kicks in
        for (const nozzle of model.jets.children) {
          nozzle.getWorldPosition(jet);
          this.effects.nitroJets.add(jet.x, jet.y, jet.z, back.x, back.y, back.z, (1.9 + Math.random() * 0.7) * surge, 0.24, 0.8);
        }
      } else model.boostT = 0;
      const tail = model.tail + 0.2, bx = car.x - fx * tail, bz = car.z - fz * tail;
      if (boosting && !model.boosting) this.effects.nitroKick(bx, bz);
      model.boosting = boosting;

      const isMe = car.id === state.myId;
      // Name plates only for rivals within reading distance.
      const near = Math.hypot(car.x - (state.cars.get(state.myId)?.x ?? car.x), car.z - (state.cars.get(state.myId)?.z ?? car.z));
      model.plate.visible = !isMe && near < 110;
      if (!isMe) model.label.draw(info.name, info.lvl, car.hp / info.maxHp, info.shieldMax ? car.shield / info.shieldMax : 0, model.colorHex);

      // Tail-light streaks grow with speed and turn into cold blue ribbons on nitro.
      const speed = Math.abs(forward);
      // Light ribbons only while boosting: six cars dragging tail-light streaks all lap is noise.
      const strength = boosting ? 0.45 : 0;
      const [r, g, b] = boosting ? [0.3, 0.75, 1] : [1, 0.1, 0.16];
      model.trails[0].update(bx - fz * 0.8, bz + fx * 0.8, model.lift + 0.8, r, g, b, strength);
      model.trails[1].update(bx + fz * 0.8, bz - fx * 0.8, model.lift + 0.8, r, g, b, strength);

      car.hpRatio = car.hp / info.maxHp;
      this.emit(car, boosting, forward, slip, fx, fz, bx, bz);
    }
  }

  /** How far up a jump ramp the car has climbed (0 when it is not on one). */
  rampLift(car, model) {
    const { track, near } = this;
    if (!track.jumps.length) return 0;
    track.nearest(car.x, car.z, model.ti, near);
    model.ti = near.index;
    const i = near.index, along = (car.x - track.px[i]) * track.tx[i] + (car.z - track.pz[i]) * track.tz[i];
    for (const lip of track.jumps) {
      const d = track.delta(lip, i) * track.spacing + along; // metres past the lip (negative before it)
      if (d > -RAMP.length && d <= 0.5) return ((d + RAMP.length) / RAMP.length) * RAMP.height;
    }
    return 0;
  }

  /** Touchdown: dust from all four corners and a thump for the driver. */
  land(car, mine) {
    this.effects.at(car.x, car.z);
    const { smoke, sparks } = this.effects;
    for (let i = 0; i < 10; i++) smoke.spawn(car.x + (Math.random() - 0.5) * 4, 0.4, car.z + (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 8, 1 + Math.random() * 2, (Math.random() - 0.5) * 8, 0.8, 2.2, 0.5, 0.48, 0.45, 1.2, -0.6, 1.5, (Math.random() - 0.5) * 2);
    sparks.burst(car.x, 0.3, car.z, 14, 16, 0.3, 1.6, 1, 0.8, 0.45);
    if (mine) this.effects.shake = Math.max(this.effects.shake, 0.35);
  }

  /** A destroyed car stays on the road as a charred, burning husk until it respawns. */
  showWreck(model, car) {
    if (!model.wrecked) {
      model.wrecked = true;
      for (const paint of model.paints) { paint.color.setRGB(0.07, 0.06, 0.06); paint.emissive.setRGB(0, 0, 0); }
      for (const part of [model.glow, model.beam, model.plate, model.jets, model.flash, model.shield, model.coil, ...model.lamps]) part.visible = false;
      model.trails.forEach((trail) => trail.reset());
      model.body.rotation.set(0.12, 0, -0.06);
    }
    model.root.visible = true;
    this.effects.wreck(car.x, car.z);
  }

  restore(model) {
    model.wrecked = false;
    for (const paint of model.paints) paint.color.copy(model.tint);
    for (const part of [model.glow, model.beam, ...model.lamps]) part.visible = true;
    model.trails.forEach((trail) => trail.reset());
  }

  emit(car, boosting, forward, slip, fx, fz, bx, bz) {
    this.effects.at(car.x, car.z);
    const { sparks, smoke } = this.effects;
    if (boosting) {
      for (const side of [0.55, -0.55]) {
        sparks.spawn(bx - fz * side, 0.7, bz + fx * side, -fx * 18 + (Math.random() - 0.5) * 5, Math.random() * 3, -fz * 18 + (Math.random() - 0.5) * 5, 0.3, 1.8, 0.4, 0.8, 1, 2);
      }
    }
    // Tyre smoke when the rear steps out.
    const sliding = Math.abs(slip) > 7 && Math.abs(forward) > 10;
    for (const side of [0.95, -0.95]) {
      const key = car.id * 2 + (side > 0 ? 1 : 0);
      if (sliding) this.effects.skids.mark(key, car.x - fx * 1.5 - fz * side, car.z - fz * 1.5 + fx * side);
      else this.effects.skids.lift(key);
    }
    if (sliding) {
      for (const side of [1.1, -1.1]) {
        smoke.spawn(car.x - fx * 1.5 - fz * side, 0.4, car.z - fz * 1.5 + fx * side, (Math.random() - 0.5) * 3, 1 + Math.random() * 1.5, (Math.random() - 0.5) * 3, 0.7, 1.5, 0.62, 0.62, 0.66, 1.2, -0.6, 1.5, (Math.random() - 0.5) * 2);
      }
    }
    this.effects.damage(car.x, car.z, fx, fz, car.hpRatio);
  }
}
