import type { GeneratedMapStyle } from '@shared/types';

/**
 * Procedurally generated, original battle maps. Every map is drawn from a seed,
 * so the same seed always gives the same map and nothing needs to be stored.
 */

export const STYLE_INFO: Record<GeneratedMapStyle, { label: string; blurb: string; cols: number; rows: number }> = {
  dungeon: { label: 'Dungeon', blurb: 'Stone rooms joined by corridors', cols: 30, rows: 22 },
  cavern: { label: 'Cavern', blurb: 'Winding natural caves', cols: 30, rows: 22 },
  forest: { label: 'Forest clearing', blurb: 'Trees, rocks and a stream', cols: 28, rows: 20 },
  tavern: { label: 'Tavern', blurb: 'Tables, a bar and a hearth', cols: 22, rows: 16 },
};

function rng(seed: number) {
  let a = seed >>> 0 || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type R = ReturnType<typeof rng>;
const ri = (r: R, a: number, b: number) => a + Math.floor(r() * (b - a + 1));

const CELL = 64;

/** Draw a generated map onto a canvas sized cols*CELL × rows*CELL. */
export function renderGenerated(style: GeneratedMapStyle, seed: number, cols: number, rows: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = cols * CELL;
  c.height = rows * CELL;
  const g = c.getContext('2d')!;
  const r = rng(seed * 7919 + style.length);
  ({ dungeon, cavern, forest, tavern })[style](g, r, cols, rows);
  return c;
}

export const GEN_CELL_PX = CELL;

// ---------- shared painting helpers ----------

function noiseFill(g: CanvasRenderingContext2D, r: R, x: number, y: number, w: number, h: number, base: string, spots: string[], count: number, size = 3) {
  g.fillStyle = base;
  g.fillRect(x, y, w, h);
  for (let i = 0; i < count; i++) {
    g.fillStyle = spots[i % spots.length];
    g.globalAlpha = 0.08 + r() * 0.12;
    const s = size * (0.5 + r());
    g.fillRect(x + r() * w, y + r() * h, s, s);
  }
  g.globalAlpha = 1;
}

function flagstones(g: CanvasRenderingContext2D, r: R, cx: number, cy: number, tones: string[]) {
  const x = cx * CELL;
  const y = cy * CELL;
  const half = CELL / 2;
  for (let i = 0; i < 2; i++)
    for (let j = 0; j < 2; j++) {
      g.fillStyle = tones[ri(r, 0, tones.length - 1)];
      g.fillRect(x + i * half + 1, y + j * half + 1, half - 2, half - 2);
    }
  g.fillStyle = 'rgba(0,0,0,0.18)';
  for (let k = 0; k < 3; k++) g.fillRect(x + r() * CELL, y + r() * CELL, 2, 2);
}

function shadowRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string, blur = 18) {
  g.save();
  g.shadowColor = color;
  g.shadowBlur = blur;
  g.fillRect(x, y, w, h);
  g.restore();
}

// ---------- dungeon ----------

