/** Every sound is made here from arithmetic: no samples, no licences.
 *  The music sits in Malkauns, the raga kept for after midnight. */
const SCALE = [0, 3, 5, 8, 10];
const SA = 138.59;
const degree = (n: number) => SA * 2 ** ((SCALE[((n % 5) + 5) % 5]! + 12 * Math.floor(n / 5)) / 12);
type Mode = [freq: number, amp: number, decay: number];
export type Mood = 'title' | 'board' | 'boss' | 'stall' | 'off';

export class Sound {
  ctx: BaseAudioContext | null = null;
  private live: AudioContext | null = null;
  private out!: GainNode; private fx!: GainNode; private tune!: GainNode; private room!: ConvolverNode;
  private bank: Record<string, AudioBuffer> = {};
  private slideGain!: GainNode; private slideTone!: BiquadFilterNode;
  private levels = { sound: 0.8, music: 0.45 };
  private last: Record<string, number> = {};
  private mood: Mood = 'off'; private timer = 0; private next = 0; private beat = 0; private drone: { src: AudioBufferSourceNode; g: GainNode } | null = null; private phrase: number[] = [0, 2, 3, 2, 1, 0];
  private hush = false;

  /** Must be called from a tap or key press the first time. */
  wake(): void {
    if (this.live) { if (this.live.state !== 'running' && !this.hush) void this.live.resume().catch(() => {}); return; }
    try {
      const A = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.live = new A({ latencyHint: 'interactive' });
      this.setup(this.live);
      void this.live.resume().catch(() => {});
      if (this.mood !== 'off') this.play(this.mood);
    } catch { this.live = null; this.ctx = null; }
  }
  sleep(on: boolean): void { this.hush = on; if (this.live) void (on ? this.live.suspend() : this.live.resume()).catch(() => {}); }
  volumes(sound: number, music: number): void {
    this.levels = { sound, music };
    if (!this.ctx) return;
    this.fx.gain.setTargetAtTime(sound, this.ctx.currentTime, 0.03);
    this.tune.gain.setTargetAtTime(music * 1.35, this.ctx.currentTime, 0.08);
  }

  setup(ctx: BaseAudioContext): void {
    this.ctx = ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 5; comp.attack.value = 0.003; comp.release.value = 0.16;
    this.out = ctx.createGain(); this.out.gain.value = 0.9;
    this.fx = ctx.createGain(); this.fx.gain.value = this.levels.sound;
    this.tune = ctx.createGain(); this.tune.gain.value = this.levels.music * 1.35;
    this.room = ctx.createConvolver(); this.room.buffer = this.space();
    const wet = ctx.createGain(); wet.gain.value = 0.32;
    this.fx.connect(comp); this.tune.connect(comp); this.room.connect(wet); wet.connect(comp); comp.connect(this.out); this.out.connect(ctx.destination);
    const jobs = this.makeBank();
    if (this.live) { jobs[0]!(); jobs.slice(1).forEach((job, i) => setTimeout(() => { job(); if (i === jobs.length - 2 && this.mood !== 'off') this.play(this.mood); }, 60 + i * 90)); } else jobs.forEach((job) => job());
    const s = ctx.createBufferSource(); s.buffer = this.bank.hiss!; s.loop = true;
    this.slideTone = ctx.createBiquadFilter(); this.slideTone.type = 'bandpass'; this.slideTone.frequency.value = 900; this.slideTone.Q.value = 0.7;
    this.slideGain = ctx.createGain(); this.slideGain.gain.value = 0;
    s.connect(this.slideTone); this.slideTone.connect(this.slideGain); this.slideGain.connect(this.fx); s.start();
  }

