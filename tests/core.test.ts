import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BASE_Y, COIN_R, H, World, baseMods, pocketPos } from '../src/core/physics';
import { BOSSES, CHARM, CHARMS, PRIVILEGES, POWDERS, STRIKERS, SKINS, UNLOCK_ORDER } from '../src/core/content';
import { LAYOUTS, makeRack } from '../src/core/layouts';
import { Run, TARGETS, type RunSave } from '../src/core/run';
import { Rng } from '../src/core/rng';
import { traceAim } from '../src/core/aim';

const finite = (w: World) => w.bodies.every((b) => [b.x, b.y, b.vx, b.vy, b.a, b.w].every(Number.isFinite));

/** A run whose board holds only the given coins. */
function table(coins: [string, number, number, boolean?][], charms: string[] = [], edit?: (s: RunSave) => void): Run {
  const r = Run.start({ seed: 'table' });
  const s = r.save();
  s.charms = charms.map((id) => ({ id, n: 0 }));
  s.board.coins = coins.map(([k, x, y, g]) => ({ k: k as 'black', x, y, a: 0, ...(g ? { g: 1 as const } : {}) }));
  s.board.target = 1e9;
  s.board.locked = -1; s.board.glow = -1;
  edit?.(s);
  const out = Run.load(s)!;
  assert.ok(out, 'table loads');
  return out;
}
/** Plays a real shot. Power is gentle enough that a straight striker stops short of the pocket. */
function fire(r: Run, x: number, tx: number, ty: number, p = 0.38) {
  r.out.length = 0;
  assert.ok(r.shoot(x, tx - r.freeX(x), ty - BASE_Y, p), 'shot accepted');
  r.resolve();
  const tally = r.out.filter((e) => e.t === 'tally').at(-1);
  return tally && tally.t === 'tally' ? tally : null;
}
/** Takes a harmless tap and drops the chosen coins by hand, to test the rules without the physics. */
function drop(r: Run, coins: [number, number][], striker = false) {
  r.out.length = 0;
  assert.ok(r.shoot(-20, -0.4, 1, 0.03));
  const sink = (r as unknown as { sink(b: unknown, p: number): void }).sink.bind(r), list = r.world.bodies.slice();
  for (const [i, p] of coins) { list[i]!.alive = false; sink(list[i]!, p); }
  if (striker) { r.world.striker!.alive = false; sink(r.world.striker!, 0); }
  r.resolve();
  const tally = r.out.filter((e) => e.t === 'tally').at(-1);
  return tally && tally.t === 'tally' ? tally : null;
}
const P = pocketPos(1, baseMods().pocketR), L = pocketPos(0, baseMods().pocketR);
/** coin sitting on the line to the top right pocket, struck by a striker on the same line */
const lineX = P.x - ((P.y - BASE_Y) * 1) / 2;
const mid = (t: number): [number, number] => [lineX + (P.x - lineX) * t, BASE_Y + (P.y - BASE_Y) * t];

test('physics: a full break never leaks, never blows up, always stops', () => {
  for (let i = 0; i < 150; i++) {
    const rng = new Rng(i), m = baseMods();
    m.rail = i % 3 ? 0.8 : 1.12; m.magnet = i % 4 ? 0 : 460; m.split = i % 5 === 0; m.blast = i % 7 ? 0 : 330; m.friction = i % 2 ? 138 : 85; m.boomerang = i % 6 === 0; m.domino = i % 8 ? 0 : 2;
    const w = new World(m);
    for (const c of makeRack(rng.pick(LAYOUTS), rng, 1, [], m.pocketR, false)) w.add(c.k, c.x, c.y);
    w.launch(rng.range(-20, 20), rng.range(-0.8, 0.8), 1, rng.range(0.1, 1));
    let n = 0;
    while (w.moving() && n < 2400) { w.step(); n++; assert.ok(finite(w), `finite ${i}`); for (const b of w.bodies) if (b.alive) assert.ok(Math.abs(b.x) <= H && Math.abs(b.y) <= H, `inside ${i}`); }
    assert.ok(n < 2000, `stops (${n})`);
    const c = w.bodies.filter((b) => b.alive);
    for (let a = 0; a < c.length; a++) for (let b = a + 1; b < c.length; b++) assert.ok(Math.hypot(c[a]!.x - c[b]!.x, c[a]!.y - c[b]!.y) > c[a]!.r + c[b]!.r - 0.25, `no overlap ${i}`);
  }
});

