import { BASE_Y, COIN_R, H, POCKET_R, STRIKER_R, pocketPos } from './physics';
import { Rng } from './rng';

export type CoinKind = 'black' | 'white' | 'queen';
export interface Placed { k: CoinKind; x: number; y: number; r: number }
interface Spot { x: number; y: number }

const G = COIN_R * 2 + 0.03;

const SHAPES: Record<string, (r: Rng) => { queen: Spot; rest: Spot[] }> = {
  rosette: (r) => {
    const rot = r.range(-0.26, 0.26), rest: Spot[] = [];
    const at = (d: number, a: number) => rest.push({ x: d * Math.cos(a + rot), y: d * Math.sin(a + rot) + 1.5 });
    for (let i = 0; i < 6; i++) at(G, (i * Math.PI) / 3);
    for (let i = 0; i < 6; i++) { at(G * 2, (i * Math.PI) / 3); at(G * Math.sqrt(3), (i * Math.PI) / 3 + Math.PI / 6); }
    return { queen: { x: 0, y: 1.5 }, rest };
  },
  crown: () => {
    const rest: Spot[] = [];
    for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; rest.push({ x: 14.5 * Math.cos(a), y: 2 + 14.5 * Math.sin(a) }); }
    return { queen: { x: 0, y: 2 }, rest };
  },
  lanes: () => {
    const rest: Spot[] = [];
    for (let row = 0; row < 3; row++) for (let i = 0; i < 6; i++) rest.push({ x: -22.5 + i * 9 + (row % 2 ? 2 : -2) + 0.2, y: 17 - row * 11 });
    return { queen: { x: 0, y: 27.5 }, rest };
  },
  corners: () => {
    const rest: Spot[] = [];
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      const cx = sx * 21.5, cy = sy > 0 ? 21.5 : -12;
      rest.push({ x: cx, y: cy }, { x: cx - sx * G, y: cy }, { x: cx, y: cy - sy * G }, { x: cx - sx * G, y: cy - sy * G });
    }
    return { queen: { x: 0, y: 4 }, rest };
  },
  diagonals: () => {
    const rest: Spot[] = [];
    for (const sx of [-1, 1]) for (const d of [7.2, 13.4, 19.6, 25.2]) { rest.push({ x: sx * d * 0.86, y: 2 + d * 0.86 }); rest.push({ x: sx * d * 0.86, y: 2 - d * 0.7 }); }
    return { queen: { x: 0, y: 2 }, rest };
  },
  wedge: () => {
    const rest: Spot[] = [];
    let queen: Spot = { x: 0, y: 0 };
    for (let row = 0; row < 5; row++) for (let i = 0; i <= row; i++) {
      const p = { x: (i - row / 2) * G, y: -3 + row * G * 0.87 };
      if (row === 2 && i === 1) queen = p; else rest.push(p);
    }
    return { queen, rest };
  },
  river: () => {
    const rest: Spot[] = [];
    for (let i = 0; i < 16; i++) { const x = -27 + (54 * i) / 15; rest.push({ x, y: 5 + 11 * Math.sin((i / 15) * Math.PI * 2) }); }
    return { queen: { x: 0, y: 23 }, rest };
  },
  scatter: (r) => {
    const all: Spot[] = [];
    let guard = 0;
    while (all.length < 19 && guard++ < 4000) {
      const p = { x: r.range(-29, 29), y: r.range(-18, 30) };
      if (all.every((q) => (q.x - p.x) ** 2 + (q.y - p.y) ** 2 > 30)) all.push(p);
    }
    return { queen: all[0]!, rest: all.slice(1) };
  },
};
export const LAYOUTS = Object.keys(SHAPES);

