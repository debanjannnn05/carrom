import {
  BASE_X, COIN_R, H, MINI_R, PEG_R, World, baseMods, pocketPos,
  type Body, type Mods, type PhysEv,
} from './physics';
import {
  ACTS, BOSS, BOSSES, CHARM, CHARMS, POWDER, POWDERS, POWDER_PRICE, PRICE, PRIVILEGE, PRIVILEGES, STRIKER,
  type CharmInst, type Gain, type Rarity, type ShotFacts, type Sunk,
} from './content';
import { LAYOUTS, freeBaseX, freeSpot, makeRack, relax, type CoinKind } from './layouts';
import { Rng } from './rng';

export type Phase = 'aim' | 'moving' | 'won' | 'privilege' | 'shop' | 'lost' | 'victory';
export const BOARDS = 12;
export const TARGETS = [60, 120, 190, 360, 540, 780, 1080, 1450, 1900, 2500, 3300, 4300];

export interface CoinSave { k: CoinKind | 'peg'; x: number; y: number; a: number; g?: 1 }
export interface PayLine { label: string; n: number }
export interface BoardSave {
  target: number; score: number; shotsLeft: number; shotsTaken: number;
  bosses: string[]; layout: string; racks: number;
  queen: 'on' | 'pending' | 'gone';
  scored: boolean; streak: number; covered: number; best: number;
  locked: number; glow: number; tilt: [number, number];
  coins: CoinSave[];
  next: { boric?: boolean; parrot?: boolean; gunpowder?: boolean };
  pay: PayLine[] | null;
}
export interface ShopSave { charms: (string | null)[]; powders: (string | null)[]; rolls: number; paid: number; free: boolean }
export interface RunStats { sunk: number; queens: number; fouls: number; shots: number; bestShot: number; bestCoins: number; total: number; earned: number }
export interface RunSave {
  v: 1; seed: string; mode: 'run' | 'daily'; night: number; striker: string;
  pool: string[]; powderPool: string[];
  phase: Phase; stage: number; annas: number;
  charms: CharmInst[]; powders: string[]; privileges: string[];
  board: BoardSave; shop: ShopSave | null; offer: string[] | null;
  faced: string[]; stats: RunStats; endless: boolean; undo: string | null;
  /** what the profile already counted, set once the last board is beaten */
  booked?: { sunk: number; queens: number; boards: number };
  /** somebody's very first night: one more shot on each of the first three boards */
  easy?: boolean;
}

export interface TallyItem extends Gain { slot: number; why?: 'cover' | 'cat' | 'critic' }
export type RuleEv =
  | { t: 'sunk'; coin: Sunk; id: number; pts: number; add: number; slots: number[]; x: number; y: number }
  | { t: 'strikerSunk'; p: number; saved: boolean }
  | { t: 'void'; back: Body[] }
  | { t: 'queenBack'; back: Body[] }
  | { t: 'queenPending' }
  | { t: 'miss' }
  | { t: 'tally'; log: TallyItem[]; pts: number; mult: number; total: number; score: number; annas: number; sunk: number; covered: boolean }
  | { t: 'rack'; again: boolean }
  | { t: 'marks' }
  | { t: 'slide'; moves: { id: number; x0: number; y0: number; x1: number; y1: number }[] }
  | { t: 'gilded'; ids: number[] }
  | { t: 'phase'; phase: Phase };
export type GameEv = PhysEv | RuleEv;

export interface Shot { pts: number; add: number; sunk: Sunk[]; gains: { pts: number; add: number }[]; foul: boolean; knocks: number; annas: number; leftBefore: number }
export interface Prediction { paths: { kind: Body['kind']; id: number; pts: number[]; sunk: boolean }[]; foul: boolean }
export interface StartOptions { seed: string; mode?: 'run' | 'daily'; night?: number; striker?: string; pool?: string[]; powderPool?: string[]; easy?: boolean }

const VALUE: Record<CoinKind, number> = { black: 10, white: 20, queen: 50 };
const PEGS = [{ x: -13, y: 9 }, { x: 13, y: 9 }, { x: -13, y: -10 }, { x: 13, y: -10 }];
const OPENERS = ['magnet', 'mouth', 'ghee', 'iron', 'spring', 'bomb'];

