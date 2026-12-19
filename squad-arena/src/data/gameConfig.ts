import rules from './battleRules.json' with { type: 'json' };
import { readTallies, type Tallies } from './monsterBook';
import { readOutfits } from './outfits';
import { avatarId } from './avatars';
import { readHunts, type HuntBook } from './bosses';
import type { ArenaLayout, WorldThemeId } from '../world/SceneMapLoader';
import { APK_BATTLE_MODES, APK_CHESTS, APK_GLOBALS, APK_SPELLS } from './apkLogicData';

export type ModifierId =
  | 'doble_problema'
  | 'sobrecarga_turbo'
  | 'lluvia_gemas'
  | 'cofres_1_moneda'
  | 'gigantes_centro'
  | 'pinata_party'
  | 'super_gem_mine'
  | 'doppelgangers'
  | 'epic_overload'
  | 'loot_goblin_rush'
  | 'golem_meteors'
  | 'hatchling_herder'
  | 'angry_vines'
  | 'anillos'
  | 'fusion_inicial'
  | 'deshielo'
  | 'artilleria'
  | 'garden'
  | 'feast'
  | 'treasure'
  | 'crystal_forest';

export type SpellId = 'fuego' | 'hielo' | 'furia' | 'curacion' | 'bomba' | 'rayo' | 'encoger' | 'tronco' | 'barril' | 'canon' | 'horno';

export type GameModeId = 'gem_hunt' | 'showdown';

export type BotDifficulty = 'normal' | 'competitivo' | 'top1';

export interface GameSettings {
  avatar: string;
  musicVolume: number;
  sfxVolume: number;
  floatingJoystick: boolean;
  highGraphics: boolean;
  showUnitHpBars: boolean;
}

export interface ModifierDefinition {
  id: ModifierId;
  name: string;
  desc: string;
  badgeColor: string;
  icon: string;
}

export interface SpellDefinition {
  id: SpellId;
  name: string;
  desc: string;
  color: string;
  radius: number;
  duration: number;
  damage: number;
  icon: string;
}

export interface BalanceConfig {
  arenaRadius: number;
  matchDurationSeconds: number;
  finalMinuteSeconds: number;
  baseMoveSpeed: number;
  turboSpeedMultiplier: number;
  turboAttackSpeedMultiplier: number;
  grassJineteSpeedBonus: number;
  baseTurboBoots: number;
  bootDrainPerSecond: number;
  bootRegenPerSecond: number;
  chestCostCurve: number[];
  fusionHpMultiplier: number;
  fusionDamageMultiplier: number;
  botCount: number;
  botDifficulty: BotDifficulty;
  selectedModifier: ModifierId | 'random';
  selectedWorld: WorldThemeId;
  layout: ArenaLayout;
  gameMode: GameModeId;
  chestRerollsPerMatch: number;
}

