import test from 'node:test';
import assert from 'node:assert/strict';
import { Duel, RULES, type DuelAct, type DuelKind, type DuelNote, type DuelSave, type Side } from '../src/core/duel';
import { Rng } from '../src/core/rng';
import { traceAim } from '../src/core/aim';

/** A match in progress with exactly these coins. The rest count as pocketed. */
const at = (coins: [DuelKind, number, number][], o: Partial<DuelSave> = {}): Duel => {
  const s = Duel.start({ seed: 't', to: 25 }).save();
  const d = Duel.load({ ...s, broke: true, coins: coins.map(([k, x, y]) => ({ k, x, y })), queen: coins.some((c) => c[0] === 'queen') ? 'on' : 1, ...o });
  assert.ok(d); return d;
};
const play = (d: Duel, a: DuelAct): DuelNote => { d.out.length = 0; assert.ok(d.act(a)); d.resolve(); const e = d.out.find((x) => x.t === 'done'); assert.ok(e && e.t === 'done'); return e.note; };
/** straight at a point from x, on the line of whoever is playing */
const to = (d: Duel, x: number, tx: number, ty: number, p: number): DuelAct => ({ t: 'shot', x, dx: tx - x, dy: ty - d.baseY(), p });
// a coin on the lip of the top right pocket, one touch away; and far coins that stay put
const LIP: [number, number] = [31.6, 31.6], far = (k: DuelKind, n: number): [DuelKind, number, number][] => Array.from({ length: n }, (_, i) => [k, -34 + i * 4.4, k === 'white' ? 14 : 19]);
const nudge = (d: Duel) => to(d, 12, LIP[0], LIP[1], 0.27), scratch: DuelAct = { t: 'shot', x: 10, dx: 34 - 10, dy: 34 + 25.2, p: 0.75 };

