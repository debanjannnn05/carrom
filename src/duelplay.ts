/** Runs a two-player match on screen: whose turn, where the camera sits, what each shot meant, and the friend on the line. */
import { DT, type Body, type PhysEv } from './core/physics';
import { traceAim } from './core/aim';
import { Duel, type DuelAct, type DuelNote, type DuelSave, type Side } from './core/duel';
import type { Game } from './game';
import type { Link } from './net';
import type { Sheet } from './ui/ui';

/** Everything the other machine needs: the table before an action, and the action. */
export interface Msg { n: number; base: DuelSave; act: DuelAct | null }
interface FarAim { x: number; dx: number; dy: number; p: number }
const TURN_SECONDS = 30, DISCS: [string, string] = ['club', 'glass'];

export class DuelPlay {
  busy = true;
  link: Link | null = null;
  private last: Msg; private inbox: Msg | null = null;
  private acc = 0; private flight = 0; fast = false;
  private far: FarAim | null = null; private farNow: FarAim = { x: 0, dx: 0, dy: 1, p: 0 }; private sent = 0;
  private deadline = 0; private clock = 0; private over: Sheet | null = null; private away: Sheet | null = null;
  private gone = false; private told = '';

  /** `me` is null when both players share this screen. */
  constructor(private g: Game, public duel: Duel, readonly me: Side | null) {
    this.last = { n: duel.s.n, base: duel.save(), act: null };
    if (me !== null) this.clock = window.setInterval(() => this.watch(), 500);
  }
  get names(): [string, string] { return this.me === null ? ['Player 1', 'Player 2'] : this.me === 0 ? ['You', 'Friend'] : ['Friend', 'You']; }
  /** whose chair the camera is in */
  get seat(): Side { return this.me ?? this.duel.s.turn; }
  get up(): 1 | -1 { return this.seat ? -1 : 1; }
  get mine(): boolean { return this.me === null || this.duel.s.turn === this.me; }
  canAim(): boolean { return !this.busy && !this.gone && this.duel.phase === 'aim' && this.mine; }
  get moving(): boolean { return this.duel.phase === 'moving'; }

  async open(): Promise<void> {
    const g = this.g, v = g.view, d = this.duel;
    g.ui.hud.hidden = true; g.ui.table.hidden = false;
    let h = 0; for (const c of d.s.seed.split('~')[0]!) h = (h * 31 + c.charCodeAt(0)) % 997;
    v.setAct(h % 4); v.setSkin(g.p.skin); v.setWet(false); v.setDark(false); v.setLight(1); v.freshPowder();
    v.setMarks({ locked: -1, glow: -1, pocketR: d.world.mods.pocketR, well: false });
    this.dress(); v.setSeat(this.seat, true); v.setPose('play'); g.fit(); g.snd.play('board');
    await g.wait(Math.max(260, v.travel * 1000 - 60)); if (this.gone) return;
    await this.deal(d.s.n > 0); if (this.gone) return;
    if (d.phase === 'aim') void this.turn(true); else { this.busy = false; this.finish(); }
    this.pump();
  }
  close(tell = true): void { if (this.gone) return; this.gone = true; clearInterval(this.clock); this.over?.close(); this.away?.close(); if (tell) this.link?.close(); }
  save(): void { if (this.me !== null || this.gone || this.moving) return; this.g.p.duel = this.duel.save(); }

  private dress(): void { const g = this.g, k = DISCS[this.duel.s.turn]; g.view.setStriker(k); if (this.mine) g.ui.setDisc(k); }
  private async deal(instant: boolean): Promise<void> { const g = this.g; g.shown = this.duel.world; this.plates(); const t = g.view.deal(this.duel.world, instant); await g.wait(t * 1000 + 60); }
  plates(): void {
    const d = this.duel, s = d.s, who = this.names[s.turn], own = this.me === s.turn;
    const left = this.deadline && d.phase === 'aim' && !this.busy ? Math.max(0, Math.ceil((this.deadline - Date.now()) / 1000)) : 99;
    const say = this.away ? 'Waiting for your friend' : s.phase !== 'aim' ? '' : `${s.queen === 'up' ? (own ? 'Cover the queen' : `${who} must cover the queen`) : own ? 'Your shot' : `${who} to shoot`}${left <= 10 && this.mine ? `, ${left}s` : ''}`;
    this.g.ui.seats(d, { names: this.names, near: this.seat, say });
  }