export const MODIFIERS: ModifierDefinition[] = [
  {
    id: 'fusion_inicial',
    name: 'Fusión inicial',
    desc: '¡Empieza con una fusión! Elige tu primera unidad ya fusionada. También los rivales.',
    badgeColor: '#f48df8',
    icon: '⭐',
  },
  {
    id: 'anillos',
    name: 'Anillos de poder',
    desc: 'Cada anillo de la mina vale 100 gemas. Si cae una unidad, sueltas un anillo. Recógelo tras 2,5 s o te lo robarán.',
    badgeColor: '#ffd33e',
    icon: '💍',
  },
  {
    id: 'treasure',
    name: 'Ruta del tesoro',
    desc: 'Sigue la flecha y párate en cada X. Desentierra tres premios y gana gemas extra por rapidez.',
    badgeColor: '#fcb735',
    icon: '🗺️',
  },
  {
    id: 'deshielo',
    name: 'Fuego y hielo',
    desc: 'Sigue la flecha hasta los gigantes de hielo. Coloca un horno para derretir sus espíritus y ganar 3 gemas por cada uno. Busca más hornos en las cajas azules.',
    badgeColor: '#62eaff',
    icon: '❄️',
  },
  {
    id: 'artilleria',
    name: 'Fuego cruzado',
    desc: 'Empieza con un cañón. Dispara durante 18 s. Rompe cajas azules para reponerlo. Solo puedes tener uno activo.',
    badgeColor: '#50cfff',
    icon: '💣',
  },
  {
    id: 'garden',
    name: 'Huerto de miel',
    desc: 'Elige a Mavis, Bea o Pam. Cosecha al parar, recoge colmenas o abre cofres para curarte. Busca los iconos en el radar.',
    badgeColor: '#fcb735',
    icon: '🍯',
  },
  {
    id: 'feast',
    name: 'Festín de batalla',
    desc: 'Tortitas para curarte, bastones para el turbo y calabazas para la furia. ¡Junta los tres y gana 12 gemas!',
    badgeColor: '#ff8b28',
    icon: '🥞',
  },
  {
    id: 'doble_problema',
    name: 'Doble Problema',
    desc: 'Cada cofre entrega 2 copias del héroe elegido. ¡Fusiones ultrarrápidas!',
    badgeColor: '#f59e0b',
    icon: '👥',
  },
  {
    id: 'sobrecarga_turbo',
    name: 'Sobrecarga de Turbo',
    desc: 'Aparecen botas doradas por toda la arena y el Turbo se recarga un 75% más rápido.',
    badgeColor: '#38bdf8',
    icon: '⚡',
  },
  {
    id: 'lluvia_gemas',
    name: 'Lluvia de Gemas',
    desc: 'Monstruos, árboles y cofres sueltan el doble de gemas por toda la arena.',
    badgeColor: '#10b981',
    icon: '💎',
  },
  {
    id: 'cofres_1_moneda',
    name: 'Cofres de 1 Moneda',
    desc: '¡Todos los cofres cuestan solo 1 moneda! Construye un mega-escuadrón caótico.',
    badgeColor: '#eab308',
    icon: '🪙',
  },
  {
    id: 'gigantes_centro',
    name: 'Gigantes del Centro',
    desc: 'Empiezas con un barril de esqueletos. Esquiva el rojo y derrota a los jefes para conseguir llaves de fusión.',
    badgeColor: '#a855f7',
    icon: '👹',
  },
  {
    id: 'doppelgangers',
    name: 'Clones (Doppelgängers)',
    desc: '¡Al elegir un héroe en un cofre, TODO tu escuadrón se transforma en ese héroe!',
    badgeColor: '#ec4899',
    icon: '👯',
  },
  {
    id: 'pinata_party',
    name: 'Fiesta de Piñatas',
    desc: 'Golpea las piñatas para sacar botín. Busca las cuatro gigantes junto a la mina. ¡Cada 5 palos arcoíris ganas una llave!',
    badgeColor: '#f43f5e',
    icon: '🪅',
  },
  {
    id: 'super_gem_mine',
    name: 'Súper Mina de Gemas',
    desc: '¡La Mina de Gemas erupciona desde el principio con el doble de gemas!',
    badgeColor: '#22c55e',
    icon: '💚',
  },
  {
    id: 'epic_overload',
    name: 'Sobrecarga Épica',
    desc: '¡TODOS los cofres de la arena son Épicos! Escuadrones legendarios al instante.',
    badgeColor: '#9333ea',
    icon: '🟣',
  },
  {
    id: 'loot_goblin_rush',
    name: 'Fiebre de Duendes',
    desc: '¡Hordas de Duendes del Botín llenan la arena soltando montañas de oro y gemas!',
    badgeColor: '#eab308',
    icon: '💰',
  },
  {
    id: 'golem_meteors',
    name: 'Meteoros Gólem',
    desc: '¡Meteoritos caen del cielo explotando en llamas e invocando Gólems de Gemas gigantes!',
    badgeColor: '#f97316',
    icon: '☄️',
  },
  {
    id: 'hatchling_herder',
    name: 'Rebaño de Pollitos',
    desc: '¡Recoge Pollitos 3D por el mapa para ganar +3 Gemas al instante por cada uno!',
    badgeColor: '#facc15',
    icon: '🐣',
  },
  {
    id: 'angry_vines',
    name: 'Enredaderas Furiosas',
    desc: '¡Las enredaderas se cierran mucho más rápido forzando batallas brutales en el centro!',
    badgeColor: '#22c55e',
    icon: '🌿',
  },
  {
    id: 'crystal_forest',
    name: 'Bosque de Cristal',
    desc: '¡Empiezas con un Greg Fusionado GRATIS y los árboles sueltan el triple de Gemas!',
    badgeColor: '#38bdf8',
    icon: '🌲',
  },
];