test('physics: energy only falls on an ordinary board, and the same shot repeats exactly', () => {
  const go = () => {
    const w = new World(baseMods());
    for (const c of makeRack('rosette', new Rng(3), 1, [], w.mods.pocketR, false)) w.add(c.k, c.x, c.y);
    w.launch(2, 0.02, 1, 1);
    let last = 1e12;
    while (w.moving()) { w.step(); let e = 0; for (const b of w.bodies) if (b.alive) e += b.m * (b.vx ** 2 + b.vy ** 2); assert.ok(e <= last + 1e-6); last = e; }
    return w.bodies.map((b) => [b.x, b.y, b.alive]);
  };
  assert.deepEqual(go(), go());
});

test('layouts: every rack fits, has one queen, and leaves the pockets clear', () => {
  for (const l of LAYOUTS) for (let i = 0; i < 40; i++) for (const well of [false, true]) {
    const pr = i % 2 ? 3.35 : 4.0, pegs = i % 3 ? [] : [{ x: -13, y: 9 }, { x: 13, y: 9 }, { x: -13, y: -10 }, { x: 13, y: -10 }];
    const rack = makeRack(l, new Rng(l + i), i % 5 ? 1 : 0.76, pegs, pr, well);
    assert.equal(rack.filter((c) => c.k === 'queen').length, 1);
    assert.ok(rack.length >= 15 && rack.length <= 19, l);
    for (const c of rack) {
      assert.ok(Math.abs(c.x) <= H - c.r + 0.01 && Math.abs(c.y) <= H - c.r + 0.01, `${l} inside`);
      for (let p = 0; p < 4; p++) { const q = pocketPos(p, pr); assert.ok(Math.hypot(c.x - q.x, c.y - q.y) > pr, `${l} clear of pocket`); }
      for (const g of pegs) assert.ok(Math.hypot(c.x - g.x, c.y - g.y) > c.r + 1.2, `${l} clear of peg`);
      for (const d of rack) if (d !== c) assert.ok(Math.hypot(c.x - d.x, c.y - d.y) > c.r + d.r - 0.02, `${l} apart`);
    }
  }
});

const far: [string, number, number] = ['white', 25, 25];
const total = (kinds: string, charms: string[] = [], edit?: (s: RunSave) => void, pockets?: number[]) => {
  const K = { b: 'black', w: 'white', q: 'queen', g: 'black' } as const, list = [...kinds] as (keyof typeof K)[];
  const r = table([...list.map((k, i) => [K[k], i * 6 - 10, 8, k === 'g'] as [string, number, number, boolean]), far, ['black', 25, 10]], charms, edit);
  return drop(r, list.map((_, i) => [i, pockets?.[i] ?? 1]))!;
};

test('scoring: a real pot, then the sums', () => {
  const r = table([['white', ...mid(0.6)], far]);
  const t = fire(r, lineX, ...mid(0.6))!;
  assert.equal(t.total, 20); assert.equal(t.mult, 1); assert.equal(r.board.shotsLeft, 4);
  assert.equal(fire(r, -10, -10, 20, 0.05), null); assert.ok(r.out.some((e) => e.t === 'miss'));
  assert.equal(total('b').total, 10); assert.equal(total('bb').total, 40); assert.equal(total('bw').total, 60); assert.equal(total('bbw').total, 120);
});

