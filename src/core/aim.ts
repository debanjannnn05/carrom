import { BASE_Y, castDisc, pocketPos, type Body, type World } from './physics';

export interface AimTrace {
  /** corners of the striker's path, starting at the striker */
  path: { x: number; y: number }[];
  /** where the striker will be when it touches something, if it touches a coin */
  ghost: { x: number; y: number; r: number } | null;
  target: Body | null;
  /** direction the struck coin leaves in, and how square the hit is (0..1) */
  out: { x: number; y: number; full: number } | null;
  /** direction the striker leaves in after the hit */
  after: { x: number; y: number } | null;
  /** the path runs into an open pocket */
  scratch: number;
}

/** Straight-line guide for the aim. Exact up to the first coin, bounces included. */
export function traceAim(world: World, x: number, dx: number, dy: number, bounces: number, y = BASE_Y): AimTrace {
  const len = Math.hypot(dx, dy) || 1;
  let ux = dx / len, uy = dy / len, px = x, py = y;
  const r = world.mods.strikerR, M = world.mods, res: AimTrace = { path: [{ x: px, y: py }], ghost: null, target: null, out: null, after: null, scratch: -1 };
  for (let i = 0; i <= bounces; i++) {
    const hit = castDisc(world.bodies, px, py, ux, uy, r);
    let stop = hit.dist, pocket = -1;
    for (let p = 0; p < world.pocketCount(); p++) {
      const pr = world.pocketRadius(p);
      if (p === M.locked || r > pr) continue;
      const q = pocketPos(p, M.pocketR), ox = q.x - px, oy = q.y - py, along = ox * ux + oy * uy, cap = pr * 0.74;
      const perp2 = ox * ox + oy * oy - along * along;
      if (along <= 0 || perp2 >= cap * cap) continue;
      const t = along - Math.sqrt(cap * cap - perp2);
      if (t < stop + 0.4) { stop = Math.max(0, Math.min(stop, t)); pocket = p; }
    }
    const ex = px + ux * stop, ey = py + uy * stop;
    res.path.push({ x: ex, y: ey });
    if (pocket >= 0) { res.scratch = pocket; return res; }
    if (hit.hit) {
      const cx = -hit.nx, cy = -hit.ny, full = Math.max(0, ux * cx + uy * cy);
      res.ghost = { x: ex, y: ey, r };
      if (hit.hit.kind !== 'peg') {
        res.target = hit.hit;
        res.out = { x: cx, y: cy, full };
        const ms = M.strikerMass, mc = hit.hit.m, k = (1.93 * full * mc) / (ms + mc), ax = ux - cx * k, ay = uy - cy * k, al = Math.hypot(ax, ay);
        if (al > 0.08) res.after = { x: ax / al, y: ay / al };
      }
      return res;
    }
    if (hit.nx) ux = -ux; else uy = -uy;
    px = ex; py = ey;
  }
  return res;
}
