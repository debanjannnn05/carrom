import { BASE_X, BASE_Y, DT, castDisc, pocketPos, type World } from './core/physics';
import { traceAim, type AimTrace } from './core/aim';
import { ACTS, CHARM, CHARMS, POWDERS, STRIKERS, type Skin } from './core/content';
import { BOARDS, Run, type GameEv, type Prediction, type RuleEv } from './core/run';
import { dailyStreak, dayKey, finishDaily, finishRun, isOpen, newProfile, openIds, readProfile, type Profile, type Shelf } from './core/profile';
import { Rng } from './core/rng';
import type { View } from './view/view';
import { Sound } from './audio/sound';
import { $, UI, comboWord, num, type Sheet } from './ui/ui';
import { drawCard } from './ui/card';
import { Duel } from './core/duel';
import { DuelPlay } from './duelplay';
import { cleanCode, connect, isCode, newCode, type Fail, type Link } from './net';

const KEY = 'midnight-carrom';
type Mode = 'idle' | 'maybe' | 'slide' | 'pull' | 'keys';

export class Game {
  readonly ui = new UI();
  readonly snd = new Sound();
  p: Profile;
  run: Run | null = null;
  /** the two-player match, when one is on instead of a run */
  duel: DuelPlay | null = null;
  /** where online play meets, if not the usual place; tests point it at their own */
  meet: Record<string, unknown> = {};
  shown: World | null = null;
  private sid = 0;
  private busy = true;
  private paused = false;
  private last = 0; private acc = 0; private flight = 0; private fast = false; private clutch = 0;
  private waits: { t: number; r: () => void }[] = []; private hurry = false;
  aim = { x: 0, mode: 'idle' as Mode, ox: 0, oy: 0, grab: 0, dx: 0, dy: 1, power: 0, id: -1 };
  private keys = { turn: Math.PI / 2, power: 0.6, held: new Set<string>() };
  private live = { pts: 0, add: 0 };
  private queue: RuleEv[] = [];
  private oracle: { at: number; key: string; p: Prediction | null } = { at: 0, key: '', p: null };
  private hover = { x: 0, y: 0, t: 0 };
  private demo = 0;
  private meter = { n: 0, sum: 0, skip: 60 }; private dpr = 1; private most = 2; private auto = true;
  private home: Sheet | null = null;
  /** the run on screen is finished and booked, so it must not be saved again */
  private over = false;

  constructor(readonly view: View, saved: string | null, private today: () => Date = () => new Date()) {
    let raw = saved;
    try { raw = localStorage.getItem(KEY) ?? saved; } catch { /* private window */ }
    this.p = readProfile(raw);
    this.ui.disc = (id) => this.view.strikerArt(id);
    this.ui.onTap = () => { this.snd.wake(); this.snd.tap(); };
    this.snd.volumes(this.p.settings.sound, this.p.settings.music);
    this.view.onLand = () => this.snd.land();
    this.calm();
  }

  start(): void {
    this.bind();
    this.fit();
    this.toTitle(true);
    const code = cleanCode(new URLSearchParams(location.search).get('join') ?? ''); if (isCode(code)) this.join(code);
    this.last = performance.now();
    requestAnimationFrame(this.frame);
  }

  // ------------------------------------------------------------------ housekeeping
  state(): string { return JSON.stringify(this.p); }
  private save(): void {
    this.duel?.save();
    const r = this.run;
    if (r && !this.over && r.s.phase !== 'moving') { if (r.s.mode === 'daily') this.p.dailyRun = r.save(); else this.p.run = r.save(); }
    this.write();
  }
  /** Saves and stops, for when there is no picture left to play on. */
  leave(): void { this.save(); this.paused = true; this.snd.sleep(true); }
  write(): void { try { localStorage.setItem(KEY, JSON.stringify(this.p)); } catch { /* play on without saving */ } }
  private calm(): void { const c = this.p.settings.calm || matchMedia('(prefers-reduced-motion: reduce)').matches; this.view.calm = c; this.ui.app.classList.toggle('calm', c); }
  buzz(ms: number | number[]): void { if (this.p.settings.buzz) try { navigator.vibrate?.(ms); } catch { /* not allowed */ } }
  wait(ms: number): Promise<void> { return new Promise((r) => this.waits.push({ t: ms, r })); }
  tip(id: string, text: string, ms?: number): void { if (this.p.tips.includes(id)) return; this.p.tips.push(id); this.ui.tip(text, ms); }
  centre(y = 4): { x: number; y: number } { return this.view.project(0, y * this.up); }

  /** 1 when the player sits below the board, -1 when the camera has walked round to the far side */
  private get up(): 1 | -1 { return this.duel?.up ?? 1; }
  private get lineY(): number { return BASE_Y * this.up; }
  private free(x: number): number { return this.duel ? this.duel.duel.freeX(x) : this.run!.freeX(x); }
  settleAim(x: number): void { Object.assign(this.aim, { x, mode: 'idle', power: 0, dx: 0, dy: this.up }); this.keys.turn = Math.PI / 2; }

  fit = (): void => {
    const w = window.innerWidth, h = window.innerHeight;
    this.ui.layout(w, h);
    if (this.run) this.ui.shelf(this.run);
    this.dpr = Math.min(this.most, window.devicePixelRatio || 1, this.p.settings.quality === 'low' ? 1.25 : 2);
    this.view.resize(w, h, this.dpr);
    if (this.duel) this.duel.plates();
    this.view.setInsets(this.ui.insets(w, h));
    this.placeTips();
  };
  /** Hints sit on the rails, clear of the coins. Only right once the camera has arrived. */
  placeTips(): void {
    const h = window.innerHeight, tall = this.ui.app.dataset.layout === 'tall', u = this.up, low = this.view.project(0, (BASE_Y - 13) * u).y, st = this.ui.app.style, edge = this.view.project(0, -43 * u).y, gap = this.ui.insets(window.innerWidth, h).bottom, room = h - gap - edge;
    st.setProperty('--tiphigh', `${Math.max(12, this.view.project(0, 36 * u).y)}px`); st.setProperty('--tipy', `${Math.max(8, tall ? gap + room / 2 - 32 : h - low - 36)}px`);
    this.ui.tight = tall && room <= 50;
  }
  /** Drops resolution first, then effects, when frames come in late. */
  private measure(ms: number): void {
    const m = this.meter;
    if (!this.auto || document.hidden) return;
    if (m.skip > 0) { m.skip--; return; }
    m.n++; m.sum += ms;
    if (m.n < 80) return;
    const avg = m.sum / m.n;
    m.n = m.sum = 0;
    if (avg > 23) { if (this.dpr > 1.05) { this.most = this.dpr = Math.max(1, this.dpr - 0.35); this.view.resize(window.innerWidth, window.innerHeight, this.dpr); } else this.view.cheaper(); m.skip = 40; }
  }

