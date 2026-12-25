import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dailyStreak, dayKey, finishDaily, finishRun, isOpen, newProfile, openIds, readProfile } from '../src/core/profile';
import { UNLOCK_ORDER } from '../src/core/content';
import { Run } from '../src/core/run';

test('profile: bad saves fall back safely and good ones survive a round trip', () => {
  for (const bad of [null, '', '{', '[]', '5', '{"v":2}', '{"v":1,"unlocked":5,"best":null,"night":"x","settings":{"quality":"ultra","sound":99},"daily":{"x":1}}']) {
    const p = readProfile(bad); assert.equal(p.night, 1); assert.ok(p.settings.sound <= 1); assert.equal(p.settings.quality, 'auto'); assert.deepEqual(p.daily, {});
  }
  const p = newProfile(); p.nightMax = 4; p.night = 3; p.unlocked = ['charm:chilli', 'striker:glass', 'nonsense']; p.striker = 'glass'; p.skin = 'ink';
  const q = readProfile(JSON.stringify(p)); assert.equal(q.night, 3); assert.equal(q.striker, 'glass'); assert.equal(q.skin, 'birch', 'a locked board is not kept'); assert.deepEqual(q.unlocked, ['charm:chilli', 'striker:glass']);
});

test('profile: every run opens something until everything is open', () => {
  const p = newProfile(), run = Run.start({ seed: 'x' }).save(); let n = 0;
  assert.ok(!isOpen(p, 'charm', 'change')); const before = openIds(p, 'charm').length;
  while (p.unlocked.length < UNLOCK_ORDER.length) { assert.ok(finishRun(p, run, false).opened.length >= 1); n++; assert.ok(n < 60); }
  assert.equal(n, UNLOCK_ORDER.length); assert.equal(finishRun(p, run, false).opened.length, 0); assert.ok(openIds(p, 'charm').length > before); assert.equal(openIds(p, 'charm').length, 40);
});

test('profile: winning opens the next night, the daily keeps a streak', () => {
  const p = newProfile(), run = Run.start({ seed: 'x' }).save(); run.stage = 11;
  assert.equal(finishRun(p, run, true).newNight, 2); assert.equal(p.night, 2); assert.equal(finishRun(p, run, true).newNight, 0, 'night 1 again opens nothing');
  finishDaily(p, '2026-12-30', run, false); finishDaily(p, '2026-12-31', run, true); finishDaily(p, '2027-01-01', run, false); assert.equal(p.streak, 3);
  assert.equal(dailyStreak(p, '2027-01-02'), 3); assert.equal(dailyStreak(p, '2027-01-04'), 0); finishDaily(p, '2027-01-05', run, false); assert.equal(p.streak, 1); assert.equal(dayKey(new Date('2027-01-05T23:59:00Z')), '2027-01-05');
});

test('profile: extra time is booked once, and never costs the daily win or the streak', () => {
  const p = newProfile(), run = Run.start({ seed: 'daily:2027-01-02' }).save(); run.stage = 11; run.stats.sunk = 40; run.stats.queens = 2;
  finishDaily(p, '2027-01-01', run, false); finishRun(p, run, true); finishDaily(p, '2027-01-02', run, true);
  assert.deepEqual([p.runs, p.wins, p.sunk, p.queens, p.streak], [1, 1, 40, 2, 2]); const open = p.unlocked.length;
  run.stage = 16; run.stats.sunk = 55; run.stats.queens = 3; run.endless = true;
  assert.equal(finishRun(p, run, false).opened.length, 1); finishDaily(p, '2027-01-02', run, false);
  assert.deepEqual([p.runs, p.wins, p.sunk, p.queens, p.streak], [1, 1, 55, 3, 2]); assert.equal(p.unlocked.length, open + 1); assert.deepEqual([p.daily['2027-01-02']!.won, p.daily['2027-01-02']!.boards], [true, 16]);
});

test('run: a first night is gentler for three boards, and damaged saves are refused', () => {
  const easy = Run.start({ seed: 'e', easy: true }), plain = Run.start({ seed: 'e' });
  assert.equal(easy.board.shotsLeft, plain.board.shotsLeft + 1); easy.s.stage = 3; assert.equal(easy.shotsPerBoard(false), plain.shotsPerBoard(false));
  const good = plain.save(); assert.ok(Run.load(good));
  const hurt: ((s: any) => void)[] = [(s) => { delete s.stats; }, (s) => { s.phase = 'moving'; }, (s) => { s.phase = 'dancing'; }, (s) => { s.phase = 'shop'; }, (s) => { s.phase = 'privilege'; s.offer = []; }, (s) => { s.annas = null; }, (s) => { s.board.coins[0].x = null; }, (s) => { s.board.bosses = ['nobody']; }, (s) => { s.pool = 3; }, (s) => { s.striker = 'spoon'; }, (s) => { delete s.board; }];
  for (const f of hurt) { const s = JSON.parse(JSON.stringify(good)); f(s); assert.equal(Run.load(s), null, f.toString()); }
  for (const x of [null, 7, 'x', '[]', {}]) assert.equal(Run.load(x), null);
});