function dungeon(g: CanvasRenderingContext2D, r: R, cols: number, rows: number) {
  const floor: boolean[][] = Array.from({ length: rows }, () => Array(cols).fill(false));
  const rooms: { x: number; y: number; w: number; h: number }[] = [];
  for (let tries = 0; tries < 200 && rooms.length < Math.max(5, Math.floor((cols * rows) / 70)); tries++) {
    const w = ri(r, 4, 8);
    const h = ri(r, 4, 7);
    const x = ri(r, 1, cols - w - 1);
    const y = ri(r, 1, rows - h - 1);
    if (rooms.some((o) => x < o.x + o.w + 1 && x + w + 1 > o.x && y < o.y + o.h + 1 && y + h + 1 > o.y)) continue;
    rooms.push({ x, y, w, h });
  }
  const carve = (x: number, y: number) => {
    if (y > 0 && y < rows - 1 && x > 0 && x < cols - 1) floor[y][x] = true;
  };
  for (const rm of rooms) for (let y = rm.y; y < rm.y + rm.h; y++) for (let x = rm.x; x < rm.x + rm.w; x++) carve(x, y);
  const centre = (rm: (typeof rooms)[number]) => [Math.floor(rm.x + rm.w / 2), Math.floor(rm.y + rm.h / 2)];
  const sorted = [...rooms].sort((a, b) => a.x - b.x);
  for (let i = 1; i < sorted.length; i++) {
    const [ax, ay] = centre(sorted[i - 1]);
    const [bx, by] = centre(sorted[i]);
    const horizFirst = r() < 0.5;
    if (horizFirst) {
      for (let x = Math.min(ax, bx); x <= Math.max(ax, bx); x++) carve(x, ay);
      for (let y = Math.min(ay, by); y <= Math.max(ay, by); y++) carve(bx, y);
    } else {
      for (let y = Math.min(ay, by); y <= Math.max(ay, by); y++) carve(ax, y);
      for (let x = Math.min(ax, bx); x <= Math.max(ax, bx); x++) carve(x, by);
    }
  }
  // An extra loop so it's not a straight line.
  if (rooms.length > 3) {
    const [ax, ay] = centre(rooms[0]);
    const [bx, by] = centre(rooms[rooms.length - 1]);
    for (let x = Math.min(ax, bx); x <= Math.max(ax, bx); x++) carve(x, by);
    for (let y = Math.min(ay, by); y <= Math.max(ay, by); y++) carve(ax, y);
  }

  // Rock background
  noiseFill(g, r, 0, 0, cols * CELL, rows * CELL, '#1c1a18', ['#2a2622', '#0f0e0d'], cols * rows * 6, 5);
  // Hatching near walls
  g.strokeStyle = 'rgba(120,110,95,0.25)';
  g.lineWidth = 2;
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      if (floor[y][x]) continue;
      const near = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]].some(([dx, dy]) => floor[y + dy]?.[x + dx]);
      if (!near) continue;
      for (let k = 0; k < 4; k++) {
        const px = x * CELL + r() * CELL;
        const py = y * CELL + r() * CELL;
        g.beginPath();
        g.moveTo(px, py);
        g.lineTo(px + 10 * (r() - 0.5), py + 14);
        g.stroke();
      }
    }
  // Floor
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if (floor[y][x]) flagstones(g, r, x, y, ['#8a8072', '#81776a', '#938878', '#7a7064']);
  // Walls (edges between floor and rock)
  g.fillStyle = '#3a342d';
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      if (!floor[y][x]) continue;
      if (!floor[y - 1]?.[x]) shadowRect(g, x * CELL, y * CELL - 5, CELL, 9, 'rgba(0,0,0,0.6)');
      if (!floor[y + 1]?.[x]) shadowRect(g, x * CELL, (y + 1) * CELL - 4, CELL, 9, 'rgba(0,0,0,0.6)');
      if (!floor[y]?.[x - 1]) shadowRect(g, x * CELL - 5, y * CELL, 9, CELL, 'rgba(0,0,0,0.6)');
      if (!floor[y]?.[x + 1]) shadowRect(g, (x + 1) * CELL - 4, y * CELL, 9, CELL, 'rgba(0,0,0,0.6)');
    }
  // Props in rooms
  for (const rm of rooms) {
    const n = ri(r, 0, 3);
    for (let i = 0; i < n; i++) {
      const x = ri(r, rm.x, rm.x + rm.w - 1);
      const y = ri(r, rm.y, rm.y + rm.h - 1);
      const kind = ri(r, 0, 3);
      const px = x * CELL + CELL / 2;
      const py = y * CELL + CELL / 2;
      if (kind === 0) crate(g, px, py);
      else if (kind === 1) barrel(g, px, py);
      else if (kind === 2) rubble(g, r, px, py);
      else pillar(g, px, py);
    }
  }
  // Light pools
  for (const rm of rooms) {
    if (r() < 0.5) continue;
    const [cx, cy] = centre(rm);
    const grad = g.createRadialGradient(cx * CELL, cy * CELL, 10, cx * CELL, cy * CELL, CELL * 4);
    grad.addColorStop(0, 'rgba(255,190,90,0.22)');
    grad.addColorStop(1, 'rgba(255,190,90,0)');
    g.fillStyle = grad;
    g.fillRect((cx - 4) * CELL, (cy - 4) * CELL, CELL * 8, CELL * 8);
    brazier(g, cx * CELL, cy * CELL);
  }
}