test('queen: covered in the same shot, in the next shot, or she comes back', () => {
  let t = total('qb'); assert.ok(t.covered); assert.equal(t.total, 60 * 2 * 2);
  let r = table([['queen', 0, 8], ['black', 6, 8], far]);
  t = drop(r, [[0, 1]])!; assert.equal(t.total, 50); assert.equal(r.board.queen, 'pending');
  t = drop(r, [[0, 1]])!; assert.ok(t.covered); assert.equal(t.total, 10 * 2 * 2); assert.equal(r.board.queen, 'gone');
  r = table([['queen', 0, 8], far]); drop(r, [[0, 1]]); assert.equal(drop(r, []), null);
  assert.equal(r.board.queen, 'on'); assert.equal(r.world.coins().filter((c) => c.kind === 'queen').length, 1); assert.ok(r.out.some((e) => e.t === 'queenBack'));
  r = table([['queen', 0, 8]]); t = drop(r, [[0, 1]])!; assert.ok(t.covered, 'the last coin covers herself');
  assert.ok(r.world.coins().length > 10, 'an empty board gets a new rack'); assert.equal(r.board.shotsLeft, 5); assert.equal(r.board.queen, 'on');
});

test('foul: coins return and nothing scores, unless the cat is home', () => {
  let r = table([['queen', 0, 8], ['black', 6, 8, true], far]);
  assert.equal(drop(r, [[0, 1], [1, 1]], true), null); assert.equal(r.board.score, 0); assert.equal(r.world.coins().length, 3); assert.equal(r.s.annas, 4);
  assert.equal(r.board.queen, 'on'); assert.equal(r.s.stats.fouls, 1); assert.equal(r.world.coins().filter((c) => c.gold).length, 1);
  r = table([['queen', 0, 8], far]); drop(r, [[0, 1]]); drop(r, [], true); assert.equal(r.board.queen, 'on', 'a foul brings an uncovered queen back');
  r = table([['black', 6, 8], far], ['cat']); assert.equal(drop(r, [[0, 1]], true)!.total, 20);
  r = table([['black', -20, 0]]); r.shoot(lineX, P.x - lineX, P.y - BASE_Y, 1); r.resolve(); assert.ok(r.out.some((e) => e.t === 'strikerSunk'), 'a straight shot at the pocket is a foul');
});

test('charms: every scoring charm does what its label says', () => {
  assert.equal(total('b', ['kajal']).total, 25); assert.equal(total('w', ['kajal']).total, 20);
  assert.equal(total('w', ['sandesh']).total, 32); assert.equal(total('b', ['housefull']).total, 12);
  const lorry = table([['white', ...mid(0.6)], far], ['lorry']); assert.ok(fire(lorry, lineX, ...mid(0.6))!.pts > 25);
  assert.equal(total('b', ['corner'], (s) => { s.board.glow = 1; }).total, 50); assert.equal(total('b', ['corner'], (s) => { s.board.glow = 2; }).total, 10);
  assert.equal(total('b', ['bouni']).total, 60); assert.equal(total('b', ['bouni'], (s) => { s.board.scored = true; }).total, 10);
  assert.equal(total('b', ['chilli'], (s) => { s.board.streak = 2; }).total, 70); assert.equal(total('b', [], (s) => { s.board.streak = 2; }).total, 30);
  assert.equal(total('bb', ['parrots']).total, 20 * 7); assert.equal(total('bw', ['parrots']).total, 60);
  assert.equal(total('b', ['bhar'], (s) => { s.annas = 12; }).total, 50); assert.equal(total('b', ['bhar'], (s) => { s.annas = 90; }).total, 90);
  assert.equal(total('b', ['clock'], (s) => { s.stage = 4; }).total, 50); assert.equal(total('b', ['banyan'], (s) => { s.charms[0]!.n = 4; }).total, 50);
  assert.equal(total('b', ['noserring'], (s) => { s.charms[0]!.n = 4; }).total, 50);
  assert.equal(total('b', ['ektara']).total, 20); assert.equal(total('bw', ['ektara']).total, 60);
  assert.equal(total('b', ['train'], (s) => { s.board.shotsLeft = 1; }).total, 30); assert.equal(total('b', ['train']).total, 10);
  assert.equal(total('bw', ['eclipse']).total, 180); assert.equal(total('bb', ['eclipse']).total, 40); assert.equal(total('bwb', ['eclipse']).total, 120);
  assert.equal(total('b', ['chair']).total, 30); assert.equal(total('qb', ['throne']).total, 60 * 2 * 5); assert.equal(total('b', ['throne']).total, 10);
  assert.equal(total('bw', ['gramophone']).total, 50 * 3); assert.equal(total('b', ['gramophone']).total, 20);
  assert.equal(total('g', ['tooth']).total, 40); assert.equal(total('bw', ['compass'], undefined, [1, 2]).total, 120); assert.equal(total('bbb', ['compass'], undefined, [1, 2, 3]).total, 30 * 3 * 4); assert.equal(total('bw', ['compass']).total, 60);
  assert.equal(total('b', ['kajal', 'bouni', 'ektara']).total, 25 * 6 * 2, 'charms stack');
  const u = table([['black', 6, 8], far], ['umbrella', 'tabla']); u.shoot(-20, -0.4, 1, 0.03); u.shot!.knocks = 13; u.world.bodies[0]!.rails = 2; u.world.bodies[0]!.alive = false; (u as unknown as { sink(b: unknown, p: number): void }).sink(u.world.bodies[0], 1); u.resolve();
  assert.equal(u.board.score, 10 * (1 + 3 + 2));
});

