/** Two-player carrom. One player per side, white breaks, and every shot is an action that both
 *  machines can replay, because the physics gives the same answer everywhere. */
import { BASE_X, BASE_Y, COIN_R, DT, World, baseMods, type Body, type PhysEv } from './physics';
import { freeBaseX, freeSpot, makeRack } from './layouts';
import { Rng } from './rng';

export type Side = 0 | 1;
export type DuelKind = 'white' | 'black' | 'queen';
export type DuelPhase = 'aim' | 'moving' | 'board' | 'match';
/** House numbers in one place, for anyone who plays it differently. */
export const RULES = {
  coins: 9, queen: 3, target: 25, maxBoards: 8,
  /** at this many points the queen stops paying */
  queenStops: 22,
  /** the break may miss everything this many times before the turn passes */
  breakTries: 3,
  foul: 1, doubleFoul: 2,
};

export interface DuelEnd { winner: Side; pts: number; left: number; queen: number; why: 'cleared' | 'gift' | 'queenLeft' }
export interface DuelSave {
  v: 1; seed: string; to: number; n: number; board: number;
  /** who broke this board, and so plays white */
  starter: Side; turn: Side; phase: Exclude<DuelPhase, 'moving'>;
  coins: { k: DuelKind; x: number; y: number }[];
  /** on the board, in hand waiting for a cover, or kept by a player */
  queen: 'on' | 'up' | Side;
  owes: [number, number]; fouls: [number, number]; pts: [number, number];
  broke: boolean; tries: number; end: DuelEnd | null;
}
export type DuelAct = { t: 'shot'; x: number; dx: number; dy: number; p: number } | { t: 'pass' } | { t: 'next' } | { t: 'again' };

/** What a shot led to, for the screen to tell. */
export interface DuelNote {
  by: Side; own: number; theirs: number;
  foul: 0 | 1 | 2; why: '' | 'striker' | 'with' | 'repeat';
  /** own coins that came back out, and how many are still owed */
  back: Body[]; returned: number; owes: number; paid: number;
  queen: '' | 'up' | 'covered' | 'early' | 'back';
  again: boolean; retry: number; end: DuelEnd | null;
}
export type DuelEv = PhysEv | { t: 'done'; note: DuelNote } | { t: 'rack' };

export const other = (s: Side): Side => (s ? 0 : 1);
const fresh = (seed: string, to: number, starter: Side): DuelSave => ({
  v: 1, seed, to, n: 0, board: 0, starter, turn: starter, phase: 'aim', coins: [], queen: 'on', owes: [0, 0], fouls: [0, 0], pts: [0, 0], broke: false, tries: 0, end: null,
});

export class Duel {
  world!: World;
  out: DuelEv[] = [];
  phase: DuelPhase;
  private sunk: { k: DuelKind | 'striker' }[] = [];
  private touched = false;

  constructor(public s: DuelSave) { this.phase = s.phase; this.build(); }

  static start(o: { seed: string; to: number; starter?: Side }): Duel {
    const d = new Duel(fresh(o.seed, o.to, o.starter ?? 0)); d.rack(); d.out.length = 0; return d;
  }
  /** Refuses anything that is not a whole, sensible match. It may have come from another machine. */
  static load(raw: unknown): Duel | null {
    try {
      const s = (typeof raw === 'string' ? JSON.parse(raw) : JSON.parse(JSON.stringify(raw))) as DuelSave;
      const side = (v: unknown) => v === 0 || v === 1, whole = (v: unknown, hi: number) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= hi, pair = (v: unknown, hi: number) => Array.isArray(v) && v.length === 2 && v.every((x) => whole(x, hi));
      if (!s || s.v !== 1 || typeof s.seed !== 'string' || s.seed.length > 80 || (s.to !== 1 && s.to !== RULES.target)) return null;
      if (!side(s.starter) || !side(s.turn) || !['aim', 'board', 'match'].includes(s.phase) || !(s.queen === 'on' || s.queen === 'up' || side(s.queen))) return null;
      if (!whole(s.n, 1e6) || !whole(s.board, 999) || !whole(s.tries, 9) || typeof s.broke !== 'boolean' || !pair(s.owes, 99) || !pair(s.fouls, 999) || !pair(s.pts, 999)) return null;
      if (!Array.isArray(s.coins) || s.coins.length > 19 || !s.coins.every((c) => c && ['white', 'black', 'queen'].includes(c.k) && Number.isFinite(c.x) && Number.isFinite(c.y) && Math.abs(c.x) <= 37 && Math.abs(c.y) <= 37)) return null;
      const n = (k: DuelKind) => s.coins.filter((c) => c.k === k).length;
      if (n('white') > RULES.coins || n('black') > RULES.coins || n('queen') !== (s.queen === 'on' ? 1 : 0)) return null;
      if (s.phase === 'aim' ? s.end !== null : !s.end || !side(s.end.winner) || !whole(s.end.pts, 99) || !whole(s.end.left, 9) || !whole(s.end.queen, 9) || !['cleared', 'gift', 'queenLeft'].includes(s.end.why)) return null;
      return new Duel(s);
    } catch { return null; }
  }
  save(): DuelSave { this.store(); return JSON.parse(JSON.stringify(this.s)) as DuelSave; }

