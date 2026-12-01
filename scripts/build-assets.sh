#!/usr/bin/env bash
# Rebuilds client/assets/ from art/source/. Needs ImageMagick and the dev dependency @gltf-transform/cli.
set -euo pipefail
cd "$(dirname "$0")/.."
S=art/source D=client/assets
mkdir -p $D/models $D/textures $D/audio
for m in car-a car-b car-c; do
  npx gltf-transform optimize $S/models/$m.glb $D/models/$m.glb --texture-size 1024 --texture-compress webp --compress meshopt --simplify false
done
for m in crate rocket mine tiki boat lighthouse balloon lounge tyres; do
  npx gltf-transform optimize $S/models/$m.glb $D/models/$m.glb --texture-size 512 --texture-compress webp --compress meshopt --simplify false
done
# Scenery is instanced hundreds of times, so it is decimated first.
T=$(mktemp -d)
for spec in palm:0.3 containers:0.25 crane:0.5; do
  m=${spec%%:*}; r=${spec##*:}
  npx gltf-transform simplify $S/models/$m.glb $T/$m.glb --ratio $r --error 0.02
  npx gltf-transform optimize $T/$m.glb $D/models/$m.glb --texture-size 512 --texture-compress webp --compress meshopt --simplify false
done
rm -rf "$T"
for t in asphalt dock sand grass cliff facade-a facade-b; do convert $S/textures/$t.jpg -resize 1024x1024 -quality 82 $D/textures/$t.jpg; done
convert $S/textures/sky.jpg -resize 4096x -quality 88 $D/textures/sky.jpg
for t in billboard-wreckline billboard-kyneta billboard-nordgrip; do convert $S/textures/$t.jpg -resize 1024x -quality 84 $D/textures/$t.jpg; done
for t in sign-neonbay sign-turbo sign-kyneta; do convert $S/textures/$t.jpg -resize 1024x -quality 82 $D/textures/$t.jpg; done
convert $S/textures/barrier.jpg -resize 1024x -quality 84 $D/textures/barrier.jpg
convert $S/textures/keyart.jpg -resize 1920x -quality 80 $D/textures/keyart.jpg
# Effect sprites: greyscale masks for smoke and scorch, colour-on-black for additive flames.
convert $S/vfx/smoke.jpg -resize 256x256 -colorspace Gray $D/textures/vfx-smoke.png
convert $S/vfx/scorch.jpg -resize 256x256 -colorspace Gray -negate $D/textures/vfx-scorch.png
for t in fire muzzle; do convert $S/vfx/$t.jpg -resize 256x256 -quality 88 $D/textures/vfx-$t.jpg; done
convert $S/vfx/jet.jpg -resize 512x -quality 88 $D/textures/vfx-jet.jpg
cp $S/audio/*.mp3 $D/audio/
