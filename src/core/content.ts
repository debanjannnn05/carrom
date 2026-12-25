import type { Mods } from './physics';

export type Rarity = 'common' | 'uncommon' | 'rare';
export interface CharmInst { id: string; n: number }

/** One pocketed coin, as the charms see it. */
export interface Sunk {
  kind: 'black' | 'white' | 'queen';
  pocket: number;
  rails: number;
  travel: number;
  gold: boolean;
  /** 0 for the first coin of the shot */
  order: number;
  /** coins still on the board after this one dropped */
  left: number;
  glow: boolean;
}
/** The finished shot, for charms that judge the whole thing. */
export interface ShotFacts {
  sunk: Sunk[];
  foul: boolean;
  knocks: number;
  covered: boolean;
  last: boolean;
  leftBefore: number;
  annas: number;
  won: number;
  firstScore: boolean;
  /** scoring shots in a row before this one */
  streak: number;
}
export interface Gain { pts?: number; add?: number; times?: number; annas?: number }

export interface CharmDef {
  id: string;
  name: string;
  rarity: Rarity;
  text: string;
  /** shows the growing value on the label */
  counter?: (n: number) => string;
  start?: boolean;
  mods?: (m: Mods) => void;
  coin?: (c: Sunk, inst: CharmInst) => Gain | null;
  shot?: (s: ShotFacts, inst: CharmInst) => Gain | null;
  /** changes the stored number once the shot is scored */
  after?: (s: ShotFacts, inst: CharmInst) => void;
}

const colours = (s: ShotFacts, k: Sunk['kind']) => s.sunk.filter((c) => c.kind === k).length;
const pockets = (s: ShotFacts) => new Set(s.sunk.map((c) => c.pocket)).size;
const plus = (n: number) => `+${n}`;