export const MODIFIER_BY_ID: Record<ModifierId, ModifierDefinition> = Object.fromEntries(
  MODIFIERS.map((m) => [m.id, m]),
) as Record<ModifierId, ModifierDefinition>;

export const SPELLS: SpellDefinition[] = [
  {
    id: 'fuego',
    name: 'Bola de Fuego',
    desc: 'Explosión ígnea en área que empuja y quema escuadrones enemigos.',
    color: '#f97316',
    radius: APK_SPELLS.fuego.radius,
    duration: APK_SPELLS.fuego.duration,
    damage: APK_SPELLS.fuego.damage,
    icon: '🔥',
  },
  {
    id: 'hielo',
    name: 'Congelar',
    desc: 'Ralentiza un 55% y congela el ataque de los enemigos en la zona.',
    color: '#38bdf8',
    radius: APK_SPELLS.hielo.radius,
    duration: APK_SPELLS.hielo.duration,
    damage: APK_SPELLS.hielo.damage,
    icon: '❄️',
  },
  {
    id: 'furia',
    name: 'Furia Real',
    desc: 'Tu escuadrón ataca un 50% más rápido e inflige +35% de daño.',
    color: '#c084fc',
    radius: APK_SPELLS.furia.radius,
    duration: APK_SPELLS.furia.duration,
    damage: APK_SPELLS.furia.damage,
    icon: '⚡',
  },
  {
    id: 'curacion',
    name: 'Círculo Vital',
    desc: 'Cura rápidamente (120 HP/s durante 8s) a todas tus unidades dentro del área.',
    color: '#4ade80',
    radius: APK_SPELLS.curacion.radius,
    duration: APK_SPELLS.curacion.duration,
    damage: APK_SPELLS.curacion.damage,
    icon: '💚',
  },
  {
    id: 'bomba',
    name: 'Súper Bomba',
    desc: 'Detonación masiva que destroza enemigos, monstruos y árboles.',
    color: '#ef4444',
    radius: APK_SPELLS.bomba.radius,
    duration: APK_SPELLS.bomba.duration,
    damage: APK_SPELLS.bomba.damage,
    icon: '💣',
  },
  {
    id: 'rayo',
    name: 'Rayo',
    desc: 'Golpea a 3 enemigos cercanos. Daño triple a unidades fusionadas.',
    color: '#facc15',
    radius: 6.2,
    duration: 0.4,
    damage: rules.lightning,
    icon: '⚡',
  },
  {
    id: 'encoger',
    name: 'Encogimiento',
    desc: '¡Encoge a los escuadrones rivales 5s reduciendo su daño y velocidad un 45%!',
    color: '#a855f7',
    radius: 6.0,
    duration: 5.0,
    damage: 110,
    icon: '🔻',
  },
  {
    id: 'horno',
    name: 'Horno',
    desc: 'Invoca espíritus explosivos cada 3 s durante 18 s. Al colocar otro horno sustituyes el anterior.',
    color: '#ff8326',
    radius: 2.8,
    duration: 18,
    damage: 340,
    icon: '🔥',
  },
  {
    id: 'canon',
    name: 'Cañón',
    desc: 'Despliega artillería frente a tu escuadra. Cada bala hace daño de área a rivales y monstruos.',
    color: '#54d8ff',
    radius: 2.4,
    duration: 18,
    damage: 255,
    icon: '💣',
  },
  {
    id: 'barril',
    name: 'Barril de esqueletos',
    desc: 'Golpea al caer y libera hasta tres esqueletos que luchan a tu lado durante 16 segundos.',
    color: '#b57aff',
    radius: 3.6,
    duration: 16,
    damage: 170,
    icon: '💀',
  },
  {
    id: 'tronco',
    name: 'El Tronco',
    desc: '¡Un tronco con pinchos rueda hacia adelante aplastando y empujando todo a su paso!',
    color: '#b45309',
    radius: 3.4,
    duration: 1.2,
    damage: 340,
    icon: '🪵',
  },
];

export const SPELL_BY_ID: Record<SpellId, SpellDefinition> = Object.fromEntries(
  SPELLS.map((s) => [s.id, s]),
) as Record<SpellId, SpellDefinition>;

