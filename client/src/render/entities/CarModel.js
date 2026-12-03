import * as THREE from 'three';
import { createLabel, glowTexture } from '../textures.js';
import { createWheels } from './Wheels.js';

/**
 * How each generated car mesh sits in the game. Sources are normalised to 1 unit on their
 * longest side and centred on the origin; `yaw` turns the nose to +X, `lift` puts the wheels
 * on the ground (half the source height), `muzzle` is where the guns flash.
 */
const BODIES = [
  { model: 'car-a', scale: 4.8, yaw: 0, lift: 0.149, muzzle: [1.0, 1.02, 0], roof: 1.5, footprint: [6.4, 3.6] },
  { model: 'car-b', scale: 5.0, yaw: Math.PI / 2, lift: 0.232, muzzle: [0.35, 2.25, 0], roof: 2.4, footprint: [6.6, 3.8] },
  { model: 'car-c', scale: 4.6, yaw: 0, lift: 0.291, muzzle: [-1.3, 2.5, 0], roof: 2.8, footprint: [6.2, 4.0] },
];
const WHITE = new THREE.Color(0xffffff);
let glowTex = null;


function flat(texture, color, opacity, blending, w, d, y) {
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: texture, color, transparent: true, opacity, blending, depthWrite: false }),
  );
  mesh.scale.set(w, 1, d);
  mesh.position.y = y;
  return mesh;
}

/** Fallback when the model file is unavailable: a simple wedge so the game stays playable. */
function placeholder(paint) {
  const group = new THREE.Group();
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.7, 2.1), paint);
  chassis.position.y = 0.7;
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(2, 0.6, 1.7), new THREE.MeshStandardMaterial({ color: 0x0a0f1e, roughness: 0.1, metalness: 0.9 }));
  cabin.position.set(-0.3, 1.3, 0);
  group.add(chassis, cabin);
  return group;
}

