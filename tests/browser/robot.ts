/** Runs inside the page: taps buttons, buys, sells and shoots at random, and checks the screen against the rules after every step. */
import { plans } from '../../tools/bot';
import { UNLOCK_ORDER, STRIKERS, SKINS } from '../../src/core/content';
import { Rng } from '../../src/core/rng';
const g = (window as any).game, q = (s: string) => [...document.querySelectorAll<HTMLElement>(s)];
const log: string[] = (window as any).FZ = [];
const vis = (e: HTMLElement) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !e.closest('.bye'); };
export async function fuzz(seed: string, o: { shots: number; cheat: number; skip?: string[] }) {
  const rng = new Rng(seed), seen: Record<string, number> = {}, count = (k: string) => { seen[k] = (seen[k] ?? 0) + 1; };
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
  let shots = 0, idle = 0, guard = 0, lastKey = '';
  const bad = (m: string) => { if (log.length < 40) log.push(`${seed} #${shots}: ${m}`); };
  while (shots < o.shots && guard++ < o.shots * 90) {
    (window as any).run(0.12 + rng.next() * 0.3, false); if (guard % 6 === 0) await (window as any).sleep(rng.next() < 0.5 ? 240 : 0);
    const run = g.run, sheet = q('#sheets .sheet:not(.bye)').pop();
    const key = `${run?.s.phase}|${run?.s.stage}|${run?.board.shotsTaken}|${sheet?.textContent?.length}`;
    if (key === lastKey) idle++; else { idle = 0; lastKey = key; }
    if (idle > 160) { bad(`stuck at ${key} busy=${g.busy} paused=${g.paused} uiBusy=${g.ui.busy} waits=${g.waits.length}`); return seen; }
    if (!run && seed.startsWith('d')) return seen;
    // things that must always hold
    if (run) {
      for (const b of run.world.bodies) if (!Number.isFinite(b.x + b.y + b.vx + b.vy) || (b.alive && (Math.abs(b.x) > 40 || Math.abs(b.y) > 40))) { bad(`coin out of place ${b.kind} ${b.x},${b.y}`); return seen; }
      if (!Number.isFinite(run.board.score) || run.board.score < 0 || run.s.annas < 0 || !Number.isInteger(run.s.annas)) { bad(`numbers ${run.board.score} ${run.s.annas}`); return seen; }
      if (run.s.charms.length > run.charmSlots || run.s.powders.length > run.powderSlots) bad(`too many held ${run.s.charms.length}/${run.charmSlots} ${run.s.powders.length}/${run.powderSlots}`);
      if (g.canAim()) {
        const hud = q('#hud .score')[0]!.textContent!.replace(/,/g, ''), n = run.board.score;
        if (g.ui.scoreT >= 1 && n < 1e6 && hud !== String(Math.round(n))) bad(`score shows ${hud}, is ${n}`);
        if (g.shown !== run.world) bad('the board on screen is not the board in play');
        const left = q('#hud .shots i:not(.gone)').length; if (left !== Math.min(9, run.board.shotsLeft)) bad(`shots show ${left}, are ${run.board.shotsLeft}`);
        if (q('#hud .charms [data-charm]').length !== run.s.charms.length) bad('shelf is stale');
        if (q('#hud .powders [data-powder]').length !== run.s.powders.length) bad('powders are stale');
        if (!near(g.aim.x, run.freeX(g.aim.x))) bad(`striker sits on a coin at ${g.aim.x}`);
        if (run.board.shotsLeft <= 0) bad('no shots left but still aiming');
      }
    }
    if (q('.pop').length > 27) bad('pops pile up');
    if (sheet) {
      if (rng.next() < 0.3) continue;
      const all = [...sheet.querySelectorAll<HTMLElement>('[data-act]')].filter((b) => vis(b) && !b.hasAttribute('disabled') && !(o.skip ?? (seed.startsWith('d') ? ['wipe', 'copy', 'send'] : ['wipe', 'home', 'copy', 'send'])).includes(b.dataset.act!));
      if (!all.length) { bad(`no way out of ${sheet.textContent!.slice(0, 40)}`); return seen; }
      const next = all.find((b) => b.dataset.act === 'next'), b = next && rng.next() < 0.3 ? next : rng.pick(all);
      count('tap ' + b.dataset.act!.replace(/:.*/, '')); await (window as any).sleep(230); b.click(); continue;
    }
    if (!run) { bad('no run and no sheet'); return seen; }
    if (g.canAim()) {
      const r = rng.next();
      if (r < 0.05) { const m = q('#hud .mini[data-charm], #hud .mini[data-powder]'); if (m.length) { count('peek'); rng.pick(m).click(); } continue; }
      if (r < 0.07) { count('pause'); q('.menu')[0]!.click(); continue; }
      if (r < 0.14 && run.s.powders.length) { const i = rng.int(run.s.powders.length); if (run.canUse(i)) { count('use ' + run.s.powders[i]); g.usePowder(i); continue; } }
      if (r < 0.16) { count('reload'); const s = g.state(); const c = JSON.parse(s); const kept = run.s.mode === 'daily' ? c.dailyRun : c.run; if (!kept || kept.stage !== run.s.stage || kept.board.shotsTaken !== run.board.shotsTaken || kept.board.score !== run.board.score) bad(`save is behind: ${kept?.board.shotsTaken} vs ${run.board.shotsTaken}`); }
      if (r < 0.18) { count('resize'); (window as any).dispatchEvent(new Event('resize')); }
      if (rng.next() < o.cheat) { run.s.board.target = Math.min(run.s.board.target, run.board.score + 10); }
      const list = plans(run), p = list.length && rng.next() < 0.8 ? list[rng.int(Math.min(4, list.length))]! : { x: run.freeX(rng.range(-20, 20)), dx: rng.range(-1, 1), dy: rng.range(0.03, 1), p: rng.range(0.1, 1) };
      const L = Math.hypot(p.dx, p.dy); Object.assign(g.aim, { x: run.freeX(p.x), dx: p.dx / L, dy: Math.max(0.03, p.dy / L), power: Math.min(1, p.p * rng.range(0.9, 1.1)), mode: 'pull' });
      (window as any).run(0.05, false);
      const before = run.board.shotsTaken, aimed = { ...g.aim }; g.shoot(); shots++; count(`act${Math.min(4, Math.floor(run.s.stage / 3))}`); if (run.boss && run.board.bosses[0]) count('boss ' + run.board.bosses[0]);
      if (run.board.shotsTaken === before && run.s.phase !== 'moving') bad('shot refused ' + JSON.stringify([aimed, run.s.phase, g.busy, g.paused, g.demo, run.board.shotsLeft, run.s.stage, g.p.tips.includes('pull')]));
    } else if (run.s.phase === 'moving' && rng.next() < 0.1) { const el = g.view.el; el.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 7, clientX: rng.range(100, 700), clientY: rng.range(100, 600), bubbles: true })); if (rng.next() < 0.7) el.dispatchEvent(new PointerEvent('pointerup', { pointerId: 7, bubbles: true })); }
  }
  if (guard >= o.shots * 90) bad('ran out of turns');
  return seen;
}
(window as any).fuzz = fuzz;

(window as any).openAll = (seed: string, daily: boolean) => { const r = new Rng('o' + seed), p = g.p; p.runs = 3; p.tips.push('pull', 'slide'); p.unlocked = UNLOCK_ORDER.slice(); p.nightMax = 8; p.night = 1 + r.int(8); p.striker = r.pick(STRIKERS).id; p.skin = r.pick(SKINS).id; p.settings.calm = r.next() < 0.2; g.calm(); g.today = () => new Date(Date.UTC(2027, 0, 1 + r.int(300))); g.auto = false; g.begin(daily ? 'daily' : 'run'); return [p.night, p.striker, p.skin, p.settings.calm]; };