export const DEFAULT_BALANCE: BalanceConfig = {
  arenaRadius: 56,
  // Real GemHunt BattleDuration=240s (4:00) & BATTLE_FINAL_DURATION=60s from battle_modes.csv + globals.csv
  matchDurationSeconds: APK_BATTLE_MODES.gem_hunt.battleDurationSec,
  finalMinuteSeconds: APK_GLOBALS.battleFinalDurationSec,
  // Calibrated directly from globals.csv:
  // PLAYER_SQUAD_SPEED=2200, TURBO_SPEED=+1650 (1.75x), TURBO_ATTACK_SPEED_INCREASE=+120% (2.2x)
  // TURBO_DURATION_MS=1800 (drain 0.556/s), TURBO_RECHARGE_TO_FULL_MS=2500 (regen 0.40/s)
  baseMoveSpeed: 8.6,
  turboSpeedMultiplier: APK_GLOBALS.turboSpeedMultiplier,
  turboAttackSpeedMultiplier: APK_GLOBALS.turboAttackSpeedMultiplier,
  grassJineteSpeedBonus: 1.28,
  baseTurboBoots: 2,
  bootDrainPerSecond: APK_GLOBALS.bootDrainPerSecond,
  bootRegenPerSecond: APK_GLOBALS.bootRegenPerSecond,
  // Real GemHunt CommonChestCosts=[3, 5, 10, 15, 20, 25, 30, 40, 50] from battle_modes.csv
  chestCostCurve: [...APK_BATTLE_MODES.gem_hunt.commonChestCosts],
  // Real character_fusions.csv: BuffHealth=+200% (3.0x), BuffDamage=+100% (2.0x)
  fusionHpMultiplier: 3.0,
  fusionDamageMultiplier: 2.0,
  botCount: APK_BATTLE_MODES.gem_hunt.teamCount - 1,
  botDifficulty: 'competitivo',
  selectedModifier: 'random',
  selectedWorld: 'grasslands',
  layout: '1',
  gameMode: 'gem_hunt',
  chestRerollsPerMatch: APK_GLOBALS.battleChestRerollCount,
};

export { APK_BATTLE_MODES, APK_CHESTS, APK_GLOBALS };

export const BOT_NAMES = [
  'IbaiGG',
  'ElRubiusX',
  'Top1Madrid',
  'KnekroPro',
  'ZelingESP',
  'GrefgRush',
  'AuronSquad',
  'ValkiriaES',
  'ToroBravo',
  'FuriaBCN',
  'SombraVLC',
  'LoboSevilla',
];

export interface HeroEvolutionInventory {
  babies: number;
  classics: number;
  supers: number;
  ultras: number;
  ultimates: number;
}

export interface ShopDeal {
  id: string;
  kind: 'free_gift' | 'hero_babies' | 'chest_tickets' | 'chest_multiplier';
  heroId?: string;
  amount: number;
  cost: number;
  multiplierValue?: 2 | 3 | 4;
  bought: boolean;
  title: string;
  subtitle: string;
}

export interface QuestProgress {
  id: string;
  type: 'open_chests' | 'bust_monsters' | 'chop_trees' | 'bust_squads' | 'collect_coins';
  title: string;
  icon: string;
  target: number;
  current: number;
  rewardCoins: number;
  rewardPortalEnergy: number;
  claimed: boolean;
}

// Real globals.csv / star_up_sequence_nodes.csv constants
export const PLACEMENT_CHEST_TAPS = [9, 8, 7, 6, 5, 4, 3, 2, 2, 2] as const;
export const WIN_STREAK_EXTRA_TAPS = APK_GLOBALS.winStreakExtraTaps;
export const STAR_CHEST_COST = 500;
export const STAR_CHEST_PITY_COUNT = APK_GLOBALS.starUpPityCount;
export const CONTINUE_STREAK_COST = 1000;
export const EXTRA_TAP_COST = APK_GLOBALS.extraTapCoinCost;
export const CHEST_TICKET_PACK_COST = 6000;

export interface PlazaUpgradeDef {
  id: string;
  modelAlias: string;
  name: string;
  desc: string;
  icon: string;
  cost: number;
  portalEnergy: number;
  starTokens: number;
  posX: number;
  posZ: number;
  rotY: number;
  scale: number;
}