export function niceTarget(n: number): number {
  const step = n < 200 ? 5 : n < 1000 ? 10 : n < 10000 ? 50 : 10 ** (Math.floor(Math.log10(n)) - 2);
  return Math.round(n / step) * step;
}

export class Run {
  s: RunSave;
  world!: World;
  shot: Shot | null = null;
  out: GameEv[] = [];

  private constructor(s: RunSave) { this.s = s; }

  static start(o: StartOptions): Run {
    const night = o.night ?? 1, striker = o.striker ?? 'club';
    const s: RunSave = {
      v: 1, seed: o.seed, mode: o.mode ?? 'run', night, striker,
      pool: o.pool ?? CHARMS.map((c) => c.id), powderPool: o.powderPool ?? POWDERS.map((p) => p.id),
      phase: 'aim', stage: 0, annas: (night >= 7 ? 0 : 4) + (striker === 'button' ? 3 : 0),
      charms: [], powders: [], privileges: [], board: null as unknown as BoardSave, shop: null, offer: null, faced: [],
      stats: { sunk: 0, queens: 0, fouls: 0, shots: 0, bestShot: 0, bestCoins: 0, total: 0, earned: 0 },
      endless: false, undo: null, ...(o.easy ? { easy: true } : {}),
    };
    const run = new Run(s);
    run.startBoard();
    return run;
  }

  /** Accepts only a complete save from this version. Returns null for anything else. */
  static load(raw: unknown): Run | null {
    try {
      const s = JSON.parse(typeof raw === 'string' ? raw : JSON.stringify(raw)) as RunSave;
      const b = s?.board, list = (...v: unknown[]) => v.every((x) => Array.isArray(x));
      if (!s || s.v !== 1 || !b || !s.stats || !b.next || !list(b.coins, b.bosses, s.charms, s.powders, s.privileges, s.pool, s.powderPool, s.faced)) return null;
      if (![s.stage, s.annas, s.night, b.target, b.score, b.shotsLeft, b.shotsTaken, b.streak].every(Number.isFinite) || !b.coins.every((c) => Number.isFinite(c.x) && Number.isFinite(c.y))) return null;
      if (!['aim', 'won', 'privilege', 'shop', 'lost', 'victory'].includes(s.phase) || !STRIKER[s.striker] || !b.bosses.every((id) => BOSS[id])) return null;
      if ((s.phase === 'shop' && !s.shop) || (s.phase === 'privilege' && !s.offer?.length)) return null;
      s.privileges = s.privileges.filter((p) => PRIVILEGE[p]);
      s.charms = s.charms.filter((c) => CHARM[c.id]);
      s.powders = s.powders.filter((p) => POWDER[p]);
      const run = new Run(s);
      run.rebuild();
      return run;
    } catch { return null; }
  }

  save(): RunSave {
    if (this.s.phase !== 'moving') this.storeCoins();
    return JSON.parse(JSON.stringify(this.s)) as RunSave;
  }

  // ---------------------------------------------------------------- facts
  get board(): BoardSave { return this.s.board; }
  get act(): number { return Math.min(ACTS.length - 1, Math.floor(this.s.stage / 3)); }
  get isBoss(): boolean { return this.s.stage % 3 === 2; }
  has(id: string): boolean { return this.s.charms.some((c) => c.id === id); }
  slotOf(id: string): number { return this.s.charms.findIndex((c) => c.id === id); }
  boss(id: string): boolean { return this.s.board.bosses.includes(id); }
  perk(id: string): boolean { return this.s.privileges.includes(id); }
  get charmSlots(): number { return 5 + (STRIKER[this.s.striker]!.slots ?? 0) + (this.perk('shelf') ? 1 : 0); }
  get powderSlots(): number { return 2 + (this.perk('tin') ? 1 : 0); }
  queenValue(): number { return this.s.striker === 'rani' ? 100 : VALUE.queen; }

