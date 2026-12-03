import * as THREE from 'three';
import { glowTexture } from '../textures.js';

/** Rockets (interpolated) and proximity mines (static), each keyed by server entity id. */
export class Projectiles {
  constructor(scene, effects, assets) {
    this.scene = scene;
    this.effects = effects;
    this.assets = assets;
    this.rockets = new Map();
    this.mines = new Map();
    this.glow = glowTexture();
    this.seen = new Set();
  }

  /**
   * A small air-to-ground missile, 1.8 m long, nose along +X: painted body with a red band,
   * nose cone, four tail fins and a dark nozzle with a white-hot core. Parts are shared.
   */
  makeRocket() {
    if (!this.missile) {
      const along = (g) => g.rotateZ(-Math.PI / 2); // cylinders and cones point along +X
      const metal = new THREE.MeshStandardMaterial({ color: 0xd6d8dc, roughness: 0.32, metalness: 0.55, envMapIntensity: 1.1 });
      const dark = new THREE.MeshStandardMaterial({ color: 0x26282c, roughness: 0.45, metalness: 0.8 });
      const band = new THREE.MeshStandardMaterial({ color: 0xc7202b, roughness: 0.4, metalness: 0.2 });
      const fin = new THREE.BoxGeometry(0.34, 0.24, 0.022).translate(-0.6, 0.2, 0);
      this.missile = [
        [along(new THREE.CylinderGeometry(0.085, 0.085, 1.15, 14)), metal],
        [along(new THREE.ConeGeometry(0.085, 0.36, 14)).translate(0.755, 0, 0), metal],
        [along(new THREE.CylinderGeometry(0.088, 0.088, 0.09, 14)).translate(0.36, 0, 0), band],
        [along(new THREE.CylinderGeometry(0.075, 0.06, 0.14, 12)).translate(-0.645, 0, 0), dark],
        ...[0, 1, 2, 3].map((k) => [fin.clone().rotateX((k * Math.PI) / 2 + Math.PI / 4), dark]),
      ];
    }
    const group = new THREE.Group();
    const body = new THREE.Group();
    for (const [geometry, material] of this.missile) {
      const part = new THREE.Mesh(geometry, material);
      part.castShadow = true;
      body.add(part);
    }
    group.add(body);
    group.userData.body = body;
    // Nozzle glow: small and white-hot; the flame itself is the painted plume in Effects.
    const flare = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: new THREE.Color(6, 3.6, 1.6), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    flare.position.x = -0.78; flare.scale.setScalar(1.1);
    group.add(flare);
    return group;
  }

  makeMine() {
    const group = new THREE.Group();
    const model = this.assets.model('mine');
    if (model) {
      model.scale.setScalar(2.6);
      model.position.y = 0.196 * 2.6;
      group.add(model);
    } else {
      group.add(new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.95, 0.3, 10), new THREE.MeshStandardMaterial({ color: 0x20232f })));
    }
    const lamp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: 0xff2040, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    lamp.position.y = 1.1; lamp.scale.setScalar(2.4);
    group.add(lamp);
    group.userData.lamp = lamp;
    return group;
  }

  sync(state, buffer, now, time) {
    const seen = this.seen;
    seen.clear();
    buffer.sampleRockets(now, (id, x, z, h, y, rb, ra, alpha = 1) => {
      y = y || 1.3;
      const pitch = ra ? ra[7] + ((rb[7] || 0) - (ra[7] || 0)) * alpha : rb[7] || 0;
      seen.add(id);
      let rocket = this.rockets.get(id);
      if (!rocket) {
        rocket = this.makeRocket(); this.rockets.set(id, rocket); this.scene.add(rocket);
        rocket.userData.px = x; rocket.userData.py = y; rocket.userData.pz = z;
        rocket.rotation.order = 'YZX';
        this.effects.rocketLaunch(x, y, z, h, pitch);
        this.onLaunch?.(rb[5]);
      }
      rocket.position.set(x, y, z);
      rocket.rotation.y = -h;
      rocket.rotation.z = pitch;
      // Spin-stabilised, with a slight weave as the seeker hunts its target.
      rocket.userData.body.rotation.x = time * 7 + id;

      this.effects.rocketTrail(x, y, z, h, pitch, rocket.userData.px, rocket.userData.py, rocket.userData.pz);
      rocket.userData.px = x; rocket.userData.py = y; rocket.userData.pz = z;
    });
    for (const [id, rocket] of this.rockets) if (!seen.has(id)) { this.scene.remove(rocket); this.rockets.delete(id); }

    seen.clear();
    for (const m of state.mines) {
      seen.add(m[0]);
      let mine = this.mines.get(m[0]);
      if (!mine) {
        mine = this.makeMine();
        mine.position.set(m[1], this.track ? this.track.heightAt(m[1], m[2]) : 0, m[2]);
        this.mines.set(m[0], mine);
        this.scene.add(mine);
      }
      const armed = m[3] === 1, own = m[4] === state.myId, lamp = mine.userData.lamp;
      lamp.material.color.setHex(own ? 0x22e1ff : 0xff2040);
      lamp.visible = armed ? Math.floor(time * 6) % 2 === 0 : true;
    }
    for (const [id, mine] of this.mines) if (!seen.has(id)) { this.scene.remove(mine); this.mines.delete(id); }
  }
}
