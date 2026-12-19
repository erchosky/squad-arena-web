/**
 * Online protocol (lockstep). Keep in sync with server/protocol.mjs.
 *
 * The server never simulates the battle. It matches players, hands out a seed and then,
 * 30 times per second, sends every client the same "frame": the controls of every human.
 * Each client runs the full deterministic simulation from those frames.
 */

export const PROTOCOL_VERSION = 1;
export const TICK_HZ = 30;
/** Fixed simulation step during an online battle. */
export const SIM_STEP = 1 / 60;
export const STEPS_PER_TICK = 2;
/** Clients report a state checksum every this many ticks (3 s). */
export const HASH_EVERY_TICKS = 90;

export type OnlineWorld = 'grasslands' | 'desert' | 'beach' | 'citadel' | 'snowpeak' | 'spooky' | 'lava';

export interface OnlinePlayerInfo {
  slot: number;
  name: string;
  outfits: Record<string, string>;
  levels: Record<string, number>;
}

export interface OnlineMatchConfig {
  world: OnlineWorld;
  layout: '1';
  mode: 'gem_hunt';
  difficulty: 'normal' | 'competitivo' | 'top1';
  /** Squads in the arena, humans included (the map may hold fewer). */
  squads: number;
}

export interface OnlineSetup {
  matchId: string;
  seed: number;
  slot: number;
  players: OnlinePlayerInfo[];
  cfg: OnlineMatchConfig;
}

/** Action kinds inside a frame: [slot, kind, ...args]. */
export type NetAction =
  | [number, 'spell', number, string]
  | [number, 'pick', string, number]
  | [number, 'reroll', string]
  | [number, 'emote', number];

export interface NetFrame {
  /** Tick number, from 0. */
  k: number;
  /** [slot, stickX*100, stickZ*100, turbo 0/1] for each connected human. */
  i: [number, number, number, number][];
  a?: NetAction[];
  /** Slots that left on this tick: their squad becomes a bot. */
  l?: number[];
}

export type ServerMessage =
  | { t: 'welcome'; online: number }
  | { t: 'queue'; players: number; max: number; startsIn: number | null }
  | { t: 'match'; matchId: string; seed: number; slot: number; players: OnlinePlayerInfo[]; cfg: OnlineMatchConfig }
  | { t: 'picks'; ready: number; total: number; timeout: number }
  | { t: 'start'; starters: number[]; left: number[] }
  | ({ t: 'f' } & NetFrame)
  | { t: 'desync'; tick: number }
  | { t: 'dropped'; reason: string }
  | { t: 'pong'; c: number }
  | { t: 'error'; code: string; message: string };

export type ClientMessage =
  | { t: 'hello'; v: number; build: string; name: string; outfits: Record<string, string>; levels: Record<string, number> }
  | { t: 'queue' }
  | { t: 'cancel' }
  | { t: 'loaded' }
  | { t: 'starter'; i: number }
  | { t: 'in'; x: number; z: number; b: number }
  | { t: 'act'; a: unknown[] }
  | { t: 'hash'; k: number; h: string }
  | { t: 'leave' }
  | { t: 'ping'; c: number };

/** What the engine needs from the network while an online match runs. */
export interface OnlineBridge {
  sendStarter(index: number): void;
  sendAction(action: unknown[]): void;
  leave(): void;
}

/** Inline 32-bit FNV-1a, enough to notice that two clients drifted apart. */
export function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}