  mods(): Mods {
    const m = baseMods();
    STRIKER[this.s.striker]!.mods?.(m);
    for (const c of this.s.charms) CHARM[c.id]!.mods?.(m);
    const b = this.s.board;
    if (b) {
      if (b.bosses.includes('landlord')) m.pocketR *= 0.76;
      if (b.bosses.includes('monsoon')) m.friction *= 1.75;
      if (b.bosses.includes('crooked')) { m.tiltX = b.tilt[0]; m.tiltY = b.tilt[1]; }
      m.locked = b.locked;
      if (b.next.boric) m.glide = 2;
      if (b.next.gunpowder) m.blast = Math.max(m.blast, 360);
    }
    // the table can lean, but never more than a coin can grip
    const lean = Math.hypot(m.tiltX, m.tiltY), cap = m.friction * 0.55;
    if (lean > cap) { m.tiltX *= cap / lean; m.tiltY *= cap / lean; }
    return m;
  }

  aim(): { line: boolean; long: boolean; oracle: boolean; dark: boolean } {
    return {
      line: !this.boss('tailor'), long: this.has('sight') || this.s.striker === 'glass',
      oracle: !!this.board.next.parrot, dark: this.boss('powercut'),
    };
  }

  shotsPerBoard(boss: boolean): number {
    let n = 5 + (this.has('chai') ? 1 : 0) + (this.perk('seat') ? 1 : 0);
    if (this.s.easy && this.s.stage < 3) n++;
    if (this.s.striker === 'rani') n--;
    if (boss && this.s.striker === 'glass') n--;
    if (boss && this.s.night >= 6) n--;
    return Math.max(2, n);
  }

  targetFor(stage: number): number {
    const base = stage < BOARDS ? TARGETS[stage]! : TARGETS[BOARDS - 1]! * 1.6 ** (stage - BOARDS + 1);
    const n = this.s.night;
    const k = (n >= 8 ? 1.5 : n >= 5 ? 1.25 : n >= 2 ? 1.1 : 1) * (this.perk('friend') ? 0.9 : 1);
    return niceTarget(base * k);
  }

  bossesFor(stage: number): string[] {
    if (stage % 3 !== 2) return [];
    const act = Math.floor(stage / 3), rng = new Rng(`${this.s.seed}:boss:${act}`);
    if (act < 3) return [rng.pick(BOSSES.filter((b) => b.act === act)).id];
    const pool = act === 3 ? this.s.faced : BOSSES.filter((b) => b.act < 3).map((b) => b.id);
    return ['master', ...rng.shuffle(pool).slice(0, 2)];
  }

  // ---------------------------------------------------------------- boards
  private startBoard(): void {
    const s = this.s, st = s.stage, bosses = this.bossesFor(st);
    const rng = new Rng(`${s.seed}:board:${st}`);
    const lean = rng.pick([[1, 0], [-1, 0], [0, 1], [0, -1]] as const);
    s.board = {
      target: this.targetFor(st), score: 0, shotsLeft: this.shotsPerBoard(bosses.length > 0), shotsTaken: 0,
      bosses, layout: st === 0 ? 'rosette' : rng.pick(LAYOUTS), racks: 0, queen: 'on', scored: false, streak: 0, covered: 0, best: 0,
      locked: -1, glow: -1, tilt: [lean[0] * 58, lean[1] * 58], coins: [], next: {}, pay: null,
    };
    s.shop = null;
    s.offer = null;
    s.undo = null;
    this.setPhase('aim');
    this.rack(false);
  }

  private rack(again: boolean): void {
    const b = this.s.board, m = this.mods();
    const rng = new Rng(`${this.s.seed}:rack:${this.s.stage}:${b.racks}`);
    const layout = again ? rng.pick(LAYOUTS) : b.layout;
    b.layout = layout;
    const pegs = b.bosses.includes('carpenter') ? PEGS : [];
    const rack = makeRack(layout, rng, m.blackScale, pegs, m.pocketR, m.well);
    b.coins = rack.map((c) => ({ k: c.k, x: c.x, y: c.y, a: rng.range(0, 6.28) }));
    for (const p of pegs) b.coins.push({ k: 'peg', x: p.x, y: p.y, a: 0 });
    b.queen = 'on';
    if (this.has('tooth')) {
      const plain = b.coins.filter((c) => c.k === 'black' || c.k === 'white');
      for (const c of rng.shuffle(plain).slice(0, 2)) c.g = 1;
    }
    this.rebuild();
    if (this.s.striker === 'rani') this.callQueen(false);
    this.newMarks();
    this.out.push({ t: 'rack', again });
  }