test('charms: money, streaks and growth', () => {
  let r = table([['black', 0, 8], ['white', 6, 8], ['white', 12, 8], ['black', 18, 8], far], ['tips', 'scrap']);
  drop(r, [[0, 1], [1, 1]]); assert.equal(r.s.annas, 5); assert.equal(r.s.charms[1]!.n, 2); drop(r, [[0, 1], [1, 1]]); assert.equal(r.s.annas, 7); assert.equal(r.s.charms[1]!.n, 1);
  r = table([['black', 0, 8], ['black', 6, 8], ['black', 12, 8], ['black', 18, 8], far]); assert.equal(drop(r, [[0, 1]])!.total, 10); assert.equal(drop(r, [[0, 1]])!.total, 20); assert.equal(drop(r, [[0, 1]])!.total, 30); drop(r, []); assert.equal(r.board.streak, 0, 'a miss ends the streak'); assert.equal(drop(r, [[0, 1]])!.total, 10);
  r = table([['queen', 0, 8], ['black', 6, 8], far], ['noserring', 'banyan']); drop(r, [[0, 1], [1, 1]]); assert.equal(r.s.charms[0]!.n, 4); assert.equal(r.s.charms[1]!.n, 0);
  r = table([['white', 0, 8], ['black', 6, 8], ['black', 12, 8], far], ['banyan']); drop(r, [[0, 1], [1, 1], [2, 1]]); assert.equal(r.s.charms[0]!.n, 2);
  r = table([['black', 0, 8, true], far], ['tooth']); drop(r, [[0, 1]]); assert.equal(r.s.annas, 7);
  r = Run.start({ seed: 'gold' }); r.s.charms = [{ id: 'tooth', n: 0 }, { id: 'ledger', n: 0 }, { id: 'chai', n: 0 }]; r.s.phase = 'shop'; r.s.shop = { charms: [], powders: [], rolls: 0, paid: 0, free: false }; r.leaveShop();
  assert.equal(r.world.coins().filter((c) => c.gold).length, 2); assert.equal(r.board.shotsLeft, 6);
});

const one: [string, number, number, boolean?][] = [['black', ...mid(0.6)], far];

