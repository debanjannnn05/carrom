import * as THREE from 'three';
import { H } from '../core/physics';
import { RANI } from './theme';

export const FRAME_W = 5.4;
export const COIN_H = 0.475;

const css = (n: number) => '#' + n.toString(16).padStart(6, '0');

export function canvas(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const el = document.createElement('canvas');
  el.width = w; el.height = h;
  draw(el.getContext('2d')!);
  const t = new THREE.CanvasTexture(el);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function lathe(profile: [number, number][], seg: number): THREE.BufferGeometry {
  const g = new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), seg);
  const pos = g.attributes.position!, uv = g.attributes.uv!;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) * 0.5 + 0.5, 0.5 - pos.getZ(i) * 0.5);
  return g;
}
/** A turned wooden carrom man: bevelled edge, two grooves, a dimple. Unit radius. */
export const coinGeometry = (seg: number) => lathe([[0, 0], [0.86, 0], [0.95, 0.03], [1, 0.12], [1, 0.33], [0.97, 0.42], [0.91, 0.465], [0.86, 0.475], [0.81, 0.47], [0.785, 0.435], [0.72, 0.435], [0.695, 0.47], [0.48, 0.475], [0.455, 0.44], [0.4, 0.44], [0.375, 0.475], [0.18, 0.475], [0.12, 0.44], [0, 0.425]], seg);
export const strikerGeometry = (seg: number) => lathe([[0, 0], [0.88, 0], [0.96, 0.03], [1, 0.1], [1, 0.3], [0.975, 0.38], [0.93, 0.42], [0.88, 0.43], [0.84, 0.425], [0.81, 0.4], [0.78, 0.4], [0.6, 0.405], [0.3, 0.41], [0, 0.41]], seg);

function grain(c: CanvasRenderingContext2D, n: number, alpha: number, seed: number): void {
  let s = seed;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 260; i++) {
    c.fillStyle = r() > 0.5 ? `rgba(255,255,255,${alpha * r()})` : `rgba(0,0,0,${alpha * 1.3 * r()})`;
    const y = r() * n;
    c.fillRect(r() * n - n * 0.3, y, n * (0.2 + r() * 0.8), 0.6 + r() * 1.6);
  }
}
function rings(c: CanvasRenderingContext2D, n: number, list: [number, number, string][]): void {
  for (const [r, w, col] of list) { c.strokeStyle = col; c.lineWidth = w * n; c.beginPath(); c.arc(n / 2, n / 2, r * n * 0.5, 0, 7); c.stroke(); }
}
function petals(c: CanvasRenderingContext2D, n: number, count: number, r0: number, r1: number, w: number, col: string, off = 0): void {
  c.fillStyle = col;
  for (let i = 0; i < count; i++) {
    c.save(); c.translate(n / 2, n / 2); c.rotate(((i + off) / count) * Math.PI * 2);
    c.beginPath(); c.moveTo(r0 * n * 0.5, 0);
    c.quadraticCurveTo(((r0 + r1) / 2) * n * 0.5, w * n, r1 * n * 0.5, 0);
    c.quadraticCurveTo(((r0 + r1) / 2) * n * 0.5, -w * n, r0 * n * 0.5, 0);
    c.fill(); c.restore();
  }
}
const dot = (c: CanvasRenderingContext2D, x: number, y: number, r: number, col: string) => { c.fillStyle = col; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); };

export type CoinLook = 'white' | 'black' | 'queen' | 'gold';
function coinTop(kind: CoinLook): THREE.CanvasTexture {
  const n = 256;
  return canvas(n, n, (c) => {
    const base = { white: '#fbf0d6', black: '#2a211d', queen: css(RANI), gold: '#f3b52c' }[kind];
    c.fillStyle = base; c.fillRect(0, 0, n, n);
    if (kind !== 'gold') grain(c, n, kind === 'black' ? 0.09 : 0.12, 11 + kind.length);
    if (kind === 'white') { rings(c, n, [[0.755, 0.03, '#b5301c'], [0.43, 0.026, '#b5301c']]); petals(c, n, 8, 0.12, 0.34, 0.022, '#b5301c'); }
    if (kind === 'black') { rings(c, n, [[0.755, 0.03, '#d8b98a'], [0.43, 0.022, '#d8b98a']]); dot(c, n / 2, n / 2, n * 0.045, '#d8b98a'); for (let i = 0; i < 6; i++) dot(c, n / 2 + Math.cos(i * 1.0472) * n * 0.135, n / 2 + Math.sin(i * 1.0472) * n * 0.135, n * 0.014, '#d8b98a'); }
    if (kind === 'queen') { rings(c, n, [[0.755, 0.034, '#ffd77a'], [0.43, 0.024, '#ffd77a']]); petals(c, n, 8, 0.02, 0.37, 0.036, '#ffd77a'); dot(c, n / 2, n / 2, n * 0.04, css(RANI)); }
    if (kind === 'gold') { rings(c, n, [[0.755, 0.03, '#b9770f'], [0.43, 0.024, '#b9770f']]); petals(c, n, 5, 0.04, 0.34, 0.04, '#b9770f'); }
  });
}
export function coinMaterial(kind: CoinLook): THREE.MeshPhysicalMaterial {
  const map = coinTop(kind);
  if (kind === 'gold') return new THREE.MeshPhysicalMaterial({ map, metalness: 1, roughness: 0.28, envMapIntensity: 1.5, emissive: 0x7a4300, emissiveIntensity: 0.5 });
  return new THREE.MeshPhysicalMaterial({ map, roughness: kind === 'queen' ? 0.34 : 0.5, clearcoat: kind === 'white' ? 0.35 : 0.7, clearcoatRoughness: 0.28, envMapIntensity: kind === 'black' ? 1.25 : 0.8 });
}