  /** Lid and lucky pocket for the next shot, fixed by seed so a reload cannot change them. */
  private newMarks(): void {
    const b = this.s.board, rng = new Rng(`${this.s.seed}:mark:${this.s.stage}:${b.shotsTaken}`);
    const lid = rng.int(4), glow = rng.int(4);
    let locked = this.boss('locksmith') ? lid : -1;
    if (locked >= 0 && locked === b.locked) locked = (locked + 1) % 4;
    b.locked = locked;
    b.glow = this.has('corner') ? (glow === locked ? (glow + 1) % 4 : glow) : -1;
    this.world.mods = this.mods();
    this.out.push({ t: 'marks' });
  }

  private rebuild(): void {
    this.world = new World(this.mods());
    for (const c of this.s.board.coins) {
      const b = this.world.add(c.k, c.x, c.y);
      b.a = c.a;
      b.gold = c.g === 1;
    }
  }

  private storeCoins(): void {
    this.s.board.coins = this.world.bodies.filter((b) => b.alive && b.kind !== 'striker' && b.kind !== 'mini')
      .map((b) => ({ k: b.kind as CoinSave['k'], x: b.x, y: b.y, a: b.a, ...(b.gold ? { g: 1 as const } : {}) }));
  }

  private setPhase(p: Phase): void {
    this.s.phase = p;
    this.out.push({ t: 'phase', phase: p });
  }

  // ---------------------------------------------------------------- shooting
  get baseLimit(): number { return BASE_X; }
  freeX(x: number): number { return freeBaseX(this.world.bodies.filter((b) => b.alive), x, this.world.mods.strikerR, BASE_X); }

  shoot(x: number, dx: number, dy: number, power: number): boolean {
    if (this.s.phase !== 'aim' || !(power > 0) || (dx === 0 && dy === 0) || !Number.isFinite(x + dx + dy + power)) return false;
    const b = this.s.board;
    this.storeCoins();
    const { undo: _drop, ...rest } = this.s;
    this.s.undo = JSON.stringify({ board: rest.board, annas: rest.annas, charms: rest.charms, stats: rest.stats });
    b.shotsLeft--;
    b.shotsTaken++;
    this.s.stats.shots++;
    this.world.mods = this.mods();
    this.shot = { pts: 0, add: b.streak, sunk: [], gains: [], foul: false, knocks: 0, annas: 0, leftBefore: this.world.coins().length };
    this.world.launch(this.freeX(x), dx, dy, power);
    this.setPhase('moving');
    return true;
  }

  kick(x: number, y: number): boolean { return this.s.phase === 'moving' && this.world.kick(x, y); }

  /** Advances one physics step. Everything that happened is appended to `out`. */
  tick(): void {
    if (this.s.phase !== 'moving') return;
    this.world.step();
    this.readWorld();
    if (!this.world.moving()) this.finish();
  }

  /** Plays the current shot to its end at once. */
  resolve(): void {
    let guard = 4000;
    while (this.s.phase === 'moving' && guard-- > 0) this.tick();
  }

  private readWorld(): void {
    const shot = this.shot!;
    for (const e of this.world.events) {
      this.out.push(e);
      if (e.t === 'hit' && e.v > 5) shot.knocks++;
      if (e.t === 'pocket') this.sink(e.a, e.p);
    }
    this.world.events.length = 0;
  }

