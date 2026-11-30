import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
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

/**
 * Owns the WebGL context, scene graph and post-processing. It is told what to draw each frame;
 * it never reads the network or input directly.
 */
/** Final grade: a saturation and contrast lift for a juicy image, plus soft darkened corners. */
const VIGNETTE = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: 'uniform sampler2D tDiffuse; varying vec2 vUv; void main(){ vec4 c = texture2D(tDiffuse, vUv); float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722)); c.rgb = mix(vec3(l), c.rgb, 1.24); c.rgb = c.rgb * (1.0 + 0.12 * (c.rgb - l)); vec2 d = vUv - 0.5; c.rgb *= 1.0 - smoothstep(0.34, 0.95, dot(d, d) * 2.2) * 0.42; gl_FragColor = c; }',
};

export class Renderer {
  constructor(canvas, track, assets) {
    this.canvas = canvas;
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.gl.toneMapping = THREE.ACESFilmicToneMapping;
    this.gl.toneMappingExposure = 1.12;
    this.gl.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.5, 6000);
    const pmrem = new THREE.PMREMGenerator(this.gl);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.75;

    this.world = buildEnvironment(this.scene, track, assets);
    this.road = buildTrackMesh(this.scene, track, assets);
    this.scenery = buildScenery(this.scene, track, assets, this.world);
    this.effects = new Effects(this.scene, assets);
    this.cars = new CarViews(this.scene, this.effects, assets);
    this.projectiles = new Projectiles(this.scene, this.effects, assets);
    this.reticle = createReticle();
    this.scene.add(this.reticle);
    this.projected = new THREE.Vector3();
    this.pickups = new Pickups(this.scene, track, assets);
    this.chase = new ChaseCamera(this.camera);

    this.quality = new Quality((preset) => this.applyQuality(preset));
    this.applyQuality(this.quality.preset);
    window.addEventListener('resize', () => this.resize());
    // Compile every shader up front so the first explosion does not hitch.
    this.gl.compile(this.scene, this.camera);
  }

  /** (Re)build the post-processing chain for a preset. */
  applyQuality(preset) {
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, 2, preset.pixelRatio);
    // Real shadows from the sun; the map size follows the preset and low turns them off.
    const sun = this.world.sun;
    this.gl.shadowMap.enabled = preset.shadows > 0;
    sun.castShadow = preset.shadows > 0;
    if (preset.shadows && sun.shadow.mapSize.x !== preset.shadows) {
      sun.shadow.mapSize.set(preset.shadows, preset.shadows);
      sun.shadow.map?.dispose(); sun.shadow.map = null;
    }
    this.gl.shadowMap.needsUpdate = true;
    this.scene.traverse((node) => { if (node.material) node.material.needsUpdate = true; });
    this.composer?.dispose();
    // The composer draws into its own target, so anti-aliasing has to be MSAA on that target.
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: preset.msaa });
    this.composer = new EffectComposer(this.gl, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = null;
    if (preset.bloom) {
      this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.42, 0.5, 0.92);
      this.composer.addPass(this.bloom);
    }
    if (preset.vignette) this.composer.addPass(new ShaderPass(VIGNETTE));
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
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.effects.setViewport(h * this.pixelRatio);
  }

  /** Rocket lock marker over the car the next rocket will chase. */
  updateReticle(state, time) {
    const target = state.lockId ? state.cars.get(state.lockId) : null;
    this.reticle.visible = !!target;
    if (!target) return;
    this.reticle.position.set(target.x, 2.2, target.z);
    const pulse = 5.2 + Math.sin(time * 10) * 0.5;
    this.reticle.scale.set(pulse, pulse, 1);
    this.reticle.material.rotation = time * 1.5;
  }

  /** World point → CSS pixels, or null when it is behind the camera. */
  toScreen(x, y, z) {
    const v = this.projected.set(x, y, z).project(this.camera);
    if (v.z > 1) return null;
    return { x: (v.x * 0.5 + 0.5) * window.innerWidth, y: (-v.y * 0.5 + 0.5) * window.innerHeight };
  }

  render(state, buffer, now, dt) {
    this.cars.sync(state, dt, now);
    this.projectiles.sync(state, buffer, now, now);
    this.pickups.sync(state.pads, now);
    // Keep the shadow box over whatever the camera is looking at.
    const sun = this.world.sun, look = this.chase.look;
    sun.target.position.set(look.x, 0, look.z);
    sun.position.copy(this.world.sunDir).multiplyScalar(260).add(sun.target.position);
    this.world.update(now, this.camera);
    this.road.update(now);
    this.scenery.update(now);
    this.effects.update(dt, this.camera);
    this.updateReticle(state, now);
    this.composer.render(dt);
    this.quality.sample(dt);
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