test('charms: the ones that change the board change the board', () => {
  const m = (id: string) => table(one, [id]).mods(), b = baseMods();
  assert.ok(m('magnet').magnet > 0); assert.ok(m('mouth').pocketR > b.pocketR); assert.ok(m('ghee').friction < b.friction);
  assert.ok(m('iron').strikerMass > b.strikerMass); assert.ok(m('change').blackScale < 1); assert.ok(m('spring').rail > 1);
  assert.ok(m('bomb').blast > 0); assert.ok(m('boomerang').boomerang); assert.equal(m('domino').domino, 2); assert.ok(m('triplets').split);
  assert.ok(m('flick').kick); assert.ok(m('well').well);
  let r = table(one, ['triplets']); r.shoot(lineX, mid(0.6)[0] - lineX, mid(0.6)[1] - BASE_Y, 0.8);
  let minis = 0; while (r.s.phase === 'moving') { r.tick(); minis = Math.max(minis, r.world.bodies.filter((q) => q.kind === 'mini').length); }
  assert.equal(minis, 2); assert.equal(r.world.bodies.filter((q) => q.kind === 'mini').length, 0);
  r = table([['white', 0, 0], ['black', -10, 10], ['black', 14, 10]], ['well', 'domino']); r.shoot(0, 0, 1, 0.42); r.resolve();
  r = table([['black', 10, 0], ['white', 0, 0]], ['flick']); r.shoot(-10, 0, 1, 0.6); for (let i = 0; i < 20; i++) r.tick();
  assert.ok(r.kick(10, 0)); assert.ok(!r.kick(10, 0), 'only once'); r.resolve(); assert.ok(r.out.some((e) => e.t === 'kick'));
  r = table([['white', 0, -14.6]], ['well']); r.shoot(0, 0, 1, 0.42); r.resolve();
  assert.ok(r.out.some((e) => e.t === 'sunk' && e.coin.pocket === 4), 'coin drops down the well');
  assert.ok(!r.out.some((e) => e.t === 'strikerSunk'), 'striker does not');
  r = table([['white', 0, 0]], ['boomerang']); r.shoot(-15, 0.1, 1, 0.5); r.resolve(); assert.ok(r.out.some((e) => e.t === 'home'));
});

test('bosses: each rule bites', () => {
  const w = (id: string) => (s: RunSave) => { s.board.bosses = [id]; };
  const b = baseMods();
  assert.ok(table(one, [], w('landlord')).mods().pocketR < 2.7);
  assert.ok(table(one, [], w('monsoon')).mods().friction > b.friction * 1.5);
  const c = table(one, [], w('crooked')).mods(); assert.ok(Math.hypot(c.tiltX, c.tiltY) > 20 && Math.hypot(c.tiltX, c.tiltY) < c.friction);
  assert.equal(table(one, [], w('tailor')).aim().line, false); assert.equal(table(one, [], w('powercut')).aim().dark, true);
  assert.equal(total('b', ['kajal'], w('coal')).total, 0); assert.equal(total('w', [], w('coal')).total, 20); assert.equal(total('bw', [], w('coal')).total, 40);
  assert.equal(total('w', [], w('critic')).total, 10); assert.equal(total('bw', [], w('critic')).total, 60);
  const r = table(one, [], (s) => { s.board.bosses = ['locksmith']; s.board.locked = 1; });
  r.shoot(lineX, P.x - lineX, P.y - BASE_Y, 0.5); r.resolve(); assert.ok(!r.out.some((e) => (e.t === 'sunk' && e.coin.pocket === 1) || (e.t === 'strikerSunk' && e.p === 1)), 'the lid holds'); assert.ok(r.board.locked >= 0 && r.board.locked !== 1, 'the lid moves');
  const seen = new Set<string>();
  for (let i = 0; i < 60; i++) { const q = Run.start({ seed: 'b' + i }); for (const st of [2, 5, 8]) for (const id of q.bossesFor(st)) seen.add(id); }
  assert.equal(seen.size, 9);
});