  // ------------------------------------------------------------------ the clock
  private frame = (now: number): void => {
    requestAnimationFrame(this.frame);
    const raw = (now - this.last) / 1000; this.last = now;
    if (raw <= 0) return;
    this.step(Math.min(raw, 0.05), raw);
  };
  /** One frame of everything. Tests call this directly. */
  step(dt: number, raw = dt): void {
    this.measure(raw * 1000);
    let alpha = 1;
    if (!this.paused) {
      const k = dt * 1000 * (this.hurry ? 5 : 1), due: (() => void)[] = [];
      this.waits = this.waits.filter((w) => { w.t -= k; if (w.t > 0) return true; due.push(w.r); return false; });
      due.forEach((r) => r());
      if (this.duel?.moving) alpha = this.duel.fly(dt);
      else if (this.run?.s.phase === 'moving') alpha = this.fly(dt);
      else if (this.keys.held.size && this.canAim()) this.steer(dt);
    }
    if (this.duel) { this.duel.guide(dt); this.ui.slider((this.aim.x * this.up) / BASE_X); } else this.guide(dt);
    this.ui.tick(dt);
    this.view.frame(dt, this.shown, alpha);
  }

  private fly(dt: number): number {
    const run = this.run!, w = run.world;
    this.flight += dt;
    const tense = run.board.shotsLeft === 0 && !this.fast && this.clutch < 1.5 && this.near(w);
    if (tense) this.clutch += dt;
    this.acc += dt * (tense ? 0.36 : this.fast ? 3.4 : this.flight > 2.3 ? Math.min(3.4, 1 + (this.flight - 2.3) * 0.9) : 1);
    while (this.acc >= DT && run.s.phase === 'moving') {
      this.view.before(w);
      run.tick();
      this.view.after(w);
      this.acc -= DT;
      for (const e of run.out.splice(0)) this.hear(e, w);
    }
    let sum = 0;
    for (const b of w.bodies) if (b.alive) sum += Math.hypot(b.vx, b.vy);
    this.snd.sliding(sum);
    if (run.s.phase !== 'moving') { this.acc = 0; this.snd.sliding(0); this.view.clearShot(); void this.after(this.queue.splice(0)); return 1; }
    return this.acc / DT;
  }
  /** Last shot, and something is about to drop. */
  private near(w: World): boolean {
    const b = this.run!.board, r = this.run!;
    if ((this.live.pts || 0) * (1 + this.live.add) + b.score >= b.target) return false;
    for (const c of w.bodies) {
      if (!c.alive || c.kind === 'striker' || c.kind === 'mini' || c.kind === 'peg') continue;
      const v = Math.hypot(c.vx, c.vy); if (v < 14) continue;
      for (let p = 0; p < w.pocketCount(); p++) {
        if (p === w.mods.locked) continue;
        const q = pocketPos(p, r.world.mods.pocketR), dx = q.x - c.x, dy = q.y - c.y, d = Math.hypot(dx, dy);
        if (d < 11 && (dx * c.vx + dy * c.vy) / (d * v) > 0.93) return true;
      }
    }
    return false;
  }

  /** Things that happen while coins are moving. The rest waits for `after`. */
  private hear(e: GameEv, w: World): void {
    const v = this.view, s = this.snd;
    switch (e.t) {
      case 'hit': {
        const heavy = e.a.kind === 'striker' || e.b.kind === 'striker';
        if (e.a.kind === 'peg' || e.b.kind === 'peg') s.peg(e.v, e.x); else s.clack(e.v, e.x, heavy);
        v.hit(e.x, e.y, e.v);
        if (heavy && e.v > 260) this.buzz(12);
        break;
      }
      case 'rail': s.rail(e.v, e.x); if (e.v > 120) v.hit(e.x, e.y, e.v * 0.6); break;
      case 'pocket': v.sinkInto(e.a, e.p, e.v); break;
      case 'blast': s.boom(); v.ring(e.x, e.y, e.r + 4, 'yellow', 0.45); v.flash(0.9); v.shake(0.7); v.fx.dust(e.x, e.y, 34, 26); v.fx.sparks(e.x, e.y, 1, 34, 60, v.palette.lamp, 4); this.buzz(40); break;
      case 'split': v.ring(e.x, e.y, 9, 'white', 0.35); s.times(1); break;
      case 'home': v.ring(e.a.x, e.a.y, 6, 'yellow', 0.35); s.flick(0.5); break;
      case 'shove': v.ring(e.a.x, e.a.y, 6, 'yellow', 0.4); s.flick(0.4); break;
      case 'kick': v.ring(e.a.x, e.a.y, 8, 'pink', 0.4); s.flick(0.9); this.ui.untip(); break;
      case 'sunk': {
        const c = e.coin, at = v.project(e.x * 0.9, e.y * 0.9);
        this.live.pts += e.pts; this.live.add += e.add;
        this.ui.calc(this.live.pts, 1 + this.live.add);
        s.hole(e.x, c.order, c.kind === 'queen');
        this.ui.pop(at.x, at.y, c.kind === 'black' && e.pts === 0 ? '0' : `+${num(e.pts)}`, c.kind === 'queen' ? 'pink big' : c.gold ? 'big' : '');
        for (const slot of e.slots) this.ui.hot(slot);
        if (c.order > 0) { const m = this.centre(10 - c.order * 3); this.ui.pop(m.x, m.y, comboWord(c.order + 1), 'pink big', 1.1); v.zoom(0.5); v.flash(0.25 + c.order * 0.12); }
        this.buzz(c.order ? [18, 30, 26] : 22);
        break;
      }
      case 'strikerSunk': { const q = pocketPos(e.p, w.mods.pocketR), at = v.project(q.x * 0.9, q.y * 0.9); s.hole(q.x, 0, false); this.ui.pop(at.x, at.y, e.saved ? 'Burgled!' : 'Oh no', e.saved ? 'pink big' : 'red big'); this.buzz(60); break; }
      default: this.queue.push(e as RuleEv);
    }
  }

  // ------------------------------------------------------------------ after a shot
  private async after(evs: RuleEv[]): Promise<void> {
    const sid = this.sid, run = this.run!, ok = () => sid === this.sid, ui = this.ui, v = this.view;
    this.busy = true;
    this.hurry = false;
    this.save();
    const get = <T extends RuleEv['t']>(t: T) => evs.find((e) => e.t === t) as Extract<RuleEv, { t: T }> | undefined;
    const c = this.centre(), foul = get('void'), tally = get('tally');
    if (foul) {
      this.snd.foul(); ui.pop(c.x, c.y, 'Foul', 'red huge', 1.3); v.shake(0.5); ui.calc(0, 1, true);
      this.tip('foul', 'Your striker fell in, so the shot counts for nothing. Aim off-centre or use less power.', 5200);
      await this.wait(420); if (!ok()) return;
      v.dropIn(foul.back);
      await this.wait(520); if (!ok()) return;
    }
    if (tally) { await this.tally(tally, ok); if (!ok()) return; }
    else if (!foul) { ui.pop(c.x, c.y, 'Nothing', 'white big', 0.9); await this.wait(300); if (!ok()) return; }
    ui.streak(run.board.streak); ui.counters(run);
    if (get('queenPending') && run.s.phase === 'aim') { ui.pop(c.x, c.y, 'Cover her!', 'pink big', 1.5); this.tip('cover', 'You sank the queen. Sink any coin with your next shot to keep her and double it.', 5200); await this.wait(500); if (!ok()) return; }
    const back = get('queenBack');
    if (back) { v.dropIn(back.back); ui.pop(c.x, c.y, 'The queen is back', 'pink', 1.3); await this.wait(450); if (!ok()) return; }
    const rack = get('rack');
    if (rack) {
      ui.pop(c.x, c.y, 'Board cleared', 'big', 1.4); this.snd.win(false); v.confetti();
      await this.wait(650); if (!ok()) return;
      ui.shots(run); await this.deal(false); if (!ok()) return;
    }
    if (run.s.phase === 'won') return this.win();
    if (run.s.phase === 'lost') return this.lose();
    this.marks();
    this.ready();
    if (run.board.streak === 2) this.tip('streak', 'Score with every shot. Each one in a row adds 1 to the mult.');
  }

