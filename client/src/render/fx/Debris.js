import * as THREE from 'three';

/** Tumbling wreck chunks and ground scorch decals left behind by explosions. */
export class Debris {
  constructor(scene, scorchTexture) {
    this.yo = 0; // ground height under the current effect
    const geometry = new THREE.BoxGeometry(0.34, 0.12, 0.24);
    const material = new THREE.MeshStandardMaterial({ color: 0x24242c, roughness: 0.6, metalness: 0.6, emissive: 0xff5a14, emissiveIntensity: 0 });
    this.chunks = Array.from({ length: 36 }, () => {
      const mesh = new THREE.Mesh(geometry, material.clone());
      mesh.visible = false;
      scene.add(mesh);
      return { mesh, vx: 0, vy: 0, vz: 0, sx: 0, sz: 0, life: 0 };
    });
    this.chunkCursor = 0;

    const decal = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.scorches = Array.from({ length: 14 }, () => {
      const mesh = new THREE.Mesh(decal, new THREE.MeshBasicMaterial({ color: 0x050406, alphaMap: scorchTexture, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }));
      mesh.visible = false; mesh.renderOrder = 2;
      scene.add(mesh);
      return { mesh, life: 0 };
    });
    this.scorchCursor = 0;
  }

  scatter(x, z, count, power) {
    for (let i = 0; i < count; i++) {
      const c = this.chunks[this.chunkCursor = (this.chunkCursor + 1) % this.chunks.length];
      const a = Math.random() * 6.283, s = power * (0.35 + Math.random() * 0.65);
      c.mesh.position.set(x, this.yo + 1 + Math.random(), z);
      c.floor = this.yo + 0.12;
      c.mesh.scale.setScalar(0.6 + Math.random() * 1.1);
      c.vx = Math.cos(a) * s; c.vz = Math.sin(a) * s; c.vy = 9 + Math.random() * 14;
      c.sx = (Math.random() - 0.5) * 18; c.sz = (Math.random() - 0.5) * 18;
      c.life = 2.2; c.mesh.visible = true;
      c.mesh.material.emissiveIntensity = 0.9;
    }
  }

  scorch(x, z, size) {
    const s = this.scorches[this.scorchCursor = (this.scorchCursor + 1) % this.scorches.length];
    s.mesh.position.set(x, this.yo + 0.045, z);
    s.mesh.rotation.y = Math.random() * 6.283;
    s.mesh.scale.set(size, 1, size);
    s.life = 14; s.mesh.visible = true;
  }

  update(dt) {
    for (const c of this.chunks) {
      if (c.life <= 0) continue;
      c.life -= dt;
      c.vy -= 32 * dt;
      const p = c.mesh.position;
      p.x += c.vx * dt; p.y += c.vy * dt; p.z += c.vz * dt;
      if (p.y < (c.floor ?? 0.12)) { p.y = c.floor ?? 0.12; c.vy *= -0.32; c.vx *= 0.6; c.vz *= 0.6; c.sx *= 0.5; c.sz *= 0.5; }
      c.mesh.rotation.x += c.sx * dt; c.mesh.rotation.z += c.sz * dt;
      c.mesh.material.emissiveIntensity = Math.max(0, c.mesh.material.emissiveIntensity - dt * 0.9);
      if (c.life <= 0) c.mesh.visible = false;
    }
    for (const s of this.scorches) {
      if (s.life <= 0) continue;
      s.life -= dt;
      s.mesh.material.opacity = Math.min(0.9, s.life / 4);
      if (s.life <= 0) s.mesh.visible = false;
    }
  }
}
