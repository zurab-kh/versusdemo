import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildEnvironment } from './scene/Environment.js';
import { buildTrackMesh } from './scene/TrackMesh.js';
import { buildScenery } from './scene/Scenery.js';
import { CarViews } from './entities/CarViews.js';
import { Projectiles } from './entities/Projectiles.js';
import { Pickups } from './entities/Pickups.js';
import { Effects } from './fx/Effects.js';
import { ChaseCamera } from './ChaseCamera.js';
import { Quality } from './Quality.js';
import { SunFlare } from './fx/SunFlare.js';
import { buildNightlife } from './scene/Nightlife.js';
import { buildTerrain } from './scene/Terrain.js';
import { LockArc } from './fx/LockArc.js';

/**
 * Owns the WebGL context, scene graph and post-processing. It is told what to draw each frame;
 * it never reads the network or input directly.
 */
/**
 * Final pass: radial speed blur, a trace of lens fringing, saturation lift, teal-and-orange
 * split toning, vignette and film grain. One full-screen shader instead of five.
 */
/** Clamps the scene before bloom so one overexposed pixel cannot smear into a white-out. */
const SAFE = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
    void main(){ vec3 c = texture2D(tDiffuse, vUv).rgb; c = clamp(c, 0.0, 16.0); if (!(c.r + c.g + c.b < 60.0)) c = vec3(0.0); gl_FragColor = vec4(c, 1.0); }`,
};

const FINISH = {
  uniforms: { tDiffuse: { value: null }, uBlur: { value: 0 }, uTime: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uBlur; uniform float uTime; varying vec2 vUv;
    void main(){
      vec2 d = vUv - vec2(0.5, 0.46);
      float r2 = dot(d, d);
      vec3 c;
      if (uBlur > 0.01) {
        float amount = uBlur * 0.05 * smoothstep(0.1, 0.62, sqrt(r2));
        vec3 sum = vec3(0.0);
        for (int i = 0; i < 7; i++) sum += texture2D(tDiffuse, vUv - d * amount * (float(i) / 6.0)).rgb;
        c = sum / 7.0;
      } else {
        c = texture2D(tDiffuse, vUv).rgb;
      }
      float fringe = (0.006 + uBlur * 0.014) * r2;
      c.r = mix(c.r, texture2D(tDiffuse, vUv + d * fringe).r, 0.65);
      c.b = mix(c.b, texture2D(tDiffuse, vUv - d * fringe).b, 0.65);
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      // This runs on scene-linear HDR colour (tone mapping comes after), so it must stay safe
      // for values far above 1: no polynomial curves, and anything non-finite is discarded.
      c = clamp(c, 0.0, 24.0);
      if (!(c.r + c.g + c.b < 100.0)) c = vec3(0.0);
      c = mix(vec3(l), c, 1.06);
      c += mix(vec3(-0.008, 0.0, 0.012), vec3(0.012, 0.004, -0.01), smoothstep(0.15, 0.85, l));
      c *= 1.0 - smoothstep(0.34, 0.95, r2 * 2.2) * 0.45;
      c += (fract(sin(dot(vUv + fract(uTime), vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.012;
      gl_FragColor = vec4(max(c, 0.0), 1.0);
    }`,
};

export class Renderer {
  constructor(canvas, track, assets) {
    this.canvas = canvas;
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.gl.toneMapping = THREE.ACESFilmicToneMapping;
    this.gl.toneMappingExposure = 1.05;
    this.gl.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.5, 6000);
    const pmrem = new THREE.PMREMGenerator(this.gl);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.75;
    this.speedBlur = 0;
    this.tunnel = 0;
    this.baseEnvironment = 0.75;