  private async tally(e: Extract<RuleEv, { t: 'tally' }>, ok: () => boolean): Promise<void> {
    const ui = this.ui, v = this.view, run = this.run!;
    let pts = this.live.pts, add = this.live.add, times = 1, gap = 330, i = 0;
    if (e.log.length) await this.wait(170);
    for (const it of e.log) {
      if (!ok()) return;
      pts += it.pts ?? 0; add += it.add ?? 0; times *= it.times ?? 1;
      ui.calc(pts, (1 + add) * times); ui.hot(it.slot); ui.tallyPop(it);
      if (it.times && it.times > 1) { this.snd.times(it.times); v.flash(0.3); } else if (it.annas && !it.pts && !it.add) this.snd.anna(); else this.snd.tick(i);
      i++;
      await this.wait(it.times ? gap + 60 : gap);
      gap = Math.max(130, gap - 26);
    }
    if (!ok()) return;
    const b = run.board, k = Math.min(1, e.total / Math.max(1, b.target)), c = this.centre(2);
    if (e.log.length || e.mult > 1) await this.wait(110);
    if (!ok()) return;
    ui.hush(); ui.pop(c.x, c.y, num(e.total), k > 0.45 ? 'huge' : 'big white', 1.15);
    this.snd.slam(k); v.shake(0.15 + k * 0.55); v.zoom(0.25 + k * 0.6);
    if (k > 0.45) { v.flash(0.4 + k * 0.6); v.ring(0, 0, 46, e.covered ? 'pink' : 'yellow', 0.6); this.buzz([20, 40, 40]); }
    ui.score(e.score); ui.purse(run.s.annas);
    if (e.sunk > 1) this.tip('double', 'Two coins in one shot doubles the points. Three triples them.');
    await this.wait(560);
  }

  private async win(): Promise<void> {
    const sid = this.sid, run = this.run!, v = this.view, c = this.centre();
    this.busy = true; this.save();
    this.snd.win(run.isBoss); v.flash(1.2); v.bumpLamp(2.4); v.confetti(); v.setLight(1.25);
    this.ui.hush(); this.ui.pop(c.x, c.y - 30, 'Lit!', 'huge', 1.5); this.buzz([30, 50, 30, 50, 80]);
    await this.wait(1050); if (sid !== this.sid) return;
    v.setLight(0.5); v.setPose('shop'); this.snd.play('stall');
    await this.ui.won(run); if (sid !== this.sid) return;
    [0, 1, 2, 3].forEach((i) => setTimeout(() => this.snd.anna(i), i * 70));
    run.collect(); run.out.length = 0; this.ui.purse(run.s.annas); this.save();
    void this.route();
  }

  private async lose(): Promise<void> {
    const sid = this.sid, run = this.run!, v = this.view;
    this.busy = true;
    const d = run.s.powders.indexOf('duster');
    await this.wait(260); if (sid !== this.sid) return;
    if (d >= 0 && run.canUse(d)) {
      const a = await this.ui.lastChance(run); if (sid !== this.sid) return;
      if (a === 'use') { this.usePowder(d); return; }
    }
    v.setLight(0.03); this.snd.lose(); this.snd.play('off'); this.buzz(120);
    await this.wait(1250); if (sid !== this.sid) return;
    void this.ending(false);
  }

  private async ending(won: boolean): Promise<void> {
    const sid = ++this.sid, run = this.run!, p = this.p, s = run.s, daily = s.mode === 'daily' ? s.seed.slice(6) : '';
    this.busy = true;
    const forget = () => { this.over = true; if (daily) p.dailyRun = null; else p.run = null; this.write(); };
    const res = won && s.booked ? { opened: [], newNight: 0, records: [] } : finishRun(p, s, won);
    if (daily) finishDaily(p, daily, s, won);
    // a won night can still be carried on, so it stays on the table until the player decides
    if (won) this.save(); else forget();
    this.view.setPose('shop'); this.view.setLight(won ? 0.7 : 0.16);
    if (res.opened.length) setTimeout(() => sid === this.sid && this.snd.reveal(), 380);
    if (won) this.snd.play('title');
    for (;;) {
      const a = await this.ui.ended({ run, won, ...res, duster: false, daily, streak: daily ? dailyStreak(p, daily) : 0 });
      if (sid !== this.sid) return;
      if (a.startsWith('see:')) { await this.ui.token(a.slice(4), true); p.fresh = p.fresh.filter((k) => k !== a.slice(4)); this.write(); continue; }
      if (a === 'share') { await this.share(run, won, daily); continue; }
      if (a === 'on') { run.goOn(); run.out.length = 0; this.save(); void this.route(); return; }
      forget();
      if (a === 'again') { this.begin('run'); return; }
      this.toTitle(); return;
    }
  }

  /** Goes to whatever the run is waiting for. Used after each stage and when a saved night is opened. */
  private async route(): Promise<void> {
    const sid = this.sid, run = this.run!;
    this.ui.hud.hidden = false;
    switch (run.s.phase) {
      case 'privilege': {
        this.view.setPose('shop'); this.view.setLight(0.5); this.snd.play('stall'); this.ui.board(run);
        const a = await this.ui.privilege(run); if (sid !== this.sid) return;
        run.pickPrivilege(Number(a)); run.out.length = 0; this.snd.match(); this.save();
        return this.route();
      }
      case 'shop': return this.stall();
      case 'victory': return this.ending(true);
      case 'won': this.ui.board(run); this.stage(); return this.win();
      case 'lost': this.ui.board(run); this.stage(); return this.lose();
      default: return this.enter();
    }
  }

  private stage(): void {
    const run = this.run!, v = this.view;
    v.setAct(run.act); v.setSkin(this.p.skin); v.setStriker(run.s.striker); v.setWet(run.boss('monsoon'));
    v.setLight(1); v.setPose('play'); this.fit();
    this.shown = run.world; v.deal(run.world, true); this.marks();
  }