/** The disc you play with. Each one is a small object with its own surface. */
export function strikerMaterial(id: string): THREE.MeshPhysicalMaterial {
  const n = 512, mid = n / 2;
  const top = (draw: (c: CanvasRenderingContext2D) => void) => canvas(n, n, draw);
  const P = THREE.MeshPhysicalMaterial;
  if (id === 'brass') return new P({ metalness: 1, roughness: 0.3, envMapIntensity: 1.6, map: top((c) => {
    c.fillStyle = '#d9a63c'; c.fillRect(0, 0, n, n); grain(c, n, 0.12, 5);
    rings(c, n, [[0.8, 0.018, '#7d5412'], [0.7, 0.008, '#7d5412'], [0.3, 0.012, '#7d5412']]);
    c.fillStyle = '#7d5412'; c.font = '700 120px Anek, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('1', mid - 34, mid + 8); c.font = '700 70px Anek, sans-serif'; c.fillText('kg', mid + 42, mid + 22);
    for (let i = 0; i < 36; i++) { c.save(); c.translate(mid, mid); c.rotate((i / 36) * Math.PI * 2); c.fillRect(n * 0.365, -2, 16, 4); c.restore(); }
  }) });
  if (id === 'glass') return new P({ roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 2.2, transparent: true, opacity: 0.93, map: top((c) => {
    c.fillStyle = '#2b9fa8'; c.fillRect(0, 0, n, n);
    const g = c.createRadialGradient(mid, mid, 10, mid, mid, mid); g.addColorStop(0, '#c9fbf4'); g.addColorStop(0.5, '#35b3b6'); g.addColorStop(1, '#0c5f78'); c.fillStyle = g; c.fillRect(0, 0, n, n);
    c.fillStyle = '#fff8e8'; c.beginPath(); c.moveTo(mid - 150, mid); c.quadraticCurveTo(mid, mid - 128, mid + 150, mid); c.quadraticCurveTo(mid, mid + 128, mid - 150, mid); c.fill();
    dot(c, mid, mid, 58, '#12394e'); dot(c, mid, mid, 28, '#06141c'); dot(c, mid + 20, mid - 20, 11, '#ffffff');
  }) });
  if (id === 'rubber') return new P({ roughness: 0.82, envMapIntensity: 0.5, map: top((c) => {
    c.fillStyle = '#2c2a2b'; c.fillRect(0, 0, n, n); grain(c, n, 0.05, 9); rings(c, n, [[0.82, 0.03, '#c8321f'], [0.66, 0.008, '#6a6666']]);
    c.fillStyle = '#c8321f'; c.beginPath(); for (let i = 0; i < 10; i++) { const r = i % 2 ? 48 : 118, a = (i / 10) * Math.PI * 2 - Math.PI / 2; c.lineTo(mid + r * Math.cos(a), mid + r * Math.sin(a)); } c.fill();
  }) });
  if (id === 'button') return new P({ roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.08, iridescence: 0.8, iridescenceIOR: 1.6, envMapIntensity: 1.2, map: top((c) => {
    const g = c.createRadialGradient(mid - 60, mid - 80, 10, mid, mid, mid); g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#d9dfe8'); c.fillStyle = g; c.fillRect(0, 0, n, n); rings(c, n, [[0.62, 0.05, 'rgba(120,130,150,.35)']]);
    for (const [x, y] of [[-46, -46], [46, -46], [-46, 46], [46, 46]] as const) dot(c, mid + x, mid + y, 25, '#1d2233');
    c.strokeStyle = '#d92b1c'; c.lineWidth = 13; c.beginPath(); c.moveTo(mid - 46, mid - 46); c.lineTo(mid + 46, mid + 46); c.moveTo(mid + 46, mid - 46); c.lineTo(mid - 46, mid + 46); c.stroke();
  }) });
  if (id === 'rani') return new P({ roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.1, map: top((c) => {
    c.fillStyle = '#c81f7a'; c.fillRect(0, 0, n, n); rings(c, n, [[0.82, 0.03, '#ffd77a'], [0.7, 0.01, '#ffd77a']]);
    c.fillStyle = '#ffd77a'; c.beginPath(); c.moveTo(mid - 118, mid + 70); c.lineTo(mid - 132, mid - 56); c.lineTo(mid - 60, mid + 4); c.lineTo(mid, mid - 98); c.lineTo(mid + 60, mid + 4); c.lineTo(mid + 132, mid - 56); c.lineTo(mid + 118, mid + 70); c.closePath(); c.fill();
    for (const [x, y] of [[-132, -66], [0, -112], [132, -66]] as const) dot(c, mid + x, mid + y, 16, '#ffd77a'); dot(c, mid, mid + 36, 15, '#c81f7a'); dot(c, mid - 58, mid + 40, 10, '#c81f7a'); dot(c, mid + 58, mid + 40, 10, '#c81f7a');
  }) });
  return new P({ roughness: 0.24, clearcoat: 1, clearcoatRoughness: 0.1, envMapIntensity: 1, map: top((c) => {
    c.fillStyle = '#fbf0d8'; c.fillRect(0, 0, n, n); rings(c, n, [[0.84, 0.05, '#21409a'], [0.7, 0.012, '#d92b1c']]);
    petals(c, n, 12, 0.16, 0.6, 0.042, '#21409a'); petals(c, n, 12, 0.2, 0.42, 0.02, '#f6b90f', 0.5); dot(c, mid, mid, 34, '#d92b1c'); dot(c, mid, mid, 14, '#fbf0d8');
  }) });
}