    this.world = buildEnvironment(this.scene, track, assets);
    const skyLight = this.world.bakeEnvironment(this.gl);
    if (skyLight) { this.scene.environment = skyLight; this.scene.environmentIntensity = this.baseEnvironment = 1.0; }
    this.flare = new SunFlare(this.scene, this.world);
    this.road = buildTrackMesh(this.scene, track, assets);
    this.scenery = buildScenery(this.scene, track, assets, this.world);
    // City lights (rooftop neon, searchlights, fireworks) belong to the city circuit only.
    this.nightlife = track.kind === 'nature' ? { update() {} } : buildNightlife(this.scene, track, assets, this.world);
    buildTerrain(this.scene, track, assets, this.world);
    this.effects = new Effects(this.scene, assets, track);
    this.cars = new CarViews(this.scene, this.effects, assets, track);
    this.projectiles = new Projectiles(this.scene, this.effects, assets);
    this.projectiles.onLaunch = (owner) => this.cars.launched(owner);
    this.projectiles.track = track;
    this.reticle = createReticle();
    this.scene.add(this.reticle);
    this.projected = new THREE.Vector3();
    this.raycaster = new THREE.Raycaster(); // used by diagnostics and tools
    this.lockArc = new LockArc(this.scene);
    this.pickups = new Pickups(this.scene, track, assets);
    this.chase = new ChaseCamera(this.camera, track);
    // Real headlights for the local car: one spot light that actually illuminates the road.
    this.headlight = new THREE.SpotLight(0xfff0d8, 0, 90, 0.48, 0.8, 1.6);
    this.scene.add(this.headlight, this.headlight.target);

