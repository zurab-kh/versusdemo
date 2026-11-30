# Art sources

Everything in `art/source/` was generated with Creative Claw for WRECKLINE:

- `concepts/` — concept renders (image model) used as the source for each 3D model.
- `models/` — raw GLB meshes (image-to-3D) of the three combat cars, rocket, mine, repair crate,
  container stack, harbor crane and palm tree.
- `textures/` — asphalt, dock concrete, sand, two building facades, the sky panorama,
  two billboards and the key art.
- `audio/` — engine and tyre loops, weapon, impact and UI sounds, and the music track.

`scripts/build-assets.sh` turns these into the web-sized files in `client/assets/`
(meshopt + WebP models at 512–1024 px textures, resized JPEG textures).
