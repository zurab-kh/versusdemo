import * as THREE from 'three';
import { glowTexture } from '../textures.js';

const sunScreen = new THREE.Vector3(), forward = new THREE.Vector3(), toSun = new THREE.Vector3();

/**
 * The low sun as a lens would see it: a wide warm glow on the horizon and a string of faint
 * ghosts that slides across the frame as the camera turns toward it.
 */
export class SunFlare {
  constructor(scene, world) {
    this.position = world.sunVisual.clone().multiplyScalar(2300).add(world.center);
    const map = glowTexture();
    const sprite = (color, opacity, depthTest) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, color, opacity, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest, fog: false }));
      s.renderOrder = 6;
      scene.add(s);
      return s;
    };
    // Buildings hide the glow itself; the ghosts live on the lens and ignore depth.
    this.glow = sprite(0xffb070, 0.26, true);
    this.glow.position.copy(this.position);
    this.glow.scale.setScalar(820);
    this.ghosts = [[0.35, 0xff8a5c, 60], [0.62, 0x7ad8ff, 34], [0.95, 0xffd08a, 90], [1.35, 0xc79bff, 48]].map(([along, color, size]) => {
      const ghost = sprite(color, 0, false);
      ghost.userData = { along, size };
      return ghost;
    });
  }

  update(camera) {
    camera.getWorldDirection(forward);
    toSun.copy(this.position).sub(camera.position).normalize();
    const facing = forward.dot(toSun);
    sunScreen.copy(this.position).project(camera);
    const onScreen = facing > 0 && Math.abs(sunScreen.x) < 1.15 && Math.abs(sunScreen.y) < 1.15;
    const strength = onScreen ? Math.max(0, 1 - Math.hypot(sunScreen.x, sunScreen.y) * 0.75) : 0;
    for (const ghost of this.ghosts) {
      ghost.visible = strength > 0.02;
      if (!ghost.visible) continue;
      // Ghosts sit on the line from the sun through the centre of the frame.
      const { along, size } = ghost.userData;
      ghost.position.set(sunScreen.x * (1 - along * 1.6), sunScreen.y * (1 - along * 1.6), 0.2).unproject(camera);
      const distance = ghost.position.distanceTo(camera.position);
      ghost.scale.setScalar(size * distance * 0.0016);
      ghost.material.opacity = strength * 0.16;
    }
  }
}