  private sink(body: Body, p: number): void {
    const shot = this.shot!, b = this.s.board;
    if (body.kind === 'striker') {
      shot.foul = true;
      this.out.push({ t: 'strikerSunk', p, saved: this.has('cat') });
      return;
    }
    if (body.kind === 'mini' || body.kind === 'peg') return;
    const coin: Sunk = {
      kind: body.kind, pocket: p, rails: body.rails, travel: body.travel, gold: body.gold,
      order: shot.sunk.length, left: this.world.coins().length, glow: p === b.glow,
    };
    shot.sunk.push(coin);
    let pts = coin.kind === 'queen' ? this.queenValue() : VALUE[coin.kind], add = coin.order > 0 ? 1 : 0;
    const slots: number[] = [];
    this.s.charms.forEach((inst, i) => {
      const g = CHARM[inst.id]!.coin?.(coin, inst);
      if (!g) return;
      pts += g.pts ?? 0;
      add += g.add ?? 0;
      slots.push(i);
    });
    if (coin.gold) { add += 3; shot.annas += 3; if (this.has('tooth')) slots.push(this.slotOf('tooth')); }
    if (coin.kind === 'black' && this.boss('coal')) pts = 0;
    shot.pts += pts;
    shot.add += add;
    shot.gains.push({ pts, add });
    const at = pocketPos(p, this.world.mods.pocketR);
    this.out.push({ t: 'sunk', coin, id: body.id, pts, add, slots, x: at.x, y: at.y });
  }

  private finish(): void {
    const s = this.s, b = s.board, shot = this.shot!, w = this.world;
    const saved = shot.foul && this.has('cat'), voided = shot.foul && !saved;
    w.tidy();
    if (shot.foul) s.stats.fouls++;
    let covered = false;
    const queen = shot.sunk.some((c) => c.kind === 'queen'), others = shot.sunk.length - (queen ? 1 : 0);
    if (voided) {
      const back = shot.sunk.map((c) => this.putBack(c.kind, c.gold));
      if (b.queen === 'pending') back.push(this.putBack('queen', false));
      b.queen = this.world.bodies.some((c) => c.kind === 'queen') ? 'on' : b.queen;
      this.out.push({ t: 'void', back });
    } else if (queen) {
      covered = others > 0 || w.coins().length === 0;
      b.queen = covered ? 'gone' : 'pending';
      if (!covered) this.out.push({ t: 'queenPending' });
    } else if (b.queen === 'pending') {
      if (others > 0) { covered = true; b.queen = 'gone'; }
      else { b.queen = 'on'; this.out.push({ t: 'queenBack', back: [this.putBack('queen', false)] }); }
    }

    const scored = !voided && shot.sunk.length > 0;
    const facts: ShotFacts = {
      sunk: voided ? [] : shot.sunk, foul: voided, knocks: shot.knocks, covered, last: b.shotsLeft === 0,
      leftBefore: shot.leftBefore, annas: s.annas, won: s.stage, firstScore: scored && !b.scored, streak: b.streak,
    };
    if (scored) this.score(shot, facts, saved);
    else this.out.push({ t: 'miss' });
    b.streak = scored ? b.streak + 1 : 0;
    s.charms.forEach((inst) => CHARM[inst.id]!.after?.(facts, inst));

    b.next = {};
    this.shot = null;
    this.storeCoins();
    if (b.score >= b.target) this.win();
    else if (b.shotsLeft <= 0) this.setPhase('lost');
    else {
      this.setPhase('aim');
      if (w.coins().length === 0) { b.racks++; b.shotsLeft++; this.rack(true); }
      else this.newMarks();
    }
  }

  private score(shot: Shot, facts: ShotFacts, saved: boolean): void {
    const s = this.s, b = s.board, log: TallyItem[] = [];
    let { pts, add, annas } = shot, times = 1;
    const later: TallyItem[] = [];
    s.charms.forEach((inst, slot) => {
      if (inst.id === 'gramophone') {
        const g = shot.gains[shot.gains.length - 1]!;
        log.push({ slot, pts: g.pts, add: g.add });
        return;
      }
      const g = CHARM[inst.id]!.shot?.(facts, inst);
      if (!g) return;
      (g.times ? later : log).push({ slot, ...g });
    });
    if (facts.covered) later.push({ slot: this.slotOf('throne'), times: this.has('throne') ? 5 : 2, why: 'cover' });
    if (saved) later.push({ slot: this.slotOf('cat'), times: 2, why: 'cat' });
    if (this.boss('critic') && facts.sunk.length === 1) later.push({ slot: -1, times: 0.5, why: 'critic' });
    log.push(...later);
    for (const g of log) { pts += g.pts ?? 0; add += g.add ?? 0; times *= g.times ?? 1; annas += g.annas ?? 0; }
    const mult = (1 + add) * times, total = Math.round(pts * mult);
    b.score += total;
    b.scored = true;
    b.best = Math.max(b.best, total);
    if (facts.covered) { b.covered++; s.stats.queens++; }
    s.annas += annas;
    s.stats.earned += annas;
    s.stats.sunk += facts.sunk.length;
    s.stats.total += total;
    s.stats.bestShot = Math.max(s.stats.bestShot, total);
    s.stats.bestCoins = Math.max(s.stats.bestCoins, facts.sunk.length);
    this.out.push({ t: 'tally', log, pts, mult, total, score: b.score, annas, sunk: facts.sunk.length, covered: facts.covered });
  }