/** Four mitred beams swept around the board, plus a brass line let into them. */
export function frameGeometry(profile: [number, number][], vScale = 1 / 13): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const sides: ((o: number, s: number) => [number, number])[] = [
    (o, s) => [H + o, s * (H + o)], (o, s) => [s * -(H + o), H + o], (o, s) => [-(H + o), s * -(H + o)], (o, s) => [s * (H + o), -(H + o)],
  ];
  sides.forEach((side, k) => {
    let v = k * 0.27;
    profile.forEach(([o, y], i) => {
      if (i) v += Math.hypot(o - profile[i - 1]![0], y - profile[i - 1]![1]) * vScale;
      for (const s of [-1, 1]) { const [x, z] = side(o, s); pos.push(x, y, z); uv.push((s * (H + o)) / 60 + k * 0.31, v); }
      if (i) { const b = pos.length / 3 - 4; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
    });
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
export const FRAME_PROFILE: [number, number][] = [[0, -1.5], [0, 1.45], [0, 1.75], [0.12, 2.06], [0.42, 2.3], [0.85, 2.4], [1.2, 2.42], [4.2, 2.42], [4.55, 2.4], [4.98, 2.3], [5.28, 2.06], [5.4, 1.75], [5.4, 1.45], [5.4, -6]];

export function netTexture(): THREE.CanvasTexture {
  const t = canvas(256, 256, (c) => {
    c.clearRect(0, 0, 256, 256); c.strokeStyle = '#efe2c4'; c.lineWidth = 9;
    for (let i = -256; i < 512; i += 64) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i + 256, 256); c.moveTo(i + 256, 0); c.lineTo(i, 256); c.stroke(); }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 1.4);
  return t;
}
export function lidTexture(): THREE.CanvasTexture {
  return canvas(256, 256, (c) => {
    c.fillStyle = '#a8321f'; c.fillRect(0, 0, 256, 256); grain(c, 256, 0.12, 3); rings(c, 256, [[0.86, 0.035, '#f6b90f']]);
    c.strokeStyle = '#fff6e4'; c.lineWidth = 17; c.beginPath(); c.arc(128, 112, 32, Math.PI, 0); c.lineTo(160, 132); c.moveTo(96, 112); c.lineTo(96, 132); c.stroke();
    c.fillStyle = '#fff6e4'; c.fillRect(78, 124, 100, 72); dot(c, 128, 152, 12, '#a8321f'); c.fillStyle = '#a8321f'; c.fillRect(123, 154, 10, 26);
  });
}