/** Pushes discs apart until none overlap, keeping them on the board and off the pockets. */
export function relax(discs: { x: number; y: number; r: number }[], fixed: { x: number; y: number; r: number }[], pocketR: number, well: boolean): void {
  const holes = (well ? [0, 1, 2, 3, 4] : [0, 1, 2, 3]).map((p) => ({ ...pocketPos(p, pocketR), r: p === 4 ? 2.7 : pocketR + 0.35 }));
  for (let it = 0; it < 400; it++) {
    let moved = false;
    for (let i = 0; i < discs.length; i++) {
      const a = discs[i]!;
      for (let j = i + 1; j < discs.length; j++) {
        const b = discs[j]!;
        let dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.sqrt(dx * dx + dy * dy), need = a.r + b.r + 0.01;
        if (d >= need) continue;
        if (d < 1e-5) { dx = 1; dy = 0.3; }
        const k = ((need - d) / 2 + 0.002) / (d || 1);
        a.x -= dx * k; a.y -= dy * k; b.x += dx * k; b.y += dy * k;
        moved = true;
      }
      for (const f of fixed) {
        const dx = a.x - f.x, dy = a.y - f.y, d = Math.sqrt(dx * dx + dy * dy), need = a.r + f.r + 0.05;
        if (d < need) { const k = (need - d + 0.002) / (d || 1); a.x += (d ? dx : 1) * k; a.y += dy * k; moved = true; }
      }
      for (const q of holes) {
        const dx = a.x - q.x, dy = a.y - q.y, d = Math.sqrt(dx * dx + dy * dy);
        if (d < q.r) { const k = (q.r - d + 0.01) / (d || 1); a.x += (d ? dx : 1) * k; a.y += (d ? dy : 1) * k; moved = true; }
      }
      const l = H - a.r;
      if (a.x > l) { a.x = l; moved = true; } else if (a.x < -l) { a.x = -l; moved = true; }
      if (a.y > l) { a.y = l; moved = true; } else if (a.y < -l) { a.y = -l; moved = true; }
    }
    if (!moved) return;
  }
}

export function makeRack(layout: string, rng: Rng, blackScale: number, pegs: Spot[], pocketR: number, well: boolean): Placed[] {
  const shape = (SHAPES[layout] ?? SHAPES.rosette!)(rng);
  const half = Math.ceil(shape.rest.length / 2);
  const kinds: CoinKind[] = shape.rest.map((_, i) => (layout === 'rosette' || layout === 'crown' || layout === 'river' ? (i % 2 ? 'black' : 'white') : i < half ? 'white' : 'black'));
  const mixed = layout === 'rosette' || layout === 'crown' || layout === 'river' ? kinds : rng.shuffle(kinds);
  const out: Placed[] = [{ k: 'queen', ...shape.queen, r: COIN_R }];
  shape.rest.forEach((p, i) => out.push({ k: mixed[i]!, x: p.x + rng.range(-0.004, 0.004), y: p.y + rng.range(-0.004, 0.004), r: mixed[i] === 'black' ? COIN_R * blackScale : COIN_R }));
  relax(out, pegs.map((p) => ({ ...p, r: 1.25 })), pocketR, well);
  return out;
}

/** Nearest place to the middle where a disc of radius r fits. */
export function freeSpot(taken: { x: number; y: number; r: number }[], r: number, well: boolean): Spot {
  for (let ring = well ? 2 : 0; ring < 60; ring++) {
    const d = ring * 1.1, n = Math.max(1, Math.floor(ring * 5));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + ring * 0.7, x = d * Math.cos(a), y = d * Math.sin(a);
      if (Math.abs(x) > H - r - 6 || Math.abs(y) > H - r - 6) continue;
      if (well && x * x + y * y < (2.7 + r) ** 2) continue;
      if (taken.every((t) => (t.x - x) ** 2 + (t.y - y) ** 2 > (t.r + r + 0.02) ** 2)) return { x, y };
    }
  }
  return { x: 0, y: 12 };
}

/** Closest place to x on the baseline where the striker touches nothing. */
export function freeBaseX(coins: { x: number; y: number; r: number }[], x: number, r: number, limit: number, y = BASE_Y): number {
  const want = Math.max(-limit, Math.min(limit, x));
  const near = coins.filter((c) => Math.abs(c.y - y) < c.r + r);
  if (!near.length) return want;
  const spans = near.map((c) => { const h = Math.sqrt((c.r + r + 0.02) ** 2 - (c.y - y) ** 2); return [c.x - h, c.x + h] as const; });
  const free = (v: number) => v >= -limit - 1e-9 && v <= limit + 1e-9 && spans.every(([a, b]) => v <= a + 1e-9 || v >= b - 1e-9);
  if (free(want)) return want;
  const options = spans.flat().filter(free).sort((a, b) => Math.abs(a - want) - Math.abs(b - want));
  return options.length ? options[0]! : want;
}
export const STRIKER_CLEAR = STRIKER_R + POCKET_R;