  private putBack(kind: CoinKind, gold: boolean): Body {
    const m = this.world.mods, r = kind === 'black' ? COIN_R * m.blackScale : COIN_R;
    const at = freeSpot(this.world.bodies.filter((b) => b.alive), r, m.well);
    const body = this.world.add(kind, at.x, at.y);
    body.gold = gold;
    return body;
  }

  /** Where a shot would go. Uses a copy of the board, so nothing changes. */
  predict(x: number, dx: number, dy: number, power: number): Prediction {
    const w = this.world.clone();
    w.mods = this.mods();
    w.launch(this.freeX(x), dx, dy, power);
    const paths = new Map<number, Prediction['paths'][number]>();
    let foul = false, n = 0;
    const note = (b: Body) => {
      let p = paths.get(b.id);
      if (!p) { p = { kind: b.kind, id: b.id, pts: [], sunk: false }; paths.set(b.id, p); }
      p.pts.push(b.x, b.y);
    };
    while (w.moving() && n++ < 1900) {
      if (n % 3 === 1) for (const b of w.bodies) if (b.alive && (b.vx || b.vy)) note(b);
      w.step();
      for (const e of w.events) if (e.t === 'pocket') {
        note(e.a);
        const at = pocketPos(e.p, w.mods.pocketR), p = paths.get(e.a.id)!;
        p.pts.push(at.x, at.y);
        p.sunk = true;
        if (e.a.kind === 'striker') foul = true;
      }
      w.events.length = 0;
    }
    for (const b of w.bodies) if (b.alive && paths.has(b.id)) note(b);
    return { paths: [...paths.values()], foul };
  }

  // ---------------------------------------------------------------- winning and money
  private win(): void {
    const s = this.s, b = s.board, pay: PayLine[] = [{ label: this.isBoss ? 'Boss board' : 'Board won', n: 3 + (s.stage % 3) + (this.act > 1 ? 1 : 0) }];
    if (b.shotsLeft > 0 && s.night < 4) pay.push({ label: b.shotsLeft === 1 ? '1 shot left' : `${b.shotsLeft} shots left`, n: b.shotsLeft });
    if (b.covered > 0) pay.push({ label: 'Queen covered', n: 1 });
    if (this.perk('tab')) pay.push({ label: 'Running tab', n: 2 });
    if (this.has('ledger')) { const n = Math.min(5, Math.floor(s.annas / 4)); if (n) pay.push({ label: 'Ledger', n }); }
    b.pay = pay;
    this.setPhase('won');
  }

  /** Takes the winnings and moves on to a privilege, the stall, or the end. */
  collect(): boolean {
    const s = this.s;
    if (s.phase !== 'won') return false;
    const n = (s.board.pay ?? []).reduce((a, l) => a + l.n, 0);
    s.annas += n;
    s.stats.earned += n;
    s.undo = null;
    if (this.isBoss && s.stage < BOARDS - 1) s.faced.push(...s.board.bosses);
    if (s.stage === BOARDS - 1 && !s.endless) { this.setPhase('victory'); return true; }
    if (this.isBoss) {
      const left = PRIVILEGES.filter((p) => !this.perk(p.id)).map((p) => p.id);
      const offer = new Rng(`${s.seed}:perk:${s.stage}`).shuffle(left).slice(0, 3);
      if (offer.length) { s.offer = offer; this.setPhase('privilege'); return true; }
    }
    this.openShop();
    return true;
  }

