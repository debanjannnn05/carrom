/** Carrom physics. Units are centimetres, seconds and coin-masses.
 *  Fixed step and only + - * / sqrt, so a shot replays the same way anywhere. */
export const H = 37;
export const COIN_R = 2;
export const STRIKER_R = 2.7;
export const MINI_R = 1.7;
export const PEG_R = 1.25;
export const POCKET_R = 3.15;
export const WELL_R = 2.62;
export const BASE_Y = -25.2;
export const BASE_X = 20.4;
export const DT = 1 / 120;
export const MAX_SPEED = 560;
const HARD_CAP = 900;
const COIN_BOUNCE = 0.93;
const REST = 1.4;

export type Kind = 'black' | 'white' | 'queen' | 'striker' | 'mini' | 'peg';

export interface Body {
  id: number;
  kind: Kind;
  x: number; y: number; vx: number; vy: number;
  r: number; m: number;
  a: number; w: number;
  alive: boolean;
  rails: number;
  travel: number;
  gold: boolean;
}

export interface Mods {
  /** sliding deceleration, cm/s² */
  friction: number;
  /** share of speed kept off a cushion */
  rail: number;
  pocketR: number;
  magnet: number;
  strikerMass: number;
  strikerR: number;
  blackScale: number;
  split: boolean;
  blast: number;
  boomerang: boolean;
  domino: number;
  well: boolean;
  tiltX: number; tiltY: number;
  /** index of a lidded pocket, or -1 */
  locked: number;
  /** seconds without friction after the flick */
  glide: number;
  kick: boolean;
  power: number;
}

export const baseMods = (): Mods => ({
  friction: 145, rail: 0.8, pocketR: POCKET_R, magnet: 0, strikerMass: 2.2, strikerR: STRIKER_R,
  blackScale: 1, split: false, blast: 0, boomerang: false, domino: 0, well: false,
  tiltX: 0, tiltY: 0, locked: -1, glide: 0, kick: false, power: 1,
});

export type PhysEv =
  | { t: 'hit'; a: Body; b: Body; v: number; x: number; y: number }
  | { t: 'rail'; a: Body; v: number; x: number; y: number }
  | { t: 'pocket'; a: Body; p: number; v: number }
  | { t: 'blast'; x: number; y: number; r: number }
  | { t: 'split'; x: number; y: number }
  | { t: 'home'; a: Body }
  | { t: 'shove'; a: Body; p: number }
  | { t: 'kick'; a: Body };

export function pocketPos(p: number, pocketR: number): { x: number; y: number } {
  if (p === 4) return { x: 0, y: 0 };
  const c = H - pocketR * 0.96;
  return { x: p === 0 || p === 3 ? -c : c, y: p < 2 ? c : -c };
}

export class World {
  bodies: Body[] = [];
  mods: Mods;
  t = 0;
  events: PhysEv[] = [];
  striker: Body | null = null;
  kicked = false;
  private nextId = 1;
  private firstHit = false;
  private homeDone = false;
  private dominoLeft = 0;

  constructor(mods: Mods) { this.mods = mods; }

  add(kind: Kind, x: number, y: number, r?: number, m?: number): Body {
    const radius = r ?? (kind === 'peg' ? PEG_R : kind === 'mini' ? MINI_R : kind === 'striker' ? this.mods.strikerR
      : kind === 'black' ? COIN_R * this.mods.blackScale : COIN_R);
    const mass = m ?? (kind === 'striker' ? this.mods.strikerMass : kind === 'mini' ? 1.6
      : kind === 'peg' ? 0 : (radius * radius) / (COIN_R * COIN_R));
    const b: Body = { id: this.nextId++, kind, x, y, vx: 0, vy: 0, r: radius, m: mass, a: 0, w: 0, alive: true, rails: 0, travel: 0, gold: false };
    this.bodies.push(b);
    return b;
  }

