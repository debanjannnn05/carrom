/** Plays the game the way people do: picks a pot, aims with a shaky hand. Used to set targets and hunt for crashes. */
import { BASE_Y, castDisc, pocketPos } from '../src/core/physics';
import { STRIKERS, CHARMS, POWDERS } from '../src/core/content';
import { Run } from '../src/core/run';
import { Rng } from '../src/core/rng';

export interface Skill { name: string; angle: number; power: number; look: number; bold: number }
export const SKILLS: Record<string, Skill> = {
  novice: { name: 'novice', angle: 2.4, power: 0.16, look: 0, bold: 0.5 },
  average: { name: 'average', angle: 1.1, power: 0.1, look: 0, bold: 0.35 },
  good: { name: 'good', angle: 0.6, power: 0.06, look: 4, bold: 0.3 },
  expert: { name: 'expert', angle: 0.3, power: 0.04, look: 12, bold: 0.3 },
};
export interface Plan { x: number; dx: number; dy: number; p: number; ease: number }

const gauss = (r: Rng) => Math.sqrt(-2 * Math.log(1 - r.next())) * Math.cos(6.28318 * r.next());

export function plans(run: Run): Plan[] {
  const w = run.world, m = run.mods(), out: Plan[] = [];
  w.mods = m;
  for (const c of w.coins()) for (let p = 0; p < w.pocketCount(); p++) {
    if (p === m.locked) continue;
    const q = pocketPos(p, m.pocketR), dx = q.x - c.x, dy = q.y - c.y, d = Math.hypot(dx, dy);
    if (d < 0.1) continue;
    const ux = dx / d, uy = dy / d;
    if (castDisc(w.bodies, c.x, c.y, ux, uy, c.r * 0.97, c.id).dist < d - 3) continue;
    const gx = c.x - ux * (c.r + m.strikerR), gy = c.y - uy * (c.r + m.strikerR);
    for (let k = 0; k < 9; k++) {
      const x = run.freeX(-20 + k * 5), sx = gx - x, sy = gy - BASE_Y, sd = Math.hypot(sx, sy);
      if (sy <= 1) continue;
      const cut = (sx * ux + sy * uy) / sd;
      if (cut < 0.3) continue;
      const hit = castDisc(w.bodies, x, BASE_Y, sx / sd, sy / sd, m.strikerR);
      if (!hit.hit || hit.hit.id !== c.id) continue;
      const need = Math.sqrt(2 * m.friction * d * 1.7) / (cut * 1.3), v = Math.sqrt(need * need + 2 * m.friction * sd);
      out.push({ x, dx: sx, dy: sy, p: Math.min(1, Math.max(0.3, v / (560 * m.power))), ease: cut * 2 - d / 40 - sd / 90 - (cut > 0.985 ? 0.25 : 0) + (c.kind === 'white' ? 0.12 : 0) + (c.kind === 'queen' ? 0.2 : 0) });
    }
  }
  return out.sort((a, b) => b.ease - a.ease);
}

function worth(run: Run, p: Plan): number {
  const c = Run.load(run.save())!;
  if (!c.shoot(p.x, p.dx, p.dy, p.p)) return -1;
  c.resolve();
  const t = c.out.find((e) => e.t === 'tally');
  return (t && t.t === 'tally' ? t.total : 0) - (c.out.some((e) => e.t === 'strikerSunk') ? 5 : 0);
}

export function takeShot(run: Run, sk: Skill, rng: Rng): void {
  const all = plans(run);
  let pick: Plan | undefined = all[0];
  const crowd = run.world.coins();
  if (crowd.length > 14 && run.board.shotsTaken === 0 && run.board.layout !== 'scatter') {
    const cx = crowd.reduce((a, c) => a + c.x, 0) / crowd.length, cy = crowd.reduce((a, c) => a + c.y, 0) / crowd.length, x = run.freeX(rng.range(-9, 9));
    pick = { x, dx: cx - x, dy: cy - BASE_Y, p: 1, ease: 0 };
  }
  if (pick && pick !== undefined && pick.ease !== 0 && rng.next() < sk.bold) pick = { ...pick, p: 0.95 };
  if (sk.look && all.length) {
    let best = -1;
    for (const p of [pick!, ...all.slice(0, sk.look).flatMap((q) => [q, { ...q, p: 0.95 }])]) { const v = worth(run, p); if (v > best) { best = v; pick = p; } }
  }
  if (!pick) { const c = rng.pick(crowd), x = run.freeX(rng.range(-20, 20)); pick = { x, dx: c.x - x, dy: Math.max(4, c.y - BASE_Y), p: 0.9, ease: 0 }; }
  const a = Math.atan2(pick.dy, pick.dx) + (gauss(rng) * sk.angle * Math.PI) / 180;
  const p = Math.max(0.12, Math.min(1, pick.p * (1 + gauss(rng) * sk.power)));
  run.shoot(pick.x, Math.cos(a), Math.max(0.03, Math.sin(a)), p);
}

