import { labelArt } from './labels';
import { num } from './ui';

const image = (src: string) => new Promise<HTMLImageElement | null>((r) => { const i = new Image(); i.onload = () => r(i); i.onerror = () => r(null); i.src = src; });

/** The picture people send to their friends: one big matchbox label with the night's numbers on it. */
export async function drawCard(o: { won: boolean; boards: number; best: number; coins: number; total: number; daily: string; charms: string[] }): Promise<HTMLCanvasElement> {
  const W = 900, H = 1120, el = document.createElement('canvas'), c = el.getContext('2d')!;
  el.width = W; el.height = H;
  const g = o.won ? '#0b6e4f' : '#21409a', dark = o.won ? '#085c41' : '#1a3480', Y = '#f6b90f', P = '#fff6e4', K = '#1a1210';
  c.fillStyle = g; c.fillRect(0, 0, W, H);
  c.save(); c.translate(W / 2, 470); c.fillStyle = dark; for (let i = 0; i < 28; i++) { c.rotate(Math.PI / 14); c.beginPath(); c.moveTo(0, 0); c.lineTo(-70, -1100); c.lineTo(70, -1100); c.fill(); } c.restore();
  c.strokeStyle = Y; c.lineWidth = 12; c.strokeRect(24, 24, W - 48, H - 48); c.lineWidth = 4; c.strokeRect(44, 44, W - 88, H - 88);
  const say = (t: string, x: number, y: number, size: number, fill: string, under: string, align: CanvasTextAlign = 'center') => { c.font = `${size}px Shrikhand, serif`; c.textAlign = align; if (under) { c.fillStyle = under; c.fillText(t, x, y + size * 0.055); } c.fillStyle = fill; c.fillText(t, x, y); };
  say('Midnight', 90, 170, 124, Y, '#a8230f', 'left'); say('Carrom', 150, 276, 124, P, '#c01f73', 'left');
  c.save(); c.translate(W / 2, 505); c.beginPath(); c.arc(0, 0, 168, 0, 7); c.fillStyle = '#e2368f'; c.fill(); c.lineWidth = 10; c.strokeStyle = P; c.stroke(); c.beginPath(); c.arc(0, 0, 146, 0, 7); c.lineWidth = 4; c.stroke(); c.restore();
  say(String(o.boards), W / 2, 548, 178, P, '#7d1149'); c.font = '700 35px Anek, sans-serif'; c.fillStyle = P; c.fillText(o.boards === 1 ? 'board won' : 'boards won', W / 2, 606);
  const box = 112, gap = 18, n = o.charms.length, x0 = W / 2 - (n * box + (n - 1) * gap) / 2;
  for (let i = 0; i < n; i++) {
    const m = labelArt(o.charms[i]!).replace(/<svg class="[gi]"/g, '<svg').replace(/<svg /g, '<svg width="100" height="100" '), im = await image(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="224" height="224" viewBox="0 0 100 100">${m}</svg>`)}`);
    const x = x0 + i * (box + gap); c.fillStyle = K; c.fillRect(x - 4, 708, box + 8, box + 8); if (im) c.drawImage(im, x, 712, box, box);
  }
  const y = n ? 900 : 800, col = (t: string, l: string, x: number) => { say(t, x, y, 62, Y, K); c.font = '600 30px Anek, sans-serif'; c.fillStyle = P; c.fillText(l, x, y + 46); };
  col(num(o.best), 'best shot', 190); col(num(o.coins), 'coins sunk', W / 2, ); col(num(o.total), 'total', W - 190);
  c.font = '600 32px Anek, sans-serif'; c.fillStyle = P; c.textAlign = 'center'; c.fillText(o.daily ? `Daily board, ${o.daily}` : o.won ? 'Beat the house' : 'Can you go further?', W / 2, H - 82);
  return el;
}