  clone(): World {
    const w = new World({ ...this.mods });
    w.bodies = this.bodies.map((b) => ({ ...b }));
    w.t = this.t;
    w.nextId = this.nextId;
    w.kicked = this.kicked;
    w.firstHit = this.firstHit;
    w.homeDone = this.homeDone;
    w.dominoLeft = this.dominoLeft;
    if (this.striker) w.striker = w.bodies.find((b) => b.id === this.striker!.id) ?? null;
    return w;
  }

  coins(): Body[] {
    return this.bodies.filter((b) => b.alive && (b.kind === 'black' || b.kind === 'white' || b.kind === 'queen'));
  }

  pocketCount(): number { return this.mods.well ? 5 : 4; }
  pocketRadius(p: number): number { return p === 4 ? WELL_R : this.mods.pocketR; }

  /** Puts a striker on the baseline and sends it off. Direction need not be unit length. */
  launch(x: number, dx: number, dy: number, power: number, y = BASE_Y): Body {
    const len = Math.sqrt(dx * dx + dy * dy) || 1;
    const speed = Math.min(HARD_CAP, MAX_SPEED * this.mods.power * Math.max(0, Math.min(1, power)));
    const b = this.add('striker', x, y);
    b.vx = (dx / len) * speed;
    b.vy = (dy / len) * speed;
    b.w = b.vx * 0.02;
    this.striker = b;
    this.t = 0;
    this.kicked = false;
    this.firstHit = false;
    this.homeDone = false;
    this.dominoLeft = this.mods.domino;
    for (const c of this.bodies) { c.rails = 0; c.travel = 0; }
    return b;
  }

  /** Second flick: once per shot, redirect the live striker. */
  kick(tx: number, ty: number): boolean {
    const s = this.striker;
    if (!this.mods.kick || this.kicked || !s || !s.alive || this.t < 0.08 || !this.moving()) return false;
    const dx = tx - s.x, dy = ty - s.y, d = Math.sqrt(dx * dx + dy * dy);
    if (d < 0.5) return false;
    const v = Math.max(330, Math.sqrt(s.vx * s.vx + s.vy * s.vy));
    s.vx = (dx / d) * v;
    s.vy = (dy / d) * v;
    this.kicked = true;
    this.events.push({ t: 'kick', a: s });
    return true;
  }

  moving(): boolean {
    for (const b of this.bodies) if (b.alive && (b.vx !== 0 || b.vy !== 0)) return true;
    return false;
  }

  step(): void {
    this.t += DT;
    let v2 = 0;
    for (const b of this.bodies) {
      if (!b.alive) continue;
      const s2 = b.vx * b.vx + b.vy * b.vy;
      if (s2 > v2) v2 = s2;
    }
    const n = Math.max(1, Math.min(26, Math.ceil((Math.sqrt(v2) * DT) / 0.6)));
    for (let i = 0; i < n; i++) this.sub(DT / n);
    if (this.mods.boomerang && !this.homeDone && this.t > 0.25) this.goHome();
    if (this.t > 15) for (const b of this.bodies) { b.vx = 0; b.vy = 0; b.w = 0; }
  }

  /** Runs until everything rests. Returns the number of steps taken. */
  settle(limit = 2400): number {
    let n = 0;
    while (n < limit && this.moving()) { this.step(); n++; }
    return n;
  }

  /** Clears the striker and any split pieces once a shot is over. */
  tidy(): void {
    this.bodies = this.bodies.filter((b) => b.alive && b.kind !== 'striker' && b.kind !== 'mini');
    this.striker = null;
    for (const b of this.bodies) { b.vx = 0; b.vy = 0; b.w = 0; }
  }

  private goHome(): void {
    const s = this.striker;
    if (!s || !s.alive) return;
    const v = Math.sqrt(s.vx * s.vx + s.vy * s.vy);
    if (v > 26) return;
    this.homeDone = true;
    const dx = -s.x, dy = BASE_Y - s.y, d = Math.sqrt(dx * dx + dy * dy);
    if (d < 4) return;
    const speed = Math.min(430, Math.sqrt(2 * this.mods.friction * (d + 14)) * 1.55);
    s.vx = (dx / d) * speed;
    s.vy = (dy / d) * speed;
    this.events.push({ t: 'home', a: s });
  }