test('powders: each one works and is used up', () => {
  const with1 = (id: string, coins = one) => table(coins, [], (s) => { s.powders = [id]; });
  let r = with1('tea'); assert.ok(r.use(0)); assert.equal(r.board.shotsLeft, 6); assert.equal(r.s.powders.length, 0);
  r = with1('boric'); r.use(0); assert.ok(r.mods().glide > 0); fire(r, lineX, ...mid(0.6)); assert.equal(r.mods().glide, 0);
  r = with1('gunpowder'); r.use(0); fire(r, lineX, ...mid(0.6)); assert.ok(r.out.some((e) => e.t === 'blast'));
  r = with1('parrot'); r.use(0); assert.ok(r.aim().oracle);
  const guess = r.predict(lineX, mid(0.6)[0] - lineX, mid(0.6)[1] - BASE_Y, 0.38); fire(r, lineX, ...mid(0.6));
  for (const p of guess.paths) if (!p.sunk && p.kind !== 'striker') { const c = r.world.bodies.find((q) => q.id === p.id)!; assert.ok(Math.hypot(c.x - p.pts.at(-2)!, c.y - p.pts.at(-1)!) < 1e-6, 'the parrot never lies'); }
  assert.ok(!r.aim().oracle);
  r = with1('duster'); assert.ok(!r.canUse(0)); const before = JSON.stringify(r.save().board.coins); fire(r, lineX, ...mid(0.6)); assert.equal(r.board.score, 10);
  assert.ok(r.use(0)); assert.equal(r.board.score, 0); assert.equal(r.board.shotsLeft, 5); assert.equal(JSON.stringify(r.save().board.coins), before);
  r = table(one, [], (s) => { s.powders = ['duster']; s.board.shotsLeft = 1; }); fire(r, -20, -20, 0, 0.1); assert.equal(r.s.phase, 'lost'); assert.ok(r.use(0)); assert.equal(r.s.phase, 'aim'); assert.equal(r.board.shotsLeft, 1);
  r = with1('turmeric', [['black', 5, 5], ['white', -5, 5], ['black', 10, 10], ['queen', 0, 0]]); r.use(0); assert.equal(r.world.coins().filter((c) => c.gold).length, 3); assert.ok(!r.world.coins().find((c) => c.kind === 'queen')!.gold);
  r = Run.start({ seed: 'broom' }); r.s.powders = ['broom', 'letter'];
  const d = () => r.world.coins().reduce((a, c) => a + Math.min(...[0, 1, 2, 3].map((p) => Math.hypot(pocketPos(p, 3.15).x - c.x, pocketPos(p, 3.15).y - c.y))), 0);
  const d0 = d(); r.use(0); assert.ok(d() < d0 * 0.8); assert.equal(r.world.coins().length, 19);
  r.use(0); const q = r.world.coins().find((c) => c.kind === 'queen')!; assert.ok(Math.hypot(Math.abs(q.x) - P.x, Math.abs(q.y) - P.y) < 9);
});

test('save: a reload at any point carries on identically', () => {
  for (let i = 0; i < 12; i++) {
    let a = Run.start({ seed: 'save' + i, striker: STRIKERS[i % STRIKERS.length]!.id }), b = Run.load(a.save())!;
    const rng = new Rng(i);
    for (let n = 0; n < 60 && !['lost', 'victory'].includes(a.s.phase); n++) {
      const act = (r: Run, v: number[]) => {
        if (r.s.phase === 'aim') { r.shoot(v[0]! * 40 - 20, v[1]! - 0.5, 1, 0.3 + v[2]! * 0.7); r.resolve(); if (n % 3 === 0 && (r.s.phase as string) === 'lost') { r.s.phase = 'won'; r.s.board.pay = [{ label: 'x', n: 9 }]; } }
        else if (r.s.phase === 'won') r.collect();
        else if (r.s.phase === 'privilege') r.pickPrivilege(0);
        else if (r.s.phase === 'shop') { r.buyCharm(0); r.reroll(); r.buyPowder(0); if (v[0]! > 0.5) r.leaveShop(); }
      };
      const v = [rng.next(), rng.next(), rng.next()];
      act(a, v); act(b, v);
      const sa = JSON.stringify(a.save()); assert.equal(sa, JSON.stringify(b.save()));
      b = Run.load(sa)!; assert.ok(b);
    }
  }
  for (const bad of [null, 5, '{', {}, { v: 1 }, { v: 2, board: {} }, { v: 1, board: { coins: [] }, charms: [], powders: [], striker: 'nope' }]) assert.equal(Run.load(bad), null);
});