  // ---------------------------------------------------------------- the instruments
  private buf(sec: number, fill: (d: Float32Array, sr: number) => void, sr = this.ctx!.sampleRate): AudioBuffer {
    const b = this.ctx!.createBuffer(1, Math.ceil(sec * sr), sr);
    fill(b.getChannelData(0), sr);
    return b;
  }
  /** struck body: damped modes plus a short burst of noise */
  private struck(sec: number, modes: Mode[], noise: number, nDecay: number, dull = 0, late: [number, number][] = []): AudioBuffer {
    return this.buf(sec, (d, sr) => {
      const hit = (at: number, gain: number) => {
        const o = Math.floor(at * sr);
        for (const [f, a, k] of modes) {
          if (f > sr * 0.45) continue;
          const w = (6.28318 * f) / sr, c = 2 * Math.cos(w); let y1 = Math.sin(-w), y2 = Math.sin(-2 * w), env = a * gain; const m = Math.exp(-k / sr);
          for (let i = o; i < d.length; i++) { const y = c * y1 - y2; y2 = y1; y1 = y; d[i]! += y * env; env *= m; if (env < 1e-5) break; }
        }
        let env = noise * gain, lp = 0; const m = Math.exp(-nDecay / sr);
        for (let i = o; i < d.length && env > 1e-5; i++) { const n = Math.random() * 2 - 1; lp += (n - lp) * (1 - dull); d[i]! += lp * env; env *= m; }
      };
      hit(0, 1);
      for (const [at, k] of late) hit(at, k);
      const a = Math.floor(sr * 0.0004); for (let i = 0; i < a; i++) d[i]! *= i / a;
      const z = Math.floor(sr * 0.01); for (let i = 0; i < z; i++) d[d.length - 1 - i]! *= i / z;
    });
  }
  private space(): AudioBuffer {
    const sr = this.ctx!.sampleRate, n = Math.floor(sr * 1.1), b = this.ctx!.createBuffer(2, n, sr);
    for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); let lp = 0; for (let i = 0; i < n; i++) { const t = i / n; lp += (Math.random() * 2 - 1 - lp) * (0.55 - 0.4 * t); d[i] = lp * (1 - t) ** 3.2 * (i < sr * 0.012 ? 0.2 : 1); } }
    return b;
  }
  /** The bank is made in slices so the first tap never stutters. */
  private makeBank(): (() => void)[] {
    const B = this.bank;
    return [() => {
    B.hiss = this.buf(2, (d) => { let p = 0; for (let i = 0; i < d.length; i++) { p = p * 0.82 + (Math.random() * 2 - 1) * 0.3; d[i] = p; } });
    for (let v = 0; v < 4; v++) {
      const k = 1 + (v - 1.5) * 0.045;
      B['coin' + v] = this.struck(0.16, [[2320 * k, 0.5, 95], [3870 * k, 0.3, 150], [5650 * k, 0.16, 220], [1210 * k, 0.28, 70]], 0.5, 900);
      B['big' + v] = this.struck(0.2, [[1380 * k, 0.55, 75], [2510 * k, 0.34, 110], [4200 * k, 0.16, 180], [690 * k, 0.4, 55]], 0.6, 700);
    }
    B.rail = this.struck(0.32, [[196, 0.7, 24], [318, 0.45, 34], [512, 0.25, 48], [940, 0.12, 80]], 0.5, 260, 0.6);
    B.peg = this.struck(0.9, [[1870, 0.4, 7], [3120, 0.28, 10], [4990, 0.18, 14], [7480, 0.08, 22]], 0.4, 900);
    B.hole = this.struck(0.62, [[118, 0.95, 15], [203, 0.4, 24], [2320, 0.12, 95]], 0.35, 110, 0.72, [[0.13, 0.3], [0.21, 0.18], [0.27, 0.1]]);
    B.net = this.buf(0.5, (d, sr) => { let a = 0, b = 0; for (let i = 0; i < d.length; i++) { const t = i / sr, n = Math.random() * 2 - 1; a += (n - a) * 0.42; b += (a - b) * 0.12; d[i] = (a - b) * Math.min(1, t * 26) * Math.exp(-t * 9) * (0.7 + 0.3 * Math.sin(t * 190)); } });
    B.flick = this.struck(0.16, [[760, 0.5, 80], [1640, 0.35, 120], [2900, 0.15, 170]], 0.9, 320, 0.25);
    }, () => {
    B.bowl = this.struck(1.7, [[1000, 0.6, 3.6], [2790, 0.16, 8], [5230, 0.07, 14], [2004, 0.07, 6]], 0.22, 1400);
    B.pluck = this.buf(2.1, (d, sr) => { const N = Math.round(sr / 440), line = Array.from({ length: N }, (_, i) => (Math.random() * 2 - 1) * (i < N * 0.6 ? 1 : 0.5)); let j = 0; for (let i = 0; i < d.length; i++) { const a = line[j]!, b = line[(j + 1) % N]!; d[i] = a * 0.6 * Math.exp((-i / sr) * 0.9); line[j] = (a * 0.52 + b * 0.48) * 0.9985; j = (j + 1) % N; } });
    }, () => {
    B.na = this.struck(0.5, [[352, 0.35, 12], [704, 0.4, 14], [1056, 0.26, 18], [1408, 0.12, 26]], 0.35, 500);
    B.tin = this.struck(0.8, [[352, 0.5, 6], [704, 0.2, 9], [1056, 0.08, 14]], 0.12, 400);
    B.ge = this.buf(0.8, (d, sr) => { let ph = 0; for (let i = 0; i < d.length; i++) { const t = i / sr; ph += (6.283 * (78 + 34 * (1 - Math.exp(-t * 9)) + 40 * Math.exp(-t * 60))) / sr; d[i] = Math.sin(ph) * Math.exp(-t * 6.4) * 0.95 + (Math.random() * 2 - 1) * Math.exp(-t * 320) * 0.22; } });
    B.ka = this.struck(0.12, [[420, 0.25, 70]], 0.6, 130, 0.45);
    B.boom = this.buf(1.1, (d, sr) => { let ph = 0, lp = 0; for (let i = 0; i < d.length; i++) { const t = i / sr; ph += (6.283 * (46 + 120 * Math.exp(-t * 16))) / sr; lp += (Math.random() * 2 - 1 - lp) * 0.2; d[i] = Math.tanh(Math.sin(ph) * 1.7 * Math.exp(-t * 5) + lp * 2.1 * Math.exp(-t * 7)) * 0.9; } });
    }, () => {
    B.match = this.buf(0.95, (d, sr) => { let lp = 0; for (let i = 0; i < d.length; i++) { const t = i / sr, n = Math.random() * 2 - 1; lp += (n - lp) * 0.5; const rasp = t < 0.16 ? (0.5 + 0.5 * Math.sin(t * 900)) * (t / 0.16) ** 0.5 : 0, burst = t > 0.14 ? Math.exp(-(t - 0.14) * 5.2) * Math.min(1, (t - 0.14) * 40) : 0; d[i] = (n - lp) * rasp * 0.75 + lp * burst * 1.15 + (Math.random() < 0.0011 ? n * 0.6 * burst : 0); } });
    B.pop = this.buf(0.35, (d, sr) => { for (let i = 0; i < d.length; i++) { const t = i / sr; d[i] = Math.sin(6.283 * (420 * t - 480 * t * t)) * Math.exp(-t * 20) * 0.7 + (Math.random() * 2 - 1) * Math.exp(-t * 200) * 0.7; } });
    B.cricket = this.buf(2.6, (d, sr) => { for (let i = 0; i < d.length; i++) { const t = i / sr, c = t % 1.3, on = c < 0.42 ? Math.max(0, Math.sin(c * 2 * Math.PI * 21)) ** 2 : 0; d[i] = Math.sin(6.283 * 4350 * t) * on * 0.5 * Math.sin((Math.min(c, 0.42) / 0.42) * Math.PI); } });
    }, () => {
    // one slow round of the tanpura: Pa, Sa, Sa, low Sa
    const sr = 22050, L = 7.2;
    B.tanpura = this.buf(L, (d) => {
      [[0, SA * 1.4983], [1.55, SA * 2], [3.1, SA * 2.003], [4.65, SA]].forEach(([at, f], q) => {
        for (let h = 1; h <= 15; h++) {
          const w = (6.28318 * f! * h) / sr, c = 2 * Math.cos(w); let y1 = Math.sin(-w), y2 = Math.sin(-2 * w); const peak = 0.05 + h * 0.055, a = 0.5 / h ** 0.72, len = Math.floor(5.6 * sr);
          for (let i = 0; i < len; i++) { const y = c * y1 - y2; y2 = y1; y1 = y; const t = i / sr, env = t < peak ? t / peak : Math.exp(-(t - peak) * (0.55 + h * 0.055)); d[(Math.floor(at! * sr) + i) % d.length]! += y * a * env * (1 + 0.35 * Math.sin(t * (2.1 + h * 0.37) + q)) * 0.17 * Math.min(1, (5.6 - t) * 2); }
        }
      });
    }, sr);
    }];
  }

  // ---------------------------------------------------------------- playing
  private hit(name: string, gain: number, rate = 1, pan = 0, when = 0, wet = 0.25, dest = this.fx): void {
    const c = this.ctx; if (!c || !this.bank[name] || gain < 0.004) return;
    const s = c.createBufferSource(), g = c.createGain();
    s.buffer = this.bank[name]!; s.playbackRate.value = rate; g.gain.value = gain;
    let node: AudioNode = g;
    if (pan && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = Math.max(-0.8, Math.min(0.8, pan)); g.connect(p); node = p; }
    s.connect(g); node.connect(dest);
    if (wet && dest.gain.value > 0.001) { const w = c.createGain(); w.gain.value = wet * dest.gain.value; node.connect(w); w.connect(this.room); }
    s.start(c.currentTime + when);
  }
  private gate(key: string, gap: number): boolean { const t = this.ctx?.currentTime ?? 0; if (t - (this.last[key] ?? -9) < gap) return false; this.last[key] = t; return true; }

  clack(v: number, x: number, heavy: boolean): void { const k = Math.min(1, v / 430); if (k < 0.012 || !this.gate(heavy ? 'big' : 'coin', heavy ? 0.012 : 0.017)) return; this.hit((heavy ? 'big' : 'coin') + Math.floor(Math.random() * 4), 0.1 + 0.85 * k ** 0.8, 0.94 + Math.random() * 0.12, x / 50); }
  peg(v: number, x: number): void { if (this.gate('peg', 0.03)) this.hit('peg', Math.min(0.5, 0.06 + v / 700), 1, x / 50, 0, 0.5); }
  rail(v: number, x: number): void { const k = Math.min(1, v / 430); if (k > 0.02 && this.gate('rail', 0.022)) this.hit('rail', 0.12 + 0.8 * k, 0.92 + Math.random() * 0.18, x / 50); }
  flick(p: number): void { this.hit('flick', 0.35 + 0.6 * p, 0.9 + p * 0.25); if (p > 0.7) this.hit('ka', 0.4 * p, 0.8); }
  sliding(total: number): void { const c = this.ctx; if (!c) return; const k = Math.min(1, total / 900); this.slideGain.gain.setTargetAtTime(k * 0.17, c.currentTime, 0.03); this.slideTone.frequency.setTargetAtTime(500 + k * 1500, c.currentTime, 0.05); }
  hole(x: number, order: number, queen: boolean): void { this.hit('hole', 0.9, 0.95 + Math.random() * 0.1, x / 50, 0, 0.35); this.hit('net', 0.42, 1, x / 50, 0.04); this.bowl(order + (queen ? 3 : 0), 0.42, 0.07); if (queen) { this.bowl(5, 0.3, 0.16); this.bowl(7, 0.3, 0.25); } }
  bowl(step: number, gain = 0.4, when = 0): void { this.hit('bowl', gain, (degree(step + 10) / 1000), 0, when, 0.55); }
  tick(i: number): void { this.bowl(Math.min(12, i), 0.24); }
  times(k: number): void { this.hit('na', 0.7, 1); this.hit('ge', 0.75, 1.05); this.bowl(5 + Math.min(5, k), 0.42, 0.02); this.bowl(8 + Math.min(5, k), 0.34, 0.07); }
  slam(k: number): void { this.hit('ge', 0.6 + 0.4 * k, 0.9); this.hit('ka', 0.6, 0.9); if (k > 0.6) this.hit('boom', 0.35 * k, 1.2); }
  boom(): void { this.hit('boom', 1, 0.95 + Math.random() * 0.1, 0, 0, 0.6); }
  match(): void { this.hit('match', 0.8, 0.95 + Math.random() * 0.1, 0, 0, 0.3); }
  land(): void { if (this.gate('land', 0.018)) this.hit('coin' + Math.floor(Math.random() * 4), 0.16 + Math.random() * 0.08, 0.7 + Math.random() * 0.15); }
  anna(i = 0): void { this.hit('peg', 0.16, 1.35 + i * 0.05, 0, 0, 0.3); this.hit('coin1', 0.22, 1.5 + i * 0.04); }
  tap(): void { this.hit('coin2', 0.24, 0.8); }
  deal(): void { for (let i = 0; i < 6; i++) this.hit('ka', 0.22, 1.2 + i * 0.05, 0, i * 0.045); }
  no(): void { this.hit('ka', 0.6, 0.6); this.hit('rail', 0.3, 0.7, 0, 0.05); }
  foul(): void { this.hit('ge', 0.8, 0.62); this.hit('ge', 0.7, 0.5, 0, 0.16); this.hit('hole', 0.5, 0.7); }
  dark(): void { this.hit('pop', 0.8, 0.8); }
  win(big: boolean): void { this.match(); (big ? [0, 2, 3, 5, 7, 8, 10, 12] : [0, 2, 3, 5, 7]).forEach((n, i) => { this.bowl(n, 0.4, 0.22 + i * 0.085); if (i % 2 === 0) this.hit('na', 0.4, 1, 0, 0.22 + i * 0.085); }); this.hit('ge', 0.8, 1, 0, 0.22); this.hit('ge', 0.9, 1.1, 0, big ? 0.9 : 0.65); }
  lose(): void { this.hit('pop', 0.9, 0.7); [5, 3, 2, 0].forEach((n, i) => this.hit('pluck', 0.4, degree(n + 5) / 440, 0, 0.35 + i * 0.24, 0.6)); this.hit('boom', 0.35, 0.6, 0, 0.1); }
  reveal(): void { this.match(); [3, 5, 7, 10].forEach((n, i) => this.bowl(n, 0.36, 0.3 + i * 0.09)); }
  boss(): void { [0, 0.24, 0.42].forEach((t, i) => { this.hit('ge', 0.9, 0.7 - i * 0.06, 0, t); this.hit('na', 0.4, 0.75, 0, t); }); this.hit('boom', 0.5, 0.7, 0, 0.62); }

  // ---------------------------------------------------------------- the music
  play(m: Mood): void {
    const was = this.mood; this.mood = m;
    const c = this.ctx; if (!c) return;
    if (m === 'off') { clearInterval(this.timer); this.timer = 0; if (this.drone) { this.drone.g.gain.setTargetAtTime(0, c.currentTime, 0.4); this.drone.src.stop(c.currentTime + 2); this.drone = null; } return; }
    if (!this.bank.tanpura) return;
    if (!this.drone) {
      const src = c.createBufferSource(), g = c.createGain(); src.buffer = this.bank.tanpura!; src.loop = true; g.gain.value = 0; src.connect(g); g.connect(this.tune); src.start(); this.drone = { src, g };
      const k = c.createBufferSource(), kg = c.createGain(); k.buffer = this.bank.cricket!; k.loop = true; kg.gain.value = 0.018; k.connect(kg); kg.connect(this.tune); k.start();
    }
    this.drone.g.gain.setTargetAtTime(m === 'boss' ? 0.5 : m === 'board' ? 0.42 : 0.58, c.currentTime, 0.8);
    if (!this.timer) { this.next = c.currentTime + 0.3; this.beat = 0; this.timer = window.setInterval(() => this.pump(), 90); }
    if (was !== m && (m === 'boss') !== (was === 'boss')) this.beat = 0;
  }
  private pump(): void { const c = this.ctx; if (!c || this.hush) return; if (this.next < c.currentTime - 0.5) this.next = c.currentTime + 0.1; while (this.next < c.currentTime + 0.28) { this.step(this.next - c.currentTime); this.next += this.mood === 'boss' ? 0.142 : 0.176; } }
  /** sixteen steps to a round of keherwa; melodies change every other round */
  step(when: number): void {
    const s = this.beat % 16, round = Math.floor(this.beat / 16), m = this.mood; this.beat++;
    const dr = (n: string, g: number, r = 1) => this.hit(n, g * (0.85 + Math.random() * 0.3), r, 0, when + Math.random() * 0.006, 0.18, this.tune);
    if (m === 'board' || m === 'boss') {
      const loud = m === 'boss' ? 1.15 : 0.8;
      if (s === 0) { dr('na', 0.42 * loud); dr('ge', 0.62 * loud); } if (s === 2) dr('ge', 0.34 * loud, 1.12); if (s === 4) dr('na', 0.36 * loud); if (s === 6) dr('tin', 0.34 * loud);
      if (s === 8) dr('na', 0.38 * loud); if (s === 10) dr('ka', 0.3 * loud); if (s === 12) { dr('tin', 0.34 * loud); dr('ge', 0.5 * loud, 0.94); } if (s === 14) dr('na', 0.32 * loud);
      if (m === 'boss' && s % 2 && Math.random() < 0.55) dr('ka', 0.2); if (m === 'board' && round % 4 === 3 && s > 11 && s % 2) dr('na', 0.22, 1.06);
    }
    if (s === 0 && round % 2 === 0 && Math.random() < 0.6) { let n = Math.floor(Math.random() * 4); this.phrase = Array.from({ length: 5 + Math.floor(Math.random() * 3) }, () => (n = Math.max(-1, Math.min(8, n + [-2, -1, -1, 1, 1, 2][Math.floor(Math.random() * 6)]!)))); }
    const quiet = m === 'title' || m === 'stall', on = round % 4 !== 3;
    if (on && s % (quiet ? 3 : 2) === 0) { const i = Math.floor(s / (quiet ? 3 : 2)), n = this.phrase[i]; if (n !== undefined && !(round % 2 && i % 2)) this.hit('pluck', (quiet ? 0.3 : 0.2) * (i ? 1 : 1.25), degree(n + 5) / 440, (i % 2 ? 1 : -1) * 0.25, when, 0.75, this.tune); }
    if (quiet && round % 4 === 3 && s % 5 === 0) this.flute(degree((this.phrase[s / 5] ?? 0) + 5), when, s === 15 ? 1.4 : 0.8);
  }
  private flute(f: number, when: number, dur: number): void {
    const c = this.ctx!, t = c.currentTime + when, o = c.createOscillator(), h = c.createOscillator(), g = c.createGain(), hg = c.createGain(), v = c.createOscillator(), vg = c.createGain();
    o.type = 'sine'; h.type = 'triangle'; o.frequency.setValueAtTime(f * 0.965, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.09); h.frequency.setValueAtTime(f * 0.965, t); h.frequency.exponentialRampToValueAtTime(f, t + 0.09);
    v.frequency.value = 5.1; vg.gain.value = f * 0.007; v.connect(vg); vg.connect(o.frequency); vg.connect(h.frequency); hg.gain.value = 0.22;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.15, t + 0.12); g.gain.setTargetAtTime(0.0001, t + dur * 0.7, dur * 0.22);
    o.connect(g); h.connect(hg); hg.connect(g); g.connect(this.tune); const w = c.createGain(); w.gain.value = 0.5 * this.tune.gain.value; g.connect(w); w.connect(this.room);
    for (const n of [o, h, v]) { n.start(t); n.stop(t + dur * 2.2); }
  }
}
