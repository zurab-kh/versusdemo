import * as THREE from 'three';

/** Procedural canvas textures — the MVP ships without any binary art assets. */
function canvas(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Lane paint on a transparent background: edge lines and a dashed centre line. */
export function laneTexture() {
  const tex = canvas(256, 512, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = '#d8c990';
    g.fillRect(w / 2 - 2.5, 0, 5, h * 0.45);
    // Continuous white edge lines just inside the kerbs.
    g.fillStyle = '#e6e6e2';
    g.fillRect(w * 0.075, 0, 4, h);
    g.fillRect(w * 0.925 - 4, 0, 4, h);
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/**
 * Wetness mask for the road (used as a roughness map): dark blobs are standing water that
 * mirrors the sky, the lighter base is damp asphalt.
 */
export function puddleTexture() {
  const tex = canvas(512, 512, (g, w, h) => {
    g.fillStyle = 'rgb(150,150,150)'; g.fillRect(0, 0, w, h);
    let seed = 91;
    const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < 46; i++) {
      const x = rand() * w, y = rand() * h, r = 18 + rand() * 60;
      // Draw each blob at its wrapped positions too, so the mask tiles without seams.
      for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) {
        const grad = g.createRadialGradient(x + ox, y + oy, r * 0.25, x + ox, y + oy, r);
        grad.addColorStop(0, 'rgba(22,22,22,0.95)'); grad.addColorStop(1, 'rgba(22,22,22,0)');
        g.fillStyle = grad;
        g.beginPath(); g.ellipse(x + ox, y + oy, r, r * (0.45 + rand() * 0.4), rand() * 3.14, 0, 6.283); g.fill();
      }
    }
  });
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/**
 * Emissive mask for a facade photo: keeps only the bright, warm pixels (windows with the lights
 * on) so the building glows where people are home and stays dark everywhere else.
 */
export function litWindowsMask(source) {
  const image = source.image, size = 512;
  const tex = canvas(size, size, (g) => {
    g.drawImage(image, 0, 0, size, size);
    let data;
    try { data = g.getImageData(0, 0, size, size); } catch { g.fillStyle = '#000'; g.fillRect(0, 0, size, size); return; }
    const px = data.data;
    for (let i = 0; i < px.length; i += 4) {
      const r = px[i], gr = px[i + 1], b = px[i + 2];
      const luma = (r * 0.3 + gr * 0.59 + b * 0.11) / 255;
      const warm = r > b * 1.12 ? 1 : 0;
      const k = Math.max(0, Math.min(1, (luma - 0.5) / 0.25)) * warm;
      px[i] = r * k; px[i + 1] = gr * k; px[i + 2] = b * k;
    }
    g.putImageData(data, 0, 0);
  });
  tex.wrapS = source.wrapS; tex.wrapT = source.wrapT;
  tex.repeat.copy(source.repeat);
  return tex;
}

/** Chain-link mesh for catch fences: thin steel diamonds on a transparent background. */
export function fenceTexture() {
  const tex = canvas(128, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.strokeStyle = 'rgba(225, 228, 232, 1)';
    g.lineWidth = 3;
    for (let i = -1; i <= 1; i++) {
      g.beginPath(); g.moveTo(i * w, 0); g.lineTo(i * w + w, h); g.stroke();
      g.beginPath(); g.moveTo(i * w + w, 0); g.lineTo(i * w, h); g.stroke();
    }
    // A horizontal rail band at the top edge of each tile row reads as the fence's top tube.
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** Yellow-and-black hazard chevrons for jump ramps, pointing up the slope. */
export function hazardTexture() {
  const tex = canvas(256, 256, (g, w, h) => {
    g.fillStyle = '#26282c'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#f2b400';
    for (let i = -1; i < 3; i++) {
      const y = i * 128;
      g.beginPath(); g.moveTo(0, y + 128); g.lineTo(128, y + 40); g.lineTo(256, y + 128); g.lineTo(256, y + 176); g.lineTo(128, y + 88); g.lineTo(0, y + 176); g.closePath(); g.fill();
    }
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.rotation = Math.PI / 2;
  return tex;
}

/** Red and white kerb blocks, repeated along the track edge. */
export function kerbTexture() {
  const tex = canvas(32, 64, (g, w, h) => {
    g.fillStyle = '#c21f31'; g.fillRect(0, 0, w, h / 2);
    g.fillStyle = '#b9b5ae'; g.fillRect(0, h / 2, w, h / 2);
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** Scrolling chevrons for boost strips (drawn pointing along +U, the driving direction). */
export function chevronTexture() {
  const tex = canvas(256, 256, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.strokeStyle = '#fff'; g.lineWidth = 22; g.lineJoin = 'miter';
    for (let i = 0; i < 2; i++) {
      const x = 30 + i * 128;
      g.beginPath(); g.moveTo(x, 20); g.lineTo(x + 70, h / 2); g.lineTo(x, h - 20); g.stroke();
    }
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export function gridTexture() {
  const tex = canvas(256, 256, (g, w, h) => {
    g.fillStyle = '#05060f'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(70,110,255,0.55)'; g.lineWidth = 2;
    g.strokeRect(0, 0, w, h);
    g.strokeStyle = 'rgba(70,110,255,0.16)'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(w / 2, 0); g.lineTo(w / 2, h); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(160, 160);
  return tex;
}

export function windowsTexture() {
  const tex = canvas(64, 128, (g, w, h) => {
    g.fillStyle = '#080a16'; g.fillRect(0, 0, w, h);
    for (let y = 4; y < h; y += 8) for (let x = 4; x < w; x += 8) {
      if (Math.random() < 0.42) {
        g.fillStyle = Math.random() < 0.5 ? '#ffd9a0' : (Math.random() < 0.5 ? '#7fe9ff' : '#ff8fc0');
        g.globalAlpha = 0.35 + Math.random() * 0.65;
        g.fillRect(x, y, 4, 4);
      }
    }
    g.globalAlpha = 1;
  });
  tex.magFilter = THREE.NearestFilter;
  return tex;
}

export function glowTexture(inner = 'rgba(255,255,255,1)') {
  return canvas(128, 128, (g, w, h) => {
    const grad = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    grad.addColorStop(0, inner); grad.addColorStop(0.35, 'rgba(255,255,255,0.35)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad; g.fillRect(0, 0, w, h);
  });
}

export function checkerTexture(cols = 8, rows = 2) {
  const tex = canvas(cols * 16, rows * 16, (g) => {
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      g.fillStyle = (x + y) % 2 ? '#f4f6ff' : '#0b0c14';
      g.fillRect(x * 16, y * 16, 16, 16);
    }
  });
  tex.magFilter = THREE.NearestFilter;
  return tex;
}

/** Name plate with level and health bar, redrawn only when its content changes. */
export function createLabel() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const g = c.getContext('2d');
  let key = '';
  return {
    texture: tex,
    draw(name, level, hpRatio, shieldRatio, color) {
      const k = name + level + Math.round(hpRatio * 40) + Math.round(shieldRatio * 20);
      if (k === key) return;
      key = k;
      g.clearRect(0, 0, 256, 64);
      g.font = '700 26px system-ui, sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.shadowColor = '#000'; g.shadowBlur = 6;
      g.fillStyle = '#ffd23f'; g.fillText(String(level), 22, 22);
      g.fillStyle = '#fff'; g.fillText(name, 138, 22);
      g.shadowBlur = 0;
      g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(28, 44, 200, 12);
      g.fillStyle = hpRatio > 0.5 ? '#7cff5b' : hpRatio > 0.25 ? '#ffd23f' : '#ff4d4d';
      g.fillRect(30, 46, 196 * Math.max(0, hpRatio), 8);
      if (shieldRatio > 0) { g.fillStyle = '#22e1ff'; g.fillRect(30, 42, 196 * shieldRatio, 3); }
      g.fillStyle = color; g.fillRect(28, 38, 200, 2);
      tex.needsUpdate = true;
    },
  };
}