export const CHARMS: CharmDef[] = [
  // ---- change how the board plays
  { id: 'magnet', name: 'Horseshoe', rarity: 'common', start: true, text: 'Pockets pull in coins that slide near them.', mods: (m) => { m.magnet += 460; } },
  { id: 'mouth', name: 'Big Mouth', rarity: 'common', start: true, text: 'Pockets are a fifth wider.', mods: (m) => { m.pocketR *= 1.2; } },
  { id: 'ghee', name: 'Ghee', rarity: 'common', start: true, text: 'Everything slides much farther.', mods: (m) => { m.friction *= 0.62; } },
  { id: 'iron', name: 'Iron Fist', rarity: 'common', start: true, text: 'Your striker is twice as heavy.', mods: (m) => { m.strikerMass *= 2; } },
  { id: 'change', name: 'Small Change', rarity: 'common', text: 'Black coins are a quarter smaller. Applies from the next rack.', mods: (m) => { m.blackScale *= 0.76; } },
  { id: 'sight', name: 'Long Sight', rarity: 'common', start: true, text: 'The aim line is longer and shows the first cushion bounce.' },
  { id: 'spring', name: 'Spring Rails', rarity: 'uncommon', start: true, text: 'Cushions speed things up instead of slowing them.', mods: (m) => { m.rail = 1.12; } },
  { id: 'bomb', name: 'Chocolate Bomb', rarity: 'uncommon', start: true, text: 'The first coin you hit blows up and throws its neighbours.', mods: (m) => { m.blast = 330; } },
  { id: 'boomerang', name: 'Boomerang', rarity: 'uncommon', text: 'When the striker slows down, it charges back to your line.', mods: (m) => { m.boomerang = true; } },
  { id: 'domino', name: 'Dominoes', rarity: 'uncommon', text: 'When a coin drops, the nearest coin is shoved at a pocket. Twice a shot.', mods: (m) => { m.domino += 2; } },
  { id: 'triplets', name: 'Triplets', rarity: 'rare', start: true, text: 'Your striker splits in three on its first hit.', mods: (m) => { m.split = true; } },
  { id: 'flick', name: 'Second Flick', rarity: 'rare', text: 'Once a shot, tap the board to flick the moving striker there.', mods: (m) => { m.kick = true; } },
  { id: 'well', name: 'The Well', rarity: 'rare', text: 'Opens a fifth pocket in the middle. The striker is too big for it.', mods: (m) => { m.well = true; } },
  // ---- points
  { id: 'kajal', name: 'Kajal', rarity: 'common', start: true, text: 'Black coins score 15 more points.', coin: (c) => (c.kind === 'black' ? { pts: 15 } : null) },
  { id: 'sandesh', name: 'Sandesh', rarity: 'common', start: true, text: 'White coins score 12 more points.', coin: (c) => (c.kind === 'white' ? { pts: 12 } : null) },
  { id: 'housefull', name: 'House Full', rarity: 'common', start: true, text: 'Each coin you sink scores 1 more point for every coin still on the board.', coin: (c) => (c.left > 0 ? { pts: c.left } : null) },
  { id: 'lorry', name: 'Long Haul', rarity: 'uncommon', text: 'Each coin you sink scores 1 more point for every 3 cm it slid.', coin: (c) => { const n = Math.floor(c.travel / 3); return n > 0 ? { pts: n } : null; } },
  // ---- mult, added
  { id: 'corner', name: 'Lucky Corner', rarity: 'uncommon', start: true, text: 'One pocket glows each shot. Every coin in it adds 4 to the mult.', coin: (c) => (c.glow ? { add: 4 } : null) },
  { id: 'umbrella', name: 'Bank Manager', rarity: 'uncommon', start: true, text: 'Every coin that touched a cushion before dropping adds 3 to the mult.', coin: (c) => (c.rails > 0 ? { add: 3 } : null) },
  { id: 'bouni', name: 'First Sale', rarity: 'common', start: true, text: 'Your first scoring shot on each board adds 5 to the mult.', shot: (s) => (s.firstScore ? { add: 5 } : null) },
  { id: 'chilli', name: 'Green Chilli', rarity: 'uncommon', text: 'Each scoring shot in a row adds 3 to the mult instead of 1.', shot: (s) => (s.streak > 0 ? { add: s.streak * 2 } : null) },
  { id: 'parrots', name: 'Same Same', rarity: 'common', start: true, text: 'Sink two or more of a single colour in a shot to add 5 to the mult.', shot: (s) => (s.sunk.length > 1 && new Set(s.sunk.map((c) => c.kind)).size === 1 ? { add: 5 } : null) },
  { id: 'tabla', name: 'Tabla', rarity: 'uncommon', text: 'Adds 1 to the mult for every 6 knocks in a scoring shot.', shot: (s) => { const n = Math.floor(s.knocks / 6); return n > 0 ? { add: n } : null; } },
  { id: 'bhar', name: 'Clay Bank', rarity: 'uncommon', text: 'Adds 1 to the mult for every 3 annas you hold, up to 8.', shot: (s) => { const n = Math.min(8, Math.floor(s.annas / 3)); return n > 0 ? { add: n } : null; } },
  { id: 'clock', name: 'Old Clock', rarity: 'uncommon', text: 'Adds 1 to the mult for every board you have won tonight.', shot: (s) => (s.won > 0 ? { add: s.won } : null) },
  { id: 'banyan', name: 'Banyan', rarity: 'rare', text: 'Grows by 2 mult for good each time you sink three or more in a shot.', counter: plus,
    shot: (_s, i) => (i.n > 0 ? { add: i.n } : null), after: (s, i) => { if (s.sunk.length >= 3 && !s.foul) i.n += 2; } },
  { id: 'noserring', name: "Rani's Favour", rarity: 'rare', text: 'Grows by 4 mult for good each time you cover the queen.', counter: plus,
    shot: (_s, i) => (i.n > 0 ? { add: i.n } : null), after: (s, i) => { if (s.covered) i.n += 4; } },
  // ---- mult, multiplied
  { id: 'ektara', name: 'Ektara', rarity: 'common', start: true, text: 'Doubles the mult when you sink exactly one coin.', shot: (s) => (s.sunk.length === 1 ? { times: 2 } : null) },
  { id: 'train', name: 'Last Train', rarity: 'uncommon', start: true, text: 'Your last shot on each board multiplies by 3.', shot: (s) => (s.last ? { times: 3 } : null) },
  { id: 'compass', name: 'Compass', rarity: 'uncommon', text: 'Coins in two different pockets multiply by 2. In three or more, by 4.', shot: (s) => { const n = pockets(s); return n >= 3 ? { times: 4 } : n === 2 ? { times: 2 } : null; } },
  { id: 'eclipse', name: 'Day and Night', rarity: 'uncommon', text: 'Multiplies by 3 when you sink one black and one white, nothing else.', shot: (s) => (s.sunk.length === 2 && colours(s, 'black') === 1 && colours(s, 'white') === 1 ? { times: 3 } : null) },
  { id: 'chair', name: 'Empty Chair', rarity: 'uncommon', text: 'Multiplies by 3 when 8 or fewer coins were on the board.', shot: (s) => (s.leftBefore <= 8 ? { times: 3 } : null) },
  { id: 'throne', name: 'Throne', rarity: 'rare', text: 'Covering the queen multiplies by 5 instead of 2.' },
  { id: 'cat', name: 'Cat Burglar', rarity: 'rare', text: 'Sinking your striker no longer voids the shot. It doubles it.' },
  { id: 'gramophone', name: 'Gramophone', rarity: 'rare', text: 'The last coin of each shot plays again: its points and mult count twice.' },
  // ---- money and shots
  { id: 'tips', name: 'Tip Jar', rarity: 'common', start: true, text: 'Earn 1 anna whenever you sink two or more in a shot.', shot: (s) => (s.sunk.length > 1 ? { annas: 1 } : null) },
  { id: 'scrap', name: 'Scrap Man', rarity: 'common', text: 'Earn 1 anna for every 3 coins you sink.', counter: (n) => `${n}/3`,
    shot: (s, i) => { const k = Math.floor((i.n + s.sunk.length) / 3); return k > 0 ? { annas: k } : null; }, after: (s, i) => { if (!s.foul) i.n = (i.n + s.sunk.length) % 3; } },
  { id: 'tooth', name: 'Gold Tooth', rarity: 'uncommon', start: true, text: 'Every rack hides two gold coins. Each pays 3 annas and adds 3 to the mult.' },
  { id: 'ledger', name: 'Ledger', rarity: 'uncommon', text: 'After each board, earn 1 anna for every 4 you hold, up to 5.' },
  { id: 'chai', name: 'Double Chai', rarity: 'uncommon', text: 'One more shot on every board.' },
];
export const CHARM = Object.fromEntries(CHARMS.map((c) => [c.id, c])) as Record<string, CharmDef>;
export const PRICE: Record<Rarity, number> = { common: 4, uncommon: 6, rare: 8 };

