import { RULES, other, type Duel, type Side } from '../core/duel';
import { ACTS, BOSS, CHARM, CHARMS, NIGHTS, POWDER, POWDERS, POWDER_PRICE, PRIVILEGE, SKINS, STRIKER, STRIKERS, type Skin } from '../core/content';
import { BOARDS, type Run, type TallyItem } from '../core/run';
import { isOpen, nameOf, textOf, type Profile, type Shelf } from '../core/profile';
import { BOARD_LOOKS } from '../view/theme';
import { labelArt } from './labels';

export const $ = <T extends Element = HTMLElement>(q: string, root: ParentNode = document): T => root.querySelector(q) as T;
const $$ = <T extends Element = HTMLElement>(q: string, root: ParentNode = document): T[] => [...root.querySelectorAll(q)] as T[];
export const num = (n: number): string => (n >= 1e12 ? `${(n / 1e12).toFixed(2)}T` : n >= 1e9 ? `${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : (Number.isInteger(n) ? n : Math.round(n * 100) / 100).toLocaleString('en-US'));
const anna = '<i class="anna"></i>';
const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');
const RARE = { common: 'Common', uncommon: 'Uncommon', rare: 'Rare' } as const;
const WORDS = ['', '', 'Double', 'Triple', 'Four in one', 'Five in one', 'Six in one', 'Seven in one', 'Eight in one'];
export const comboWord = (n: number): string => WORDS[n] ?? `${n} in one`;

export function swatch(id: Skin): string {
  const k = BOARD_LOOKS[id];
  return `<span class="swatch"><svg viewBox="0 0 100 100" style="display:block"><rect width="100" height="100" fill="${hex(k.frame)}"/><rect x="11" y="11" width="78" height="78" fill="${hex(k.light)}"/><path d="M11 89L89 11V89Z" fill="${hex(k.dark)}" opacity=".45"/>${[[20, 20], [80, 20], [20, 80], [80, 80]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="7.5" fill="#120a08"/>`).join('')}<circle cx="50" cy="50" r="19" fill="none" stroke="${hex(k.ink)}" stroke-width="3"/><circle cx="50" cy="50" r="11" fill="${hex(k.accent)}"/><circle cx="50" cy="50" r="4.5" fill="${hex(k.gold)}"/></svg></span>`;
}

export type StrikerArt = (id: string) => string;
export function tokenArt(key: string, disc: StrikerArt): string {
  const [k, id] = key.split(':') as [Shelf, string];
  if (k === 'striker') return `<img class="disc" alt="" src="${disc(id)}">`;
  if (k === 'skin') return swatch(id as Skin);
  return `<span class="lbl${k === 'powder' ? ' round' : ''}">${labelArt(id, k)}</span>`;
}

export interface Sheet { el: HTMLElement; close(): void; closed: boolean }

export class UI {
  app = $('#app'); hud = $('#hud'); table = $('#duel'); pops = $('#pops'); tipEl = $('#tip'); sheets = $('#sheets');
  disc: StrikerArt = () => '';
  onTap: () => void = () => {};
  private tipTimer = 0;
  private scoreNow = 0; private scoreTo = 0; private scoreT = 1; private scoreFrom = 0; private target = 1;
  /** true while the player is on the keyboard, so focus rings only show for them */
  typing = false;
  /** no room under the board, so hints go to its far rail */
  tight = false;
  private stack: { s: Sheet; back: Element | null }[] = [];

  constructor() {
    window.addEventListener('keydown', () => { this.typing = true; }, true); window.addEventListener('pointerdown', () => { this.typing = false; }, true);
    // tab stays inside the open sheet, enter presses its main button, escape reaches it from anywhere
    window.addEventListener('keydown', (e) => {
      const top = this.stack[this.stack.length - 1]?.s; if (!top) return;
      if (e.key === 'Escape') { if (!top.el.contains(document.activeElement)) top.el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); return; }
      if (e.key !== 'Tab' && e.key !== 'Enter') return;
      const f = $$('button:not([disabled]),input,select,a[href]', top.el).filter((b) => b.offsetParent !== null), i = f.indexOf(document.activeElement as HTMLElement), first = f.findIndex((b) => b.dataset.first !== undefined);
      if (!f.length || (e.key === 'Enter' && (i >= 0 || first < 0))) return;
      e.preventDefault();
      if (e.key === 'Enter') { if (!e.repeat) f[first]!.click(); return; }
      f[i < 0 ? Math.max(0, first) : e.shiftKey ? (i + f.length - 1) % f.length : (i + 1) % f.length]!.focus();
    });
  }

  // ---------------------------------------------------------------- layout
  layout(w: number, h: number): void { this.app.dataset.layout = w / h < 0.92 ? 'tall' : 'wide'; if (w / h >= 0.92 && h < 540) this.app.dataset.short = '1'; else delete this.app.dataset.short; this.app.style.setProperty('--z', Math.max(1, Math.min(2, w / 1366, h / 768)).toFixed(3)); }
  /** whichever set of panels is up */
  get deck(): HTMLElement { return this.table.hidden ? this.hud : this.table; }
  insets(w: number, h: number): { top: number; right: number; bottom: number; left: number } {
    const deck = this.deck; if (deck.hidden) return { top: 0, right: 0, bottom: 0, left: 0 };
    const a = $('.a', deck).getBoundingClientRect(), b = $('.b', deck).getBoundingClientRect(), g = this.app.dataset.short ? 6 : 14;
    return this.app.dataset.layout === 'tall' ? { top: a.bottom - 6, bottom: h - b.top - 4, left: 0, right: 0 } : { left: a.right + g, right: w - b.left + g, top: g, bottom: g };
  }

  // ---------------------------------------------------------------- the scoreboard
  board(run: Run): void {
    const s = run.s, b = s.board, act = ACTS[run.act]!, st = s.stage % 3;
    $('.act', this.hud).textContent = s.stage < BOARDS ? act.name : `Extra time ${s.stage - BOARDS + 1}`;
    $('.pips', this.hud).innerHTML = [0, 1, 2].map((i) => `<i class="${i < st ? 'done' : i === st ? 'now' : ''}${i === 2 ? ' boss' : ''}"></i>`).join('');
    const id = b.bosses[0];
    $('.rule', this.hud).innerHTML = id ? `<b>${BOSS[id]!.name}</b>${b.bosses.length > 1 ? b.bosses.slice(1).map((q) => BOSS[q]!.rule).join(' ') : BOSS[id]!.rule}` : '';
    this.target = b.target;
    this.setScore(b.score);
    $('.of', this.hud).textContent = `of ${num(b.target)}`; this.fitRow();
    this.calc(0, 1 + b.streak, true); this.streak(b.streak); this.shots(run); this.purse(s.annas); this.shelf(run);
  }
  shelf(run: Run): void {
    const s = run.s, mini = (id: string, kind: 'charm' | 'powder', i: number, extra = '') => `<button class="mini" data-${kind}="${i}" aria-label="${kind === 'charm' ? CHARM[id]!.name : POWDER[id]!.name}"><span class="lbl">${labelArt(id, kind)}${extra}</span></button>`;
    const c = s.charms.map((k, i) => { const f = CHARM[k.id]!.counter; return mini(k.id, 'charm', i, f ? `<em>${f(k.n)}</em>` : ''); });
    while (c.length < run.charmSlots) c.push('<span class="mini slot"></span>');
    const p = s.powders.map((k, i) => mini(k, 'powder', i));
    while (p.length < run.powderSlots) p.push('<span class="mini slot"></span>');
    const n = c.length + p.length, el = $('.shelf', this.hud);
    $('.charms', el).innerHTML = c.join(''); $('.powders', el).innerHTML = p.join('');
    if (this.app.dataset.layout === 'tall') { const room = this.app.clientWidth - 28 - 12 - (n - 2) * 7; el.style.setProperty('--mini', `${Math.min(this.app.clientWidth > 600 ? 76 : 56, Math.floor(room / n))}px`); } else el.style.removeProperty('--mini');
  }
  counters(run: Run): void { run.s.charms.forEach((k, i) => { const f = CHARM[k.id]!.counter, em = $(`[data-charm="${i}"] em`, this.hud); if (f && em && em.textContent !== f(k.n)) { em.textContent = f(k.n); this.bump(em); } }); }
  ready(run: Run): void { const n = run.board.next; $$('[data-powder]', this.hud).forEach((b) => b.classList.remove('ready')); $('.shots', this.hud).dataset.next = Object.keys(n).join(' '); }
  shots(run: Run): void {
    const b = run.board, n = b.shotsLeft, total = Math.max(n + b.shotsTaken, n);
    const el = $('.shots', this.hud), show = Math.min(9, total), left = Math.min(n, show);
    el.innerHTML = Array.from({ length: show }, (_, i) => `<i class="${i < left ? '' : 'gone'}"></i>`).join('');
    el.classList.toggle('last', n === 1);
    el.setAttribute('aria-label', `${n} shots left`);
  }
  purse(n: number): void { const e = $('.purse span', this.hud); if (e.textContent !== num(n)) { e.textContent = num(n); this.bump(e.parentElement!); } }
  calc(pts: number, mult: number, idle = false): void {
    const c = $('.calc', this.hud), p = $('.pts', c), m = $('.mult', c), a = num(pts), b = num(mult);
    c.classList.toggle('idle', idle);
    if (p.textContent !== a) { p.textContent = a; if (!idle) this.bump(p); }
    if (m.textContent !== b) { m.textContent = b; if (!idle) this.bump(m); }
    this.fitRow();
  }
  streak(n: number): void { $('.streak', this.hud).textContent = n > 0 ? `Streak ${n}` : ''; }
  hot(slot: number): void { const e = $(`[data-charm="${slot}"]`, this.hud); if (!e) return; e.classList.remove('hot'); void e.offsetWidth; e.classList.add('hot'); }
  bump(e: Element): void { e.classList.remove('bump'); void (e as HTMLElement).offsetWidth; e.classList.add('bump'); }
  private fitKey = '';
  /** On a phone the score and the sum share one line. Both shrink together once the numbers get long. */
  private fitRow(): void {
    const a = $('.a', this.hud), wide = this.app.dataset.layout !== 'tall', c = $('.calc', a), score = $('.score', a), was = score.textContent;
    const key = wide ? '' : [num(this.scoreTo), $('.of', a).textContent, c.textContent, a.clientWidth].join('|').replace(/\d/g, '0');
    if (key === this.fitKey) return;
    this.fitKey = key; a.style.setProperty('--k', '1');
    if (wide) return;
    score.textContent = num(this.scoreTo);
    a.style.setProperty('--k', Math.min(1, (a.clientWidth - 48) / ($('.nums', a).offsetWidth + c.offsetWidth)).toFixed(3));
    score.textContent = was;
  }
  private setScore(n: number): void { this.scoreNow = this.scoreTo = this.scoreFrom = n; this.scoreT = 1; this.paint(); this.fitRow(); }
  score(n: number): void { this.scoreFrom = this.scoreNow; this.scoreTo = n; this.scoreT = 0; this.fitRow(); this.bump($('.score', this.hud)); }
  private paint(): void {
    const k = Math.min(1, this.scoreNow / this.target), m = $('.match', this.hud), b = $('.burn', m);
    $('.score', this.hud).textContent = num(Math.round(this.scoreNow));
    b.style.width = `${k * 100}%`; b.classList.toggle('on', k > 0 && k < 1);
    m.classList.toggle('lit', this.scoreNow >= this.target);
    m.setAttribute('aria-valuenow', String(Math.round(this.scoreNow))); m.setAttribute('aria-valuemax', String(this.target));
  }
  setDisc(id: string): void { this.app.style.setProperty('--disc', `url(${this.disc(id)})`); }
  slider(k: number): void { if (this.app.dataset.layout !== 'tall') return; const s = $<HTMLElement>('.slide i', this.deck); s.style.left = `calc(22px + (100% - 44px) * ${((k + 1) / 2).toFixed(4)})`; }
  private seatKey = '';
  /** The two players' plates. On a phone the near plate belongs to whoever sits at the bottom of the screen. */
  seats(d: Duel, o: { names: [string, string]; near: Side; say: string }): void {
    const tall = this.app.dataset.layout === 'tall', order: [Side, Side] = tall ? [other(o.near), o.near] : [0, 1], s = d.s, live = s.phase === 'aim' || d.phase === 'moving';
    const html = order.map((p) => {
      const k = d.color(p), left = d.left(p), q = s.queen === p, up = s.queen === 'up' && s.turn === p, owes = s.owes[p];
      return `<div class="plate${live && s.turn === p ? ' on' : ''}"><div class="who"><i class="man ${k}"></i><b>${o.names[p]}</b>${s.to > 1 ? `<span class="tot">${s.pts[p]}</span>` : ''}</div><div class="tray" role="img" aria-label="${RULES.coins - left} of ${RULES.coins} ${k} coins sunk${q ? ', and the queen' : ''}">${Array.from({ length: RULES.coins }, (_, i) => `<i class="man ${i < RULES.coins - left ? k : 'none'}"></i>`).join('')}<i class="man ${q || up ? 'queen' : 'none'}${up ? ' wait' : ''}"></i></div><p class="owe">${owes ? `Owes ${owes}` : s.fouls[p] ? 'One foul down' : ''}</p></div>`;
    });
    const key = html.join('|') + o.say; if (key === this.seatKey) return; this.seatKey = key;
    $$('.seat', this.table).forEach((e, i) => { e.innerHTML = html[i]!; }); $('.say', this.table).textContent = o.say;
  }
  private handEl: HTMLElement | null = null;
  hand(x: number, y: number, on: boolean): void {
    if (!on) { if (this.handEl) this.handEl.style.opacity = '0'; return; }
    if (!this.handEl) { this.handEl = document.createElement('div'); this.handEl.className = 'hand'; this.handEl.innerHTML = '<svg viewBox="0 0 60 70"><path d="M22 8a6 6 0 0 1 12 0v22l3-1a5 5 0 0 1 6 3 5 5 0 0 1 7 3 5 5 0 0 1 6 5v12c0 9-6 16-16 16h-6c-6 0-10-3-13-8L8 44c-3-5 3-10 8-6l6 6Z" fill="#fff6e4" stroke="#1a1210" stroke-width="3.4" stroke-linejoin="round"/></svg>'; this.app.append(this.handEl); }
    this.handEl.style.opacity = '1'; this.handEl.style.transform = `translate(${x - 14}px,${y - 4}px)`;
  }
  tick(dt: number): void { if (this.scoreT < 1) { this.scoreT = Math.min(1, this.scoreT + dt / 0.5); this.scoreNow = this.scoreFrom + (this.scoreTo - this.scoreFrom) * (1 - (1 - this.scoreT) ** 3); this.paint(); } }

  // ---------------------------------------------------------------- flying words
  pop(x: number, y: number, text: string, cls = '', sec = 1): void {
    const e = document.createElement('span'), pad = cls.includes('huge') ? 110 : 40;
    e.className = `pop ${cls}`; e.textContent = text;
    e.style.setProperty('--x', `${Math.max(pad, Math.min(this.app.clientWidth - pad, x)).toFixed(1)}px`); e.style.setProperty('--y', `${Math.max(40, y).toFixed(1)}px`); e.style.setProperty('--d', `${sec}s`);
    this.pops.append(e);
    setTimeout(() => e.remove(), sec * 1000 + 60);
    while (this.pops.childElementCount > 26) this.pops.firstElementChild!.remove();
  }
  /** clears big words off the board so the next one can be read */
  hush(): void { for (const e of this.pops.querySelectorAll('.big,.huge')) e.remove(); }
  popAt(el: Element | null, text: string, cls = ''): void { if (!el) return; const r = el.getBoundingClientRect(); this.pop(r.left + r.width / 2, r.top + (this.app.dataset.layout === 'tall' ? -6 : r.height / 2), text, cls, 0.8); }
  tallyPop(it: TallyItem): void {
    const t = it.times ? `×${num(it.times)}` : it.pts && it.add ? `+${num(it.pts)}, +${num(it.add)}` : it.add ? `+${num(it.add)} mult` : it.pts ? `+${num(it.pts)}` : it.annas ? `+${it.annas}` : '';
    const at = it.slot >= 0 ? $(`[data-charm="${it.slot}"]`, this.hud) : $('.mult', this.hud);
    if (t) this.popAt(at, it.why === 'cover' ? `Queen ${t}` : it.why === 'critic' ? `Critic ${t}` : t, it.times ? 'pink' : it.annas && !it.pts && !it.add ? 'white' : '');
  }
  tip(text: string, ms = 4200, high = false): void { clearTimeout(this.tipTimer); this.tipEl.classList.toggle('high', (high || this.tight) && !this.busy); this.tipEl.classList.toggle('over', this.busy); this.tipEl.textContent = text; this.tipEl.classList.add('on'); this.tipTimer = window.setTimeout(() => this.tipEl.classList.remove('on'), ms); }
  untip(): void { clearTimeout(this.tipTimer); this.tipEl.classList.remove('on'); }

  // ---------------------------------------------------------------- sheets
  get busy(): boolean { return this.stack.length > 0; }
  open(html: string, cls = '', act?: (name: string, el: HTMLElement) => void, esc?: string): Sheet {
    const el = document.createElement('div'), born = performance.now();
    el.className = `sheet ${cls.includes('title') ? 'title' : ''}`;
    el.innerHTML = cls.includes('title') ? html : `<div class="box ${cls}" role="dialog" aria-modal="true" tabindex="-1">${html}</div>`;
    const s: Sheet = { el, closed: false, close: () => { if (s.closed) return; s.closed = true; const i = this.stack.findIndex((k) => k.s === s), was = this.stack[i]?.back; this.stack.splice(i, 1); el.classList.add('bye'); el.inert = true; setTimeout(() => el.remove(), 170); if (this.typing && was instanceof HTMLElement && was.isConnected) was.focus({ preventScroll: true }); } };
    el.addEventListener('click', (e) => { const b = (e.target as Element).closest<HTMLElement>('[data-act]'); if (!b || s.closed || performance.now() - born < (this.typing ? 420 : 220) || b.hasAttribute('disabled')) return; this.onTap(); act?.(b.dataset.act!, b); });
    el.addEventListener('keydown', (e) => { if (e.key === 'Escape' && esc && !s.closed) { e.stopPropagation(); act?.(esc, el); } });
    this.untip();
    this.stack.push({ s, back: document.activeElement });
    this.sheets.append(el);
    const f = (this.typing ? $('[data-first]', el) : null) ?? $('.box', el);
    if (f) f.focus({ preventScroll: true }); else (document.activeElement as HTMLElement | null)?.blur?.();
    return s;
  }
  ask(html: string, cls = '', esc?: string): Promise<string> { return new Promise((res) => { const s = this.open(html, cls, (a) => { s.close(); res(a); }, esc); }); }
  clear(): void { for (const k of this.stack.slice()) k.s.close(); }

  boss(run: Run): Promise<string> {
    const b = run.board, id = b.bosses[0]!, d = BOSS[id]!;
    const rule = b.bosses.length > 1 ? `<p class="txt">He has watched you all night. He plays with two old tricks.</p><ul>${b.bosses.slice(1).map((q) => `<li><b>${BOSS[q]!.name}</b><br>${BOSS[q]!.rule}</li>`).join('')}</ul>` : `<p class="txt">${d.rule}</p>`;
    return this.ask(`<span class="lbl">${labelArt(id, 'boss')}</span><h2>${d.name}</h2>${rule}<div class="row"><button class="btn" data-act="go" data-first>Play for ${num(b.target)}</button></div>`, 'boss');
  }
  won(run: Run): Promise<string> {
    const pay = run.board.pay ?? [], sum = pay.reduce((a, l) => a + l.n, 0), first = run.s.stage === BOARDS - 1 && !run.s.endless;
    return this.ask(`<h2>The match is lit</h2><p class="lead">You scored ${num(run.board.score)} of ${num(run.board.target)}. Best shot ${num(run.board.best)}.</p><ul class="pay">${pay.map((l, i) => `<li style="animation-delay:${0.12 + i * 0.12}s"><span>${l.label}</span><span>${l.n} ${anna}</span></li>`).join('')}<li style="animation-delay:${0.16 + pay.length * 0.12}s"><span>Winnings</span><span>${sum} ${anna}</span></li></ul><div class="row"><button class="btn" data-act="go" data-first>${first ? 'Finish the night' : 'Take the winnings'}</button></div>`, '');
  }
  privilege(run: Run): Promise<string> {
    return this.ask(`<h2>The house owes you one</h2><p class="lead">Pick a privilege. It lasts all night.</p><div class="trio">${run.s.offer!.map((id, i) => `<button class="card" data-act="${i}"><span class="lbl">${labelArt(id, 'privilege')}</span><span class="name">${PRIVILEGE[id]!.name}</span><span class="txt">${PRIVILEGE[id]!.text}</span></button>`).join('')}</div>`, 'end');
  }
  look(kind: 'charm' | 'powder', id: string, o: { sell?: number; use?: boolean; n?: number } = {}): Promise<string> {
    const d = kind === 'charm' ? CHARM[id]! : POWDER[id]!, f = kind === 'charm' ? CHARM[id]!.counter : undefined;
    return this.ask(`<button class="close" data-act="close" aria-label="Close">×</button><span class="lbl${kind === 'powder' ? ' round' : ''}">${labelArt(id, kind)}</span><h2>${d.name}</h2><p class="kind">${kind === 'charm' ? `${RARE[CHARM[id]!.rarity]} charm` : 'Powder, used once'}${f && o.n !== undefined ? `, now ${f(o.n)}` : ''}</p><p class="txt">${d.text}</p><div class="row">${o.sell !== undefined ? `<button class="btn alt" data-act="sell">Sell for ${o.sell} ${anna}</button>` : ''}${kind === 'powder' && o.use !== undefined ? `<button class="btn" data-act="use" data-first ${o.use ? '' : 'disabled'}>${o.use ? 'Use it now' : 'Not now'}</button>` : ''}${o.sell === undefined && o.use === undefined ? '<button class="btn" data-act="close" data-first>Close</button>' : ''}</div>`, 'look', 'close');
  }
  token(key: string, open: boolean, extra = '', act = ''): Promise<string> {
    const [k, id] = key.split(':') as [Shelf, string], kind = k === 'charm' ? `${RARE[CHARM[id]!.rarity]} charm` : k === 'powder' ? 'Powder, used once' : k === 'striker' ? 'Striker' : 'Board';
    return this.ask(`<button class="close" data-act="close" aria-label="Close">×</button>${tokenArt(key, this.disc)}<h2>${open ? nameOf(key) : 'Not found yet'}</h2><p class="kind">${kind}</p><p class="txt">${open ? textOf(key) : 'Finish more nights to open this one.'}</p>${extra}<div class="row">${open && act ? `<button class="btn" data-act="pick" data-first>${act}</button>` : '<button class="btn" data-act="close" data-first>Close</button>'}</div>`, 'look', 'close');
  }

  // ---------------------------------------------------------------- the stall
  goods(run: Run): string {
    const s = run.s, shop = s.shop!;
    const big = shop.charms.map((id, i) => { if (!id) return '<div class="card gone"></div>'; const d = CHARM[id]!, c = run.charmPrice(id); return `<div class="card" data-id="${id}"><span class="lbl">${labelArt(id)}</span><span class="name">${d.name}</span><span class="kind ${d.rarity}">${RARE[d.rarity]}</span><span class="txt">${d.text}</span><button class="btn buy${s.annas < c || s.charms.length >= run.charmSlots ? ' off' : ''}" data-act="charm:${i}" aria-label="Buy ${d.name} for ${c} annas">${c} ${anna}</button></div>`; }).join('');
    const small = shop.powders.map((id, i) => { if (!id) return '<div class="card gone"></div>'; const d = POWDER[id]!; return `<div class="card" data-id="${id}"><span class="lbl">${labelArt(id, 'powder')}</span><span class="name">${d.name}</span><span class="txt">${d.text}</span><button class="btn buy${s.annas < POWDER_PRICE || s.powders.length >= run.powderSlots ? ' off' : ''}" data-act="powder:${i}" aria-label="Buy ${d.name} for ${POWDER_PRICE} annas">${POWDER_PRICE} ${anna}</button></div>`; }).join('');
    return `<div class="goods big" style="--n:${shop.charms.length}">${big}</div><div class="goods small">${small}</div>`;
  }
  own(run: Run): string {
    const s = run.s, c = s.charms.map((k, i) => `<button class="mini" data-act="own:${i}" aria-label="${CHARM[k.id]!.name}, tap to sell"><span class="lbl">${labelArt(k.id)}${CHARM[k.id]!.counter ? `<em>${CHARM[k.id]!.counter!(k.n)}</em>` : ''}</span></button>`), p = s.powders.map((k, i) => `<button class="mini" data-act="hold:${i}" aria-label="${POWDER[k]!.name}"><span class="lbl" style="border-radius:50%;overflow:hidden">${labelArt(k, 'powder')}</span></button>`);
    for (let i = c.length; i < run.charmSlots; i++) c.push('<span class="mini slot"></span>');
    return c.join('') + p.join('');
  }
  stall(run: Run, act: (a: string, el: HTMLElement) => void): Sheet {
    const st = run.s.stage + 1, boss = run.bossesFor(st);
    return this.open(`<header><h2>Matchbox stall</h2><span class="cash"></span><button class="stop" data-act="menu" aria-label="Pause"><i></i><i></i></button></header><div class="wares"></div><aside><h3 class="have"></h3><div class="own"></div><p class="next">${st % 3 === 0 && st < BOARDS ? `Next, the ${ACTS[Math.min(3, st / 3)]!.name}` : `Next, board ${st + 1}`}: score ${num(run.targetFor(st))}${boss.length ? ` against ${BOSS[boss[0]!]!.name}` : ''}.</p><footer><button class="btn alt" data-act="roll"></button><button class="btn pink" data-act="next">Next board</button></footer></aside>`, 'stall shop', act);
  }
  restock(s: Sheet, run: Run, wares: boolean): void {
    if (wares) $('.wares', s.el).innerHTML = this.goods(run);
    else for (const b of $$<HTMLElement>('.wares .buy', s.el)) { const [k, i] = b.dataset.act!.split(':'), id = k === 'charm' ? run.s.shop!.charms[Number(i)] : run.s.shop!.powders[Number(i)]; if (!id) continue; b.classList.toggle('off', k === 'charm' ? run.s.annas < run.charmPrice(id) || run.s.charms.length >= run.charmSlots : run.s.annas < POWDER_PRICE || run.s.powders.length >= run.powderSlots); }
    const cash = $('.cash', s.el), t = `${num(run.s.annas)} ${anna}`; if (cash.innerHTML !== t) { cash.innerHTML = t; this.bump(cash); }
    $('.have', s.el).textContent = `Your shelf, ${run.s.charms.length} of ${run.charmSlots}`;
    $('.own', s.el).innerHTML = this.own(run);
    const r = $('[data-act=roll]', s.el), c = run.rerollPrice(); r.innerHTML = c ? `New stock ${c} ${anna}` : 'New stock, free'; r.classList.toggle('off', run.s.annas < c);
  }

  // ---------------------------------------------------------------- endings
  ended(o: { run: Run; won: boolean; opened: string[]; newNight: number; records: string[]; duster: boolean; daily: string; streak: number }): Promise<string> {
    const s = o.run.s, b = s.board, head = o.won ? 'You beat the house' : 'The lamp goes out';
    const lead = o.won ? (o.newNight ? `Night ${o.newNight} is open. ${NIGHTS[o.newNight - 1]}` : 'The Old Master nods, and pays for your tea.') : `You needed ${num(Math.max(0, b.target - b.score))} more on board ${s.stage + 1}.`;
    const stats: [string, string][] = [[String(o.won ? Math.max(BOARDS, s.stage) : s.stage), 'boards won'], [num(s.stats.bestShot), 'best shot'], [num(s.stats.sunk), 'coins sunk'], [num(s.stats.total), 'total score']];
    return this.ask(`<h2>${head}</h2><p class="lead">${lead}</p>${o.records.length ? `<p class="lead"><b>New record:</b> ${o.records.join(', ').toLowerCase()}.</p>` : ''}${o.daily && o.streak > 1 ? `<p class="lead">${o.streak} days in a row.</p>` : ''}<div class="tally">${stats.map(([n, l]) => `<div><b>${n}</b>${l}</div>`).join('')}</div>${o.opened.length ? `<h3>New in your tin</h3><div class="new">${o.opened.map((k, i) => `<button data-act="see:${k}" style="animation-delay:${0.35 + i * 0.18}s">${tokenArt(k, this.disc)}${nameOf(k)}</button>`).join('')}</div>` : ''}<div class="row">${o.won ? '<button class="btn pink" data-act="on" data-first>Keep going</button>' : ''}<button class="btn" data-act="${o.daily ? 'home' : 'again'}" ${o.won ? '' : 'data-first'}>${o.daily ? 'Back to the club' : 'Play again'}</button><button class="btn alt" data-act="share">Share</button>${o.daily ? '' : '<button class="btn line" data-act="home">Home</button>'}</div>`, `end ${o.won ? '' : 'lost'}`, 'home');
  }
  lastChance(run: Run): Promise<string> { return this.ask(`<span class="lbl round">${labelArt('duster', 'powder')}</span><h2>One more chance</h2><p class="txt">You are ${num(run.board.target - run.board.score)} short, but you still hold a Duster. Take the last shot back?</p><div class="row"><button class="btn" data-act="use" data-first>Take it back</button><button class="btn line" data-act="no">Give up</button></div>`, 'look'); }

  // ---------------------------------------------------------------- front of house
  title(p: Profile, o: { run: boolean; daily: 'new' | 'open' | 'done'; fresh: number; duel?: boolean }, act: (a: string, el: HTMLElement) => void): Sheet {
    const set = p.runs > 0 ? `${STRIKER[p.striker]!.name}, night ${p.night}` : '';
    return this.open(`<h1 class="logo" aria-label="Midnight Carrom"><span>Midnight</span><span>Carrom</span></h1><p class="bn" lang="bn">মাঝরাতের ক্যারম</p><nav>${o.run ? '<button class="btn" data-act="resume" data-first>Carry on</button><button class="btn alt" data-act="play">New night</button>' : `<button class="btn${set ? ' two' : ''}" data-act="play" data-first>Play${set ? `<small>${set}</small>` : ''}</button>`}<div class="set"><button class="btn green" data-act="duel">Two players</button>${p.runs > 0 || o.run ? `<button class="btn pink" data-act="daily" ${o.daily === 'done' ? 'disabled' : ''}>${o.daily === 'done' ? 'Daily done' : o.daily === 'open' ? 'Finish daily' : 'Daily board'}</button>` : ''}</div><div class="set"><button class="btn line" data-act="tin">Your tin${o.fresh ? ` <em aria-label="${o.fresh} new">${o.fresh}</em>` : ''}</button><button class="btn line" data-act="options">Settings</button></div></nav>`, 'title', act);
  }
  setup(p: Profile, act: (a: string, el: HTMLElement) => void): Sheet {
    return this.open(this.setupBody(p), 'end setup', act, 'close');
  }
  setupBody(p: Profile): string {
    const cell = (kind: 'striker' | 'skin', id: string, name: string) => `<button class="${isOpen(p, kind, id) ? '' : 'shut'}${(kind === 'striker' ? p.striker : p.skin) === id ? ' on' : ''}" data-act="${kind}:${id}" aria-pressed="${(kind === 'striker' ? p.striker : p.skin) === id}">${tokenArt(`${kind}:${id}`, this.disc)}${isOpen(p, kind, id) ? name : 'Locked'}</button>`;
    return `<button class="close" data-act="close" aria-label="Close">×</button><h2>Set the table</h2><h3>Striker</h3><div class="grid">${STRIKERS.map((s) => cell('striker', s.id, s.name)).join('')}</div><p class="next">${STRIKER[p.striker]!.text}</p><h3>Board</h3><div class="grid">${SKINS.map((s) => cell('skin', s.id, s.name)).join('')}</div>${p.nightMax > 1 ? `<h3>Night</h3><div class="pick"><button class="btn alt" data-act="night:-1" aria-label="Easier night" ${p.night <= 1 ? 'disabled' : ''}>−</button><output><b>Night ${p.night}</b>${NIGHTS[p.night - 1]}</output><button class="btn alt" data-act="night:1" aria-label="Harder night" ${p.night >= p.nightMax ? 'disabled' : ''}>+</button></div>` : ''}<div class="row"><button class="btn" data-act="start" data-first>Start the night</button></div>`;
  }
  tin(p: Profile, tab: Shelf): string {
    const lists: Record<Shelf, readonly { id: string; name: string }[]> = { charm: CHARMS, powder: POWDERS, striker: STRIKERS, skin: SKINS }, names: Record<Shelf, string> = { charm: 'Charms', powder: 'Powders', striker: 'Strikers', skin: 'Boards' };
    return `<button class="close" data-act="close" aria-label="Close">×</button><h2>Your tin</h2><div class="tabs" role="tablist">${(Object.keys(lists) as Shelf[]).map((k) => `<button role="tab" aria-selected="${k === tab}" data-act="tab:${k}">${names[k]} ${lists[k].filter((x) => isOpen(p, k, x.id)).length}/${lists[k].length}</button>`).join('')}</div><div class="grid">${lists[tab].map((x) => { const open = isOpen(p, tab, x.id), key = `${tab}:${x.id}`; return `<button class="${open ? '' : 'shut'}${p.fresh.includes(key) ? ' new1' : ''}" data-act="see:${key}">${tokenArt(key, this.disc)}${open ? x.name : 'Locked'}<br></button>`; }).join('')}</div>`;
  }
  options(p: Profile, inRun: boolean): string {
    const s = p.settings;
    return `<button class="close" data-act="close" aria-label="Close">×</button><h2>Settings</h2><div class="opts"><label>Sounds<input type="range" min="0" max="1" step="0.05" value="${s.sound}" data-set="sound"></label><label>Music<input type="range" min="0" max="1" step="0.05" value="${s.music}" data-set="music"></label><label>Picture<select data-set="quality">${[['auto', 'Automatic'], ['high', 'Best'], ['medium', 'Balanced'], ['low', 'Fastest']].map(([v, t]) => `<option value="${v}" ${s.quality === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label><label>Vibration<input type="checkbox" data-set="buzz" ${s.buzz ? 'checked' : ''}></label><label>Less movement<input type="checkbox" data-set="calm" ${s.calm ? 'checked' : ''}></label></div><div class="row"><button class="btn alt" data-act="how">How to play</button>${inRun ? '' : '<button class="btn line" data-act="wipe">Erase progress</button>'}</div>`;
  }
  how(): Promise<string> {
    return this.ask(`<button class="close" data-act="close" aria-label="Close">×</button><h2>How to play</h2><ul class="how"><li>Pull back anywhere on the board and let go. A longer pull hits harder.</li><li>Move your striker along its line before you shoot. Drag upwards to hit coins behind it.</li><li>Black coins score 10, white coins 20, the pink queen 50.</li><li>Every extra coin in the same shot adds 1 to the mult. So does every scoring shot in a row.</li><li>Cover the queen by sinking another coin with her or with your next shot. That doubles the shot. Miss, and she comes back.</li><li>If your striker falls in, the shot counts for nothing.</li><li>Reach the target before your shots run out. Then spend your annas on charms.</li></ul><p class="next">With a keyboard: left and right move the striker, A and D turn, up and down set the power, space shoots.</p><div class="row"><button class="btn" data-act="close" data-first>Got it</button></div>`, 'end', 'close');
  }
  // ---------------------------------------------------------------- two players
  duelMenu(o: { to: number; saved: boolean }): string {
    return `<button class="close" data-act="close" aria-label="Close">×</button><h2>Two players</h2>${o.saved ? '<div class="row"><button class="btn pink wide" data-act="resume">Carry on your match</button></div>' : ''}<h3>How long</h3><div class="either"><button data-act="to:1" aria-pressed="${o.to === 1}">One board</button><button data-act="to:25" aria-pressed="${o.to !== 1}">First to 25</button></div><h3>Where</h3><div class="stack"><button class="btn" data-act="local" data-first>Same screen</button><button class="btn alt" data-act="host">Online, make a table</button><button class="btn alt" data-act="join">Online, join a table</button></div><div class="row"><button class="btn line" data-act="rules">Rules</button></div>`;
  }
  duelRules(): Promise<string> {
    return this.ask(`<button class="close" data-act="close" aria-label="Close">×</button><h2>Carrom rules</h2><ul class="how"><li>White breaks. Sink your own colour and you shoot again. Miss, or sink only theirs, and the turn passes.</li><li>You can hit any coin first, even one behind your line. Drag upwards to shoot back towards yourself.</li><li>Sink one of your own coins before you go for the queen. Then cover her: sink another of yours in the same shot or the next one, or she goes back.</li><li><b>Foul:</b> your striker falls in. One of your coins goes back and you lose the turn.</li><li><b>Double foul:</b> your striker falls in along with a coin, or you foul on two turns running. At least two of your coins go back and you lose the turn.</li><li>No coins to give back? You owe them, and pay with the next ones you sink.</li><li>Clear all nine with the queen covered to win the board. You score 1 for each coin they have left, and 3 for the queen if you covered her.</li><li>Sink your last coin while the queen is still out, or sink their last coin, and you lose the board.</li><li>First to 25 wins, or whoever leads after eight boards. From 22 points the queen stops counting.</li></ul><div class="row"><button class="btn" data-act="close" data-first>Got it</button></div>`, 'end', 'close');
  }
  lobby(act: (a: string) => void): Sheet { return this.open('<button class="close" data-act="close" aria-label="Close">×</button><h2>Your table</h2><p class="txt">Getting your code…</p>', 'look lobby', act, 'close'); }
  lobbyCode(s: Sheet, code: string, link: boolean): void { $('.box', s.el).innerHTML = `<button class="close" data-act="close" aria-label="Close">×</button><h2>Your table</h2><p class="code" aria-label="Table code">${code}</p><p class="txt">Give this code to your friend. They open the game, choose Two players, then join a table.</p><div class="row"><button class="btn" data-act="copy">Copy the ${link ? 'link' : 'code'}</button></div><p class="next wait">Waiting for your friend…</p>`; }
  joinTable(act: (a: string, code: string) => void): Sheet {
    const s = this.open(`<button class="close" data-act="close" aria-label="Close">×</button><h2>Join a table</h2><label class="ask">Table code<input class="codein" maxlength="9" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" enterkeyhint="go"></label><p class="next err" role="alert"></p><div class="row"><button class="btn" data-act="sit">Sit down</button></div>`, 'look lobby', (a) => act(a, i.value), 'close'), i = $<HTMLInputElement>('.codein', s.el);
    i.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); act('sit', i.value); } }); i.addEventListener('input', () => { i.value = i.value.toUpperCase().replace(/[^A-Z]/g, ''); }); setTimeout(() => { if (!s.closed) i.focus(); }, 60);
    return s;
  }
  joinSay(s: Sheet, text: string, wait: boolean): void { $('.err', s.el).textContent = text; $<HTMLButtonElement>('[data-act=sit]', s.el).disabled = wait; }
  duelEnd(d: Duel, o: { names: [string, string]; you: Side | null }, act: (a: string) => void): Sheet {
    const s = d.s, e = s.end!, over = s.phase === 'match', w = over ? d.champion() : e.winner, win = o.you === null || o.you === w, name = (p: Side) => (o.you === p ? 'You' : o.names[p]), l = other(e.winner);
    const why = e.why === 'cleared' ? `${name(e.winner)} sank all nine.` : e.why === 'gift' ? `${name(l)} sank ${o.you === l ? 'their' : o.you === null ? 'the other side’s' : 'your'} last coin.` : `${name(l)} sank the last coin before the queen.`;
    const pay = [e.left ? [`${e.left} ${e.left === 1 ? 'coin' : 'coins'} left`, e.left] : null, e.queen ? ['The queen', e.queen] : null].filter(Boolean) as [string, number][];
    return this.open(`<h2>${o.you === w ? 'You win' : `${o.names[w]} wins`}${over ? (s.to > 1 ? ' the match' : '') : ' the board'}</h2><p class="lead">${why}</p>${s.to > 1 ? `<ul class="pay">${pay.map(([t, n]) => `<li><span>${t}</span><span>${n}</span></li>`).join('')}<li><span>${name(e.winner)}</span><span>+${e.pts}</span></li></ul><div class="versus"><div><b>${s.pts[0]}</b>${o.names[0]}</div><div><b>${s.pts[1]}</b>${o.names[1]}</div></div>` : ''}<div class="row"><button class="btn pink" data-act="${over ? 'again' : 'next'}" data-first>${over ? 'Play again' : 'Next board'}</button><button class="btn line" data-act="home">${over ? 'Home' : 'Leave the table'}</button></div>`, `end${win ? '' : ' lost'}`, act);
  }
  duelPause(online: boolean, saved: boolean): Promise<string> {
    return this.ask(`<h2>Paused</h2><p class="lead">${online ? 'The clock is still running for your friend.' : saved ? 'Your match is saved.' : ''}</p><div class="row"><button class="btn" data-act="go" data-first>Carry on</button><button class="btn alt" data-act="rules">Rules</button><button class="btn alt" data-act="options">Settings</button><button class="btn line" data-act="home">Leave the table</button></div>`, '', 'go');
  }
  notice(head: string, text: string, act: (a: string) => void): Sheet { return this.open(`<h2>${head}</h2><p class="txt">${text}</p><div class="row"><button class="btn" data-act="home" data-first>Leave the table</button></div>`, 'look', act); }

  pause(run: Run): Promise<string> {
    return this.ask(`<h2>Paused</h2><p class="lead">Board ${run.s.stage + 1}, ${num(run.board.score)} of ${num(run.board.target)}. Your night is saved.</p><div class="row"><button class="btn" data-act="go" data-first>Carry on</button><button class="btn alt" data-act="options">Settings</button><button class="btn line" data-act="home">Leave the table</button></div>`, '', 'go');
  }
  share(img: string, text: string, canSend: boolean): Promise<string> {
    return this.ask(`<button class="close" data-act="close" aria-label="Close">×</button><h2>Show them</h2><img class="shot" src="${img}" alt="${text.replace(/"/g, '')}"><p class="next">${matchMedia('(pointer: coarse)').matches ? 'Press and hold' : 'Right-click'} the card to save it.</p><div class="row">${canSend ? '<button class="btn" data-act="send" data-first>Send it</button>' : ''}<button class="btn ${canSend ? 'alt' : ''}" data-act="copy">Copy the result</button></div>`, 'look', 'close');
  }
}