function crate(g: CanvasRenderingContext2D, x: number, y: number) {
  g.fillStyle = '#6b4a2b';
  shadowRect(g, x - 20, y - 20, 40, 40, 'rgba(0,0,0,0.6)', 10);
  g.strokeStyle = '#3d2914';
  g.lineWidth = 3;
  g.strokeRect(x - 20, y - 20, 40, 40);
  g.beginPath();
  g.moveTo(x - 20, y - 20);
  g.lineTo(x + 20, y + 20);
  g.stroke();
}

function barrel(g: CanvasRenderingContext2D, x: number, y: number) {
  g.save();
  g.shadowColor = 'rgba(0,0,0,0.6)';
  g.shadowBlur = 10;
  g.fillStyle = '#7a5532';
  g.beginPath();
  g.arc(x, y, 18, 0, Math.PI * 2);
  g.fill();
  g.restore();
  g.strokeStyle = '#3d2914';
  g.lineWidth = 3;
  g.beginPath();
  g.arc(x, y, 18, 0, Math.PI * 2);
  g.stroke();
  g.beginPath();
  g.arc(x, y, 11, 0, Math.PI * 2);
  g.stroke();
}

function rubble(g: CanvasRenderingContext2D, r: R, x: number, y: number) {
  for (let i = 0; i < 7; i++) {
    g.fillStyle = ['#5d564c', '#6d655a', '#4b453d'][i % 3];
    g.beginPath();
    g.arc(x + (r() - 0.5) * 40, y + (r() - 0.5) * 40, 4 + r() * 7, 0, Math.PI * 2);
    g.fill();
  }
}

function pillar(g: CanvasRenderingContext2D, x: number, y: number) {
  g.save();
  g.shadowColor = 'rgba(0,0,0,0.7)';
  g.shadowBlur = 14;
  g.fillStyle = '#a49a8a';
  g.beginPath();
  g.arc(x, y, 22, 0, Math.PI * 2);
  g.fill();
  g.restore();
  g.fillStyle = '#8b8172';
  g.beginPath();
  g.arc(x, y, 15, 0, Math.PI * 2);
  g.fill();
}

function brazier(g: CanvasRenderingContext2D, x: number, y: number) {
  g.fillStyle = '#2d2a27';
  g.beginPath();
  g.arc(x, y, 14, 0, Math.PI * 2);
  g.fill();
  const grad = g.createRadialGradient(x, y, 1, x, y, 12);
  grad.addColorStop(0, '#fff3b0');
  grad.addColorStop(0.5, '#ff9a2e');
  grad.addColorStop(1, 'rgba(200,60,10,0.4)');
  g.fillStyle = grad;
  g.beginPath();
  g.arc(x, y, 11, 0, Math.PI * 2);
  g.fill();
}

// ---------- cavern ----------

