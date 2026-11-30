import { CAR_COLORS, CAR_FLAG } from '@shared/constants.js';
import { lerp } from '@shared/math.js';
import { CHASSIS } from '@shared/garage/loadout.js';
import { createCarModel } from './CarModel.js';
import { Trail } from '../fx/Trail.js';

/** Keeps one 3D model per car in sync with the game state and drives its per-car effects. */
export class CarViews {
  constructor(scene, effects, assets) {
    this.scene = scene;
    this.effects = effects;
    this.assets = assets;
    this.models = new Map();
  }

  get(id) { return this.models.get(id); }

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
      model.root.position.set(car.x, 0, car.z);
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
      model.lamps[1].scale.set(braking ? 5.2 : 3.06, braking ? 2.6 : 1.7, 1);
      model.lamps[1].material.opacity = braking ? 1 : 0.7;
      model.body.rotation.x = model.roll;
      model.body.rotation.z = model.pitch;
      model.body.position.y = Math.abs(forward) > 4 ? Math.sin(time * 31 + car.id) * 0.018 : 0;

      if (model.hit > 0) {
        model.hit = Math.max(0, model.hit - dt * 9);
        const glow = model.hit * 0.16;
        for (const paint of model.paints) paint.emissive.setRGB(glow, glow * 0.85, glow * 0.7);
      }

      const up = info.up || {};
      model.coil.visible = !!up.tesla;
      if (model.coil.visible) model.coil.rotation.y += dt * 6;
      model.shield.visible = car.shield > 0;
      if (model.shield.visible) model.shield.material.opacity = 0.05 + 0.09 * (car.shield / (info.shieldMax || 1)) + Math.sin(time * 6) * 0.015 + model.hit * 0.18;

      const firing = (car.flags & CAR_FLAG.FIRING) !== 0;
      model.flash.visible = firing && Math.random() > 0.3;
      if (model.flash.visible) {
        model.flash.scale.setScalar(1.0 + Math.random() * 0.8);
        model.flash.material.rotation = Math.random() * 6.283;
      }

      const boosting = (car.flags & CAR_FLAG.NITRO) !== 0;
      model.jets.visible = boosting;
      if (boosting) for (const card of model.jets.children) card.scale.set(-(4.4 + Math.random() * 1.8), 1.3 + Math.random() * 0.5, 1);
      const tail = model.tail + 0.2, bx = car.x - fx * tail, bz = car.z - fz * tail;
      if (boosting && !model.boosting) this.effects.nitroKick(bx, bz);
      model.boosting = boosting;

      const isMe = car.id === state.myId;
      model.plate.visible = !isMe;
      if (!isMe) model.label.draw(info.name, info.lvl, car.hp / info.maxHp, info.shieldMax ? car.shield / info.shieldMax : 0, model.colorHex);

      // Tail-light streaks grow with speed and turn into cold blue ribbons on nitro.
      const speed = Math.abs(forward);
      const strength = boosting ? 0.9 : Math.max(0, Math.min(0.22, (speed - 30) / 90));
      const [r, g, b] = boosting ? [0.3, 0.75, 1] : [1, 0.1, 0.16];
      model.trails[0].update(bx - fz * 0.8, bz + fx * 0.8, 0.8, r, g, b, strength);
      model.trails[1].update(bx + fz * 0.8, bz - fx * 0.8, 0.8, r, g, b, strength);

      car.hpRatio = car.hp / info.maxHp;
      this.emit(car, boosting, forward, slip, fx, fz, bx, bz);
    }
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