  private async enter(): Promise<void> {
    const sid = this.sid, run = this.run!, v = this.view, ui = this.ui, fresh = run.board.shotsTaken === 0;
    this.busy = true; run.out.length = 0;
    ui.hud.hidden = false; ui.setDisc(run.s.striker); ui.board(run);
    this.fit();
    v.setAct(run.act); v.setSkin(this.p.skin); v.setStriker(run.s.striker); v.setWet(run.boss('monsoon')); v.setLight(1); v.setPose('play'); v.freshPowder();
    this.shown = null; v.empty(); this.marks();
    this.snd.play(run.isBoss ? 'boss' : 'board');
    if (run.isBoss && fresh) { this.snd.boss(); await ui.boss(run); if (sid !== this.sid) return; }
    await this.wait(Math.max(260, v.travel * 1000 - 60)); if (sid !== this.sid) return;
    if (fresh && !run.isBoss) { const c = this.centre(6), st = run.s.stage; ui.pop(c.x, c.y, st % 3 === 0 ? ACTS[run.act]!.name : `Board ${st + 1}`, 'huge', 1.5); const d = this.centre(-8); ui.pop(d.x, d.y, `Score ${num(run.board.target)}`, 'white big', 1.5); await this.wait(520); if (sid !== this.sid) return; }
    await this.deal(!fresh); if (sid !== this.sid) return;
    this.save();
    this.aim.x = run.freeX(0);
    this.ready();
    if (!this.p.tips.includes('pull')) this.demo = 0.01;
    else if (!this.p.tips.includes('slide')) this.slideTip();
    else if (run.has('flick')) this.tip('flick', 'Second Flick: tap the board while the striker is moving to send it there.');
    else if (run.boss('powercut')) this.tip('dark', 'Move your finger or mouse to look around with the torch.');
  }
  private slideTip(): void { this.tip('slide', this.ui.app.dataset.layout === 'tall' ? 'Slide the disc below the board to move your striker.' : 'Drag your striker along its line, or use the arrow keys.', 4800); }

  private async deal(instant: boolean): Promise<void> { const run = this.run!; this.shown = run.world; const t = this.view.deal(run.world, instant); await this.wait(t * 1000 + 60); }
  private marks(): void { const run = this.run!, m = run.mods(); run.world.mods = m; this.view.setMarks({ locked: m.locked, glow: run.board.glow, pocketR: m.pocketR, well: m.well }); }
  private ready(): void {
    const run = this.run!;
    this.busy = false; this.hurry = false; this.placeTips();
    this.live = { pts: 0, add: run.board.streak };
    this.ui.calc(0, 1 + run.board.streak, true); this.ui.shots(run); this.ui.streak(run.board.streak); this.ui.purse(run.s.annas);
    this.aim.x = run.freeX(this.aim.x); this.aim.mode = 'idle'; this.aim.power = 0; this.oracle.key = '';
    if (run.world.coins().some((c) => c.y < BASE_Y - 1.5)) this.tip('back', 'A coin is behind your line. Drag upwards to shoot back at it.', 5200);
    if (run.board.shotsLeft === 1) { const c = this.centre(-6); this.ui.pop(c.x, c.y, 'Last shot', 'pink big', 1.3); }
  }

  // ------------------------------------------------------------------ the stall
  private stall(): Promise<void> {
    const sid = this.sid, run = this.run!, ui = this.ui;
    this.view.setPose('shop'); this.view.setLight(0.42); this.snd.play('stall'); ui.board(run); ui.hud.classList.add('dim');
    return new Promise((done) => {
      const sheet = ui.stall(run, (a, el) => {
        if (sid !== this.sid) return;
        const [k, n] = a.split(':'), i = Number(n);
        const no = (why: string) => { this.snd.no(); el.classList.remove('nope'); void el.offsetWidth; el.classList.add('nope'); ui.tip(why, 2200); };
        if (k === 'charm' || k === 'powder') {
          const id = (k === 'charm' ? run.s.shop!.charms : run.s.shop!.powders)[i]; if (!id) return;
          const price = k === 'charm' ? run.charmPrice(id) : 3, res = k === 'charm' ? run.buyCharm(i) : run.buyPowder(i);
          if (res === 'poor') return no(`You need ${price - run.s.annas} more ${price - run.s.annas === 1 ? 'anna' : 'annas'}.`);
          if (res === 'full') return no(k === 'charm' ? 'Your shelf is full. Tap a charm below to sell it.' : 'You can’t carry another powder.');
          this.snd.match(); this.buzz(20);
          el.closest('.card')!.classList.add('bought'); ui.restock(sheet, run, false); this.save();
          this.tip('charm', 'Charms work for the rest of the night. Tap one on your shelf to read or sell it.');
        } else if (k === 'roll') {
          if (!run.reroll()) return no(`New stock costs ${run.rerollPrice()} annas.`);
          this.snd.deal(); ui.restock(sheet, run, true); this.save();
        } else if (k === 'own') void ui.look('charm', run.s.charms[i]!.id, { sell: run.sellPrice(run.s.charms[i]!.id), n: run.s.charms[i]!.n }).then((r) => { if (r === 'sell' && sid === this.sid && run.sell(i)) { this.snd.anna(); ui.restock(sheet, run, false); this.save(); } });
        else if (k === 'hold') void ui.look('powder', run.s.powders[i]!);
        else if (k === 'menu') void this.pause(true);
        else if (k === 'next') { sheet.close(); ui.untip(); ui.hud.classList.remove('dim'); run.leaveShop(); run.out.length = 0; this.save(); done(this.enter()); }
      });
      ui.restock(sheet, run, true);
    });
  }

  private usePowder(i: number): void {
    const run = this.run!, id = run.s.powders[i]!, v = this.view, c = this.centre();
    if (!run.use(i)) return;
    const evs = run.out.splice(0);
    this.snd.match(); this.buzz(20);
    const say: Record<string, string> = { boric: 'Smooth as glass', parrot: 'The parrot speaks', gunpowder: 'Loaded', tea: 'One more shot', broom: 'Swept', turmeric: 'Gold!', letter: 'She is coming', duster: 'Wiped clean' };
    this.ui.pop(c.x, c.y, say[id] ?? '', 'big', 1.2);
    for (const e of evs) {
      if (e.t === 'slide') v.slide(e.moves);
      if (e.t === 'gilded') v.gild(e.ids);
      if (e.t === 'rack') { this.shown = run.world; v.deal(run.world, true); v.setLight(1); this.snd.play(run.isBoss ? 'boss' : 'board'); this.ui.board(run); }
    }
    if (id === 'boric') { v.freshPowder(); for (let k = 0; k < 14; k++) v.fx.dust(Math.random() * 60 - 30, Math.random() * 60 - 30, 12, 3); }
    this.marks(); this.ui.shelf(run); this.save();
    if (id === 'broom' || id === 'letter') { this.busy = true; const sid = this.sid; void this.wait(620).then(() => { if (sid === this.sid) this.ready(); }); } else this.ready();
    if (id === 'parrot') this.tip('oracle', 'Pull back to see every coin’s path. Move around until you like it.');
  }