  private sub(h: number): void {
    const M = this.mods, bs = this.bodies, nb = bs.length;
    const late = this.t > 11 ? 4 : 1;
    const f = (this.t < M.glide ? M.friction * 0.06 : M.friction) * late;
    const np = this.pocketCount();
    if (!this.firstHit) this.meetFirst(h);

    for (let i = 0; i < nb; i++) {
      const b = bs[i]!;
      if (!b.alive || b.kind === 'peg') continue;
      let v = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
      if (v > 0) {
        if (M.tiltX !== 0 || M.tiltY !== 0) { b.vx += M.tiltX * h; b.vy += M.tiltY * h; }
        if (M.magnet > 0 && b.kind !== 'striker' && b.kind !== 'mini') this.pull(b, h, np);
        v = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
        const nv = Math.min(HARD_CAP, v - f * h);
        if (nv <= REST) { b.vx = 0; b.vy = 0; }
        else { const k = nv / v; b.vx *= k; b.vy *= k; }
        b.x += b.vx * h;
        b.y += b.vy * h;
        b.travel += Math.max(0, nv) * h;
      }
      if (b.w !== 0) {
        b.a += b.w * h;
        const dw = 9 * h;
        b.w = b.w > dw ? b.w - dw : b.w < -dw ? b.w + dw : 0;
      }
      if (v > 0) { this.cushion(b); this.drop(b, np); }
    }

    for (let i = 0; i < nb; i++) {
      const a = bs[i]!;
      if (!a.alive) continue;
      const am = a.vx !== 0 || a.vy !== 0;
      for (let j = i + 1; j < nb; j++) {
        const b = bs[j]!;
        if (!b.alive || (!am && b.vx === 0 && b.vy === 0)) continue;
        const dx = b.x - a.x, dy = b.y - a.y, rr = a.r + b.r, d2 = dx * dx + dy * dy;
        if (d2 < rr * rr) this.collide(a, b, dx, dy, d2, rr);
      }
    }
  }

  /** The first contact is found exactly, so the aim guide and the shot always agree. */
  private meetFirst(h: number): void {
    const s = this.striker;
    if (!s || !s.alive) return;
    const v = Math.sqrt(s.vx * s.vx + s.vy * s.vy);
    if (v < 1) return;
    const ray = castDisc(this.bodies, s.x, s.y, s.vx / v, s.vy / v, s.r, s.id);
    if (!ray.hit || ray.hit.kind === 'mini' || ray.dist > v * h) return;
    s.travel += ray.dist;
    s.x = ray.x; s.y = ray.y;
    const dx = ray.hit.x - s.x, dy = ray.hit.y - s.y;
    this.collide(s, ray.hit, dx, dy, dx * dx + dy * dy, s.r + ray.hit.r);
  }

  private pull(b: Body, h: number, np: number): void {
    const M = this.mods;
    for (let p = 0; p < np; p++) {
      if (p === M.locked) continue;
      const q = pocketPos(p, M.pocketR), dx = q.x - b.x, dy = q.y - b.y, d = Math.sqrt(dx * dx + dy * dy);
      if (d < 10.5 && d > 0.01) {
        const g = (M.magnet * h) / d;
        b.vx += dx * g;
        b.vy += dy * g;
      }
    }
  }

  private cushion(b: Body): void {
    const lim = H - b.r, e = this.mods.rail;
    let hit = 0;
    if (b.x > lim) { b.x = lim; if (b.vx > 0) { hit = b.vx; b.vx = -b.vx * e; b.vy *= 0.985; } }
    else if (b.x < -lim) { b.x = -lim; if (b.vx < 0) { hit = -b.vx; b.vx = -b.vx * e; b.vy *= 0.985; } }
    if (b.y > lim) { b.y = lim; if (b.vy > 0) { hit = Math.max(hit, b.vy); b.vy = -b.vy * e; b.vx *= 0.985; } }
    else if (b.y < -lim) { b.y = -lim; if (b.vy < 0) { hit = Math.max(hit, -b.vy); b.vy = -b.vy * e; b.vx *= 0.985; } }
    if (hit > 3) {
      b.rails++;
      b.w += (b.vx - b.vy) * 0.012;
      this.events.push({ t: 'rail', a: b, v: hit, x: b.x, y: b.y });
    }
  }