export const PLAZA_UPGRADES: PlazaUpgradeDef[] = [
  {
    id: 'plaza_bench',
    modelAlias: 'plaza_bench',
    name: 'Banco Acogedor',
    desc: 'Un rincón clásico junto a la fogata para tus héroes.',
    icon: '🪑',
    cost: 1500,
    portalEnergy: 60,
    starTokens: 25,
    posX: -4.8,
    posZ: 5.5,
    rotY: 0.45,
    scale: 1.9,
  },
  {
    id: 'plaza_tree',
    modelAlias: 'plaza_tree',
    name: 'Árbol Monumental',
    desc: 'Árbol real de la Plaza que da sombra y vida al entorno.',
    icon: '🌳',
    cost: 2500,
    portalEnergy: 80,
    starTokens: 35,
    posX: 8.8,
    posZ: 3.4,
    rotY: -0.6,
    scale: 3.8,
  },
  {
    id: 'plaza_hottub',
    modelAlias: 'plaza_hottub',
    name: 'Jacuzzi de la Plaza',
    desc: 'Relaja a tus Bárbaros y Montapuercos entre batallas.',
    icon: '🛁',
    cost: 4000,
    portalEnergy: 120,
    starTokens: 50,
    posX: -9.5,
    posZ: 1.8,
    rotY: 0.85,
    scale: 2.8,
  },
  {
    id: 'plaza_sauna',
    modelAlias: 'plaza_sauna',
    name: 'Sauna Nórdica',
    desc: 'Construcción de madera de lujo en el borde de la Plaza.',
    icon: '🛖',
    cost: 5500,
    portalEnergy: 150,
    starTokens: 65,
    posX: 9.8,
    posZ: -3.2,
    rotY: -1.1,
    scale: 3.2,
  },
  {
    id: 'plaza_tower',
    modelAlias: 'plaza_tower',
    name: 'Torre Vigía Real',
    desc: 'Imponente torre de piedra junto al Castillo de la Plaza.',
    icon: '🗼',
    cost: 7500,
    portalEnergy: 200,
    starTokens: 80,
    posX: -10.5,
    posZ: -7.5,
    rotY: 0.4,
    scale: 4.5,
  },
  {
    id: 'plaza_manor',
    modelAlias: 'plaza_manor',
    name: 'Mansión Campeón ES',
    desc: 'La residencia de élite del Top 1 de España en tu Plaza.',
    icon: '🏰',
    cost: 10000,
    portalEnergy: 300,
    starTokens: 120,
    posX: 10.6,
    posZ: -8.2,
    rotY: -0.5,
    scale: 4.6,
  },
];

export const ROUTE_REWARD = 10;
export const routeId = (world: WorldThemeId, layout: ArenaLayout) => world + '/' + layout;

function readRouteRecords(value: unknown): Record<string, number> {
  const best: Record<string, number> = {};
  if (!value || typeof value !== 'object') return best;
  for (const [id, n] of Object.entries(value)) {
    if (/^(grasslands|desert|beach|citadel|snowpeak|lava|spooky)\/(1|2|3|showdown)$/.test(id)
      && id !== 'spooky/3' && Number.isInteger(n) && n > 0 && n <= 3) best[id] = n;
  }
  return best;
}

export interface PlayerProfile {
  playerName: string;
  trophies: number;
  portalEnergy: number;
  coins: number;
  starTokens: number;
  starChestsOpened: number;
  winStreak: number;
  bestWinStreak: number;
  chestTickets: number;
  maxChestTickets: number;
  chestMultipliers: { x2: number; x3: number; x4: number };
  armedMultiplier: 1 | 2 | 3 | 4;
  matchesPlayed: number;
  wins: number;
  top5Finishes: number;
  claimedMilestones: number[];
  unlockedPlazaBuildings: string[];
  outfits: Record<string, string>;
  heroLevels: Record<string, number>;
  heroProgress: Record<string, HeroEvolutionInventory>;
  dailyDeals: ShopDeal[];
  quests: QuestProgress[];
  monsters: Tallies;
  hunts: HuntBook;
  routeRecords: Record<string, number>;
  activeLineup: string[];
  muted: boolean;
  settings: GameSettings;
}

