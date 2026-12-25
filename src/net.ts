/** Finds the other player and carries messages. There is no server of ours: browsers talk to each other
 *  directly once PeerJS's free meeting point has introduced them. Inside a Claude artifact, where outside
 *  connections are blocked, the page's own room does the same job.
 *  Only the latest state is ever sent, so a lost message or a dropped line heals itself. */
import { Peer, type DataConnection, type PeerOptions } from 'peerjs';

export type Fail = 'nocode' | 'offline' | 'full' | 'signin';
export interface LinkEvents { msg(m: unknown): void; aim(a: unknown): void; join(): void; drop(): void; bye(): void; fail(why: Fail): void }
export interface Link { code: string; send(m: unknown): void; aim(a: unknown): void; close(): void }

const LETTERS = 'BCDFGHJKLMNPQRSTVWXZ', PREFIX = 'midnight-carrom-';
export const CODE_LENGTH = 5;
export const newCode = (): string => Array.from(crypto.getRandomValues(new Uint32Array(CODE_LENGTH)), (n) => LETTERS[n % LETTERS.length]).join('');
export const cleanCode = (s: string): string => s.toUpperCase().replace(/[^A-Z]/g, '').slice(0, CODE_LENGTH);
export const isCode = (s: string): boolean => s.length === CODE_LENGTH && [...s].every((c) => LETTERS.includes(c));

interface Sender { peer: string; sameTab: boolean; presence: Record<string, unknown> }
interface Room { presence(p: Record<string, unknown>): Promise<void>; onPeers(f: (c: { peers: readonly Sender[] }) => void, e?: () => void): () => void; leave(): Promise<void> }
interface Lobby { join(name: string): Promise<Room> }
type Use = (name: string) => Promise<unknown>;

/** Opens a table with this code, or sits down at one. */
export function connect(host: boolean, code: string, on: LinkEvents, server: PeerOptions = {}): Link {
  const use = (window as unknown as { claude?: { use?: Use } }).claude?.use;
  return use ? viaRoom(use, host, code, on) : viaPeer(host, code, on, server);
}

function viaPeer(host: boolean, code: string, on: LinkEvents, server: PeerOptions): Link {
  const token = newCode() + newCode(), link: Link = { code, send, aim, close };
  let peer: Peer, conn: DataConnection | null = null, friend = '', heard = 0, up = false, met = false, shut = false, latest: unknown = null, tries = 0, dialled = 0;
  const post = (c: DataConnection | null, m: unknown) => { try { if (c?.open) void c.send(m); } catch { /* the watch below notices a dead line */ } };
  function send(m: unknown): void { latest = m; post(conn, { t: 'm', m }); }
  function aim(a: unknown): void { post(conn, { t: 'a', a }); }
  function close(): void { if (shut) return; post(conn, { t: 'bye' }); shut = true; clearInterval(watch); window.removeEventListener('pagehide', close); setTimeout(() => peer.destroy(), 250); }
  const fail = (why: Fail) => { if (shut) return; shut = true; clearInterval(watch); peer.destroy(); on.fail(why); };
  const wire = (c: DataConnection) => {
    c.on('data', (d) => {
      if (shut || !d || typeof d !== 'object') return;
      const m = d as { t?: string; m?: unknown; a?: unknown };
      if (c !== conn) return;
      heard = Date.now();
      if (!up) { up = met = true; on.join(); if (latest) post(c, { t: 'm', m: latest }); }
      if (m.t === 'm') on.msg(m.m); else if (m.t === 'a') on.aim(m.a); else if (m.t === 'full') fail('full'); else if (m.t === 'bye') { up = false; conn = null; on.bye(); }
    });
    c.on('close', () => { if (c === conn) lost(); });
    c.on('error', () => { if (c === conn) lost(); });
  };
  const lost = () => { conn = null; if (up && !shut) { up = false; on.drop(); } };
  const dial = () => { if (shut || !peer.open) return; dialled = Date.now(); const c = peer.connect(PREFIX + code, { reliable: true, metadata: { token } }); conn = c; wire(c); c.on('open', () => post(c, { t: 'hi' })); };
  const open = () => {
    peer = host ? new Peer(PREFIX + link.code, server) : new Peer(server);
    peer.on('open', () => { if (!host && !up) dial(); });
    peer.on('connection', (c) => {
      if (!host) return;
      const who = String((c.metadata as { token?: string } | undefined)?.token ?? c.peer);
      c.on('open', () => {
        if (up && who !== friend) { post(c, { t: 'full' }); setTimeout(() => c.close(), 600); return; }
        friend = who; const old = conn; conn = c; wire(c); if (old && old !== c) old.close(); up = false; post(c, { t: 'hi' });
      });
    });
    peer.on('disconnected', () => { if (!shut) setTimeout(() => { if (!shut && !peer.destroyed && peer.disconnected) try { peer.reconnect(); } catch { /* next time */ } }, 1500); });
    peer.on('error', (e) => {
      if (shut) return;
      const type = (e as { type?: string }).type;
      if (type === 'unavailable-id' && host && !met) { peer.destroy(); if (++tries < 5) { link.code = newCode(); open(); } else fail('offline'); }
      else if (type === 'peer-unavailable') { if (!met) fail('nocode'); }
      else if (!met && !peer.open) fail('offline');
    });
  };
  const born = Date.now();
  const watch = setInterval(() => {
    if (shut) return;
    post(conn, { t: 'p' });
    const now = Date.now();
    if (up && now - heard > 9000) lost();
    if (!host && !up) { if (met) { if (now - dialled > 4000) dial(); } else if (now - born > 20000) fail(peer.open ? 'nocode' : 'offline'); }
  }, 1500);
  window.addEventListener('pagehide', close);
  open();
  return link;
}

