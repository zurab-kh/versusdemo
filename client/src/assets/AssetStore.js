import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { ASSET_BASE, MODELS, SOUNDS, TEXTURES } from './manifest.js';

/**
 * Loads every model, texture and sound up front and hands them out by name.
 * A missing file never blocks the game: callers get null and fall back.
 */
export class AssetStore {
  constructor() {
    this.models = new Map();
    this.textures = new Map();
    this.sounds = new Map();
  }

  async load(onProgress = () => {}) {
    const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const images = new THREE.TextureLoader();
    const jobs = [];
    const quiet = (promise, label) => promise.catch((error) => { console.warn('asset failed:', label, error?.message || error); });

    const keep = (name) => (file) => { file.scene.updateMatrixWorld(true); this.models.set(name, file.scene); };
    if (typeof __MODEL_PACK__ !== 'undefined') {
      // Hosted build: the page carries every model in one inline JSON pack (name → base64 GLB),
      // because hosts that publish it accept only media files beside the page.
      // See scripts/build-client.mjs.
      const inline = document.getElementById('model-pack');
      const pack = inline ? Promise.resolve(JSON.parse(inline.textContent)) : fetch(`${ASSET_BASE}models.json`).then((r) => r.json());
      jobs.push(quiet(pack.then((models) => Promise.all(MODELS.map((name) => {
        const bytes = Uint8Array.from(atob(models[name] || ''), (c) => c.charCodeAt(0));
        return gltf.parseAsync(bytes.buffer, '').then(keep(name)).catch((error) => console.warn('asset failed:', name, error?.message || error));
      }))), 'models.json'));
    } else {
      for (const name of MODELS) jobs.push(quiet(gltf.loadAsync(`${ASSET_BASE}models/${name}.glb`).then(keep(name)), name));
    }
    for (const [name, file] of Object.entries(TEXTURES)) {
      jobs.push(quiet(images.loadAsync(`${ASSET_BASE}textures/${file}`).then((texture) => {
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = 8;
        this.textures.set(name, texture);
      }), name));
    }
    for (const name of SOUNDS) jobs.push(this.loadSound(name));

    let done = 0;
    onProgress(0);
    await Promise.all(jobs.map((job) => job.then(() => onProgress(++done / jobs.length))));
    return this;
  }

  /** Fetch one encoded sound; resolves either way so a missing file never blocks anything. */
  loadSound(name) {
    return fetch(`${ASSET_BASE}audio/${name}.mp3`)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.status))))
      .then((data) => { this.sounds.set(name, data); })
      .catch((error) => { console.warn('asset failed:', name, error?.message || error); });
  }

  /** A fresh copy of a model's scene graph (geometry and textures are shared). */
  model(name) {
    const source = this.models.get(name);
    return source ? source.clone(true) : null;
  }

  texture(name) { return this.textures.get(name) || null; }

  /**
   * How far a model must be raised (per unit of scale) to stand on the ground. Generated
   * models are centred on the origin, so this is the distance from the centre to the base.
   */
  lift(name) {
    const source = this.models.get(name);
    if (!source) return 0;
    source.userData.lift ??= -new THREE.Box3().setFromObject(source).min.y;
    return source.userData.lift;
  }

  /** A repeating copy of a texture. Mirrored repeat hides the seams of generated tiles. */
  tiled(name, repeatX = 1, repeatY = repeatX) {
    const source = this.textures.get(name);
    if (!source) return null;
    const texture = source.clone();
    texture.wrapS = texture.wrapT = THREE.MirroredRepeatWrapping;
    texture.repeat.set(repeatX, repeatY);
    texture.needsUpdate = true;
    return texture;
  }

  /**
   * Many copies of a single-mesh model in one draw call.
   * @param matrices THREE.Matrix4[] world transforms for a model whose longest side is 1 unit.
   */
  instanced(name, matrices) {
    const source = this.models.get(name);
    let mesh = null;
    source?.traverse((node) => { if (node.isMesh && !mesh) mesh = node; });
    if (!mesh || !matrices.length) return null;
    const instances = new THREE.InstancedMesh(mesh.geometry, mesh.material, matrices.length);
    const m = new THREE.Matrix4();
    // The mesh's own matrix carries the de-quantisation transform, so it must stay in the chain.
    matrices.forEach((matrix, i) => instances.setMatrixAt(i, m.multiplyMatrices(matrix, mesh.matrixWorld)));
    instances.instanceMatrix.needsUpdate = true;
    instances.castShadow = true;
    instances.computeBoundingSphere();
    return instances;
  }
}