/** One combat car. Forward is +X; the root group sits on the ground at the car's position. */
export function createCarModel(assets, colorHex, bodyIndex = 1) {
  glowTex ||= glowTexture();
  const spec = BODIES[bodyIndex] || BODIES[1];
  const color = new THREE.Color(colorHex);
  // Team colour tints the pearl-white paint while armour and glass keep their own darkness.
  const tint = WHITE.clone().lerp(color, 0.93);

  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const paints = [];
  let wheels = null;
  const source = assets.model(spec.model);
  if (source) {
    source.traverse((node) => {
      if (!node.isMesh) return;
      // Showroom paint: the generated PBR maps under a glossy clear coat.
      const base = node.material;
      node.material = new THREE.MeshPhysicalMaterial({
        map: base.map, normalMap: base.normalMap, roughnessMap: base.roughnessMap, metalnessMap: base.metalnessMap,
        roughness: base.roughness, metalness: base.metalness, clearcoat: 1, clearcoatRoughness: 0.08,
      });
      node.material.color.copy(tint);
      node.material.envMapIntensity = 1.2;
      node.material.emissive = new THREE.Color(0, 0, 0);
      node.castShadow = true;
      paints.push(node.material);
    });
    const holder = new THREE.Group();
    holder.scale.setScalar(spec.scale);
    holder.rotation.y = spec.yaw;
    holder.position.y = spec.lift * spec.scale;
    holder.add(source);
    body.add(holder);
    wheels = createWheels(bodyIndex, holder);
    body.add(wheels.group);
  } else {
    const paint = new THREE.MeshStandardMaterial({ color, roughness: 0.3, metalness: 0.6 });
    paints.push(paint);
    body.add(placeholder(paint));
  }

  const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: assets.texture('vfxMuzzle') || glowTex, color: 0xffe0b0, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  flash.material.color.setRGB(3, 2.2, 1.1);
  flash.position.set(spec.muzzle[0] + 1.1, spec.muzzle[1], spec.muzzle[2]);
  flash.visible = false;
  body.add(flash);
  // Laser charge: a blue-white orb that swells at the muzzle while the trigger is held.
  const charge = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: new THREE.Color(1.4, 3, 5), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  charge.position.copy(flash.position).x -= 0.6;
  charge.visible = false;
  body.add(charge);

  // Nitro afterburners: two crossed flame cards per exhaust, hot end at the tailpipe.
  const jets = new THREE.Group();
  const jetMap = assets.texture('vfxJet');
  if (jetMap) {
    const jetGeo = new THREE.PlaneGeometry(1, 1).translate(0.5, 0, 0);
    const jetMat = new THREE.MeshBasicMaterial({ map: jetMap, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide });
    for (const z of [0.55, -0.55]) for (const twist of [0, Math.PI / 2]) {
      const card = new THREE.Mesh(jetGeo, jetMat);
      card.scale.set(-5.2, 1.5, 1);
      card.rotation.x = twist;
      card.position.set(-spec.footprint[0] * 0.36, 0.7, z);
      jets.add(card);
    }
  }
  jets.visible = false;
  body.add(jets);

  // Rocket pod: a four-tube launcher on a roof rail, tilted up the way the rockets climb.
  // Shown once the rocket upgrade is fitted; it kicks back on every launch.
  const pod = new THREE.Group();
  const podMetal = new THREE.MeshStandardMaterial({ color: 0x3b3f45, roughness: 0.45, metalness: 0.75 });
  const podDark = new THREE.MeshStandardMaterial({ color: 0x0d0e10, roughness: 0.8, metalness: 0.2 });
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.42, 0.62), podMetal);
  box.castShadow = true;
  pod.add(box);
  for (const [ty, tz] of [[0.1, 0.15], [0.1, -0.15], [-0.1, 0.15], [-0.1, -0.15]]) {
    const tube = new THREE.Mesh(new THREE.CircleGeometry(0.075, 12).rotateY(Math.PI / 2), podDark);
    tube.position.set(0.48, ty, tz);
    pod.add(tube);
  }
  const rail = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.12, 0.16), podMetal);
  rail.position.set(-0.05, -0.28, 0);
  pod.add(rail);
  pod.rotation.z = 0.42;
  pod.visible = false;
  body.add(pod);

  // Tesla upgrade: a glowing coil hovering over the roof.
  const coil = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.08, 8, 22).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x9fefff }));
  coil.position.set(-0.4, spec.roof + 0.45, 0);
  body.add(coil);

  const shield = new THREE.Mesh(
    new THREE.SphereGeometry(3.3, 24, 14),
    new THREE.MeshBasicMaterial({ color: 0x1c7fa6, transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  shield.position.y = 0.9;
  shield.scale.set(1, 0.62, 0.8);
  root.add(shield);

  const [fw, fd] = spec.footprint;
  const shadow = flat(glowTex, 0x000000, 0.5, THREE.NormalBlending, fw * 1.1, fd * 1.15, 0.035);
  root.add(shadow);
  // A faint wash of the paint colour on the road: reflected light, not underglow.
  const glow = flat(glowTex, color, 0.07, THREE.AdditiveBlending, fw * 1.35, fd * 1.5, 0.05);
  root.add(glow);

  // Head and tail lamps read at a distance and tell you which way a car is pointing.
  const lamp = (hex, x, size) => {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: hex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.85 }));
    sprite.position.set(x, 0.85, 0); sprite.scale.set(size * 1.8, size, 1);
    body.add(sprite);
    return sprite;
  };
  const lamps = [lamp(0xfff0c8, fw * 0.36, 1.1), lamp(0xff2038, -fw * 0.38, 0.75)];
  lamps[1].material.opacity = 0.55;
  // Headlight pool thrown onto the road ahead.
  const beam = flat(glowTex, 0xffe2b0, 0.05, THREE.AdditiveBlending, 15, 7, 0.07);
  beam.position.x = fw * 0.36 + 6.5;
  root.add(beam);

  const label = createLabel();
  const plate = new THREE.Sprite(new THREE.SpriteMaterial({ map: label.texture, transparent: true, depthWrite: false, depthTest: false }));
  plate.scale.set(4.2, 1.05, 1);
  plate.position.y = spec.roof + 2.2;
  plate.renderOrder = 10;
  root.add(plate);

  return {
    root, body, wheels, shadow, flash, charge, chargeT: 0, pod, podKick: 0, jets, coil, shield, glow, beam, lamps, plate, label, paints, tint, color, colorHex, spec,
    tail: fw * 0.36, roll: 0, pitch: 0, tilt: 0, lift: 0, ti: -1, lastForward: 0, hit: 0, wrecked: false, boosting: false, trails: null,
  };
}