  // ------------------------------------------------------------------ turns
  private async turn(changed: boolean): Promise<void> {
    const g = this.g, d = this.duel, s = d.s, v = g.view;
    this.busy = true; this.dress(); this.plates();
    const walk = v.setSeat(this.seat); if (walk) { await g.wait(walk * 1000 + 40); if (this.gone) return; }
    if (changed) { const c = g.centre(3), own = this.me === s.turn; g.ui.pop(c.x, c.y, own ? 'Your shot' : this.me === null ? this.names[s.turn] : 'Their shot', own || this.me === null ? 'big' : 'white big', 1.1); if (own) g.buzz(25); }
    this.busy = false; this.far = null; this.farNow = { x: d.freeX(0), dx: 0, dy: -d.baseY(), p: 0 };
    g.settleAim(d.freeX(changed ? 0 : g.aim.x)); g.placeTips();
    this.deadline = this.me !== null && this.mine ? Date.now() + TURN_SECONDS * 1000 : 0;
    this.plates(); this.save(); g.write();
    if (this.mine) {
      if (!g.p.tips.includes('pull')) g.ui.tip('Pull back anywhere, then let go.', 6000, true);
      else if (d.world.coins().some((c) => (c.y - d.baseY()) * this.up < -1.5 && c.kind === d.color(s.turn))) g.tip('behind', 'One of your coins is behind your line. Drag upwards to shoot back at it.', 5200);
    }
    this.pump();
  }
  private watch(): void {
    if (this.gone) return;
    this.plates();
    if (this.deadline && this.canAim() && !this.away && Date.now() > this.deadline) { this.g.cancel(); this.play({ t: 'pass' }); this.g.ui.tip('Time is up. The turn passes.', 2600); }
  }

  /** Something this player did. */
  play(a: DuelAct): boolean {
    const base = this.duel.save();
    if (!this.run(a)) return false;
    this.last = { n: this.duel.s.n, base, act: a };
    this.link?.send(this.last);
    if (this.me === null) { const sure = Duel.load(base)!; sure.act(a); sure.resolve(); this.g.p.duel = sure.phase === 'match' ? null : sure.save(); this.g.write(); }
    return true;
  }
  private run(a: DuelAct): boolean {
    const d = this.duel, g = this.g; d.out.length = 0;
    if (!d.act(a)) return false;
    this.deadline = 0; this.over?.close(); this.over = null; g.ui.untip(); g.ui.hush();
    if (a.t === 'shot') { this.busy = true; this.acc = 0; this.flight = 0; this.fast = false; g.snd.flick(a.p); g.buzz(8 + a.p * 14); g.view.bumpLamp(a.p * 0.7); }
    else if (a.t === 'pass') void this.after(d.out.splice(0).find((e) => e.t === 'done')!.note as DuelNote);
    else { d.out.length = 0; this.busy = true; g.view.setLight(1); g.view.setPose('play'); g.view.freshPowder(); g.view.empty(); void (async () => { this.dress(); g.view.setSeat(this.seat); await g.wait(1000); if (this.gone) return; g.snd.deal(); await this.deal(false); if (!this.gone) void this.turn(true); })(); }
    return true;
  }

  // ------------------------------------------------------------------ the friend
  hear(raw: unknown): void {
    const m = raw as Msg; if (!m || typeof m !== 'object' || !Number.isInteger(m.n)) return;
    if (this.inbox && this.inbox.n >= m.n) return;
    this.inbox = m; this.pump();
  }
  aimAt(raw: unknown): void { const a = raw as FarAim; if (a && [a.x, a.dx, a.dy, a.p].every(Number.isFinite)) this.far = { x: Math.max(-21, Math.min(21, a.x)), dx: a.dx, dy: a.dy, p: Math.max(0, Math.min(1, a.p)) }; }
  joined(): void { this.away?.close(); this.away = null; this.link?.send(this.last); if (this.deadline) this.deadline = Date.now() + TURN_SECONDS * 1000; this.plates(); }
  dropped(): void { if (this.gone || this.away) return; this.g.cancel(); this.away = this.g.ui.notice('Lost your friend', 'The line dropped. The match carries on as soon as they are back.', () => this.g.toTitle()); this.plates(); }
  left(): void { if (this.gone) return; this.away?.close(); this.g.cancel(); this.g.ui.notice('Your friend has left', 'They got up from the table.', () => this.g.toTitle()); this.close(); }
  /** Takes the newest message once this screen has nothing left to show. */
  private pump(): void {
    const m = this.inbox; if (!m || this.busy || this.moving || this.gone) return;
    this.inbox = null; if (m.n <= this.duel.s.n) return;
    const b = Duel.load(m.base); if (!b || (m.act ? b.s.n !== m.n - 1 : b.s.n !== m.n)) return;
    if (JSON.stringify(b.save()) !== JSON.stringify(this.duel.save())) { this.duel = b; this.g.shown = b.world; this.g.view.deal(b.world, true); this.dress(); this.g.view.setSeat(this.seat); this.plates(); }
    if (m.act) { if (this.run(m.act)) this.last = m; } else { this.last = m; void (b.phase === 'aim' ? this.turn(true) : this.finish()); }
  }

