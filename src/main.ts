import { Game } from './game';
import { View, type Quality } from './view/view';
import { readProfile } from './core/profile';

declare const __DEV__: boolean;
interface Hot { data?: { save?: string }; ready?: (f: (d: { save?: string }) => void) => void; snapshot?: (f: () => { save: string }) => void }

const q = (s: string) => document.querySelector(s) as HTMLElement;

function choose(): Quality {
  let want = 'auto';
  try { want = readProfile(localStorage.getItem('midnight-carrom')).settings.quality; } catch { /* fresh start */ }
  if (__DEV__) want = new URLSearchParams(location.search).get('q') ?? want;
  if (want === 'high' || want === 'medium' || want === 'low') return want;
  const n = navigator as Navigator & { deviceMemory?: number }, phone = matchMedia('(pointer: coarse)').matches;
  if ((n.deviceMemory ?? 8) <= 2 || (n.hardwareConcurrency ?? 8) <= 2) return 'low';
  return phone || (n.hardwareConcurrency ?? 8) <= 4 ? 'medium' : 'high';
}

async function boot(kept: { save?: string }): Promise<void> {
  const load = q('#load'), msg = q('#load .msg');
  let view: View;
  try { view = new View(q('#board') as HTMLCanvasElement, choose()); } catch { msg.textContent = 'This browser can’t draw 3D. Turn on hardware acceleration, or try Chrome, Edge, Firefox or Safari.'; return; }
  try {
    await Promise.all([...['60px Shrikhand', '700 30px Anek', '600 30px Anek'].map((f) => document.fonts.load(f)), document.fonts.load('600 20px Anek', 'মাঝরাতের ক্যারম')]);
    await view.load('./', (k) => { (q('#load .bar i')).style.width = `${Math.round(k * 100)}%`; });
  } catch { msg.textContent = 'Part of the game didn’t arrive. Check your connection and reload the page.'; return; }
  const game = new Game(view, kept.save ?? null);
  await view.warm();
  game.start();
  (window as unknown as { claude?: { hot?: Hot } }).claude?.hot?.snapshot?.(() => ({ save: game.state() }));
  // phones drop the 3D picture when a tab sleeps for long, so offer the way back in
  view.el.addEventListener('webglcontextlost', (e) => {
    e.preventDefault(); game.leave(); load.classList.remove('off'); msg.textContent = 'The picture went to sleep. Your night is saved.';
    const b = document.createElement('button'); b.className = 'btn'; b.textContent = 'Wake it up'; b.onclick = () => location.reload(); load.append(b); b.focus();
  });
  load.classList.add('off');
  if (__DEV__) (window as unknown as { game: Game }).game = game;
}

const hot = (window as unknown as { claude?: { hot?: Hot } }).claude?.hot;
if (hot?.ready) hot.ready((d) => void boot(d ?? {})); else void boot(hot?.data ?? {});