  // ------------------------------------------------------------------ front of house
  toTitle(first = false): void {
    const v = this.view, ui = this.ui, p = this.p;
    this.sid++;
    this.duel?.close(); this.duel = null; this.dial?.close(); this.dial = null; v.setSeat(0, true); ui.table.hidden = true;
    this.run = null; this.paused = false; this.busy = true; this.waits.length = 0; this.hurry = false; this.aim.mode = 'idle'; this.demo = 0;
    ui.clear(); ui.untip(); ui.hud.hidden = true; ui.hud.classList.remove('dim');
    v.setInsets({ top: 0, right: 0, bottom: 0, left: 0 });
    const show = Run.start({ seed: 'front' });
    v.setAct(p.runs % 4); v.setSkin(p.skin); v.setWet(false); v.setLight(1); v.setDark(false); this.shown = show.world; v.deal(show.world, true);
    const m = show.mods(); v.setMarks({ locked: -1, glow: -1, pocketR: m.pocketR, well: false });
    v.setPose('title', first);
    this.snd.play('title');
    this.front();
  }
  private front(): void {
    const p = this.p, day = dayKey(this.today());
    if (p.dailyRun && (p.dailyRun.seed !== `daily:${day}` || !Run.load(p.dailyRun))) { p.dailyRun = null; this.write(); }
    if (p.run && !Run.load(p.run)) { p.run = null; this.write(); }
    this.home?.close();
    this.home = this.ui.title(p, { run: !!p.run, daily: p.daily[day] ? 'done' : p.dailyRun ? 'open' : 'new', fresh: p.fresh.length, duel: !!p.duel }, (a) => void this.choose(a));
  }
  private async choose(a: string): Promise<void> {
    const p = this.p, sid = this.sid;
    if (a === 'resume') { const r = Run.load(p.run); if (r) this.open(r); else { p.run = null; this.front(); } }
    else if (a === 'play') {
      if (p.run) { const y = await this.ui.ask('<h2>Start again?</h2><p class="txt">Your unfinished night will be thrown away.</p><div class="row"><button class="btn red" data-act="yes">Start a new night</button><button class="btn line" data-act="no" data-first>Keep it</button></div>', 'look', 'no'); if (y !== 'yes' || sid !== this.sid) return; p.run = null; this.write(); }
      if (p.runs === 0) this.begin('run'); else this.table();
    } else if (a === 'daily') { const r = p.dailyRun ? Run.load(p.dailyRun) : null; if (r) this.open(r); else this.begin('daily'); }
    else if (a === 'duel') this.duelMenu();
    else if (a === 'tin') this.tin('charm');
    else if (a === 'options') await this.settings();
  }
  // ------------------------------------------------------------------ two players
  private dial: Link | null = null; private to = 1;
  private duelMenu(): void {
    const p = this.p, s: Sheet = this.ui.open(this.ui.duelMenu({ to: this.to, saved: !!p.duel }), '', (a) => {
      if (a === 'close') s.close();
      else if (a.startsWith('to:')) { this.to = Number(a.slice(3)); s.el.querySelectorAll<HTMLElement>('[data-act^="to:"]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.act === a))); }
      else if (a === 'rules') void this.ui.duelRules();
      else if (a === 'resume') { const d = Duel.load(p.duel); if (d) this.sit(d, null); }
      else if (a === 'local') this.sit(Duel.start({ seed: this.seed(), to: this.to }), null);
      else if (a === 'host') this.host();
      else if (a === 'join') this.join();
    }, 'close');
  }
  private seed(): string { return `${Date.now().toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}`; }
  private sit(d: Duel, me: 0 | 1 | null, link: Link | null = null): DuelPlay {
    this.sid++; this.snd.wake(); this.home?.close(); this.home = null; this.ui.clear(); this.waits.length = 0; this.paused = false; this.hurry = false; this.run = null; this.demo = 0; this.cancel();
    this.duel = new DuelPlay(this, d, me); this.duel.link = link; this.dial = null;
    void this.duel.open(); return this.duel;
  }
  private why(f: Fail): string {
    return f === 'nocode' ? 'No table has that code. Check it with your friend.' : f === 'full' ? 'Two people are already playing at that table.' : f === 'signin' ? 'Online play here needs both of you signed in to Claude, with this page shared.' : 'Can’t get online. Check your connection and try again.';
  }
  private host(): void {
    this.dial?.close();
    const framed = window.top !== window || !/^https?:$/.test(location.protocol), url = () => `${location.origin}${location.pathname}?join=${link.code}`, d = Duel.start({ seed: this.seed(), to: this.to });
    const quit = () => { s.close(); link.close(); if (this.dial === link) this.dial = null; };
    const s: Sheet = this.ui.lobby((a) => { if (a === 'close') quit(); else if (a === 'copy') void navigator.clipboard.writeText(framed ? link.code : url()).then(() => this.ui.tip('Copied. Send it to your friend.', 2400), () => this.ui.tip('This browser would not copy it. Read the code out instead.', 3000)); });
    const link: Link = connect(true, newCode(), {
      join: () => { if (this.duel) this.duel.joined(); else { this.snd.win(false); const g = this.sit(d, 0, link); g.joined(); } },
      msg: (m) => this.duel?.hear(m), aim: (a) => this.duel?.aimAt(a), drop: () => this.duel?.dropped(), bye: () => this.duel?.left(),
      fail: (f) => { if (this.duel?.link === link) this.duel.dropped(); else { s.close(); this.ui.tip(this.why(f), 5000); } },
    }, this.meet);
    this.dial = link; setTimeout(() => { if (!s.closed) this.ui.lobbyCode(s, link.code, !framed); }, 900);
  }
  private join(code = ''): void {
    const s = this.ui.joinTable((a, typed) => {
      if (a === 'close') { s.close(); this.dial?.close(); this.dial = null; return; }
      const c = cleanCode(typed);
      if (!isCode(c)) { this.snd.no(); this.ui.joinSay(s, 'A code has five letters, with no vowels in it.', false); return; }
      this.ui.joinSay(s, 'Looking for the table…', true); this.dial?.close();
      const link: Link = connect(false, c, {
        join: () => this.duel?.joined(),
        msg: (m) => { if (this.duel) { this.duel.hear(m); return; } const q = m as { base?: unknown }, d = Duel.load(q?.base); if (!d || this.dial !== link) return; this.sit(d, 1, link).hear(m); },
        aim: (x) => this.duel?.aimAt(x), drop: () => this.duel?.dropped(), bye: () => { if (this.duel) this.duel.left(); else this.ui.joinSay(s, 'Your friend closed the table.', false); },
        fail: (f) => { if (this.duel?.link === link) this.duel.dropped(); else { this.snd.no(); this.ui.joinSay(s, this.why(f), false); } },
      }, this.meet);
      this.dial = link;
    });
    if (code) { const i = s.el.querySelector('input')!; i.value = code; setTimeout(() => s.el.querySelector<HTMLElement>('[data-act=sit]')?.click(), 460); }
  }

  private table(): void {
    const p = this.p, s = this.ui.setup(p, (a, el) => {
      const [k, id] = a.split(':');
      if (k === 'close') { s.close(); this.front(); return; }
      if (k === 'start') { s.close(); this.begin('run'); return; }
      if (k === 'night') p.night = Math.max(1, Math.min(p.nightMax, p.night + Number(id)));
      else if ((k === 'striker' || k === 'skin') && id) { if (!isOpen(p, k, id)) { this.snd.no(); el.classList.remove('nope'); void el.offsetWidth; el.classList.add('nope'); this.ui.tip('Finish more nights to open this one.', 2000); return; } if (k === 'striker') p.striker = id; else { p.skin = id as Skin; this.view.setSkin(p.skin); } }
      this.write();
      const box = $('.box', s.el), top = s.el.scrollTop; box.innerHTML = this.ui.setupBody(p); s.el.scrollTop = top; $<HTMLElement>(`[data-act="${a}"]`, box)?.focus({ preventScroll: true });
    });
  }
  private tin(tab: Shelf): void {
    const p = this.p, s: Sheet = this.ui.open(this.ui.tin(p, tab), 'stall', (a) => {
      const [k, kind, id] = a.split(':');
      if (k === 'close') { s.close(); this.front(); return; }
      if (k === 'tab') { tab = kind as Shelf; $('.box', s.el).innerHTML = this.ui.tin(p, tab); $<HTMLElement>(`[data-act="${a}"]`, s.el)?.focus({ preventScroll: true }); return; }
      if (k === 'see') { const key = `${kind}:${id}`; p.fresh = p.fresh.filter((q) => q !== key); this.write(); void this.ui.token(key, isOpen(p, kind as Shelf, id!)).then(() => { if (!s.closed) $('.box', s.el).innerHTML = this.ui.tin(p, tab); }); }
    }, 'close');
  }
  private settings(): Promise<void> {
    const p = this.p, st = p.settings;
    return new Promise((done) => {
      const s: Sheet = this.ui.open(this.ui.options(p, !!this.run || !!this.duel), '', (a) => {
        if (a === 'close') { this.write(); s.close(); done(); }
        else if (a === 'how') void this.ui.how();
        else if (a === 'wipe') void this.ui.ask('<h2>Erase everything?</h2><p class="txt">Unlocks, records and your saved night will be gone for good.</p><div class="row"><button class="btn red" data-act="yes">Erase it all</button><button class="btn line" data-act="no" data-first>Keep playing</button></div>', 'look', 'no').then((y) => { if (y !== 'yes') return; const keep = p.settings; this.p = newProfile(); this.p.settings = keep; this.write(); s.close(); done(); this.toTitle(); });
      }, 'close');
      s.el.addEventListener('input', (e) => {
        const t = e.target as HTMLInputElement, k = t.dataset.set;
        if (k === 'sound' || k === 'music') { st[k] = Number(t.value); this.snd.wake(); this.snd.volumes(st.sound, st.music); if (k === 'sound') this.snd.bowl(4, 0.4); }
        else if (k === 'buzz') { st.buzz = t.checked; this.buzz(30); } else if (k === 'calm') { st.calm = t.checked; this.calm(); }
        else if (k === 'quality') { st.quality = t.value as typeof st.quality; this.ui.tip('The new picture setting starts the next time you open the game.', 3200); }
        this.write();
      });
    });
  }

  private begin(mode: 'run' | 'daily'): void {
    const p = this.p, day = dayKey(this.today());
    this.snd.wake();
    const run = mode === 'daily'
      ? Run.start({ seed: `daily:${day}`, mode, night: 1, striker: new Rng(`striker:${day}`).pick(STRIKERS).id, pool: CHARMS.map((c) => c.id), powderPool: POWDERS.map((c) => c.id) })
      : Run.start({ seed: `${Date.now().toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}`, mode, night: p.night, striker: p.striker, pool: openIds(p, 'charm'), powderPool: openIds(p, 'powder'), easy: p.runs === 0 });
    this.open(run);
  }
  private open(run: Run): void {
    this.sid++; this.over = false; this.snd.wake();
    this.home?.close(); this.home = null; this.ui.clear(); this.waits.length = 0; this.paused = false;
    this.run = run; run.out.length = 0; this.save();
    void this.route();
  }
  private async pause(stall = false): Promise<void> {
    if (this.duel) {
      if (this.paused || this.ui.busy) return;
      const d = this.duel, online = d.me !== null; this.cancel(); this.paused = !online; this.snd.sliding(0);
      for (;;) {
        const a = await this.ui.duelPause(online, !online); if (this.duel !== d) return;
        if (a === 'rules') { await this.ui.duelRules(); if (this.duel !== d) return; continue; }
        if (a === 'options') { await this.settings(); if (this.duel !== d) return; continue; }
        this.paused = false; if (a === 'home') { this.save(); this.toTitle(); } return;
      }
    }
    if (!this.run || this.paused || (this.ui.busy && !stall)) return;
    this.cancel(); this.paused = true; this.snd.sliding(0);
    const sid = this.sid;
    for (;;) {
      const a = await this.ui.pause(this.run); if (sid !== this.sid) return;
      if (a === 'options') { await this.settings(); if (sid !== this.sid) return; continue; }
      this.paused = false;
      if (a === 'home') this.toTitle();
      return;
    }
  }
  private async share(run: Run, won: boolean, daily: string): Promise<void> {
    const s = run.s, n = won ? Math.max(BOARDS, s.stage) : s.stage, row = Array.from({ length: BOARDS }, (_, i) => (i < n ? '🟨' : i === n && !won ? '🟥' : '⬛')).join('');
    const text = `Midnight Carrom${daily ? ` daily ${daily}` : ''}\n${row}\n${n} ${n === 1 ? 'board' : 'boards'}, best shot ${num(s.stats.bestShot)}, total ${num(s.stats.total)}`;
    const el = await drawCard({ won, boards: n, best: s.stats.bestShot, coins: s.stats.sunk, total: s.stats.total, daily, charms: s.charms.map((c) => c.id) });
    const blob = await new Promise<Blob | null>((r) => el.toBlob(r, 'image/png')), file = blob && typeof File === 'function' ? new File([blob], 'midnight-carrom.png', { type: 'image/png' }) : null;
    let can = false; try { can = !!file && !!navigator.canShare?.({ files: [file] }); } catch { can = false; }
    const a = await this.ui.share(el.toDataURL('image/jpeg', 0.9), text, can);
    try { if (a === 'send' && file) await navigator.share({ files: [file], text }); else if (a === 'copy') { await navigator.clipboard.writeText(text); this.ui.tip('Copied. Paste it anywhere.', 2400); } } catch (e) { if ((e as Error).name !== 'AbortError') this.ui.tip('This browser would not allow it. Take a screenshot instead.', 3000); }
  }

  // ------------------------------------------------------------------ hands
  canAim(): boolean { if (this.duel) return !this.paused && !this.ui.busy && this.duel.canAim(); return !!this.run && !this.busy && !this.paused && !this.ui.busy && this.run.s.phase === 'aim' && this.run === this.run; }
  private at(e: PointerEvent): { x: number; y: number } { const r = this.view.el.getBoundingClientRect(); return this.view.pick(e.clientX - r.left, e.clientY - r.top); }
  cancel(): void { this.aim.mode = 'idle'; this.aim.power = 0; this.aim.id = -1; this.fast = false; }

  private bind(): void {
    const el = this.view.el, a = this.aim, slides = [...document.querySelectorAll<HTMLElement>('.slide')];
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      this.snd.wake();
      const q = this.at(e); this.hover = { x: q.x, y: q.y, t: performance.now() };
      if (this.duel?.moving) { this.duel.fast = true; return; }
      if (this.run?.s.phase === 'moving' && !this.paused) { if (this.run.kick(q.x, q.y)) for (const v of this.run.out.splice(0)) this.hear(v, this.run.world); else this.fast = true; return; }
      if (!this.duel && this.busy && !this.ui.busy) { this.hurry = true; return; }
      if (!this.canAim()) return;
      if (a.id >= 0 && a.id !== e.pointerId) { this.cancel(); return; }
      this.demo = 0;
      a.id = e.pointerId; a.ox = q.x; a.oy = q.y; a.power = 0; a.grab = a.x - q.x;
      try { el.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
      const near = Math.hypot(q.x - a.x, q.y - this.lineY) < (e.pointerType === 'touch' ? 6.5 : 4.5);
      a.mode = near ? 'maybe' : Math.abs(q.y - this.lineY) < 3.4 && Math.abs(q.x) < BASE_X + 4 ? 'slide' : 'pull';
      if (a.mode === 'slide') { a.grab = 0; a.x = this.free(q.x); this.p.tips.includes('slide') || this.p.tips.push('slide'); }
    });
    el.addEventListener('pointermove', (e) => {
      const q = this.at(e); this.hover = { x: q.x, y: q.y, t: performance.now() };
      if (e.pointerId !== a.id || !this.canAim()) return;
      const dx = q.x - a.ox, dy = q.y - a.oy;
      if (a.mode === 'maybe' && Math.hypot(dx, dy) > 1.3) a.mode = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'slide' : 'pull';
      if (a.mode === 'slide') a.x = this.free(q.x + a.grab);
      else if (a.mode === 'pull') this.pull(-dx, -dy);
    });
    const up = (e: PointerEvent) => {
      this.fast = false; if (this.duel) this.duel.fast = false;
      if (e.pointerId !== a.id) return;
      const fire = a.mode === 'pull' && a.power > 0 && e.type === 'pointerup' && this.canAim();
      a.id = -1;
      if (fire) this.shoot(); else { a.mode = 'idle'; a.power = 0; }
    };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('lostpointercapture', (e) => { if (e.pointerId === a.id) up(new PointerEvent('pointercancel', { pointerId: e.pointerId })); });

    for (const slide of slides) {
      const drag = (e: PointerEvent) => { if (!this.canAim()) return; const r = slide.getBoundingClientRect(); a.mode = 'slide'; a.x = this.free((((e.clientX - r.left - 22) / Math.max(1, r.width - 44)) * 2 * BASE_X - BASE_X) * this.up); };
      slide.addEventListener('pointerdown', (e) => { if (e.button) return; this.snd.wake(); this.demo = 0; try { slide.setPointerCapture(e.pointerId); } catch { /* synthetic */ } slide.dataset.on = '1'; drag(e); if (!this.p.tips.includes('slide')) this.p.tips.push('slide'); });
      slide.addEventListener('pointermove', (e) => { if (slide.dataset.on) drag(e); });
      for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) slide.addEventListener(t, () => { delete slide.dataset.on; if (a.mode === 'slide') a.mode = 'idle'; });
    }

    this.ui.table.addEventListener('click', (e) => { if ((e.target as Element).closest('.menu') && !this.ui.busy) { this.snd.wake(); void this.pause(); } });
    this.ui.hud.addEventListener('click', (e) => {
      const b = (e.target as Element).closest<HTMLElement>('button'); if (!b || this.ui.busy) return;
      this.snd.wake();
      if (b.classList.contains('menu')) { void this.pause(); return; }
      const run = this.run; if (!run) return;
      if (b.dataset.charm !== undefined) { const c = run.s.charms[Number(b.dataset.charm)]; if (c) void this.peek('charm', c.id, { n: c.n }); }
      else if (b.dataset.powder !== undefined) { const i = Number(b.dataset.powder), id = run.s.powders[i], can = this.canAim() && run.canUse(i); if (id) void this.peek('powder', id, { use: can }).then((r) => { if (r === 'use' && this.run === run && run.s.powders[i] === id && !this.busy) this.usePowder(i); }); }
    });
    window.addEventListener('keydown', (e) => this.key(e, true)); window.addEventListener('keyup', (e) => this.key(e, false));
    window.addEventListener('resize', this.fit); window.addEventListener('orientationchange', () => setTimeout(this.fit, 200));
    window.addEventListener('blur', () => { this.keys.held.clear(); });
    document.addEventListener('visibilitychange', () => { this.snd.sleep(document.hidden); this.meter.skip = 40; if (document.hidden) { this.cancel(); this.save(); } });
    window.addEventListener('pagehide', () => this.save());
  }
  /** Reading a label stops the clock, so nothing moves behind it. */
  private async peek(kind: 'charm' | 'powder', id: string, o: { use?: boolean; n?: number }): Promise<string> { const was = this.paused; this.cancel(); this.paused = true; const sid = this.sid, r = await this.ui.look(kind, id, o); if (sid === this.sid) this.paused = was; return r; }