function viaRoom(use: Use, host: boolean, code: string, on: LinkEvents): Link {
  let room: Room | null = null, friend = '', up = false, met = false, shut = false, gone = 0, seenM: unknown, seenA: unknown, off = () => {};
  const mine: Record<string, unknown> = { role: host ? 'host' : 'guest' };
  const say = (patch: Record<string, unknown>) => { Object.assign(mine, patch); room?.presence(patch).catch(() => {}); };
  const close = () => { if (shut) return; shut = true; clearTimeout(gone); window.removeEventListener('pagehide', close); say({ bye: true }); off(); const r = room; setTimeout(() => void r?.leave().catch(() => {}), 250); };
  const fail = (why: Fail) => { if (shut) return; close(); on.fail(why); };
  const look = (peers: readonly Sender[]) => {
    if (shut) return;
    const them = peers.filter((p) => !p.sameTab && p.presence.role === (host ? 'guest' : 'host') && !p.presence.bye);
    let f = them.find((p) => p.peer === friend);
    if (!f && them.length && (!up || gone)) { f = them[0]!; friend = f.peer; seenM = seenA = undefined; say({ with: friend }); }
    if (!f) {
      const left = peers.find((p) => p.peer === friend && p.presence.bye);
      if (up && left) { up = false; friend = ''; on.bye(); }
      else if (up && !gone) gone = window.setTimeout(() => { gone = 0; up = false; on.drop(); }, 5000);
      return;
    }
    if (!host && typeof f.presence.with === 'string' && !up) { const me = peers.find((p) => p.sameTab); if (me && f.presence.with !== me.peer && peers.some((p) => p.peer === f!.presence.with && !p.presence.bye)) { fail('full'); return; } }
    clearTimeout(gone); gone = 0;
    if (!up) { up = met = true; on.join(); }
    if (f.presence.m && f.presence.m !== seenM) { seenM = f.presence.m; on.msg(seenM); }
    if (f.presence.a !== seenA) { seenA = f.presence.a; on.aim(seenA); }
  };
  void (async () => {
    const lobby = await Promise.race([use('room'), new Promise((r) => setTimeout(() => r(null), 12000))]).catch(() => null) as Lobby | null;
    if (shut) return;
    if (!lobby) { fail('signin'); return; }
    try { room = await lobby.join(`mc-${code.toLowerCase()}`); } catch { fail('offline'); return; }
    if (shut) { void room.leave().catch(() => {}); return; }
    say({ ...mine });
    off = room.onPeers((c) => look(c.peers), () => fail('offline'));
    if (!host) setTimeout(() => { if (!met) fail('nocode'); }, 9000);
  })();
  window.addEventListener('pagehide', close);
  return { code, send: (m) => say({ m }), aim: (a) => say({ a }), close };
}
