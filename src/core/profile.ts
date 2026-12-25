import { Duel, type DuelSave } from './duel';
import { CHARMS, POWDERS, SKINS, STRIKERS, UNLOCK_ORDER, type Skin } from './content';
import type { RunSave } from './run';

export interface Settings { sound: number; music: number; buzz: boolean; calm: boolean; quality: 'auto' | 'high' | 'medium' | 'low' }
export interface DailyMark { boards: number; total: number; best: number; won: boolean }
export interface Profile {
  v: 1;
  unlocked: string[]; fresh: string[];
  runs: number; wins: number; night: number; nightMax: number; striker: string; skin: Skin;
  best: { boards: number; shot: number; coins: number; total: number };
  sunk: number; queens: number;
  daily: Record<string, DailyMark>; streak: number; lastDaily: string;
  tips: string[];
  settings: Settings;
  run: RunSave | null; dailyRun: RunSave | null;
  /** an unfinished two-player match on this screen */
  duel: DuelSave | null;
}

export const newProfile = (): Profile => ({
  v: 1, unlocked: [], fresh: [], runs: 0, wins: 0, night: 1, nightMax: 1, striker: 'club', skin: 'birch',
  best: { boards: 0, shot: 0, coins: 0, total: 0 }, sunk: 0, queens: 0, daily: {}, streak: 0, lastDaily: '', tips: [],
  settings: { sound: 0.8, music: 0.45, buzz: true, calm: false, quality: 'auto' }, run: null, dailyRun: null, duel: null,
});

const num = (v: unknown, d: number, lo = 0, hi = 1e15) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);
const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** Reads whatever was stored and keeps the parts that make sense. A damaged save never stops the game. */
export function readProfile(raw: string | null): Profile {
  const p = newProfile();
  if (!raw) return p;
  try {
    const o = JSON.parse(raw) as Partial<Profile>;
    if (!o || typeof o !== 'object' || o.v !== 1) return p;
    p.unlocked = [...new Set(strings(o.unlocked).filter((k) => UNLOCK_ORDER.includes(k)))];
    p.fresh = strings(o.fresh).filter((k) => p.unlocked.includes(k));
    p.runs = num(o.runs, 0); p.wins = num(o.wins, 0); p.sunk = num(o.sunk, 0); p.queens = num(o.queens, 0); p.streak = num(o.streak, 0);
    p.nightMax = Math.round(num(o.nightMax, 1, 1, 8)); p.night = Math.round(num(o.night, 1, 1, p.nightMax));
    if (typeof o.striker === 'string' && isOpen(p, 'striker', o.striker)) p.striker = o.striker;
    if (typeof o.skin === 'string' && isOpen(p, 'skin', o.skin)) p.skin = o.skin as Skin;
    if (o.best) for (const k of ['boards', 'shot', 'coins', 'total'] as const) p.best[k] = num(o.best[k], 0);
    if (o.daily && typeof o.daily === 'object') for (const [d, m] of Object.entries(o.daily)) if (/^\d{4}-\d\d-\d\d$/.test(d) && m) p.daily[d] = { boards: num(m.boards, 0), total: num(m.total, 0), best: num(m.best, 0), won: !!m.won };
    p.lastDaily = typeof o.lastDaily === 'string' ? o.lastDaily : '';
    p.tips = strings(o.tips);
    const s = o.settings;
    if (s) { p.settings.sound = num(s.sound, 0.8, 0, 1); p.settings.music = num(s.music, 0.45, 0, 1); p.settings.buzz = s.buzz !== false; p.settings.calm = s.calm === true; if (['auto', 'high', 'medium', 'low'].includes(s.quality)) p.settings.quality = s.quality; }
    p.run = o.run && typeof o.run === 'object' ? o.run : null;
    p.duel = Duel.load(o.duel)?.s ?? null;
    p.dailyRun = o.dailyRun && typeof o.dailyRun === 'object' ? o.dailyRun : null;
  } catch { /* start clean */ }
  return p;
}

const LISTS = { charm: CHARMS, powder: POWDERS, striker: STRIKERS, skin: SKINS } as const;
export type Shelf = keyof typeof LISTS;
export function isOpen(p: Profile, kind: Shelf, id: string): boolean {
  const it = (LISTS[kind] as readonly { id: string; start?: boolean }[]).find((x) => x.id === id);
  return !!it && (!!it.start || p.unlocked.includes(`${kind}:${id}`));
}
export const openIds = (p: Profile, kind: Shelf): string[] => LISTS[kind].filter((x) => isOpen(p, kind, x.id)).map((x) => x.id);
export const nameOf = (key: string): string => { const [k, id] = key.split(':') as [Shelf, string]; return LISTS[k].find((x) => x.id === id)?.name ?? id; };
export const textOf = (key: string): string => { const [k, id] = key.split(':') as [Shelf, string]; return (LISTS[k] as readonly { id: string; text: string }[]).find((x) => x.id === id)?.text ?? ''; };

/** Books a finished run. Every run opens at least one new thing until the tin is empty. */
export function finishRun(p: Profile, run: RunSave, won: boolean): { opened: string[]; newNight: number; records: string[] } {
  const s = run.stats, was = run.booked, boards = won ? Math.max(12, run.stage) : run.stage, records: string[] = [];
  if (!was) p.runs++;
  p.sunk += s.sunk - (was?.sunk ?? 0); p.queens += s.queens - (was?.queens ?? 0);
  const mark = (k: keyof Profile['best'], v: number, label: string) => { if (v > p.best[k]) { if (p.best[k] > 0) records.push(label); p.best[k] = v; } };
  mark('boards', boards, 'Most boards'); mark('shot', s.bestShot, 'Best shot'); mark('coins', s.bestCoins, 'Most coins in a shot'); mark('total', s.total, 'Highest total');
  let newNight = 0;
  if (won) { p.wins++; if (run.mode === 'run' && run.night === p.nightMax && p.nightMax < 8) { p.nightMax++; p.night = p.nightMax; newNight = p.nightMax; } }
  const left = UNLOCK_ORDER.filter((k) => !p.unlocked.includes(k)), opened = left.slice(0, was ? Math.floor((boards - was.boards) / 4) : 1 + Math.floor(boards / 4));
  p.unlocked.push(...opened);
  p.fresh.push(...opened);
  if (won) run.booked = { sunk: s.sunk, queens: s.queens, boards };
  return { opened, newNight, records };
}

export const dayKey = (d: Date): string => d.toISOString().slice(0, 10);
export function finishDaily(p: Profile, day: string, run: RunSave, won: boolean): void {
  p.daily[day] = { boards: Math.max(run.stage, won || p.daily[day]?.won ? 12 : 0), total: run.stats.total, best: run.stats.bestShot, won: won || !!p.daily[day]?.won };
  if (p.lastDaily === day) return;
  const y = new Date(`${day}T00:00:00Z`); y.setUTCDate(y.getUTCDate() - 1);
  p.streak = p.lastDaily === dayKey(y) ? p.streak + 1 : 1;
  p.lastDaily = day;
  for (const k of Object.keys(p.daily).sort().slice(0, -60)) delete p.daily[k];
}
export const dailyStreak = (p: Profile, today: string): number => {
  const y = new Date(`${today}T00:00:00Z`); y.setUTCDate(y.getUTCDate() - 1);
  return p.lastDaily === today || p.lastDaily === dayKey(y) ? p.streak : 0;
};