  pickPrivilege(i: number): boolean {
    const s = this.s, id = s.offer?.[i];
    if (s.phase !== 'privilege' || !id) return false;
    s.privileges.push(id);
    if (id === 'tin') s.powders.push(new Rng(`${s.seed}:tin:${s.stage}`).pick(s.powderPool));
    s.offer = null;
    this.openShop();
    return true;
  }

  goOn(): boolean {
    if (this.s.phase !== 'victory') return false;
    this.s.endless = true;
    this.openShop();
    return true;
  }

  // ---------------------------------------------------------------- the stall
  private openShop(): void {
    this.s.shop = { charms: [], powders: [], rolls: 0, paid: 0, free: this.perk('window') };
    this.stock();
    this.setPhase('shop');
  }

  private stock(): void {
    const s = this.s, shop = s.shop!, rng = new Rng(`${s.seed}:shop:${s.stage}:${shop.rolls}`);
    const act = this.act, w: Record<Rarity, number> = { common: [62, 52, 44, 36][act]!, uncommon: [30, 35, 38, 40][act]!, rare: [8, 13, 18, 24][act]! };
    const open = new Set(s.pool.filter((id) => CHARM[id] && !this.has(id)));
    const draw = (from?: string[]): string | null => {
      const list = (from ?? [...open]).filter((id) => open.has(id));
      if (!list.length) return null;
      const roll = rng.next() * (w.common + w.uncommon + w.rare);
      const want: Rarity = roll < w.common ? 'common' : roll < w.common + w.uncommon ? 'uncommon' : 'rare';
      const tier = from ? list : list.filter((id) => CHARM[id]!.rarity === want);
      const id = rng.pick(tier.length ? tier : list);
      open.delete(id);
      return id;
    };
    shop.charms = [];
    const n = 3 + (this.perk('window') ? 1 : 0);
    for (let i = 0; i < n; i++) shop.charms.push(i === 0 && s.stage === 0 && shop.rolls === 0 ? draw(OPENERS) : draw());
    shop.powders = rng.shuffle(s.powderPool.filter((p) => POWDER[p])).slice(0, 2);
  }

  charmPrice(id: string): number { return PRICE[CHARM[id]!.rarity] + (this.s.night >= 3 ? 1 : 0); }
  sellPrice(id: string): number { return Math.floor(PRICE[CHARM[id]!.rarity] / 2); }
  rerollPrice(): number { const shop = this.s.shop; return !shop || shop.free ? 0 : 2 + shop.paid; }

  buyCharm(i: number): 'ok' | 'poor' | 'full' | 'no' {
    const s = this.s, id = s.shop?.charms[i];
    if (s.phase !== 'shop' || !id) return 'no';
    if (s.charms.length >= this.charmSlots) return 'full';
    const cost = this.charmPrice(id);
    if (s.annas < cost) return 'poor';
    s.annas -= cost;
    s.charms.push({ id, n: 0 });
    s.shop!.charms[i] = null;
    return 'ok';
  }

  buyPowder(i: number): 'ok' | 'poor' | 'full' | 'no' {
    const s = this.s, id = s.shop?.powders[i];
    if (s.phase !== 'shop' || !id) return 'no';
    if (s.powders.length >= this.powderSlots) return 'full';
    if (s.annas < POWDER_PRICE) return 'poor';
    s.annas -= POWDER_PRICE;
    s.powders.push(id);
    s.shop!.powders[i] = null;
    return 'ok';
  }

  sell(slot: number): boolean {
    const s = this.s, c = s.charms[slot];
    if (s.phase !== 'shop' || !c) return false;
    s.annas += this.sellPrice(c.id);
    s.charms.splice(slot, 1);
    return true;
  }

  reroll(): boolean {
    const s = this.s, cost = this.rerollPrice();
    if (s.phase !== 'shop' || s.annas < cost) return false;
    s.annas -= cost;
    if (s.shop!.free) s.shop!.free = false; else s.shop!.paid++;
    s.shop!.rolls++;
    this.stock();
    return true;
  }

  leaveShop(): boolean {
    if (this.s.phase !== 'shop') return false;
    this.s.stage++;
    this.startBoard();
    return true;
  }