  // ------------------------------------------------------------------ the clock
  fly(dt: number): number {
    const d = this.duel, w = d.world, v = this.g.view;
    this.flight += dt; this.acc += dt * (this.fast ? 3.4 : this.flight > 2.3 ? Math.min(3.4, 1 + (this.flight - 2.3) * 0.9) : 1);
    let note: DuelNote | null = null;
    while (this.acc >= DT && d.phase === 'moving') {
      v.before(w); d.tick(); v.after(w); this.acc -= DT;
      for (const e of d.out.splice(0)) if (e.t === 'done') note = e.note; else if (e.t !== 'rack') this.sound(e);
    }
    let sum = 0; for (const b of w.bodies) if (b.alive) sum += Math.hypot(b.vx, b.vy);
    this.g.snd.sliding(sum);
    if (note) { this.acc = 0; this.g.snd.sliding(0); v.clearShot(); void this.after(note); return 1; }
    return this.acc / DT;
  }
  private order = 0;
  private sound(e: PhysEv): void {
    const g = this.g, v = g.view, s = g.snd, x = 'x' in e ? e.x * this.up : 0;
    if (e.t === 'hit') { const heavy = e.a.kind === 'striker' || e.b.kind === 'striker'; s.clack(e.v, x, heavy); v.hit(e.x, e.y, e.v); if (heavy && e.v > 260) g.buzz(12); }
    else if (e.t === 'rail') { s.rail(e.v, x); if (e.v > 120) v.hit(e.x, e.y, e.v * 0.6); }
    else if (e.t === 'pocket') {
      const b: Body = e.a, at = v.project(b.x * 0.9, b.y * 0.9), d = this.duel; v.sinkInto(b, e.p, e.v);
      if (b.kind === 'striker') { s.hole(b.x * this.up, 0, false); g.ui.pop(at.x, at.y, 'Oh no', 'red big'); g.buzz(60); }
      else { s.hole(b.x * this.up, Math.min(5, this.order++), b.kind === 'queen'); g.ui.pop(at.x, at.y, b.kind === 'queen' ? 'Queen' : b.kind === d.color(d.s.turn) ? '+1' : 'Theirs', b.kind === 'queen' ? 'pink big' : b.kind === d.color(d.s.turn) ? 'big' : 'white'); g.buzz(22); }
      this.plates();
    }
  }

