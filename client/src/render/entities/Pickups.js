import * as THREE from 'three';
import { glowTexture } from '../textures.js';

/** Repair pads: a floating supply crate over a glowing ring on the road. */
export class Pickups {
  constructor(scene, track, assets) {
    const glowMap = glowTexture();
    this.items = track.pickups.map((index) => {
      const p = track.pointAt(index);
      const group = new THREE.Group();
      group.position.set(p.x, 0, p.z);
      const ring = new THREE.Mesh(new THREE.RingGeometry(2.7, 3.2, 36).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x7cff5b, transparent: true, opacity: 0.8, side: THREE.DoubleSide }));
      ring.position.y = 0.06;
      const glow = new THREE.Mesh(new THREE.PlaneGeometry(10, 10).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: glowMap, color: 0x7cff5b, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false }));
      glow.position.y = 0.07;
      let crate = assets.model('crate');
      if (crate) crate.scale.setScalar(2.7);
      else {
        crate = new THREE.Group();
        const green = new THREE.MeshBasicMaterial({ color: 0x7cff5b });
        crate.add(new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.45, 0.45), green), new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.5, 0.45), green));
      }
      crate.position.y = 2.2;
      group.add(ring, glow, crate);
      scene.add(group);
      return { group, crate };
    });
  }

  sync(mask, time) {
    this.items.forEach((item, i) => {
      item.group.visible = (mask & (1 << i)) !== 0;
      item.crate.rotation.y = time * 1.6 + i;
      item.crate.position.y = 2.2 + Math.sin(time * 3 + i) * 0.3;
    });
  }
}
