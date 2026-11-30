import * as THREE from 'three';
import { glowTexture } from '../textures.js';

const SIGNS = ['signNeonBay', 'signTurbo', 'signKyneta'];
const BEAM_COLORS = [0x8fdcff, 0xff8fd0, 0xfff0c0];
const GRAVITY = 14, SPARKS_PER_SHELL = 110, SHELLS = 6;

/**
 * The city at night: neon signs on the rooftops nearest the circuit, searchlights sweeping
 * the sky, and fireworks over the start line. Pure dressing, the simulation never sees it.
 */
export function buildNightlife(scene, track, assets, world) {
  // ── Rooftop neon ──────────────────────────────────────────────────────────
  const picked = [];
  for (const roof of world.roofs) {
    if (picked.length >= 16) break;
    if (picked.some((other) => Math.hypot(other.x - roof.x, other.z - roof.z) < 130)) continue;
    picked.push(roof);
  }
  const strut = new THREE.MeshBasicMaterial({ color: 0x0b0c16 });
  picked.forEach((roof, n) => {
    const map = assets.texture(SIGNS[n % SIGNS.length]);
    if (!map) return;
    const group = new THREE.Group();
    group.position.set(roof.x, roof.h, roof.z);
    group.rotation.y = Math.atan2(roof.toX, roof.toZ); // face the road
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(40, 10), new THREE.MeshBasicMaterial({ map, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    sign.position.set(0, 8.5, 4);
    sign.renderOrder = 3;
    group.add(sign);
    for (const x of [-15, 0, 15]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.5, 4, 0.5), strut);
      post.position.set(x, 2, 3.6);
      group.add(post);
    }
    scene.add(group);
  });

  // ── Searchlights ──────────────────────────────────────────────────────────
  const beamGeometry = new THREE.CylinderGeometry(7, 0.5, 300, 14, 1, true).translate(0, 150, 0);
  const beams = [];
  const start = track.pointAt(0);
  const bases = [
    ...[[-60, 46], [-60, -46], [70, 52], [70, -52]].map(([along, across]) => ({
      x: start.x + Math.cos(start.h) * along - Math.sin(start.h) * across, y: 0, z: start.z + Math.sin(start.h) * along + Math.cos(start.h) * across,
    })),
    ...picked.filter((_, n) => n % 3 === 1).slice(0, 4).map((roof) => ({ x: roof.x, y: roof.h, z: roof.z })),
  ];
  bases.forEach((base, n) => {
    const beam = new THREE.Mesh(beamGeometry, new THREE.MeshBasicMaterial({ color: BEAM_COLORS[n % 3], opacity: 0.038, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    beam.position.set(base.x, base.y, base.z);
    beam.rotation.order = 'YXZ';
    beam.renderOrder = 3;
    scene.add(beam);
    beams.push({ beam, phase: n * 1.7, speed: 0.22 + (n % 3) * 0.07, dir: n % 2 ? 1 : -1 });
  });

  // ── Fireworks over the start line ─────────────────────────────────────────
  const count = SHELLS * SPARKS_PER_SHELL;
  const positions = new Float32Array(count * 3), colors = new Float32Array(count * 3);
  const velocity = new Float32Array(count * 3), life = new Float32Array(count), tint = new Float32Array(count * 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3).setUsage(THREE.DynamicDrawUsage));
  const fireworks = new THREE.Points(geometry, new THREE.PointsMaterial({ size: 5, map: glowTexture(), vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  fireworks.frustumCulled = false;
  scene.add(fireworks);
  const palette = [[1, 0.35, 0.6], [0.3, 0.9, 1], [1, 0.82, 0.3], [0.7, 0.5, 1], [0.5, 1, 0.5]];
  let shell = 0, nextShell = 1.5, last = 0;
  const launch = () => {
    const cx = start.x + (Math.random() - 0.5) * 260, cz = start.z + (Math.random() - 0.5) * 260, cy = 90 + Math.random() * 70;
    const [r, g, b] = palette[Math.floor(Math.random() * palette.length)];
    const power = 16 + Math.random() * 12;
    for (let k = 0; k < SPARKS_PER_SHELL; k++) {
      const i = shell * SPARKS_PER_SHELL + k;
      // Even directions on a sphere.
      const u = Math.random() * 2 - 1, a = Math.random() * 6.283, s = Math.sqrt(1 - u * u), speed = power * (0.75 + Math.random() * 0.25);
      positions[i * 3] = cx; positions[i * 3 + 1] = cy; positions[i * 3 + 2] = cz;
      velocity[i * 3] = s * Math.cos(a) * speed; velocity[i * 3 + 1] = u * speed; velocity[i * 3 + 2] = s * Math.sin(a) * speed;
      tint[i * 3] = r; tint[i * 3 + 1] = g; tint[i * 3 + 2] = b;
      life[i] = 1.6 + Math.random() * 0.7;
    }
    shell = (shell + 1) % SHELLS;
  };

  return {
    update(time) {
      const dt = Math.min(0.05, Math.max(0, time - last));
      last = time;
      for (const { beam, phase, speed, dir } of beams) {
        beam.rotation.y = time * speed * dir + phase;
        beam.rotation.x = 0.5 + Math.sin(time * 0.31 + phase) * 0.22;
      }
      if (time > nextShell) { launch(); nextShell = time + 0.7 + Math.random() * 1.9; }
      const drag = Math.exp(-1.5 * dt);
      for (let i = 0; i < count; i++) {
        if (life[i] <= 0) continue;
        life[i] -= dt;
        const k = Math.max(0, Math.min(1, life[i]));
        const j = i * 3;
        velocity[j] *= drag; velocity[j + 1] = velocity[j + 1] * drag - GRAVITY * dt; velocity[j + 2] *= drag;
        positions[j] += velocity[j] * dt; positions[j + 1] += velocity[j + 1] * dt; positions[j + 2] += velocity[j + 2] * dt;
        // Sparks crackle as they die.
        const flicker = k < 0.5 ? 0.6 + Math.random() * 0.4 : 1;
        colors[j] = tint[j] * k * flicker; colors[j + 1] = tint[j + 1] * k * flicker; colors[j + 2] = tint[j + 2] * k * flicker;
      }
      geometry.attributes.position.needsUpdate = true;
      geometry.attributes.color.needsUpdate = true;
    },
  };
}
