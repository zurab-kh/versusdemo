import * as THREE from 'three';

/**
 * The generated car bodies are single sculpted meshes, so their wheels cannot turn. This module
 * finds where each body's four tyres touch the ground and fits real wheels over them: separate
 * meshes that roll with the car's speed and steer at the front.
 */

const layouts = new Map(); // body index → [{ x, z, r, w, front }]
const point = new THREE.Vector3();
let tyreMaterial = null, rimMaterial = null;

function textures() {
  // Tread: chunky blocks around the circumference, so rotation is easy to read.
  const tread = document.createElement('canvas');
  tread.width = 256; tread.height = 64;
  let g = tread.getContext('2d');
  g.fillStyle = '#0d0d0e'; g.fillRect(0, 0, 256, 64);
  g.fillStyle = '#1c1c1e';
  for (let i = 0; i < 16; i++) { g.fillRect(i * 16 + 2, 4, 9, 24); g.fillRect(i * 16 + 9, 36, 9, 24); }
  const treadTex = new THREE.CanvasTexture(tread);
  treadTex.wrapS = THREE.RepeatWrapping; treadTex.repeat.set(2, 1);
  treadTex.colorSpace = THREE.SRGBColorSpace;

  // Rim: a five-spoke alloy with a dark barrel behind it.
  const rim = document.createElement('canvas');
  rim.width = rim.height = 256;
  g = rim.getContext('2d');
  g.fillStyle = '#0b0b0c'; g.beginPath(); g.arc(128, 128, 128, 0, 6.3); g.fill();
  g.fillStyle = '#17181a'; g.beginPath(); g.arc(128, 128, 96, 0, 6.3); g.fill();
  g.strokeStyle = '#b9bcc2'; g.lineWidth = 9; g.beginPath(); g.arc(128, 128, 96, 0, 6.3); g.stroke();
  g.lineCap = 'round';
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    g.strokeStyle = '#c9ccd2'; g.lineWidth = 22;
    g.beginPath(); g.moveTo(128, 128); g.lineTo(128 + Math.cos(a) * 88, 128 + Math.sin(a) * 88); g.stroke();
    g.strokeStyle = '#70747c'; g.lineWidth = 6;
    g.beginPath(); g.moveTo(128, 128); g.lineTo(128 + Math.cos(a) * 84, 128 + Math.sin(a) * 84); g.stroke();
  }
  g.fillStyle = '#d6d8dc'; g.beginPath(); g.arc(128, 128, 24, 0, 6.3); g.fill();
  g.fillStyle = '#3a3c40'; g.beginPath(); g.arc(128, 128, 9, 0, 6.3); g.fill();
  const rimTex = new THREE.CanvasTexture(rim);
  rimTex.colorSpace = THREE.SRGBColorSpace;

  tyreMaterial = new THREE.MeshStandardMaterial({ map: treadTex, roughness: 0.92, metalness: 0, envMapIntensity: 0.25 });
  rimMaterial = new THREE.MeshStandardMaterial({ map: rimTex, roughness: 0.35, metalness: 0.75, envMapIntensity: 1, transparent: true, alphaTest: 0.5 });
}

/**
 * Locate the tyres of a body. `holder` is the already scaled and oriented model, standing on
 * the ground with its nose toward +X; vertices are read in that space.
 */
function measure(holder) {
  holder.updateMatrixWorld(true);
  const pts = [];
  let minX = Infinity, maxX = -Infinity, maxY = 0, maxZ = 0;
  holder.traverse((node) => {
    if (!node.isMesh) return;
    const attribute = node.geometry.attributes.position;
    const stride = Math.max(1, Math.floor(attribute.count / 40000));
    for (let i = 0; i < attribute.count; i += stride) {
      point.fromBufferAttribute(attribute, i).applyMatrix4(node.matrixWorld);
      pts.push(point.x, point.y, point.z);
      minX = Math.min(minX, point.x); maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y); maxZ = Math.max(maxZ, Math.abs(point.z));
    }
  });
  const midX = (minX + maxX) / 2, wheels = [];
  for (const front of [true, false]) for (const side of [1, -1]) {
    // Contact patch: the lowest vertices in this quarter of the car.
    let n = 0, sx = 0, zIn = Infinity, zOut = 0;
    for (let i = 0; i < pts.length; i += 3) {
      const x = pts[i], y = pts[i + 1], z = pts[i + 2] * side;
      if (y > 0.14 || z < maxZ * 0.35 || (x > midX) !== front) continue;
      n++; sx += x; zIn = Math.min(zIn, z); zOut = Math.max(zOut, z);
    }
    if (n < 4) continue;
    const cx = sx / n;
    // Radius: how high the outer sidewall rises directly above the contact patch.
    let top = 0;
    for (let i = 0; i < pts.length; i += 3) {
      const z = pts[i + 2] * side;
      if (z > zOut - 0.07 && Math.abs(pts[i] - cx) < 0.12) top = Math.max(top, pts[i + 1]);
    }
    const r = Math.max(0.36, Math.min(maxY * 0.42, top / 2 || 0.5));
    const w = Math.max(0.34, Math.min(0.85, zOut - zIn));
    wheels.push({ x: cx, z: side * (zOut - w / 2), r, w, front, side });
  }
  return wheels;
}

/** Build the four wheels for a body. Returns { group, spin(distance), steer(angle) }. */
export function createWheels(bodyIndex, holder) {
  if (!tyreMaterial) textures();
  if (!layouts.has(bodyIndex)) layouts.set(bodyIndex, measure(holder));
  const group = new THREE.Group(), parts = [];
  for (const spec of layouts.get(bodyIndex)) {
    const r = spec.r * 1.04, w = spec.w * 1.1;
    const pivot = new THREE.Group();   // steers
    const roller = new THREE.Group();  // rolls
    pivot.position.set(spec.x, r, spec.z + spec.side * 0.03);
    const tyre = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 22, 1).rotateX(Math.PI / 2), tyreMaterial);
    tyre.castShadow = true;
    const face = new THREE.Mesh(new THREE.CircleGeometry(r * 0.74, 24), rimMaterial);
    face.position.z = spec.side * (w / 2 + 0.012);
    if (spec.side < 0) face.rotation.y = Math.PI;
    roller.add(tyre, face);
    pivot.add(roller);
    group.add(pivot);
    parts.push({ pivot, roller, r, front: spec.front });
  }
  return {
    group,
    /** Roll every wheel for `distance` metres of forward travel. */
    spin(distance) { for (const p of parts) p.roller.rotation.z -= distance / p.r; },
    /** Turn the front wheels; positive steers toward +Z (the car's right). */
    steer(angle) { for (const p of parts) if (p.front) p.pivot.rotation.y = -angle; },
  };
}