test('stall: prices, limits, selling and rerolls', () => {
  const r = table(one, [], (s) => { s.phase = 'won'; s.board.pay = [{ label: 'x', n: 50 }]; });
  assert.ok(!r.leaveShop()); r.collect(); assert.equal(r.s.phase, 'shop'); assert.equal(r.s.annas, 54);
  const ids = r.s.shop!.charms.slice(); assert.equal(new Set(ids).size, 3);
  assert.equal(r.buyCharm(0), 'ok'); assert.equal(r.buyCharm(0), 'no'); assert.equal(r.s.annas, 54 - r.charmPrice(ids[0]!));
  assert.equal(r.rerollPrice(), 2); assert.ok(r.reroll()); assert.equal(r.rerollPrice(), 3); assert.ok(!r.s.shop!.charms.includes(ids[0]!), 'never offers what you own');
  while (r.s.charms.length < 5) { r.s.annas = 99; r.buyCharm(0); r.buyCharm(1); r.reroll(); }
  r.s.annas = 99; assert.equal(r.buyCharm(2), 'full'); const n = r.s.annas; assert.ok(r.sell(0)); assert.ok(r.s.annas > n); assert.equal(r.s.charms.length, 4);
  r.s.annas = 0; assert.equal(r.buyCharm(2), 'poor'); assert.ok(!r.reroll()); assert.ok(r.leaveShop()); assert.equal(r.s.stage, 1); assert.equal(r.s.phase, 'aim');
});

test('content: ids are unique, everything locked can be unlocked, nothing starts twice', () => {
  for (const list of [CHARMS, POWDERS, BOSSES, STRIKERS, PRIVILEGES, SKINS]) assert.equal(new Set(list.map((x) => x.id)).size, list.length);
  const locked = [...CHARMS.filter((c) => !c.start).map((c) => 'charm:' + c.id), ...POWDERS.filter((c) => !c.start).map((c) => 'powder:' + c.id), ...STRIKERS.filter((c) => !c.start).map((c) => 'striker:' + c.id), ...SKINS.filter((c) => !c.start).map((c) => 'skin:' + c.id)];
  assert.deepEqual([...locked].sort(), [...UNLOCK_ORDER].sort());
  assert.equal(TARGETS.length, 12); for (let i = 1; i < 12; i++) assert.ok(TARGETS[i]! > TARGETS[i - 1]!);
  for (const c of CHARMS) assert.ok(c.text.length < 92, c.id); assert.ok(CHARM.magnet);
});

test('daily: the same date deals the same night', () => {
  const a = Run.start({ seed: 'daily:2026-12-23', mode: 'daily' }), b = Run.start({ seed: 'daily:2026-12-23', mode: 'daily' }), c = Run.start({ seed: 'daily:2026-12-24', mode: 'daily' });
  assert.deepEqual(a.save(), b.save()); assert.notDeepEqual(a.save().board.coins, c.save().board.coins); assert.deepEqual(a.bossesFor(5), b.bossesFor(5));
});

test('aim guide: the ghost sits where the striker really lands', () => {
  for (let i = 0; i < 400; i++) {
    const r = Run.start({ seed: 'aim' + i }), rng = new Rng(i), x = r.freeX(rng.range(-20, 20)), dx = rng.range(-0.7, 0.7);
    r.world.mods = r.mods();
    const t = traceAim(r.world, x, dx, 1, 0);
    if (!t.ghost || !t.target) continue;
    r.shoot(x, dx, 1, 1);
    while (r.s.phase === 'moving' && !r.out.some((e) => e.t === 'hit')) r.tick();
    const h = r.out.find((e) => e.t === 'hit');
    assert.ok(h && h.t === 'hit');
    assert.equal((h.a.kind === 'striker' ? h.b : h.a).id, t.target.id, 'hits the coin it points at');
  }
  assert.ok(COIN_R > 0 && L.x < 0);
});