  private drop(b: Body, np: number): void {
    const M = this.mods;
    for (let p = 0; p < np; p++) {
      if (p === M.locked) continue;
      const pr = this.pocketRadius(p);
      if (b.r > pr) continue;
      const q = pocketPos(p, M.pocketR), dx = q.x - b.x, dy = q.y - b.y, cap = pr * (b.kind === 'striker' ? 0.74 : 0.9);
      if (dx * dx + dy * dy < cap * cap) {
        const v = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
        // a fast coin can skim across the middle hole, never across a corner
        if (p === 4 && v > 300) continue;
        b.alive = false;
        this.events.push({ t: 'pocket', a: b, p, v });
        b.vx = 0; b.vy = 0;
        if (this.dominoLeft > 0 && b.kind !== 'striker' && b.kind !== 'mini') this.shoveNearest(q.x, q.y);
        return;
      }
    }
  }

  private shoveNearest(x: number, y: number): void {
    const M = this.mods;
    let best: Body | null = null, bd = 1e9;
    for (const c of this.bodies) {
      if (!c.alive || c.kind === 'striker' || c.kind === 'mini' || c.kind === 'peg') continue;
      const d = (c.x - x) * (c.x - x) + (c.y - y) * (c.y - y);
      if (d < bd) { bd = d; best = c; }
    }
    if (!best) return;
    this.dominoLeft--;
    let bp = -1, pd = 1e9;
    for (let p = 0; p < 4; p++) {
      if (p === M.locked) continue;
      const q = pocketPos(p, M.pocketR), d = (q.x - best.x) * (q.x - best.x) + (q.y - best.y) * (q.y - best.y);
      if (d < pd) { pd = d; bp = p; }
    }
    const q = pocketPos(bp, M.pocketR), dist = Math.sqrt(pd) || 1;
    const v = Math.min(420, Math.sqrt(2 * M.friction * dist) * 1.25);
    best.vx = ((q.x - best.x) / dist) * v;
    best.vy = ((q.y - best.y) / dist) * v;
    this.events.push({ t: 'shove', a: best, p: bp });
  }

  private collide(a: Body, b: Body, dx: number, dy: number, d2: number, rr: number): void {
    let d = Math.sqrt(d2), nx = 1, ny = 0;
    if (d > 1e-6) { nx = dx / d; ny = dy / d; } else d = 0;
    const ia = a.kind === 'peg' ? 0 : 1 / a.m, ib = b.kind === 'peg' ? 0 : 1 / b.m, im = ia + ib;
    if (im === 0) return;
    const push = Math.max(0, Math.min(0.5, rr - d)) / im;
    a.x -= nx * push * ia; a.y -= ny * push * ia;
    b.x += nx * push * ib; b.y += ny * push * ib;
    this.keepIn(a); this.keepIn(b);
    const rv = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
    if (rv >= 0) return;
    const pre = { x: a.kind === 'striker' ? a.vx : b.vx, y: a.kind === 'striker' ? a.vy : b.vy };
    const e = -rv < 4 ? 0 : COIN_BOUNCE;
    const j = (-(1 + e) * rv) / im;
    a.vx -= nx * j * ia; a.vy -= ny * j * ia;
    b.vx += nx * j * ib; b.vy += ny * j * ib;
    const tv = (b.vx - a.vx) * -ny + (b.vy - a.vy) * nx;
    a.w += tv * 0.03; b.w += tv * 0.03;
    const v = -rv;
    if (v > 3 || (a.kind === 'striker' || b.kind === 'striker')) this.events.push({ t: 'hit', a, b, v, x: a.x + nx * a.r, y: a.y + ny * a.r });
    const st = a.kind === 'striker' ? a : b.kind === 'striker' ? b : null;
    if (st && !this.firstHit) {
      const other = st === a ? b : a;
      if (other.kind !== 'peg' && other.kind !== 'mini') {
        this.firstHit = true;
        if (this.mods.blast > 0) this.blast(other.x, other.y, st);
        if (this.mods.split) this.split(st, pre.x, pre.y);
      }
    }
  }