test('duel: sinking your own coin keeps the turn, missing passes it', () => {
  const d = at([...far('white', 4), ['white', ...LIP], ...far('black', 5)]), n = play(d, nudge(d));
  assert.deepEqual([n.own, n.foul, n.again, d.s.turn], [1, 0, true, 0]);
  const m = play(d, to(d, 0, 0, 10, 0.2)); assert.deepEqual([m.own, m.again, d.s.turn], [0, false, 1]);
});
test('duel: an opponent’s coin counts for them and ends the turn', () => {
  const d = at([...far('white', 4), ['black', ...LIP], ...far('black', 5)]), n = play(d, nudge(d));
  assert.deepEqual([n.theirs, n.foul, n.again, d.s.turn, d.left(1)], [1, 0, false, 1, 5]);
});
test('duel: a foul returns one coin and loses the turn; a second in a row returns two', () => {
  const d = at([...far('white', 4), ...far('black', 5)]); let n = play(d, scratch);
  assert.deepEqual([n.foul, n.why, n.returned, d.left(0), d.s.turn, n.back.length], [1, 'striker', 1, 5, 1, 1]);
  play(d, { t: 'pass' }); n = play(d, scratch);
  assert.deepEqual([n.foul, n.why, n.returned, d.left(0), d.s.turn], [2, 'repeat', 2, 7, 1]);
});
test('duel: a clean shot in between forgets the first foul', () => {
  const d = at([...far('white', 4), ...far('black', 5)]); play(d, scratch); play(d, { t: 'pass' }); play(d, to(d, 0, 0, 10, 0.2)); play(d, { t: 'pass' });
  assert.equal(play(d, scratch).foul, 1);
});
test('duel: the striker falling with a coin is a double foul', () => {
  // the coin sits right in the mouth, so the striker follows it down
  const d = at([...far('white', 4), ['white', 32.3, 32.3], ...far('black', 5)]), n = play(d, to(d, 10, 34, 34, 1));
  assert.deepEqual([n.own, n.foul, n.why, n.returned, d.left(0), d.s.turn, d.s.owes[0]], [1, 2, 'with', 2, 6, 1, 0]);
  const e = at([...far('white', 4), ['black', 32.3, 32.3], ...far('black', 5)]), m = play(e, to(e, 10, 34, 34, 1));
  assert.deepEqual([m.theirs, m.foul, m.returned, e.left(0), e.left(1)], [1, 2, 2, 6, 5]);
});
test('duel: with nothing to give back the coin is owed, and paid from the next one sunk', () => {
  const nine: [DuelKind, number, number][] = [...far('white', 8), ['white', ...LIP]], d = at([...nine, ...far('black', 9)].map((c, i) => (i > 13 ? [c[0], c[1] - 20, 24] : c)) as [DuelKind, number, number][]);
  const n = play(d, { ...scratch, x: 18, dx: -34 - 18, dy: -34 + 25.2, p: 0.8 }); assert.deepEqual([n.foul, n.returned, n.owes], [1, 0, 1]);
  play(d, { t: 'pass' }); const m = play(d, nudge(d)); assert.deepEqual([m.own, m.paid, m.owes, m.again, d.left(0)], [1, 1, 0, true, 9]);
});
test('duel: the queen needs a coin first, then a cover', () => {
  let d = at([...far('white', 9), ['queen', ...LIP], ...far('black', 4)]), n = play(d, nudge(d)); assert.deepEqual([n.queen, n.again, d.s.queen, d.s.turn], ['early', false, 'on', 1]);
  const mid = (): Duel => at([...far('white', 4), ['queen', ...LIP], ['white', -31.6, -31.6], ...far('black', 4)]);
  d = mid(); n = play(d, nudge(d)); assert.deepEqual([n.queen, n.again, d.s.queen], ['up', true, 'up']);
  const kept = Duel.load(d.save())!; n = play(d, to(d, -12, -31.6, -31.6, 0.19)); assert.deepEqual([n.queen, d.s.queen, n.again], ['covered', 0, true]);
  n = play(kept, to(kept, 0, 0, 10, 0.2)); assert.deepEqual([n.queen, kept.s.queen, kept.s.turn, kept.world.coins().filter((c) => c.kind === 'queen').length], ['back', 'on', 1, 1]);
});
test('duel: clearing your coins wins their leftovers, plus three for your own queen', () => {
  let d = at([['white', ...LIP], ...far('black', 4)], { queen: 0 }); let n = play(d, nudge(d)); assert.deepEqual([n.end?.winner, n.end?.pts, n.end?.queen, d.phase, d.s.pts], [0, 7, 3, 'board', [7, 0]]);
  d = at([['white', ...LIP], ...far('black', 4)], { queen: 1 }); assert.equal(play(d, nudge(d)).end?.pts, 4);
  d = at([['white', ...LIP], ...far('black', 4)], { queen: 0, pts: [22, 3] }); n = play(d, nudge(d)); assert.deepEqual([n.end?.pts, d.phase, d.champion()], [4, 'match', 0]);
});
test('duel: losing by your last coin before the queen, or by sinking their last', () => {
  let d = at([['white', ...LIP], ['queen', 0, 10], ...far('black', 4)]), n = play(d, nudge(d)); assert.deepEqual([n.end?.winner, n.end?.why, n.end?.pts], [1, 'queenLeft', 3]);
  d = at([['black', ...LIP], ...far('white', 5)], { queen: 1 }); n = play(d, nudge(d)); assert.deepEqual([n.end?.winner, n.end?.why, n.end?.pts], [1, 'gift', 8]);
});
test('duel: a break may miss twice', () => {
  const d = Duel.start({ seed: 'b', to: 1 }), miss: DuelAct = { t: 'shot', x: 0, dx: 1, dy: 0, p: 0.2 };
  assert.deepEqual([play(d, miss).retry, play(d, miss).retry, d.s.turn], [2, 1, 0]); assert.equal(play(d, miss).again, false); assert.equal(d.s.turn, 1);
});
test('duel: boards swap who breaks and who is white; a rematch does too', () => {
  const d = at([['white', ...LIP], ...far('black', 4)], { queen: 0 }); play(d, nudge(d)); assert.ok(!d.act({ t: 'again' })); assert.ok(d.act({ t: 'next' }));
  assert.deepEqual([d.s.starter, d.s.turn, d.color(1), d.world.coins().length, d.s.pts], [1, 1, 'white', 19, [7, 0]]);
  const e = at([['white', ...LIP], ...far('black', 4)], { queen: 0, to: 1 }); play(e, nudge(e)); assert.equal(e.phase, 'match'); const n = e.s.n; assert.ok(e.act({ t: 'again' })); assert.deepEqual([e.s.starter, e.s.pts, e.s.n], [1, [0, 0], n + 1]);
});
test('shots: coins behind the line can be hit directly, from either side', () => {
  for (const turn of [0, 1] as Side[]) {
    const s = turn ? -1 : 1, d = at([['white', 6 * s, -32 * s], ['black', 0, 5], ...far('white', 2), ...far('black', 2)], { turn }), x = 2 * s, dx = 6 * s - x, dy = -32 * s - d.baseY();
    assert.equal(traceAim(d.world, x, dx, dy, 0, d.baseY()).target?.kind, 'white');
    d.act({ t: 'shot', x, dx, dy, p: 0.4 }); d.tick(); for (let i = 0; i < 12; i++) d.tick(); assert.ok(d.out.some((e) => e.t === 'hit' && (e.a.kind === 'white' || e.b.kind === 'white')));
  }
});
test('duel: two machines replaying the same shots agree to the last digit, and books always balance', () => {
  for (let g = 0; g < 40; g++) {
    const r = new Rng(`g${g}`); let a = Duel.start({ seed: `m${g}`, to: g % 2 ? 25 : 1, starter: (g % 2) as Side }), b = Duel.load(a.save())!, dbl = 0;
    for (let i = 0; i < 160; i++) {
      const t = r.next() * Math.PI * 2, act: DuelAct = a.phase === 'board' ? { t: 'next' } : a.phase === 'match' ? { t: 'again' } : { t: 'shot', x: r.range(-20.4, 20.4), dx: Math.cos(t), dy: Math.sin(t), p: r.range(0.3, 1) };
      a.out.length = b.out.length = 0; assert.ok(a.act(act)); a.resolve(); assert.ok(b.act(JSON.parse(JSON.stringify(act)))); b.resolve();
      assert.equal(JSON.stringify(a.save()), JSON.stringify(b.save()));
      for (const p of [0, 1] as Side[]) assert.ok(a.left(p) <= RULES.coins && a.left(p) >= 0);
      const n = a.out.find((e) => e.t === 'done'); if (n && n.t === 'done' && n.note.foul === 2) { dbl++; assert.ok(n.note.returned + n.note.owes >= 2); }
      if (i % 7 === 0) b = Duel.load(JSON.stringify(b.save()))!; assert.ok(b);
    }
    assert.ok(dbl > 0);
  }
});
test('duel: nonsense from the other side is refused', () => {
  const g = Duel.start({ seed: 'x', to: 25 }).save(), hurt: ((s: any) => void)[] = [(s) => { s.coins[0].x = 'a'; }, (s) => { s.coins.push(...s.coins); }, (s) => { s.turn = 2; }, (s) => { s.queen = 'up'; }, (s) => { s.phase = 'moving'; }, (s) => { s.phase = 'board'; }, (s) => { s.to = 3; }, (s) => { s.pts = [1]; }, (s) => { s.seed = 'x'.repeat(99); }, (s) => { delete s.owes; }];
  for (const f of hurt) { const s = JSON.parse(JSON.stringify(g)); f(s); assert.equal(Duel.load(s), null, f.toString()); }
  for (const x of [null, 5, 'x', {}]) assert.equal(Duel.load(x), null);
  const d = Duel.load(g)!; for (const a of [{ t: 'shot', x: NaN, dx: 1, dy: 1, p: 1 }, { t: 'shot', x: 0, dx: 0, dy: 0, p: 1 }, { t: 'next' }, { t: 'zzz' }]) assert.equal(d.act(a as DuelAct), false);
});