export const JOURNEY_MILESTONES = [
  { id: 1, energy: 100, title: 'Mundo Verde · Novato', rewardCoins: 2500, icon: '🌿' },
  { id: 2, energy: 260, title: 'Cazador de Cofres', rewardCoins: 4000, icon: '📦' },
  { id: 3, energy: 500, title: 'Desierto · Maestro Fusión', rewardCoins: 6500, icon: '🏜️' },
  { id: 4, energy: 850, title: 'Mundo Real · Élite', rewardCoins: 9000, icon: '🏰' },
  { id: 5, energy: 1300, title: 'Mundo Playa · Campeón', rewardCoins: 12000, icon: '🏝️' },
  { id: 6, energy: 1900, title: 'Liga de Escuadrones · Top 1 ES', rewardCoins: 20000, icon: '🏆' },
] as const;

/** The chests need a varied deck: the lineup can never go below this. */
/** The opening count: 3, 2, 1 and then 0 for «¡A LUCHAR!». */
export const COUNTDOWN_SECONDS = 2.8;
export function countdownStep(secondsLeft: number): number {
  return Math.max(0, Math.min(3, Math.ceil((secondsLeft - 0.55) / 0.75)));
}

export const MIN_LINEUP = 6;

/** Gem Pass rewards. Claimed ids share `claimedMilestones` with the journey, so they start at 101. */
export const PASS_TIERS = [
  { id: 101, energy: 100, icon: '🪙', title: 'Nivel 1 · Bolsa de Monedas', coins: 3000 },
  { id: 102, energy: 220, icon: '✨', title: 'Nivel 2 · Cofre de Multiplicadores', coins: 4500 },
  { id: 103, energy: 400, icon: '⭐', title: 'Nivel 3 · Botín Estelar', coins: 6000 },
  { id: 104, energy: 650, icon: '💎', title: 'Nivel 4 · Tesoro de Gemas', coins: 8500 },
  { id: 105, energy: 1000, icon: '👑', title: 'Nivel 5 · Recompensa Súper Pase', coins: 15000 },
];

export function computeHeroLevel(inv: HeroEvolutionInventory | undefined): number {
  if (!inv) return 1;
  if (inv.ultimates > 0) return 5;
  if (inv.ultras > 0) return 4;
  if (inv.supers > 0) return 3;
  if (inv.classics > 0) return 2;
  return 1;
}

export function getReadyMergeTier(inv: HeroEvolutionInventory | undefined): 1 | 2 | 3 | 4 | null {
  if (!inv) return null;
  if (inv.babies >= 10) return 1;
  if (inv.classics >= 10) return 2;
  if (inv.supers >= 10) return 3;
  if (inv.ultras >= 10) return 4;
  return null;
}

export function countHeroesReadyToEvolve(profile: PlayerProfile): number {
  let n = 0;
  for (const id of Object.keys(profile.heroProgress)) {
    if (getReadyMergeTier(profile.heroProgress[id]) !== null) n++;
  }
  return n;
}

export function getStreakExtraTaps(streak: number): number {
  const idx = Math.max(0, Math.min(WIN_STREAK_EXTRA_TAPS.length - 1, streak));
  return WIN_STREAK_EXTRA_TAPS[idx];
}

export function createInitialQuests(): QuestProgress[] {
  return [
    {
      id: 'q_chests',
      type: 'open_chests',
      title: 'Abre 12 Cofres en Batalla',
      icon: '📦',
      target: 12,
      current: 0,
      rewardCoins: 1500,
      rewardPortalEnergy: 80,
      claimed: false,
    },
    {
      id: 'q_monsters',
      type: 'bust_monsters',
      title: 'Derrota 20 Monstruos',
      icon: '👾',
      target: 20,
      current: 0,
      rewardCoins: 2000,
      rewardPortalEnergy: 100,
      claimed: false,
    },
    {
      id: 'q_trees',
      type: 'chop_trees',
      title: 'Tala 8 Árboles con Greg',
      icon: '🪓',
      target: 8,
      current: 0,
      rewardCoins: 1800,
      rewardPortalEnergy: 90,
      claimed: false,
    },
    {
      id: 'q_squads',
      type: 'bust_squads',
      title: 'Elimina 3 Escuadrones Rivales',
      icon: '💥',
      target: 3,
      current: 0,
      rewardCoins: 2500,
      rewardPortalEnergy: 120,
      claimed: false,
    },
    {
      id: 'q_coins',
      type: 'collect_coins',
      title: 'Recoge 120 Monedas en Batalla',
      icon: '🪙',
      target: 120,
      current: 0,
      rewardCoins: 1500,
      rewardPortalEnergy: 75,
      claimed: false,
    },
  ];
}