  private keepIn(b: Body): void {
    if (b.kind === 'peg') return;
    const l = H - b.r;
    if (b.x > l) b.x = l; else if (b.x < -l) b.x = -l;
    if (b.y > l) b.y = l; else if (b.y < -l) b.y = -l;
  }

  private blast(x: number, y: number, st: Body): void {
    const R = 16;
    for (const c of this.bodies) {
      if (!c.alive || c === st || c.kind === 'peg' || c.kind === 'mini') continue;
      let dx = c.x - x, dy = c.y - y;
      let d = Math.sqrt(dx * dx + dy * dy);
      if (d > R) continue;
      if (d < 0.01) { dx = c.x - st.x; dy = c.y - st.y; d = Math.sqrt(dx * dx + dy * dy) || 1; }
      const k = (this.mods.blast * (1 - (d / R) * 0.72)) / (c.m * d);
      c.vx += dx * k;
      c.vy += dy * k;
    }
    this.events.push({ t: 'blast', x, y, r: R });
  }

  private split(st: Body, vx: number, vy: number): void {
    const v = Math.sqrt(vx * vx + vy * vy);
    if (v < 1) return;
    const ux = vx / v, uy = vy / v, C = 0.9205, S = 0.3907, sp = Math.max(170, v * 0.92);
    for (const s of [-1, 1]) {
      const off = st.r + MINI_R + 0.1;
      const m = this.add('mini', st.x - uy * off * s, st.y + ux * off * s);
      m.vx = (ux * C - uy * S * s) * sp;
      m.vy = (uy * C + ux * S * s) * sp;
      this.keepIn(m);
    }
    this.events.push({ t: 'split', x: st.x, y: st.y });
  }
}

export interface Ray { x: number; y: number; hit: Body | null; nx: number; ny: number; dist: number }

/** First thing a disc of radius r meets when it leaves (x,y) along the unit vector (dx,dy). */
export function castDisc(bodies: Body[], x: number, y: number, dx: number, dy: number, r: number, skip = 0): Ray {
  let best = 1e9, hit: Body | null = null, nx = 0, ny = 0;
  const lim = H - r;
  if (dx > 1e-9) { const t = (lim - x) / dx; if (t < best) { best = t; nx = -1; ny = 0; } }
  if (dx < -1e-9) { const t = (-lim - x) / dx; if (t < best) { best = t; nx = 1; ny = 0; } }
  if (dy > 1e-9) { const t = (lim - y) / dy; if (t < best) { best = t; nx = 0; ny = -1; } }
  if (dy < -1e-9) { const t = (-lim - y) / dy; if (t < best) { best = t; nx = 0; ny = 1; } }
  for (const b of bodies) {
    if (!b.alive || b.id === skip) continue;
    const ox = b.x - x, oy = b.y - y, along = ox * dx + oy * dy;
    if (along <= 0) continue;
    const R = r + b.r, perp2 = ox * ox + oy * oy - along * along;
    if (perp2 >= R * R) continue;
    const t = along - Math.sqrt(R * R - perp2);
    if (t < best && t > -0.5) {
      best = Math.max(0, t);
      hit = b;
      nx = (x + dx * best - b.x) / R;
      ny = (y + dy * best - b.y) / R;
    }
  }
  best = Math.max(0, best);
  return { x: x + dx * best, y: y + dy * best, hit, nx, ny, dist: best };
}