function cavern(g: CanvasRenderingContext2D, r: R, cols: number, rows: number) {
  let m: boolean[][] = Array.from({ length: rows }, (_, y) =>
    Array.from({ length: cols }, (_, x) => x > 0 && y > 0 && x < cols - 1 && y < rows - 1 && r() < 0.55),
  );
  for (let step = 0; step < 5; step++) {
    m = m.map((row, y) =>
      row.map((_, x) => {
        if (x === 0 || y === 0 || x === cols - 1 || y === rows - 1) return false;
        let n = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && m[y + dy][x + dx]) n++;
        return n >= 5 || (m[y][x] && n >= 4);
      }),
    );
  }
  // Keep the largest connected area.
  const seen = Array.from({ length: rows }, () => Array(cols).fill(-1));
  let best = -1;
  let bestSize = 0;
  let id = 0;
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      if (!m[y][x] || seen[y][x] >= 0) continue;
      let size = 0;
      const stack = [[x, y]];
      seen[y][x] = id;
      while (stack.length) {
        const [cx, cy] = stack.pop()!;
        size++;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (m[ny]?.[nx] && seen[ny][nx] < 0) {
            seen[ny][nx] = id;
            stack.push([nx, ny]);
          }
        }
      }
      if (size > bestSize) {
        bestSize = size;
        best = id;
      }
      id++;
    }
  const floor = m.map((row, y) => row.map((v, x) => v && seen[y][x] === best));

  noiseFill(g, r, 0, 0, cols * CELL, rows * CELL, '#14110f', ['#221d19', '#0a0908'], cols * rows * 5, 6);
  // Cave floor: one path (cells plus jittered blobs on the edges) filled once, so edges look natural.
  const path = new Path2D();
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      if (!floor[y][x]) continue;
      const edge = !floor[y - 1]?.[x] || !floor[y + 1]?.[x] || !floor[y]?.[x - 1] || !floor[y]?.[x + 1];
      if (!edge) {
        path.rect(x * CELL - 1, y * CELL - 1, CELL + 2, CELL + 2);
        continue;
      }
      // Edge cells become rough blobs so the cave wall looks natural.
      for (let k = 0; k < 2; k++) {
        const cx = x * CELL + CELL / 2 + (r() - 0.5) * CELL * 0.35;
        const cy = y * CELL + CELL / 2 + (r() - 0.5) * CELL * 0.35;
        const rad = CELL * (0.5 + r() * 0.22);
        path.moveTo(cx + rad, cy);
        path.arc(cx, cy, rad, 0, Math.PI * 2);
      }
    }
  g.save();
  g.shadowColor = 'rgba(0,0,0,0.9)';
  g.shadowBlur = 28;
  g.fillStyle = '#5b4f42';
  g.fill(path);
  g.restore();
  g.save();
  g.clip(path);
  // Subtle uneven-ground shading.
  for (let i = 0; i < bestSize / 2; i++) {
    const x = r() * cols * CELL;
    const y = r() * rows * CELL;
    const rad = CELL * (0.8 + r() * 2);
    const grad = g.createRadialGradient(x, y, 0, x, y, rad);
    const light = r() < 0.5;
    grad.addColorStop(0, light ? 'rgba(255,235,210,0.07)' : 'rgba(0,0,0,0.12)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  g.restore();
  for (let i = 0; i < bestSize * 8; i++) {
    const x = ri(r, 0, cols - 1);
    const y = ri(r, 0, rows - 1);
    if (!floor[y][x]) continue;
    g.fillStyle = r() < 0.5 ? 'rgba(0,0,0,0.12)' : 'rgba(255,240,220,0.05)';
    g.beginPath();
    g.arc(x * CELL + r() * CELL, y * CELL + r() * CELL, 2 + r() * 6, 0, Math.PI * 2);
    g.fill();
  }
  // Pools and crystals
  for (let i = 0; i < 4; i++) {
    const x = ri(r, 1, cols - 2);
    const y = ri(r, 1, rows - 2);
    if (!floor[y][x] || !floor[y][x + 1] || !floor[y + 1]?.[x]) continue;
    const grad = g.createRadialGradient(x * CELL + CELL, y * CELL + CELL, 4, x * CELL + CELL, y * CELL + CELL, CELL * 1.1);
    grad.addColorStop(0, '#2f6f8a');
    grad.addColorStop(1, 'rgba(25,60,80,0.15)');
    g.fillStyle = grad;
    g.beginPath();
    g.ellipse(x * CELL + CELL, y * CELL + CELL, CELL * 1.05, CELL * 0.75, r() * Math.PI, 0, Math.PI * 2);
    g.fill();
  }
  for (let i = 0; i < 12; i++) {
    const x = ri(r, 1, cols - 2);
    const y = ri(r, 1, rows - 2);
    if (!floor[y][x]) continue;
    const kind = r();
    if (kind < 0.4) {
      // crystal cluster
      for (let k = 0; k < 4; k++) {
        g.fillStyle = ['#9b7bf2', '#c4b0ff', '#7c5ae0'][k % 3];
        g.save();
        g.translate(x * CELL + CELL / 2 + (r() - 0.5) * 20, y * CELL + CELL / 2 + (r() - 0.5) * 20);
        g.rotate(r() * Math.PI);
        g.beginPath();
        g.moveTo(0, -12);
        g.lineTo(5, 0);
        g.lineTo(0, 12);
        g.lineTo(-5, 0);
        g.fill();
        g.restore();
      }
    } else rubble(g, r, x * CELL + CELL / 2, y * CELL + CELL / 2);
  }
}

// ---------- forest ----------

function forest(g: CanvasRenderingContext2D, r: R, cols: number, rows: number) {
  const W = cols * CELL;
  const H = rows * CELL;
  noiseFill(g, r, 0, 0, W, H, '#3f5a2c', ['#4f6e36', '#2f4621', '#5b7a3c'], cols * rows * 30, 4);
  // Dirt path
  g.strokeStyle = '#7a6244';
  g.lineCap = 'round';
  g.lineWidth = CELL * 1.6;
  g.beginPath();
  let px = 0;
  let py = H * (0.3 + r() * 0.4);
  g.moveTo(px, py);
  while (px < W) {
    px += CELL * 3;
    py = Math.max(CELL, Math.min(H - CELL, py + (r() - 0.5) * CELL * 3));
    g.lineTo(px, py);
  }
  g.stroke();
  g.strokeStyle = 'rgba(60,45,30,0.35)';
  g.lineWidth = CELL * 1.1;
  g.stroke();
  // Stream
  g.strokeStyle = '#2f6f8a';
  g.lineWidth = CELL * 0.9;
  g.beginPath();
  let sx = W * (0.25 + r() * 0.5);
  let sy = 0;
  g.moveTo(sx, sy);
  while (sy < H) {
    sy += CELL * 2.5;
    sx = Math.max(CELL, Math.min(W - CELL, sx + (r() - 0.5) * CELL * 3));
    g.lineTo(sx, sy);
  }
  g.stroke();
  g.strokeStyle = 'rgba(160,220,240,0.25)';
  g.lineWidth = CELL * 0.3;
  g.stroke();
  // Clearing in the middle stays open.
  const cx = W / 2;
  const cy = H / 2;
  const clear = Math.min(W, H) * 0.28;
  // Rocks
  for (let i = 0; i < cols; i++) {
    const x = r() * W;
    const y = r() * H;
    g.save();
    g.shadowColor = 'rgba(0,0,0,0.5)';
    g.shadowBlur = 10;
    g.fillStyle = ['#7d7a72', '#8f8c83', '#6b6860'][i % 3];
    g.beginPath();
    g.ellipse(x, y, 10 + r() * 22, 8 + r() * 16, r() * Math.PI, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }
  // Trees (avoid the clearing)
  const trees = Math.floor(cols * rows * 0.16);
  for (let i = 0; i < trees; i++) {
    const x = r() * W;
    const y = r() * H;
    if (Math.hypot(x - cx, y - cy) < clear) continue;
    const rad = CELL * (0.55 + r() * 0.75);
    g.save();
    g.shadowColor = 'rgba(0,0,0,0.55)';
    g.shadowBlur = 24;
    g.shadowOffsetX = 8;
    g.shadowOffsetY = 10;
    g.fillStyle = ['#1f3d1a', '#24461d', '#2c5223', '#1a3316'][i % 4];
    g.beginPath();
    for (let a = 0; a < 9; a++) {
      const ang = (a / 9) * Math.PI * 2;
      const rr = rad * (0.8 + r() * 0.3);
      g.lineTo(x + Math.cos(ang) * rr, y + Math.sin(ang) * rr);
    }
    g.closePath();
    g.fill();
    g.restore();
    g.fillStyle = 'rgba(140,190,90,0.18)';
    g.beginPath();
    g.arc(x - rad * 0.25, y - rad * 0.25, rad * 0.45, 0, Math.PI * 2);
    g.fill();
  }
  // Campfire
  g.fillStyle = '#3a2a1a';
  g.beginPath();
  g.arc(cx, cy, 26, 0, Math.PI * 2);
  g.fill();
  for (let i = 0; i < 8; i++) {
    g.fillStyle = '#6a665e';
    const a = (i / 8) * Math.PI * 2;
    g.beginPath();
    g.arc(cx + Math.cos(a) * 28, cy + Math.sin(a) * 28, 7, 0, Math.PI * 2);
    g.fill();
  }
  brazier(g, cx, cy);
  const glow = g.createRadialGradient(cx, cy, 10, cx, cy, CELL * 3);
  glow.addColorStop(0, 'rgba(255,170,70,0.25)');
  glow.addColorStop(1, 'rgba(255,170,70,0)');
  g.fillStyle = glow;
  g.fillRect(cx - CELL * 3, cy - CELL * 3, CELL * 6, CELL * 6);
}

// ---------- tavern ----------

function tavern(g: CanvasRenderingContext2D, r: R, cols: number, rows: number) {
  const W = cols * CELL;
  const H = rows * CELL;
  // Outside ground
  noiseFill(g, r, 0, 0, W, H, '#3b4a2a', ['#4a5c34', '#2c381f'], cols * rows * 10, 4);
  const x0 = CELL;
  const y0 = CELL;
  const w = W - CELL * 2;
  const h = H - CELL * 2;
  // Floorboards
  for (let y = y0; y < y0 + h; y += CELL / 2) {
    let x = x0 - r() * CELL;
    while (x < x0 + w) {
      const len = CELL * (1.5 + r() * 2.5);
      g.fillStyle = ['#7b5534', '#86603c', '#73502f', '#8d6640'][ri(r, 0, 3)];
      g.fillRect(Math.max(x, x0), y, Math.min(len, x0 + w - Math.max(x, x0)), CELL / 2 - 2);
      x += len;
    }
  }
  // Walls
  g.fillStyle = '#4a3b2c';
  g.lineWidth = 14;
  g.strokeStyle = '#3a2d21';
  g.strokeRect(x0, y0, w, h);
  // Door
  g.fillStyle = '#86603c';
  g.fillRect(x0 + w / 2 - CELL / 2, y0 + h - 10, CELL, 20);
  // Bar along the top
  const barY = y0 + CELL * 2;
  g.fillStyle = '#5b3a20';
  shadowRect(g, x0 + CELL * 2, barY, w - CELL * 6, CELL * 0.7, 'rgba(0,0,0,0.6)', 12);
  g.fillStyle = '#6f4a2a';
  g.fillRect(x0 + CELL * 2, barY, w - CELL * 6, 8);
  for (let i = 0; i < 4; i++) barrel(g, x0 + CELL * 2.5 + i * CELL, y0 + CELL * 0.9);
  // Hearth on the right
  g.fillStyle = '#6b6860';
  shadowRect(g, x0 + w - CELL * 1.6, y0 + h / 2 - CELL, CELL * 1.4, CELL * 2, 'rgba(0,0,0,0.6)');
  brazier(g, x0 + w - CELL * 0.9, y0 + h / 2);
  const glow = g.createRadialGradient(x0 + w - CELL, y0 + h / 2, 10, x0 + w - CELL, y0 + h / 2, CELL * 5);
  glow.addColorStop(0, 'rgba(255,170,70,0.28)');
  glow.addColorStop(1, 'rgba(255,170,70,0)');
  g.fillStyle = glow;
  g.fillRect(x0, y0, w, h);
  // Tables with stools
  const tables = ri(r, 5, 8);
  for (let i = 0; i < tables; i++) {
    const tx = x0 + CELL * (2 + r() * (cols - 8));
    const ty = barY + CELL * (2 + r() * (rows - 8));
    const round = r() < 0.5;
    g.fillStyle = '#5b3a20';
    g.save();
    g.shadowColor = 'rgba(0,0,0,0.6)';
    g.shadowBlur = 12;
    if (round) {
      g.beginPath();
      g.arc(tx, ty, CELL * 0.6, 0, Math.PI * 2);
      g.fill();
    } else g.fillRect(tx - CELL * 0.9, ty - CELL * 0.45, CELL * 1.8, CELL * 0.9);
    g.restore();
    for (let s = 0; s < 4; s++) {
      const a = (s / 4) * Math.PI * 2 + 0.6;
      g.fillStyle = '#3d2914';
      g.beginPath();
      g.arc(tx + Math.cos(a) * CELL, ty + Math.sin(a) * CELL * 0.8, 9, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = '#d9c8a0';
    g.beginPath();
    g.arc(tx + 8, ty - 4, 5, 0, Math.PI * 2);
    g.fill();
  }
}