  // ---------------------------------------------------------------- powders
  canUse(i: number): boolean {
    const id = this.s.powders[i], b = this.s.board, p = this.s.phase;
    if (!id) return false;
    if (id === 'duster') return (p === 'aim' || p === 'lost') && !!this.s.undo;
    if (p !== 'aim') return false;
    if (id === 'boric') return !b.next.boric;
    if (id === 'parrot') return !b.next.parrot;
    if (id === 'gunpowder') return !b.next.gunpowder;
    if (id === 'letter') return b.queen === 'on';
    if (id === 'turmeric') return this.world.coins().some((c) => c.kind !== 'queen' && !c.gold);
    return true;
  }

  use(i: number): boolean {
    if (!this.canUse(i)) return false;
    const s = this.s, id = s.powders[i]!, b = s.board;
    s.powders.splice(i, 1);
    const rng = new Rng(`${s.seed}:use:${s.stage}:${b.shotsTaken}:${id}`);
    if (id === 'boric' || id === 'parrot' || id === 'gunpowder') { b.next[id] = true; this.world.mods = this.mods(); }
    else if (id === 'tea') b.shotsLeft++;
    else if (id === 'duster') {
      const u = JSON.parse(s.undo!) as Pick<RunSave, 'board' | 'annas' | 'charms' | 'stats'>;
      s.board = u.board; s.annas = u.annas; s.charms = u.charms; s.stats = u.stats; s.undo = null;
      this.rebuild();
      this.out.push({ t: 'rack', again: false }, { t: 'marks' });
      this.setPhase('aim');
    } else if (id === 'turmeric') {
      const ids: number[] = [];
      for (const c of rng.shuffle(this.world.coins().filter((q) => q.kind !== 'queen' && !q.gold)).slice(0, 3)) { c.gold = true; ids.push(c.id); }
      this.out.push({ t: 'gilded', ids });
    } else if (id === 'broom') this.sweep();
    else if (id === 'letter') this.callQueen(true);
    if (this.s.phase === 'aim') this.storeCoins();
    return true;
  }

  private slideAll(change: () => void): void {
    const w = this.world, before = w.bodies.map((c) => ({ id: c.id, x0: c.x, y0: c.y }));
    change();
    relax(w.coins(), w.bodies.filter((c) => c.kind === 'peg').map((c) => ({ x: c.x, y: c.y, r: PEG_R })), w.mods.pocketR, w.mods.well);
    this.out.push({ t: 'slide', moves: before.map((q) => { const c = w.bodies.find((k) => k.id === q.id)!; return { ...q, x1: c.x, y1: c.y }; }).filter((q) => q.x0 !== q.x1 || q.y0 !== q.y1) });
  }

  private nearestPocket(c: { x: number; y: number }): { x: number; y: number; d: number } {
    let best = { x: 0, y: 0, d: 1e9 };
    for (let p = 0; p < 4; p++) {
      if (p === this.s.board.locked) continue;
      const q = pocketPos(p, this.world.mods.pocketR), d = Math.hypot(q.x - c.x, q.y - c.y);
      if (d < best.d) best = { ...q, d };
    }
    return best;
  }

  private sweep(): void {
    this.slideAll(() => {
      for (const c of this.world.coins()) {
        const q = this.nearestPocket(c), stop = this.world.mods.pocketR + 1.3, go = Math.max(0, Math.min(11, q.d - stop));
        c.x += ((q.x - c.x) / q.d) * go;
        c.y += ((q.y - c.y) / q.d) * go;
      }
    });
  }

  private callQueen(show: boolean): void {
    const q = this.world.coins().find((c) => c.kind === 'queen');
    if (!q) return;
    const rng = new Rng(`${this.s.seed}:queen:${this.s.stage}:${this.s.board.shotsTaken}`);
    const open = [0, 1].filter((p) => p !== this.s.board.locked), at = pocketPos(rng.pick(open.length ? open : [2, 3]), this.world.mods.pocketR);
    const n = this.out.length;
    this.slideAll(() => { const k = 1 - (this.world.mods.pocketR + 1.6) / Math.hypot(at.x, at.y); q.x = at.x * k; q.y = at.y * k; });
    if (!show) this.out.length = n;
    this.storeCoins();
  }
}

export const LIMITS = { H, MINI_R };