export interface PowderDef { id: string; name: string; text: string; start?: boolean }
export const POWDERS: PowderDef[] = [
  { id: 'boric', name: 'Boric Powder', start: true, text: 'Your next shot glides with no drag for two seconds.' },
  { id: 'parrot', name: 'Fortune Parrot', start: true, text: 'Shows exactly how your next shot will play out.' },
  { id: 'duster', name: 'Duster', start: true, text: 'Takes back your last shot.' },
  { id: 'gunpowder', name: 'Gunpowder', start: true, text: 'The first coin you hit next shot blows up.' },
  { id: 'tea', name: 'Strong Tea', start: true, text: 'One more shot on this board.' },
  { id: 'broom', name: 'Broom', text: 'Sweeps every coin closer to a pocket.' },
  { id: 'turmeric', name: 'Turmeric', text: 'Turns 3 coins gold. Each pays 3 annas and adds 3 to the mult.' },
  { id: 'letter', name: 'Love Letter', text: 'Calls the queen to the edge of a pocket.' },
];
export const POWDER = Object.fromEntries(POWDERS.map((p) => [p.id, p])) as Record<string, PowderDef>;
export const POWDER_PRICE = 3;

export interface BossDef { id: string; name: string; rule: string; act: number }
export const BOSSES: BossDef[] = [
  { id: 'landlord', name: 'The Landlord', act: 0, rule: 'Pockets are a quarter smaller. Your striker no longer fits.' },
  { id: 'monsoon', name: 'The Monsoon', act: 0, rule: 'The board is wet. Everything stops sooner.' },
  { id: 'carpenter', name: 'The Carpenter', act: 0, rule: 'Four brass pegs are nailed to the board.' },
  { id: 'powercut', name: 'Power Cut', act: 1, rule: 'The lights go out while you aim. You get a torch.' },
  { id: 'locksmith', name: 'The Locksmith', act: 1, rule: 'One pocket is covered each shot, then the lid moves.' },
  { id: 'coal', name: 'The Coal Seller', act: 1, rule: 'Black coins score nothing.' },
  { id: 'crooked', name: 'Crooked Table', act: 2, rule: 'The table leans. Moving coins drift to one side.' },
  { id: 'tailor', name: 'The Tailor', act: 2, rule: 'He cut your aim line.' },
  { id: 'critic', name: 'The Critic', act: 2, rule: 'A shot that sinks just one coin scores half.' },
  { id: 'master', name: 'The Old Master', act: 3, rule: '' },
];
export const BOSS = Object.fromEntries(BOSSES.map((b) => [b.id, b])) as Record<string, BossDef>;