  private async after(n: DuelNote): Promise<void> {
    const g = this.g, v = g.view, ui = g.ui, c = g.centre(3), own = this.me === null || this.me === n.by, wait = async (ms: number) => { await g.wait(ms); return this.gone; };
    this.busy = true; this.order = 0; this.save(); g.write();
    const say = (text: string, cls: string, sec = 1.4) => { ui.hush(); ui.pop(c.x, c.y, text, cls, sec); };
    if (n.foul) {
      g.snd.foul(); v.shake(n.foul === 2 ? 0.9 : 0.5); say(n.foul === 2 ? 'Double foul' : 'Foul', 'red huge', 1.6);
      const whose = this.me === null ? `${this.names[n.by]}’s` : own ? 'your' : 'your friend’s', count = n.returned === 1 ? 'one' : n.returned === 2 ? 'two' : String(n.returned);
      const why = n.why === 'with' ? 'The striker fell in along with a coin.' : n.why === 'repeat' ? 'That is two fouls running.' : 'The striker fell in.';
      ui.tip(`${why} ${n.returned ? `${count[0]!.toUpperCase()}${count.slice(1)} of ${whose} coins ${n.returned === 1 ? 'goes' : 'go'} back${n.owes ? `, ${n.owes} still owed` : ''}.` : `Nothing to give back yet, so ${n.owes} ${n.owes === 1 ? 'is' : 'are'} owed.`}`, 4600);
      if (await wait(620)) return;
    } else if (n.queen === 'up') { say(own ? 'Cover her!' : 'Queen up', 'pink huge'); if (own) g.tip('duelcover', 'Sink one of your own coins with your next shot to keep the queen.', 4600); if (await wait(620)) return; }
    else if (n.queen === 'covered') { say('Queen covered', 'pink huge'); g.snd.times(3); v.flash(0.6); v.ring(0, 0, 40, 'pink', 0.6); if (await wait(720)) return; }
    else if (n.queen === 'early') { say('Too soon', 'pink big'); ui.tip('Sink one of your own coins before you go for the queen.', 3600); if (await wait(520)) return; }
    else if (n.queen === 'back') { say('The queen is back', 'pink big'); if (await wait(520)) return; }
    else if (n.retry) { say('Break again', 'white big'); if (await wait(420)) return; }
    if (n.paid) { ui.tip(`${n.paid === 1 ? 'That coin pays' : 'Those coins pay'} for an earlier foul.`, 3200); }
    if (n.back.length) { v.dropIn(n.back); if (await wait(420 + n.back.length * 70)) return; }
    if (n.end) { if (await wait(500)) return; this.busy = false; this.finish(); this.pump(); return; }
    if (n.again && !n.foul && (n.own > 1 || n.own - n.paid > 0) && n.queen === '') { say(n.own > 1 ? `${n.own} in one` : 'Again', 'big', 0.9); if (await wait(260)) return; }
    void this.turn(!n.again);
  }

  private finish(): void {
    const g = this.g, d = this.duel, w = d.phase === 'match' ? d.champion() : d.s.end!.winner, glad = this.me === null || this.me === w;
    this.plates(); this.told = '';
    if (glad) { g.snd.win(d.phase === 'match'); g.view.flash(1.2); g.view.confetti(); } else g.snd.lose();
    g.view.bumpLamp(2.4); g.view.setPose('shop'); g.view.setLight(glad ? 0.6 : 0.3);
    if (d.phase === 'match' && this.me === null) { g.p.duel = null; g.write(); }
    this.over = g.ui.duelEnd(d, { names: this.names, you: this.me }, (a) => { if (a === 'home') { this.save(); if (d.phase === 'match') g.p.duel = null; g.write(); g.toTitle(); } else this.play({ t: a as 'next' | 'again' }); });
  }

  // ------------------------------------------------------------------ the aim, near and far
  guide(dt: number): void {
    const g = this.g, v = g.view, a = g.aim, d = this.duel, y = d.baseY(), r = d.world.mods.strikerR;
    if (this.busy || d.phase !== 'aim') { v.setAim(null); return; }
    if (this.mine) {
      const drawing = (a.mode === 'pull' || a.mode === 'keys') && a.power > 0;
      v.setAim({ x: a.x, y, r, dx: a.dx, dy: a.dy, power: a.power, drawing, trace: drawing ? traceAim(d.world, a.x, a.dx, a.dy, 0, y) : null, oracle: null, follow: -1 });
      if (this.link && performance.now() - this.sent > 110) { const k = [a.x, a.dx, a.dy, drawing ? a.power : 0].map((n) => n.toFixed(2)).join(); if (k !== this.told) { this.told = k; this.sent = performance.now(); this.link.aim({ x: a.x, dx: a.dx, dy: a.dy, p: drawing ? a.power : 0 }); } }
    } else {
      const f = this.far, n = this.farNow, k = Math.min(1, dt * 12); if (f) { n.x += (f.x - n.x) * k; n.dx += (f.dx - n.dx) * k; n.dy += (f.dy - n.dy) * k; n.p += (f.p - n.p) * k; }
      const drawing = n.p > 0.03; v.setAim({ x: n.x, y, r, dx: n.dx, dy: n.dy, power: n.p, drawing, trace: drawing && Math.hypot(n.dx, n.dy) > 0.01 ? traceAim(d.world, n.x, n.dx, n.dy, 0, y) : null, oracle: null, follow: -1 });
    }
  }
  shoot(x: number, dx: number, dy: number, p: number): boolean { return !this.busy && !this.gone && this.mine && this.play({ t: 'shot', x: this.duel.freeX(x), dx, dy, p }); }
}