const LIKE: Record<string, number> = { sight: -3, change: -1, tips: 1, scrap: 0, ledger: 1, compass: 1, tabla: 2, mouth: 3, magnet: 3, triplets: 3, chai: 3, umbrella: 3, train: 2, housefull: 2, corner: 1, banyan: 1, bouni: 1 };
export function playRun(seed: string, sk: Skill, o: { night?: number; pool?: string[]; striker?: string; maxStage?: number; watch?: (r: Run) => void } = {}): Run {
  const rng = new Rng(seed + sk.name), run = Run.start({ seed, night: o.night, pool: o.pool, striker: o.striker });
  let guard = 0;
  while (guard++ < 4000) {
    const s = run.s;
    run.out.length = 0;
    if (s.phase === 'aim') {
      for (let i = s.powders.length - 1; i >= 0; i--) if (s.powders[i] !== 'duster' && s.powders[i] !== 'parrot' && rng.next() < 0.3) run.use(i);
      takeShot(run, sk, rng);
      run.resolve();
    } else if (s.phase === 'lost') { const d = s.powders.indexOf('duster'); if (d < 0 || !run.use(d)) break; }
    else if (s.phase === 'won') run.collect();
    else if (s.phase === 'privilege') run.pickPrivilege(rng.int(s.offer!.length));
    else if (s.phase === 'victory') break;
    else if (s.phase === 'shop') {
      for (let round = 0; round < 6; round++) {
        const want = s.shop!.charms.map((id, i) => ({ id, i })).filter((c) => c.id && run.charmPrice(c.id) <= s.annas).sort((a, b) => (LIKE[b.id!] ?? 1) + run.charmPrice(b.id!) / 4 - (LIKE[a.id!] ?? 1) - run.charmPrice(a.id!) / 4);
        let bought = false;
        for (const c of want) if (run.buyCharm(c.i) === 'ok') bought = true;
        if (s.charms.length >= run.charmSlots) { if (s.annas > 9) run.buyPowder(0); break; }
        if (!bought && s.annas >= run.rerollPrice() + 5) run.reroll(); else if (!bought) break;
      }
      if (s.annas > 12) run.buyPowder(1);
      if (o.maxStage !== undefined && s.stage >= o.maxStage) break;
      run.leaveShop();
    }
    o.watch?.(run);
  }
  if (guard >= 4000) throw new Error('stuck ' + seed);
  return run;
}

if (process.argv[1]?.endsWith('bot.ts')) {
  const names = (process.argv[2] ?? 'novice,average,good').split(','), n = Number(process.argv[3] ?? 100), night = Number(process.argv[4] ?? 1), pool = process.argv[5] === 'start' ? CHARMS.filter((c) => c.start).map((c) => c.id) : undefined;
  void STRIKERS; void POWDERS;
  for (const name of names) {
    const sk = SKILLS[name]!, reach = Array(13).fill(0) as number[], per: number[][] = Array.from({ length: 12 }, () => []);
    let fouls = 0, shots = 0, sunk = 0, best = 0;
    const held: number[][] = Array.from({ length: 12 }, () => []), cash: number[][] = Array.from({ length: 12 }, () => []), win = Array(12).fill(0) as number[], used: number[][] = Array.from({ length: 12 }, () => []);
    const with1: Record<string, [number, number]> = {};
    for (let i = 0; i < n; i++) {
      let seen = -1;
      const run = playRun(`b${i}`, sk, { night, pool, watch: (r) => {
        const b = r.board, st = r.s.stage;
        if (st < 12 && (r.s.phase === 'won' || r.s.phase === 'lost' || r.s.phase === 'victory') && seen !== st) { seen = st; per[st]!.push(b.score / Math.max(1, b.shotsTaken)); held[st]!.push(r.s.charms.length); cash[st]!.push(r.s.annas); if (r.s.phase !== 'lost') { win[st]!++; used[st]!.push(b.shotsTaken); } }
      } });
      const won = run.s.phase === 'victory' ? 12 : run.s.stage;
      for (let k = 0; k <= won; k++) reach[k]!++;
      for (const c of run.s.charms) { const e = (with1[c.id] ??= [0, 0]); e[0]++; e[1] += won; }
      fouls += run.s.stats.fouls; shots += run.s.stats.shots; sunk += run.s.stats.sunk; best = Math.max(best, run.s.stats.bestShot);
    }
    const q = (a: number[], f: number) => { const s = a.slice().sort((x, y) => x - y); return s.length ? Math.round(s[Math.floor((s.length - 1) * f)]!) : 0; };
    console.log(name.padEnd(8), 'reach%', reach.map((r) => Math.round((r / n) * 100)).join(' '), '| foul', ((fouls / shots) * 100).toFixed(0) + '%', 'coins/shot', (sunk / shots).toFixed(2), 'best', best);
    console.log('   pass%  ', win.map((w, k) => (reach[k] ? Math.round((w / reach[k]!) * 100) : 0)).join('  '));
    console.log('   p/shot ', per.map((p) => `${q(p, 0.25)}/${q(p, 0.5)}/${q(p, 0.75)}`).join('  '));
    console.log('   charms ', held.map((p) => (p.length ? (p.reduce((x, y) => x + y, 0) / p.length).toFixed(1) : '-')).join(' '), ' shots used', used.map((p) => (p.length ? (p.reduce((x, y) => x + y, 0) / p.length).toFixed(1) : '-')).join(' '));
    if (process.argv[6]) console.log('   ', Object.entries(with1).map(([id, [k, w]]) => [id, k, w / k] as const).filter((e) => e[1] > n / 40).sort((x, y) => y[2] - x[2]).map(([id, k, w]) => `${id}:${w.toFixed(1)}(${k})`).join(' '));
  }
}