export function generateDailyShopDeals(lineup: string[]): ShopDeal[] {
  const pool = lineup.length >= 6 ? [...lineup] : ['barbarian', 'hogrider', 'ruffs', 'trader', 'icewizard', 'max'];
  const pick = (i: number) => pool[i % pool.length];
  // Shuffle deterministically-random for fresh shop offers
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return [
    {
      id: `free_${Date.now()}_0`,
      kind: 'free_gift',
      heroId: pick(0),
      amount: 5,
      cost: 0,
      bought: false,
      title: 'Regalo Diario GRATIS',
      subtitle: '+5 Bebés gratis de hoy',
    },
    {
      id: `deal_${Date.now()}_1`,
      kind: 'hero_babies',
      heroId: pick(1),
      amount: 10,
      cost: 8000,
      bought: false,
      title: 'Pack x10 Bebés',
      subtitle: 'Oferta diaria (1 Clásico)',
    },
    {
      id: `deal_${Date.now()}_2`,
      kind: 'hero_babies',
      heroId: pick(2),
      amount: 6,
      cost: 4800,
      bought: false,
      title: 'Pack x6 Bebés',
      subtitle: 'Oferta rápida de Plaza',
    },
    {
      id: `deal_${Date.now()}_3`,
      kind: 'hero_babies',
      heroId: pick(3),
      amount: 8,
      cost: 6400,
      bought: false,
      title: 'Pack x8 Bebés',
      subtitle: 'Oferta competitiva',
    },
    {
      id: `deal_${Date.now()}_4`,
      kind: 'chest_tickets',
      amount: 3,
      cost: CHEST_TICKET_PACK_COST,
      bought: false,
      title: '3 Boletos de Cofre',
      subtitle: 'Recarga tus cofres post-partida',
    },
    {
      id: `deal_${Date.now()}_5`,
      kind: 'chest_multiplier',
      amount: 2,
      multiplierValue: 2,
      cost: 4000,
      bought: false,
      title: '2× Multiplicador x2',
      subtitle: 'Duplica los Bebés del cofre final',
    },
    {
      id: `deal_${Date.now()}_6`,
      kind: 'chest_multiplier',
      amount: 1,
      multiplierValue: 3,
      cost: 5500,
      bought: false,
      title: '1× Multiplicador x3',
      subtitle: 'Triplica los Bebés del cofre final',
    },
    {
      id: `deal_${Date.now()}_7`,
      kind: 'chest_multiplier',
      amount: 1,
      multiplierValue: 4,
      cost: 8000,
      bought: false,
      title: '1× Multiplicador x4',
      subtitle: '¡Cuadruplica los Bebés del cofre!',
    },
  ];
}

const STORAGE_KEY = 'squad_arena_profile_v4';

const DEFAULT_HERO_IDS = [
  'barbarian', 'goblin', 'greg', 'colt', 'primo', 'shelly', 'chicken', 'archer',
  'mavis', 'trader', 'bo', 'heavy', 'poco',
  'hogrider', 'wizard', 'medic', 'dynamike', 'icewizard', 'bandit', 'bea', 'nita', 'jessie', 'penny', 'tank', 'miner', 'pam', 'frank',
  'battlehealer', 'witch', 'archerqueen', 'barbarianking', 'max', 'ruffs', 'leon', 'mortis', 'royaleking', 'drt', 'optimus', 'elita',
] as const;

// Iconic Pre-2.0 Squad League Competitive Top 1 ES Deck (5 Common, 5 Rare, 5 Epic)
export const SQUAD_LEAGUE_META_DECK: string[] = [
  // 5 Common
  'barbarian', 'poco', 'mavis', 'trader', 'shelly',
  // 5 Rare
  'hogrider', 'icewizard', 'miner', 'tank', 'jessie',
  // 5 Epic
  'ruffs', 'barbarianking', 'archerqueen', 'battlehealer', 'max',
];

