/** Every binary asset the game loads, relative to the page. Sources live in art/source/. */
export const ASSET_BASE = './assets/';

export const MODELS = [
  'car-a', 'car-b', 'car-c', 'mine', 'crate', 'containers', 'crane', 'palm',
  'tiki', 'boat', 'lighthouse', 'balloon', 'lounge', 'tyres',
];

export const TEXTURES = {
  asphalt: 'asphalt.jpg', dock: 'dock.jpg', sand: 'sand.jpg', grass: 'grass.jpg', cliff: 'cliff.jpg',
  facadeA: 'facade-a.jpg', facadeB: 'facade-b.jpg', sky: 'sky.jpg',
  billboardWreckline: 'billboard-wreckline.jpg', billboardKyneta: 'billboard-kyneta.jpg', billboardNordgrip: 'billboard-nordgrip.jpg',
  barrier: 'barrier.jpg',
  // Painted, frame-by-frame effect sheets (art/source/vfx2).
  fxExplosion: 'fx-explosion.jpg', fxImpact: 'fx-impact.jpg', fxSmoke: 'fx-smoke.jpg', fxMuzzle: 'fx-muzzle.jpg',
  fxPlume: 'fx-plume.jpg', fxBeam: 'fx-beam.jpg', fxShock: 'fx-shock.jpg',
  signNeonBay: 'sign-neonbay.jpg', signTurbo: 'sign-turbo.jpg', signKyneta: 'sign-kyneta.jpg',
  // Effect sprites: smoke and scorch are greyscale masks, the rest are drawn on black for additive blending.
  vfxSmoke: 'vfx-smoke.png', vfxFire: 'vfx-fire.jpg', vfxMuzzle: 'vfx-muzzle.jpg', vfxScorch: 'vfx-scorch.png', vfxJet: 'vfx-jet.jpg',
};

export const SOUNDS = ['engine', 'skid', 'shot', 'ricochet', 'explosion', 'rocket', 'crash', 'zap', 'nitro', 'pickup', 'levelup', 'win', 'lockon', 'shotgun', 'rail', 'cannon'];
/** Loaded in the background after start-up. */
export const LATE_SOUNDS = ['music'];

export const KEY_ART = ASSET_BASE + 'textures/keyart.jpg';