  private pull(x: number, y: number): void {
    const a = this.aim, d = Math.hypot(x, y);
    if (d < 1.7) { a.power = 0; return; }
    a.dx = x / d; a.dy = y / d;
    a.power = Math.min(1, 0.06 + ((d - 1.7) / 20) * 0.94);
    this.keys.turn = Math.atan2(a.dy * this.up, a.dx * this.up); this.keys.power = a.power;
  }
  private key(e: KeyboardEvent, down: boolean): void {
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key, held = this.keys.held, use = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'a', 'd', 'w', 's'];
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (!down) { held.delete(k); return; }
    if (this.ui.busy) return;
    if ((k === 'Escape' || k === 'p') && (this.run || this.duel)) { e.preventDefault(); if (this.aim.mode === 'pull') this.cancel(); else void this.pause(); return; }
    const t = document.activeElement; if (t instanceof HTMLButtonElement && (k === ' ' || k === 'Enter')) return;
    if (use.includes(k) && this.canAim()) { e.preventDefault(); this.snd.wake(); held.add(k); this.demo = 0; if (k === 'ArrowLeft' || k === 'ArrowRight') { if (this.aim.mode !== 'keys') this.aim.mode = 'idle'; } else this.aim.mode = 'keys'; this.steer(0.016); }
    if (k === ' ' && !e.repeat) { e.preventDefault(); this.snd.wake(); if (this.canAim()) { if (this.demo) { this.demo = 0; this.aim.mode = 'idle'; } if (this.aim.mode === 'keys') this.shoot(); else { this.aim.mode = 'keys'; this.steer(0); } } else if (this.busy && !this.duel) this.hurry = true; }
  }
  private steer(dt: number): void {
    const h = this.keys.held, k = this.keys, a = this.aim, u = this.up;
    const side = ((h.has('ArrowRight') ? 1 : 0) - (h.has('ArrowLeft') ? 1 : 0)) * u; if (side) { const x = this.free(a.x + side * 24 * dt); a.x = x === a.x ? this.free(a.x + side * 6) : x; if (!this.p.tips.includes('slide')) this.p.tips.push('slide'); }
    k.turn += ((h.has('a') ? 1 : 0) - (h.has('d') ? 1 : 0)) * 0.7 * dt; k.power = Math.max(0.08, Math.min(1, k.power + ((h.has('w') || h.has('ArrowUp') ? 1 : 0) - (h.has('s') || h.has('ArrowDown') ? 1 : 0)) * 0.7 * dt));
    if (a.mode === 'keys') { a.dx = Math.cos(k.turn) * u; a.dy = Math.sin(k.turn) * u; a.power = k.power; }
  }

  private shoot(): void {
    if (this.duel) {
      const { x, dx, dy, power } = this.aim; this.cancel();
      if (this.duel.shoot(x, dx, dy, power) && !this.p.tips.includes('pull')) this.p.tips.push('pull');
      return;
    }
    const run = this.run!, a = this.aim, power = a.power;
    // what this shot leads to is saved at once, so closing the page cannot take it back
    const sure = Run.load(run.save());
    if (!run.shoot(a.x, a.dx, a.dy, power)) { this.cancel(); return; }
    if (sure && !run.has('flick') && sure.shoot(a.x, a.dx, a.dy, power)) { sure.resolve(); if (run.s.mode === 'daily') this.p.dailyRun = sure.save(); else this.p.run = sure.save(); this.write(); }
    run.out.length = 0; this.queue.length = 0; this.demo = 0;
    a.mode = 'idle'; a.power = 0; this.acc = 0; this.flight = 0; this.clutch = 0; this.fast = false;
    this.live = { pts: 0, add: run.board.streak };
    this.ui.untip(); this.ui.hush(); this.ui.shots(run); this.ui.calc(0, 1 + run.board.streak);
    this.snd.flick(power); this.buzz(8 + power * 14); this.view.bumpLamp(power * 0.7);
    if (!this.p.tips.includes('pull')) this.p.tips.push('pull');
    else if (!this.p.tips.includes('slide')) this.slideTip();
    if (run.has('flick')) this.tip('flick', 'Tap the board to flick the striker again.');
  }

  // ------------------------------------------------------------------ what the aim looks like
  private guide(dt: number): void {
    const run = this.run, v = this.view, a = this.aim, now = performance.now();
    if (!run || this.busy || run.s.phase !== 'aim') { v.setAim(null); v.setDark(false); this.ui.hand(0, 0, false); return; }
    const m = run.world.mods, info = run.aim();
    if (this.demo > 0 && this.canAim()) {
      this.demo += dt;
      const t = this.demo % 2.6, k = t < 0.5 ? 0 : t < 1.7 ? (1 - Math.cos(((t - 0.5) / 1.2) * Math.PI)) / 2 : t < 2.2 ? 1 : 0;
      a.power = k * 0.72; a.dx = 0.015; a.dy = 1; a.mode = k > 0.02 ? 'keys' : 'idle';
      const s = v.project(a.x, BASE_Y), far = v.project(a.x, BASE_Y - 11); this.ui.hand(s.x, s.y + (far.y - s.y) * k, t > 0.15 && t < 2.25);
      if (this.demo < 0.1) this.ui.tip('Pull back anywhere, then let go.', 60000, true);
    } else this.ui.hand(0, 0, false);
    const drawing = (a.mode === 'pull' || a.mode === 'keys') && a.power > 0;
    let trace: AimTrace | null = null, follow = -1;
    if (drawing && info.line) { trace = traceAim(run.world, a.x, a.dx, a.dy, info.long ? 1 : 0); follow = this.follow(trace, a.power); }
    if (drawing && info.oracle && !this.demo) {
      const key = [a.x, a.dx, a.dy, a.power].map((n) => n.toFixed(3)).join();
      if (key !== this.oracle.key && now - this.oracle.at > 55) this.oracle = { at: now, key, p: run.predict(a.x, a.dx, a.dy, a.power) };
    }
    v.setAim({ x: a.x, r: m.strikerR, dx: a.dx, dy: a.dy, power: a.power, drawing, trace, oracle: drawing && info.oracle ? this.oracle.p : null, follow });
    if (info.dark) { const g = trace?.ghost ?? null, idle = now - this.hover.t < 4000 && a.mode === 'idle' && Math.abs(this.hover.x) < 40 && Math.abs(this.hover.y) < 40; v.setDark(true, g ? g.x : idle ? this.hover.x : a.x, g ? g.y : idle ? this.hover.y : BASE_Y + 14); } else v.setDark(false);
    this.ui.slider(a.x / BASE_X);
  }
  /** Warns when a clean hit would send the striker down a pocket after the coin. */
  private follow(t: AimTrace, power: number): number {
    const w = this.run!.world, m = w.mods;
    if (!t.ghost || !t.target || !t.after || !t.out || this.run!.has('cat')) return -1;
    const L = t.path.slice(1).reduce((s, q, i) => s + Math.hypot(q.x - t.path[i]!.x, q.y - t.path[i]!.y), 0), v2 = (560 * m.power * power) ** 2 - 2 * m.friction * L; if (v2 <= 0) return -1;
    const k = (1.93 * t.target.m) / (m.strikerMass + t.target.m), keep = Math.sqrt(Math.max(0, 1 - 2 * k * t.out.full ** 2 + (k * t.out.full) ** 2)), reach = (v2 * keep * keep) / (2 * m.friction);
    for (let p = 0; p < 4; p++) {
      if (p === m.locked || m.strikerR > m.pocketR) continue;
      const q = pocketPos(p, m.pocketR), dx = q.x - t.ghost.x, dy = q.y - t.ghost.y, along = dx * t.after.x + dy * t.after.y, off2 = dx * dx + dy * dy - along * along, cap = m.pocketR * 0.74;
      if (along <= 0 || off2 > cap * cap || along - cap > reach) continue;
      const block = castDisc(w.bodies, t.ghost.x, t.ghost.y, t.after.x, t.after.y, m.strikerR, t.target.id);
      if (!block.hit || block.dist > along - cap) return p;
    }
    return -1;
  }

  /** Label for whatever a charm is, used by tests and the console. */
  name(id: string): string { return CHARM[id]?.name ?? id; }
}