export const ALL_DEFAULT_HERO_IDS: string[] = [...DEFAULT_HERO_IDS];

export function createDefaultProfile(): PlayerProfile {
  const heroProgress: Record<string, HeroEvolutionInventory> = {};
  const heroLevels: Record<string, number> = {};

  for (const id of DEFAULT_HERO_IDS) {
    // Give starter classics + some heroes ready to evolve (10+ babies) right out of the box!
    const readyStarter = id === 'barbarian' || id === 'hogrider' || id === 'ruffs' || id === 'trader' || id === 'nita' || id === 'mortis';
    heroProgress[id] = {
      babies: readyStarter ? 12 : 4,
      classics: id === 'barbarian' || id === 'archerqueen' || id === 'barbarianking' ? 3 : 2,
      supers: id === 'barbarian' ? 1 : 0,
      ultras: 0,
      ultimates: 0,
    };
    heroLevels[id] = computeHeroLevel(heroProgress[id]);
  }

  const activeLineup = [...DEFAULT_HERO_IDS];
  return {
    playerName: 'ErChosky',
    trophies: 1240,
    portalEnergy: 180,
    coins: 12500,
    starTokens: 470, // Just 3 evolutions (30 tokens) away from opening a Star Chest immediately!
    starChestsOpened: 0,
    winStreak: 3,
    bestWinStreak: 12,
    chestTickets: 3,
    maxChestTickets: 3,
    chestMultipliers: { x2: 3, x3: 1, x4: 1 },
    armedMultiplier: 1,
    matchesPlayed: 0,
    wins: 0,
    top5Finishes: 0,
    claimedMilestones: [],
    unlockedPlazaBuildings: [],
    outfits: {},
    heroLevels,
    heroProgress,
    dailyDeals: generateDailyShopDeals(activeLineup),
    quests: createInitialQuests(),
    monsters: {},
    hunts: {},
    routeRecords: {},
    activeLineup,
    muted: false,
    settings: {
      avatar: avatarId(null),
      musicVolume: 70,
      sfxVolume: 90,
      floatingJoystick: true,
      highGraphics: true,
      showUnitHpBars: true,
    },
  };
}

export function loadProfile(): PlayerProfile {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultProfile();
    const parsed = JSON.parse(raw) as Partial<PlayerProfile>;
    const def = createDefaultProfile();
    const mergedProgress: Record<string, HeroEvolutionInventory> = {
      ...def.heroProgress,
      ...(parsed.heroProgress ?? {}),
    };
    const mergedLevels: Record<string, number> = {};
    for (const id of Object.keys(mergedProgress)) {
      mergedLevels[id] = computeHeroLevel(mergedProgress[id]);
    }
    return {
      ...def,
      ...parsed,
      outfits: readOutfits(parsed.outfits),
      monsters: readTallies(parsed.monsters),
      hunts: readHunts(parsed.hunts),
      routeRecords: readRouteRecords(parsed.routeRecords),
      settings: { ...def.settings, ...parsed.settings },
      heroProgress: mergedProgress,
      heroLevels: { ...def.heroLevels, ...mergedLevels },
      chestMultipliers: { ...def.chestMultipliers, ...(parsed.chestMultipliers ?? {}) },
      dailyDeals:
        Array.isArray(parsed.dailyDeals) && parsed.dailyDeals.length > 0
          ? parsed.dailyDeals
          : def.dailyDeals,
      quests:
        Array.isArray(parsed.quests) && parsed.quests.length > 0
          ? parsed.quests
          : def.quests,
      activeLineup:
        Array.isArray(parsed.activeLineup) && parsed.activeLineup.length >= 6
          ? Array.from(new Set([...parsed.activeLineup, ...DEFAULT_HERO_IDS.filter((id) => !(parsed.heroProgress && id in parsed.heroProgress))]))
          : def.activeLineup,
      unlockedPlazaBuildings: Array.isArray(parsed.unlockedPlazaBuildings) ? parsed.unlockedPlazaBuildings : [],
    };
  } catch {
    return createDefaultProfile();
  }
}

export function saveProfile(profile: PlayerProfile): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage quota / private mode issues
  }
}