  private store(): void { if (this.phase !== 'moving') this.s.coins = this.world.coins().map((b) => ({ k: b.kind as DuelKind, x: b.x, y: b.y })); }
  private build(): void { this.world = new World(baseMods()); for (const c of this.s.coins) this.world.add(c.k, c.x, c.y); }
  private set(p: Exclude<DuelPhase, 'moving'>): void { this.phase = p; this.s.phase = p; }
  private rack(): void {
    const s = this.s;
    s.coins = makeRack('rosette', new Rng(`${s.seed}:${s.board}`), 1, [], this.world.mods.pocketR, false).map((c) => ({ k: c.k as DuelKind, x: c.x, y: c.y }));
    s.queen = 'on'; s.owes = [0, 0]; s.fouls = [0, 0]; s.broke = false; s.tries = 0; s.end = null; s.turn = s.starter;
    this.build(); this.set('aim'); this.out.push({ t: 'rack' });
  }

  color(p: Side): 'white' | 'black' { return p === this.s.starter ? 'white' : 'black'; }
  left(p: Side): number { const k = this.color(p); return this.world.bodies.filter((b) => b.alive && b.kind === k).length; }
  /** y of a player's own line: player one sits below, player two above */
  baseY(p: Side = this.s.turn): number { return p ? -BASE_Y : BASE_Y; }
  freeX(x: number, p: Side = this.s.turn): number { return freeBaseX(this.world.bodies.filter((b) => b.alive && b.kind !== 'striker'), x, this.world.mods.strikerR, BASE_X, this.baseY(p)); }

  /** Plays one action. Returns false if it does not fit the moment. */
  act(a: DuelAct): boolean {
    const s = this.s;
    if (a.t === 'shot') {
      if (this.phase !== 'aim' || ![a.x, a.dx, a.dy, a.p].every(Number.isFinite) || !(a.p > 0) || Math.hypot(a.dx, a.dy) < 1e-6) return false;
      s.n++; this.sunk = []; this.touched = false;
      this.world.launch(this.freeX(a.x), a.dx, a.dy, Math.min(1, a.p), this.baseY());
      this.phase = 'moving';
      return true;
    }
    if (a.t === 'pass') { if (this.phase !== 'aim') return false; s.n++; const back: Body[] = []; const q = s.queen === 'up'; if (q) this.queenBack(back); s.turn = other(s.turn); this.tell({ queen: q ? 'back' : '', back }, other(s.turn)); return true; }
    if (a.t === 'next') { if (this.phase !== 'board') return false; s.n++; s.board++; s.starter = other(s.starter); this.rack(); return true; }
    if (a.t === 'again') { if (this.phase !== 'match') return false; const n = s.n + 1, m = s.seed.split('~'); this.s = { ...fresh(`${m[0]}~${Number(m[1] ?? 0) + 1}`, s.to, other(s.starter)), n }; this.rack(); return true; }
    return false;
  }

  tick(): void {
    if (this.phase !== 'moving') return;
    this.world.step();
    for (const e of this.world.events.splice(0)) {
      this.out.push(e);
      if (e.t === 'hit' && (e.a.kind === 'striker' || e.b.kind === 'striker')) this.touched = true;
      if (e.t === 'pocket') this.sunk.push({ k: e.a.kind as DuelKind | 'striker' });
    }
    if (!this.world.moving()) this.finish();
  }
  resolve(): void { let n = 0; while (this.phase === 'moving' && n++ < 4000) this.tick(); }

