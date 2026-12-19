import * as THREE from 'three';
import { APK_GLOBALS } from '../data/apkLogicData';
import type { BalanceConfig, ModifierId, PlayerProfile, SpellId } from '../data/gameConfig';
import type { HeroRarity } from '../data/heroes';
import type { HuntGoal } from '../data/bosses';
import type { LootKind, MonsterKind } from '../world/ProceduralModels';
import type { WorldThemeId } from '../world/SceneMapLoader';
import type { MinionKind } from './Allies';
import type { Pinata } from './Pinata';
import type { Squad } from './SquadSystem';
import type { BossAttack, BossMotion } from './BossAttack';
import type { settleBook } from '../data/monsterBook';

/* Shapes of the battle's entities and of the snapshot the UI reads, kept apart from the engine itself. */

export type ScreenMode = 'plaza' | 'prematch' | 'playing' | 'paused' | 'results';

export interface ChestEntity {
  playerCards?: string[];
  id: string;
  rarity: HeroRarity;
  x: number;
  z: number;
  ready: boolean;
  respawnTimer: number;
  mesh: THREE.Group;
  glowRing: THREE.Mesh;
}

export interface MonsterEntity {
  pinata?: Pinata;
  id: string;
  kind: MonsterKind;
  x: number;
  z: number;
  homeX: number;
  homeZ: number;
  hp: number;
  maxHp: number;
  damage: number;
  attackCooldown: number;
  attackTimer: number;
  radius: number;
  coinsDrop: number;
  gemsDrop: number;
  alive: boolean;
  respawnTimer: number;
  mesh: THREE.Group;
  customLabel?: string;
  /** Dropped by an event: it does not come back once defeated. */
  singleUse?: boolean;
  /** 1 → 0 squash after taking a hit. */
  squash?: number;
  special?: BossAttack;
}

export interface TreeEntity {
  id: string;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  respawnTimer: number;
  wobble: number;
  mesh: THREE.Group;
}

export interface LootEntity {
  id: string;
  kind: LootKind;
  spellId?: SpellId;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  collected: boolean;
  phase: number;
}

/** Turns an angle towards another along the short way, frame-rate independent. */
export function turnTowards(from: number, to: number, speed: number, dt: number): number {
  const delta = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + delta * (1 - Math.exp(-speed * dt));
}

/** Real globals.csv LOOT_LIFETIME=15s for loose field drops; valuable pickups stay longer, never forever. */
export function lootLifetime(kind: LootKind): number {
  return kind === 'coin' || kind === 'boot' || kind === 'heart' ? APK_GLOBALS.lootLifetimeSec : 75;
}

export interface LobbedSpell {
  ownerSquadId: string;
  spellId: SpellId;
  startX: number;
  startZ: number;
  targetX: number;
  targetZ: number;
  age: number;
  duration: number;
  mesh: THREE.Object3D;
  reticle: THREE.Mesh;
}

export interface AlliedMinion {
  ownerSquadId: string;
  kind: MinionKind;
  motion?: BossMotion;
  x: number;
  z: number;
  hp: number;
  damage: number;
  attackTimer: number;
  life: number;
  mesh: THREE.Object3D;
}

export interface KillFeedEvent {
  id: number;
  text: string;
  accent: string;
  age: number;
}

export interface PendingChestOffer {
  lucky?: boolean;
  chestId: string | null;
  rarity: HeroRarity;
  cost: number;
  choices: {
    heroId: string;
    willFuse: boolean;
  }[];
}

export interface MatchResultSummary {
  rank: number;
  totalSquads: number;
  isTop5: boolean;
  isWin: boolean;
  busted: boolean;
  gems: number;
  kills: number;
  fusions: number;
  chestsOpened: number;
  trophyDelta: number;
  coinsEarned: number;
  placementTaps: number;
  streakExtraTaps: number;
  winStreakAfter: number;
  brokenStreakBeforeLoss: number;
  collection: ReturnType<typeof settleBook>;
  newHunts: HuntGoal[];
  treasures: number;
  fastDigs: number;
  feasts: number;
  melted: number;
  routeReward: number;
  chestMultiplierUsed: 1 | 2 | 3 | 4;
  modifier: ModifierId;
  worldId: WorldThemeId;
  leaderboard: { name: string; gems: number; isPlayer: boolean; alive: boolean; units: number }[];
}

export interface StarChestReveal {
  heroId: string;
  tierLevel: 3 | 4 | 5;
  tierName: string;
  wasPity: boolean;
}

export interface EngineSnapshot {
  screen: ScreenMode;
  profile: PlayerProfile;
  balance: BalanceConfig;
  activeModifier: ModifierId;
  activeWorld: WorldThemeId;
  remainingSeconds: number;
  matchElapsed: number;
  finalMinuteActive: boolean;
  countdownSeconds: number;
  playerSquad: Squad | null;
  playerRank: number;
  aliveSquads: number;
  leaderboard: { id: string; name: string; gems: number; isPlayer: boolean; alive: boolean; units: number }[];
  pendingOffer: PendingChestOffer | null;
  nextChestCost: number;
  nextChestRarity: HeroRarity;
  huntCount: number;
  melted: number;
  nextRing: number | null;
  treasure: { found: number; seconds: number; active: boolean } | null;
  nearbyBoss: { name: string; hp: number; maxHp: number; action: string; danger: boolean; vulnerable: boolean } | null;
  killFeed: KillFeedEvent[];
  result: MatchResultSummary | null;
}

export const SQUAD_COLORS = [
  '#38bdf8',
  '#f43f5e',
  '#f59e0b',
  '#a855f7',
  '#22c55e',
  '#ec4899',
  '#fb923c',
  '#14b8a6',
  '#eab308',
  '#6366f1',
];

// Themed model for the choppable trees of each world (falls back to the grassland pine if missing).
export const CHOPPABLE_TREE_ALIAS: Record<WorldThemeId, string> = {
  grasslands: 'tree',
  desert: 'desert_cactus',
  beach: 'beach_palm',
  citadel: 'citadel_pine',
  snowpeak: 'snowpeak_pine',
  lava: 'tree',
  spooky: 'spooky_tree',
};
