import { CAR_COLORS, CAR_FLAG } from '@shared/constants.js';

/** Top-down track map with a dot per car; the track outline is drawn once and cached. */
export class Minimap {
  constructor(canvas, track) {
    this.canvas = canvas;
    this.track = track;
    const size = 380;
    canvas.width = canvas.height = size;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < track.n; i++) {
      minX = Math.min(minX, track.px[i]); maxX = Math.max(maxX, track.px[i]);
      minZ = Math.min(minZ, track.pz[i]); maxZ = Math.max(maxZ, track.pz[i]);
    }
    const scale = (size - 40) / Math.max(maxX - minX, maxZ - minZ);
    this.map = (x, z) => [20 + (x - minX) * scale + (size - 40 - (maxX - minX) * scale) / 2, 20 + (z - minZ) * scale + (size - 40 - (maxZ - minZ) * scale) / 2];

    this.base = document.createElement('canvas');
    this.base.width = this.base.height = size;
    const g = this.base.getContext('2d');
    g.lineJoin = 'round';
    const path = () => {
      g.beginPath();
      for (let i = 0; i <= track.n; i++) { const [x, y] = this.map(track.px[i % track.n], track.pz[i % track.n]); i ? g.lineTo(x, y) : g.moveTo(x, y); }
    };
    path(); g.strokeStyle = 'rgba(34,225,255,0.35)'; g.lineWidth = 16; g.stroke();
    path(); g.strokeStyle = '#141a33'; g.lineWidth = 11; g.stroke();
    const [sx, sy] = this.map(track.px[0], track.pz[0]);
    g.fillStyle = '#fff'; g.fillRect(sx - 2, sy - 8, 4, 16);
  }

  draw(state) {
    const g = this.canvas.getContext('2d');
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    g.drawImage(this.base, 0, 0);
    for (const car of state.cars.values()) {
      if (!(car.flags & CAR_FLAG.ALIVE)) continue;
      const info = state.roster.get(car.id);
      if (!info) continue;
      const [x, y] = this.map(car.x, car.z);
      const me = car.id === state.myId;
      g.beginPath(); g.arc(x, y, me ? 9 : 6, 0, Math.PI * 2);
      g.fillStyle = CAR_COLORS[info.color]; g.fill();
      if (me) { g.lineWidth = 3; g.strokeStyle = '#fff'; g.stroke(); }
    }
  }
}