    this.quality = new Quality((preset) => this.applyQuality(preset));
    this.applyQuality(this.quality.preset);
    window.addEventListener('resize', () => this.resize());
    // Compile every shader up front so the first explosion does not hitch.
    this.gl.compile(this.scene, this.camera);
  }

  /** (Re)build the post-processing chain for a preset. */
  applyQuality(preset) {
    const dpr = window.devicePixelRatio || 1;
    // Ultra supersamples: it renders above the screen's own resolution and scales down.
    this.basePixelRatio = preset.supersample ? Math.min(2.5, dpr * preset.supersample) : Math.min(dpr, 2, preset.pixelRatio);
    this.dynamic = 1; this.frameAvg = 1 / 60; this.dynClock = 0; this.fastFor = 0;
    this.pixelRatio = this.basePixelRatio;
    // Real shadows from the sun; the map size follows the preset and low turns them off.
    const sun = this.world.sun;
    this.gl.shadowMap.enabled = preset.shadows > 0;
    sun.castShadow = preset.shadows > 0;
    if (preset.shadows && sun.shadow.mapSize.x !== preset.shadows) {
      sun.shadow.mapSize.set(preset.shadows, preset.shadows);
      sun.shadow.map?.dispose(); sun.shadow.map = null;
    }
    // The low preset drops the extra lights: fewer lights means cheaper shaders everywhere.
    this.headlight.visible = preset.shadows > 0;
    this.world.fill.visible = preset.shadows > 0;
    this.gl.shadowMap.needsUpdate = true;
    this.scene.traverse((node) => { if (node.material) node.material.needsUpdate = true; });
    this.composer?.dispose();
    // The composer draws into its own target, so anti-aliasing has to be MSAA on that target.
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: preset.msaa });
    this.composer = new EffectComposer(this.gl, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    // Ambient occlusion (high and ultra): contact shadow where tyres meet the road, under cars,
    // in the corners of barriers and buildings. It grounds everything in the scene.
    this.ao = null;
    if (preset.ao) {
      this.ao = new GTAOPass(this.scene, this.camera, 1, 1, undefined, { radius: 1.6, distanceExponent: 1.4, thickness: 1.2, scale: 1, samples: 12, distanceFallOff: 1, screenSpaceRadius: false });
      this.ao.blendIntensity = 0.9;
      // GTAO draws its depth/normal pre-pass with one override material, which ignores alpha.
      // Keep out of it everything that is see-through: wire fences (alpha-tested), glows,
      // smoke, sprites and decals; otherwise they would cast solid black occlusion.
      this.ao.overrideVisibility = function hideSeeThrough() {
        const cache = this._visibilityCache;
        this.scene.traverse((object) => {
          cache.set(object, object.visible);
          const m = object.material;
          const material = Array.isArray(m) ? m[0] : m;
          if (object.isPoints || object.isLine || object.isSprite || (material && (material.transparent || material.alphaTest > 0 || material.blending === THREE.AdditiveBlending))) object.visible = false;
        });
      };
      this.composer.addPass(this.ao);
    }
    this.composer.addPass(new ShaderPass(SAFE));
    this.bloom = null;
    if (preset.bloom) {
      this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.3, 0.55, 0.95);
      this.composer.addPass(this.bloom);
    }
    this.finish = preset.vignette ? new ShaderPass(FINISH) : null;
    if (this.finish) this.composer.addPass(this.finish);
    this.composer.addPass(new OutputPass());
    this.resize();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.gl.setPixelRatio(this.pixelRatio);
    this.gl.setSize(w, h, false);
    this.composer.setPixelRatio(this.pixelRatio);
    this.composer.setSize(w, h);
    // Bloom is a blur, so half resolution looks the same and costs a quarter.
    this.bloom?.setSize((w * this.pixelRatio) / 2, (h * this.pixelRatio) / 2);
    // AO is soft by nature: half resolution, a quarter of the cost.
    this.ao?.setSize((w * this.pixelRatio) / 2, (h * this.pixelRatio) / 2);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.effects.setViewport(h * this.pixelRatio);
  }

  /** Fade daylight out while the followed car is underground. */
  setTunnel(inside, dt) {
    this.tunnel += ((inside ? 1 : 0) - this.tunnel) * Math.min(1, dt * 2.5);
    this.world.setDaylight(1 - this.tunnel);
    this.scene.environmentIntensity = this.baseEnvironment * (1 - this.tunnel * 0.85);
  }

  /** 0..1: how hard the radial speed blur pulls (boosting, top speed). */
  setSpeedBlur(amount) { this.speedBlur += (Math.min(1, amount) - this.speedBlur) * 0.12; }

  /** Rocket lock marker over the car the next rocket will chase. */
  updateReticle(state, time) {
    // The lock-on marker is drawn by the HUD now (crisper and animated); the sprite stays off.
    const target = null;
    this.reticle.visible = false;
    if (!target) return;
    this.reticle.position.set(target.x, 2.2, target.z);
    const pulse = 5.2 + Math.sin(time * 10) * 0.5;
    this.reticle.scale.set(pulse, pulse, 1);
    this.reticle.material.rotation = time * 1.5;
  }

  /**
   * World point → CSS pixels. Off-screen (or behind the camera) points are pinned to the screen
   * edge `margin` pixels in, with `off` set and `angle` pointing from the centre towards them.
   */
  toScreenEdge(x, y, z, margin = 60, marginX = margin) {
    const v = this.projected.set(x, y, z).project(this.camera);
    const w = window.innerWidth, h = window.innerHeight;
    let nx = v.x, ny = v.y;
    const behind = v.z > 1;
    if (behind) { nx = -nx; ny = -ny; }
    const inside = !behind && Math.abs(nx) <= 1 && Math.abs(ny) <= 1;
    if (inside) return { x: (nx * 0.5 + 0.5) * w, y: (-ny * 0.5 + 0.5) * h, off: false, angle: 0 };
    // Scale the direction so it touches the inset screen rectangle.
    const hx = (w / 2 - marginX) / (w / 2), hy = (h / 2 - margin) / (h / 2);
    const k = Math.min(hx / Math.max(1e-4, Math.abs(nx)), hy / Math.max(1e-4, Math.abs(ny)));
    const ex = nx * k, ey = ny * k;
    return { x: (ex * 0.5 + 0.5) * w, y: (-ey * 0.5 + 0.5) * h, off: true, angle: Math.atan2(-ey, ex) };
  }

  /** World point → CSS pixels, or null when it is behind the camera. */
  toScreen(x, y, z) {
    const v = this.projected.set(x, y, z).project(this.camera);
    if (v.z > 1) return null;
    return { x: (v.x * 0.5 + 0.5) * window.innerWidth, y: (-v.y * 0.5 + 0.5) * window.innerHeight };
  }

  render(state, buffer, now, dt) {
    this.effects.beginFrame(now);
    this.cars.sync(state, dt, now);
    this.projectiles.sync(state, buffer, now, now);
    this.effects.endFrame();
    this.pickups.sync(state.pads, now, state.padKinds);
    // Keep the shadow box over whatever the camera is looking at.
    const sun = this.world.sun, look = this.chase.look;
    sun.target.position.set(look.x, look.y - 1.4, look.z);
    sun.position.copy(this.world.sunDir).multiplyScalar(260).add(sun.target.position);
    const mine = state.cars.get(state.myId);
    if (mine) {
      const fx = Math.cos(mine.h), fz = Math.sin(mine.h);
      // Mounted ahead of the nose so the car never lights itself, aimed down the road.
      const lift = mine.y || 0;
      this.headlight.position.set(mine.x + fx * 3.4, 1.0 + lift, mine.z + fz * 3.4);
      this.headlight.target.position.set(mine.x + fx * 34, 0, mine.z + fz * 34);
    }
    this.headlight.intensity = mine ? 150 + this.tunnel * 130 : 0;
    this.world.update(now, this.camera);
    this.road.update(now);
    this.scenery.update(now);
    this.nightlife.update(now);
    this.effects.update(dt, this.camera);
    this.updateReticle(state, now);
    this.flare.update(this.camera);
    if (this.finish) { this.finish.uniforms.uBlur.value = this.speedBlur; this.finish.uniforms.uTime.value = now; }
    this.composer.render(dt);
    this.adaptResolution(dt);
  }

  /**
   * Dynamic resolution: when frames run long, render fewer pixels (down to 60% of the preset)
   * before giving up a whole quality preset; climb back once there is headroom again.
   */
  adaptResolution(dt) {
    if (dt > 0.25) return; // a hidden tab or a hitch, not a trend
    this.frameAvg += (dt - this.frameAvg) * 0.05;
    this.dynClock += dt;
    const floor = this.dynamic <= 0.61;
    this.quality.sample(dt, floor);
    if (this.dynClock < 0.75 || this.quality.locked) return;
    this.dynClock = 0;
    let next = this.dynamic;
    if (this.frameAvg > 1 / 50 && this.dynamic > 0.6) { next = Math.max(0.6, this.dynamic - 0.1); this.fastFor = 0; }
    else if (this.frameAvg < 1 / 57) { this.fastFor += 1; if (this.fastFor >= 4 && this.dynamic < 1) { next = Math.min(1, this.dynamic + 0.1); this.fastFor = 0; } }
    else this.fastFor = 0;
    if (next !== this.dynamic) {
      this.dynamic = next;
      this.pixelRatio = Math.max(0.5, this.basePixelRatio * next);
      this.resize();
    }
  }
}

function createReticle() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.strokeStyle = '#ff3d57'; g.lineWidth = 7; g.lineCap = 'round';
  for (let i = 0; i < 4; i++) {
    g.beginPath(); g.arc(64, 64, 52, i * Math.PI / 2 + 0.35, (i + 1) * Math.PI / 2 - 0.35); g.stroke();
  }
  g.fillStyle = '#ff3d57'; g.beginPath(); g.arc(64, 64, 5, 0, Math.PI * 2); g.fill();
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending }));
  sprite.renderOrder = 11;
  sprite.visible = false;
  return sprite;
}