export interface StrikerDef { id: string; name: string; text: string; start?: boolean; slots?: number; mods?: (m: Mods) => void }
export const STRIKERS: StrikerDef[] = [
  { id: 'club', name: 'Club Striker', start: true, text: 'The one everybody shares. No tricks, no regrets.' },
  { id: 'brass', name: 'Brass Weight', text: 'Hits like a lorry. Four charms at most.', slots: -1, mods: (m) => { m.strikerMass *= 1.9; m.power *= 1.12; } },
  { id: 'glass', name: 'Glass Eye', text: 'Longer aim line with the first bounce. One shot fewer on boss boards.' },
  { id: 'rubber', name: 'Rubber Heel', text: 'Cushions keep all your speed. The striker is lighter.', mods: (m) => { m.rail = Math.max(m.rail, 1); m.strikerMass *= 0.8; } },
  { id: 'button', name: 'Shirt Button', text: 'Small enough for tight gaps. Start with 3 extra annas.', mods: (m) => { m.strikerR *= 0.8; m.strikerMass *= 0.85; } },
  { id: 'rani', name: "Rani's Own", text: 'The queen scores 100 and starts beside a pocket. One shot fewer on every board.' },
];
export const STRIKER = Object.fromEntries(STRIKERS.map((s) => [s.id, s])) as Record<string, StrikerDef>;

export interface PrivilegeDef { id: string; name: string; text: string; once?: boolean }
export const PRIVILEGES: PrivilegeDef[] = [
  { id: 'shelf', name: 'Longer shelf', text: 'Carry one more charm.' },
  { id: 'seat', name: 'Reserved seat', text: 'One more shot on every board.' },
  { id: 'tab', name: 'Running tab', text: 'Earn 2 more annas after every board.' },
  { id: 'tin', name: 'Bigger tin', text: 'Carry one more powder, and take one now.' },
  { id: 'friend', name: 'Friend of the house', text: 'Every target drops by a tenth.' },
  { id: 'window', name: 'Front of the queue', text: 'The stall shows one more charm and the first reroll is free.' },
];
export const PRIVILEGE = Object.fromEntries(PRIVILEGES.map((p) => [p.id, p])) as Record<string, PrivilegeDef>;

export const ACTS = [
  { id: 'stall', name: 'Tea Stall' },
  { id: 'club', name: 'Boys’ Club' },
  { id: 'roof', name: 'Rooftop' },
  { id: 'hall', name: 'Grand Hall' },
] as const;

/** What each night of the climb adds, on top of the nights before it. */
export const NIGHTS = [
  'The regular game.',
  'Targets are a tenth higher.',
  'Charms cost 1 anna more.',
  'Leftover shots pay nothing.',
  'Targets are a quarter higher than on the first night.',
  'Boss boards give one shot fewer.',
  'You start with nothing in your pocket.',
  'Targets are half as high again as on the first night.',
];

export type Skin = 'birch' | 'teak' | 'bottle' | 'ink' | 'rani';
export const SKINS: { id: Skin; name: string; text: string; start?: boolean }[] = [
  { id: 'birch', name: 'Birch', start: true, text: 'Pale and well powdered.' },
  { id: 'teak', name: 'Old Teak', text: 'Forty years of elbows.' },
  { id: 'bottle', name: 'Bottle Green', text: 'Painted for a wedding, never repainted.' },
  { id: 'ink', name: 'Night Ink', text: 'Blue-black lacquer with gold lines.' },
  { id: 'rani', name: 'Rani Pink', text: 'The loudest board in Kolkata.' },
];

/** The order things leave the tin as runs are finished. */
export const UNLOCK_ORDER: string[] = [
  'charm:change', 'striker:glass', 'charm:chilli', 'powder:broom', 'charm:boomerang', 'skin:teak', 'charm:compass', 'charm:chai',
  'striker:button', 'charm:domino', 'powder:turmeric', 'charm:eclipse', 'charm:flick', 'skin:bottle', 'charm:scrap', 'charm:lorry',
  'striker:rubber', 'charm:tabla', 'charm:gramophone', 'powder:letter', 'charm:clock', 'charm:chair', 'skin:ink', 'charm:well',
  'charm:bhar', 'striker:brass', 'charm:banyan', 'charm:ledger', 'charm:throne', 'charm:noserring', 'skin:rani', 'charm:cat', 'striker:rani',
];
