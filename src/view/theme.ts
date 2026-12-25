import type { Skin } from '../core/content';

export interface BoardLook { light: number; dark: number; ink: number; accent: number; gold: number; frame: number; trim: number; powder: number; gloss: number }
export const BOARD_LOOKS: Record<Skin, BoardLook> = {
  birch: { light: 0xdfa866, dark: 0x9c6530, ink: 0x1c1613, accent: 0xb3201f, gold: 0xe9a331, frame: 0x9a5a3a, trim: 0xd9a441, powder: 0.22, gloss: 0.85 },
  teak: { light: 0xb87941, dark: 0x5e3217, ink: 0x140c08, accent: 0x8e1b14, gold: 0xf1c46a, frame: 0x5b3a2c, trim: 0xc98f3a, powder: 0.28, gloss: 0.7 },
  bottle: { light: 0x2f8a63, dark: 0x0e4a35, ink: 0xf3e7c9, accent: 0xe0451f, gold: 0xf6b90f, frame: 0x8a4a2e, trim: 0xe7b24a, powder: 0.17, gloss: 1 },
  ink: { light: 0x2f46a0, dark: 0x121a4a, ink: 0xe2b04a, accent: 0xc7356f, gold: 0xf6d27a, frame: 0x3a2a2a, trim: 0xf0c25a, powder: 0.12, gloss: 1 },
  rani: { light: 0xe25a9c, dark: 0x9c1f5f, ink: 0x2a0b1f, accent: 0xf6b90f, gold: 0xfff0cf, frame: 0x6e2a3f, trim: 0xf6b90f, powder: 0.15, gloss: 1 },
};

export interface ActLook {
  floor: string; tile: number; floorRough: number; floorTint: number;
  lamp: number; lampPower: number; sky: number; ground: number; fill: number;
  shade: number; back: number; window: number; windowPower: number; bulbs: boolean;
}
export const ACT_LOOKS: ActLook[] = [
  { floor: 'floor_stall', tile: 90, floorRough: 0.72, floorTint: 0xffffff, lamp: 0xffc27a, lampPower: 1, sky: 0x6a7fb5, ground: 0x2a1a10, fill: 0.55, shade: 0x0f5b45, back: 0x07080d, window: 0x4c66a8, windowPower: 2.2, bulbs: false },
  { floor: 'floor_club', tile: 72, floorRough: 0.3, floorTint: 0xffe6da, lamp: 0xffd9a0, lampPower: 1.02, sky: 0x6fa6a0, ground: 0x2b1210, fill: 0.6, shade: 0xb3281c, back: 0x090607, window: 0x58c2a0, windowPower: 2.6, bulbs: false },
  { floor: 'floor_roof', tile: 84, floorRough: 0.8, floorTint: 0xcfdcff, lamp: 0xffc890, lampPower: 0.94, sky: 0x7f9ce8, ground: 0x1a2030, fill: 0.95, shade: 0x21409a, back: 0x060a18, window: 0x8fb0ff, windowPower: 4.2, bulbs: true },
  { floor: 'floor_hall', tile: 80, floorRough: 0.16, floorTint: 0xfff2dd, lamp: 0xffe0a8, lampPower: 1.08, sky: 0xc79a5a, ground: 0x2a1c12, fill: 0.7, shade: 0xb8862c, back: 0x0c0805, window: 0xffb35c, windowPower: 3.4, bulbs: true },
];
export const RANI = 0xe2368f;