  private spot(): { x: number; y: number } { return freeSpot(this.world.bodies.filter((b) => b.alive), COIN_R, false); }
  private putBack(k: DuelKind, back: Body[]): void { const at = this.spot(); back.push(this.world.add(k, at.x, at.y)); }
  private queenBack(back: Body[]): void { this.s.queen = 'on'; this.putBack('queen', back); }
  private tell(n: Partial<DuelNote>, by: Side): void {
    this.out.push({ t: 'done', note: { by, own: 0, theirs: 0, foul: 0, why: '', back: [], returned: 0, owes: this.s.owes[by], paid: 0, queen: '', again: false, retry: 0, end: this.s.end, ...n } });
  }

  private finish(): void {
    const s = this.s, p = s.turn, o = other(p), me = this.color(p), count = (k: string) => this.sunk.filter((c) => c.k === k).length;
    this.world.tidy(); this.phase = 'aim';
    const own = count(me), theirs = count(this.color(o)), queen = count('queen') > 0, fell = count('striker') > 0, back: Body[] = [], had = RULES.coins - this.left(p) - own;
    const pass = (n: Partial<DuelNote>) => { s.turn = o; this.tell({ own, theirs, back, ...n }, p); };

    if (!s.broke && !this.touched) {
      // a break that meets nothing costs no coins
      if (!fell && ++s.tries < RULES.breakTries) { this.tell({ again: true, retry: RULES.breakTries - s.tries }, p); return; }
      s.tries = 0; pass({}); return;
    }
    s.broke = true;

    if (fell) {
      s.fouls[p]++;
      const twice = own + theirs + (queen ? 1 : 0) > 0, dbl = twice || s.fouls[p] >= 2;
      const extra = dbl ? Math.max(1, RULES.doubleFoul - own) : RULES.foul, give = Math.min(extra, had);
      for (let i = 0; i < own + give; i++) this.putBack(me, back);
      s.owes[p] += extra - give;
      const q = queen || s.queen === 'up'; if (q) this.queenBack(back);
      const note: Partial<DuelNote> = { foul: dbl ? 2 : 1, why: twice ? 'with' : dbl ? 'repeat' : 'striker', returned: own + give, owes: s.owes[p], queen: q ? 'back' : '' };
      if (this.left(o) === 0) this.over(o, 'gift', this.left(p), s.queen !== p);
      pass(note); return;
    }

    s.fouls[p] = 0;
    const paid = Math.min(s.owes[p], own), kept = own - paid;
    for (let i = 0; i < paid; i++) this.putBack(me, back);
    s.owes[p] -= paid;
    let q: DuelNote['queen'] = '', again = own > 0;
    if (queen) {
      if (kept > 0) { s.queen = p; q = 'covered'; }
      else if (had > 0) { s.queen = 'up'; q = 'up'; again = true; }
      else { this.queenBack(back); q = 'early'; again = paid > 0; }
    } else if (s.queen === 'up') {
      if (kept > 0) { s.queen = p; q = 'covered'; } else { this.queenBack(back); q = 'back'; again = paid > 0; }
    }
    const mine = this.left(p), his = this.left(o), done = s.queen === 0 || s.queen === 1;
    if (mine === 0 && done) this.over(p, 'cleared', his, s.queen === p);
    else if (his === 0) this.over(o, 'gift', mine, s.queen !== p);
    else if (mine === 0) this.over(o, 'queenLeft', 0, true);
    const note: Partial<DuelNote> = { paid, returned: paid, owes: s.owes[p], queen: q };
    if (again && !s.end) this.tell({ own, theirs, back, again: true, ...note }, p); else pass(note);
  }
  private over(w: Side, why: DuelEnd['why'], left: number, queen: boolean): void {
    const s = this.s, high = s.pts[w] >= RULES.queenStops, q = queen && !high ? RULES.queen : 0, pts = Math.max(1, left + q);
    s.pts[w] += pts; s.end = { winner: w, pts, left, queen: q, why };
    const [a, b] = s.pts, last = s.board + 1 >= RULES.maxBoards && a !== b;
    this.set(s.to === 1 || s.pts[w] >= s.to || last ? 'match' : 'board');
  }
  /** Who is ahead once the match is over. */
  champion(): Side { const s = this.s; return s.to === 1 ? s.end!.winner : s.pts[0] === s.pts[1] ? s.end!.winner : s.pts[0] > s.pts[1] ? 0 : 1; }
}
export const TICK = DT;
