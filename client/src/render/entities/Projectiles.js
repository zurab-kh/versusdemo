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

  makeRocket() {
    const group = new THREE.Group();
    const model = this.assets.model('rocket');
    if (model) {
      // Source nose points along +Z; turn it to +X like every other moving thing.
      model.rotation.y = Math.PI / 2;
      model.scale.setScalar(3.3);
      group.add(model);
    } else {
      group.add(new THREE.Mesh(new THREE.ConeGeometry(0.3, 1.6, 8).rotateZ(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffe2a0 })));
    }
    const flare = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: 0xffa040, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    flare.material.color.setRGB(5, 2.6, 0.8);
    flare.position.x = -1.7; flare.scale.setScalar(4.2);
    group.add(flare);
    // Engine plume: two crossed flame cards, like the nitro jets but hotter and longer.
    const plume = this.assets.texture('fxPlume') ? null : this.assets.texture('vfxJet');
    if (plume) {
      const material = new THREE.MeshBasicMaterial({ map: plume, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide });
      for (const twist of [0, Math.PI / 2]) {
        const card = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).translate(0.5, 0, 0), material);
        card.scale.set(-4.2, 1.1, 1);
        card.rotation.x = twist;
        card.position.x = -1.1;
        group.add(card);
      }
    }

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
    buffer.sampleRockets(now, (id, x, z, h) => {
      seen.add(id);
      let rocket = this.rockets.get(id);
      if (!rocket) {
        rocket = this.makeRocket(); this.rockets.set(id, rocket); this.scene.add(rocket);
        rocket.userData.px = x; rocket.userData.pz = z;
        this.effects.rocketLaunch(x, z, h);
      }
      rocket.position.set(x, 1.3, z);
      rocket.rotation.y = -h;
      rocket.rotation.x = time * 5;
      // A slight weave sells the seeker hunting for its target.
      rocket.position.y = 1.3 + Math.sin(time * 11 + id) * 0.12;
      this.effects.rocketTrail(x, 1.3, z, h, rocket.userData.px, rocket.userData.pz);
      rocket.userData.px = x; rocket.userData.pz = z;
    });
    for (const [id, rocket] of this.rockets) if (!seen.has(id)) { this.scene.remove(rocket); this.rockets.delete(id); }

    seen.clear();
    for (const m of state.mines) {
      seen.add(m[0]);
      let mine = this.mines.get(m[0]);
      if (!mine) {
        mine = this.makeMine();
        mine.position.set(m[1], 0, m[2]);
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
