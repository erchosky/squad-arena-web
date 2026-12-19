import { evolutionModel } from '../data/evolutions';
import * as THREE from 'three';
import { APK_BATTLE_MODES } from '../data/apkLogicData';
import { EVOLUTION_TIERS, HERO_BY_ID, type HeroDefinition, type HeroRarity } from '../data/heroes';
import type { BalanceConfig, ModifierId, SpellId } from '../data/gameConfig';
import { createHeroMesh, type UnitVisualRefs } from '../world/ProceduralModels';

export interface SquadUnit {
  uid: string;
  heroId: string;
  level: number;
  def: HeroDefinition;
  fused: boolean;
  hp: number;
  maxHp: number;
  healerBonus: number;
  damage: number;
  attackCooldown: number;
  attackTimer: number;
  attackCount: number;
  enrageTimer: number;
  hitFlashTimer: number;
  swingAnim: number;
  leapAnim: number;
  x: number;
  z: number;
  targetOffsetX: number;
  targetOffsetZ: number;
  visuals: UnitVisualRefs;
  /** Direction the hero wants to face; the model turns towards it. */
  yaw: number;
}

export interface Squad {
  id: string;
  name: string;
  outfits?: Readonly<Record<string, string>>;
  isPlayer: boolean;
  /** Online: a human squad (ours or a remote player's) moved by the server frames. */
  human?: boolean;
  netX?: number;
  netZ?: number;
  netTurbo?: boolean;
  /** Online: this player's hero levels (otherwise the local profile or the bot difficulty). */
  heroLevels?: Readonly<Record<string, number>>;
  /** Online: the chest offer of a remote human, simulated on every client. */
  netOffer?: import('./MatchTypes').PendingChestOffer | null;
  color: string;
  x: number;
  z: number;
  vx: number;
  vz: number;
  facingX: number;
  facingZ: number;
  isMoving: boolean;
  inGrass: boolean;
  alive: boolean;
  bustedAt: number | null;
  coins: number;
  traderCoinProgress: number;
  drtCoinProgress: number;
  gems: number;
  rings: number;
  freeChestKeys: number;
  fusionKeys: number;
  chestRerollsLeft: number;
  kills: number;
  fusionsCount: number;
  chestsOpened: number;
  // Turbo boots
  maxBoots: number;
  boots: number; // fractional boots, e.g. 2.0 = 2 full boots
  turboActive: boolean;
  wasTurboActive: boolean;
  /** Seconds the current Turbo has lasted. */
  turboSeconds: number;
  // Active buffs / debuffs
  menu: Set<import('./Feast').Food>;
  sticks: number;
  feasts: number;
  carrots: number;
  rageTimer: number;
  freezeTimer: number;
  shrinkTimer: number;
  inVines: boolean;
  vineExposureSec: number;
  // Active hero ability timers & orbiting bees (Bea)
  chickTimer: number;
  witchSummonTimer: number;
  medicPackTimer: number;
  maxSurgeTimer: number;
  optimusPulseTimer: number;
  grassTurboFxTimer: number;
  beeAngle: number;
  bees: number;
  beeHitCooldown: number;
  beeMeshes: THREE.Group[];
  // Spells (1 slot normally, 2 with Mago)
  spells: SpellId[];
  units: SquadUnit[];
  // World visual elements for the squad ring
  ringGroup: THREE.Group;
  ringMesh: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  // AI memory
  aiStateTimer: number;
  /** Seconds a bot keeps running from a stronger squad after getting out of its reach. */
  aiFleeTimer: number;
  /** Seconds a bot keeps heading inwards after touching the edge of the vines. */
  aiRetreatTimer: number;
  /** Seconds spent chasing without catching anyone; below zero, the bot is taking a break from it. */
  aiChaseTimer: number;
  aiTargetX: number;
  aiTargetZ: number;
  aiDesiredTurbo: boolean;
}

let unitUidSeq = 1;

// Authentic Squad Busters 1.0 glowing radial aura ring texture (soft luminous interior + crisp outer halo!)
function createSquadAuraTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 16, 128, 128, 124);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 0.02)');
  grad.addColorStop(0.80, 'rgba(255, 255, 255, 0.09)');
  grad.addColorStop(0.90, 'rgba(255, 255, 255, 0.28)');
  grad.addColorStop(0.93, 'rgba(255, 255, 255, 0.96)');
  grad.addColorStop(0.97, 'rgba(255, 255, 255, 0.92)');
  grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const SQUAD_AURA_TEX = createSquadAuraTexture();
const SQUAD_AURA_GEO = new THREE.PlaneGeometry(7.6, 7.6);

export function createSquad(opts: {
  id: string;
  name: string;
  isPlayer: boolean;
  color: string;
  x: number;
  z: number;
  balance: BalanceConfig;
}): Squad {
  const ringGroup = new THREE.Group();
  ringGroup.position.set(opts.x, 0.07, opts.z);

  const ringMat = new THREE.MeshBasicMaterial({
    color: opts.isPlayer ? '#38bdf8' : opts.color,
    map: SQUAD_AURA_TEX,
    transparent: true,
    opacity: opts.isPlayer ? 0.82 : 0.48,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  ringMat.userData.ownedByInstance = true;
  const ringMesh = new THREE.Mesh(SQUAD_AURA_GEO, ringMat);
  ringMesh.rotation.x = -Math.PI / 2;
  ringGroup.add(ringMesh);

  return {
    id: opts.id,
    name: opts.name,
    isPlayer: opts.isPlayer,
    color: opts.color,
    x: opts.x,
    z: opts.z,
    vx: 0,
    vz: 0,
    facingX: 0,
    facingZ: 1,
    isMoving: false,
    inGrass: false,
    alive: true,
    bustedAt: null,
    coins: 3, // Enough for opening first chest quickly after 1 blue box!
    traderCoinProgress: 0,
    drtCoinProgress: 0,
    gems: 0,
    rings: 0,
    freeChestKeys: 0,
    fusionKeys: 0,
    chestRerollsLeft: opts.balance.chestRerollsPerMatch,
    kills: 0,
    fusionsCount: 0,
    chestsOpened: 0,
    maxBoots: opts.balance.baseTurboBoots,
    boots: opts.balance.baseTurboBoots,
    turboActive: false,
    wasTurboActive: false,
    turboSeconds: 0,
    menu: new Set(),
    sticks: 0,
    feasts: 0,
    carrots: 0,
    rageTimer: 0,
    freezeTimer: 0,
    shrinkTimer: 0,
    inVines: false,
    vineExposureSec: 0,
    chickTimer: 0,
    witchSummonTimer: 3.5,
    medicPackTimer: 3.0,
    maxSurgeTimer: 4.0,
    optimusPulseTimer: 4.5,
    grassTurboFxTimer: 0,
    beeAngle: 0,
    bees: 0,
    beeHitCooldown: 0,
    beeMeshes: [],
    spells: [],
    units: [],
    ringGroup,
    ringMesh,
    ringMat,
    aiStateTimer: 0,
    aiFleeTimer: 0,
    aiRetreatTimer: 0,
    aiChaseTimer: 0,
    aiTargetX: opts.x,
    aiTargetZ: opts.z,
    aiDesiredTurbo: false,
  };
}

export function getSquadAttackRadius(squad: Squad): number {
  // Tight, responsive Squad Busters circle (starts compact ~3.6m and grows organically with your squad!)
  const base = 3.6;
  const growth = Math.min(2.8, (squad.units.length - 1) * 0.28);
  const hasLongRange = squad.units.some((u) => u.def.isRanged && u.def.attackRange >= 7.5);
  return base + growth + (hasLongRange ? 0.9 : 0);
}

/**
 * Authentic Squad Busters chest cost rule (battle_modes.csv):
 * - GemHunt: [3, 5, 10, 15, 20, 25, 30, 40, 50]
 * - Showdown: Common [3..50], Rare [10,10,10,15..50], Epic [20,20,20,20,20,25..50]
 * Each non-fused unit AND each fused unit counts as 1 slot toward chest cost,
 * so fusing 3 units into 1 reduces your chest price!
 */
export function getNextChestCost(
  squad: Squad,
  balance: BalanceConfig,
  modifier: ModifierId,
  chestRarity: HeroRarity = 'common',
): number {
  if (squad.freeChestKeys > 0 || squad.fusionKeys > 0) return 0;
  if (modifier === 'cofres_1_moneda') return 1;
  const count = Math.max(0, squad.units.length - 1);
  const modeDef = APK_BATTLE_MODES[balance.gameMode];
  const curve =
    balance.gameMode === 'showdown' && modeDef
      ? chestRarity === 'epic'
        ? modeDef.epicChestCosts
        : chestRarity === 'rare'
          ? modeDef.rareChestCosts
          : modeDef.commonChestCosts
      : balance.chestCostCurve;
  const idx = Math.min(curve.length - 1, count);
  return curve[idx];
}

export function getSquadMaxSpellSlots(squad: Squad): number {
  return squad.units.some((u) => u.heroId === 'wizard') ? 2 : 1;
}

export function squadHasHero(squad: Squad, heroId: string): boolean {
  return squad.units.some((u) => u.heroId === heroId);
}

export function getSquadPowerScore(squad: Squad): number {
  let score = 0;
  for (const u of squad.units) {
    score += (u.hp / 220) + (u.damage / Math.max(0.25, u.attackCooldown)) * 0.045 + (u.fused ? 10 : 0);
  }
  return score;
}

export function getSquadTotalHp(squad: Squad): { current: number; max: number } {
  let current = 0;
  let max = 0;
  for (const u of squad.units) {
    current += Math.max(0, u.hp);
    max += u.maxHp;
  }
  return { current, max };
}

export function computeSanadoraHpBonus(squad: Squad): number {
  let bonus = 0;
  for (const u of squad.units) {
    if (u.heroId === 'battlehealer') {
      bonus += u.fused ? 750 : 400;
    }
  }
  return bonus;
}

export function addUnitToSquad(opts: {
  squad: Squad;
  heroId: string;
  heroLevel: number;
  balance: BalanceConfig;
  scene: THREE.Scene;
  fused?: boolean;
}): { unit: SquadUnit; fusedTriggered: boolean; fusedUnit?: SquadUnit } {
  const { squad, heroId, heroLevel, balance, scene, fused = false } = opts;
  const def = HERO_BY_ID[heroId];
  const tier = EVOLUTION_TIERS[Math.max(0, Math.min(EVOLUTION_TIERS.length - 1, heroLevel - 1))];
  const sanadoraBonus = computeSanadoraHpBonus(squad);

  const apkFusHp = def.apkStats?.fusionHpMult ?? 3.0;
  const apkFusDmg = def.apkStats?.fusionDmgMult ?? 2.0;
  // Blend per-hero character_fusions.csv multiplier with any live balance-editor adjustment
  const hpMult = fused ? apkFusHp * (balance.fusionHpMultiplier / 3.0) : 1;
  const dmgMult = fused ? apkFusDmg * (balance.fusionDamageMultiplier / 2.0) : 1;

  const maxHp = Math.round(def.hp * tier.hpMult * hpMult + sanadoraBonus);
  const damage = Math.round(def.damage * tier.dmgMult * dmgMult);

  const model = squad.outfits?.[heroId] ?? (squad.isPlayer ? evolutionModel(heroId, heroLevel, fused) : undefined);
  const visuals = createHeroMesh(def, fused, model);
  if (fused && def.apkStats?.fusionScaleMult && def.apkStats.fusionScaleMult > 1.45) {
    // e.g. Chicken IncreaseSize=60% in character_fusions.csv!
    visuals.group.scale.multiplyScalar(def.apkStats.fusionScaleMult / 1.4);
  }
  visuals.group.position.set(squad.x, 0, squad.z);
  visuals.group.rotation.y = Math.atan2(squad.facingX, squad.facingZ);
  scene.add(visuals.group);

  const unit: SquadUnit = {
    uid: `u-${unitUidSeq++}`,
    heroId,
    level: heroLevel,
    def,
    fused,
    hp: maxHp,
    healerBonus: sanadoraBonus,
    maxHp,
    damage,
    attackCooldown: def.attackCooldown,
    attackTimer: 0.15,
    // character_fusions.csv FillSuper=TRUE pre-charges the fused unit's Super immediately!
    attackCount: fused && def.apkStats?.fusionFillSuper ? 3 : 0,
    enrageTimer: 0,
    hitFlashTimer: 0,
    swingAnim: 0,
    leapAnim: 0,
    x: squad.x,
    z: squad.z,
    targetOffsetX: 0,
    targetOffsetZ: 0,
    visuals,
    yaw: Math.atan2(squad.facingX, squad.facingZ),
  };

  squad.units.push(unit);

  // If this unit is Pollo (Chicken), immediately boost Turbo boots
  if (heroId === 'chicken') {
    const gain = fused ? 3 : 2;
    squad.maxBoots = Math.min(8, squad.maxBoots + (fused ? 2 : 1));
    squad.boots = Math.min(squad.maxBoots, squad.boots + gain);
  }

  // Check for 3-of-a-kind Auto-Fusion!
  if (!fused) {
    const unfusedCopies = squad.units.filter((u) => u.heroId === heroId && !u.fused);
    if (unfusedCopies.length >= 3) {
      const toRemove = unfusedCopies.slice(0, 3);
      for (const old of toRemove) {
        scene.remove(old.visuals.group);
        const idx = squad.units.indexOf(old);
        if (idx !== -1) squad.units.splice(idx, 1);
      }
      squad.fusionsCount += 1;
      const fusedRes = addUnitToSquad({
        squad,
        heroId,
        heroLevel,
        balance,
        scene,
        fused: true,
      });
      return { unit: fusedRes.unit, fusedTriggered: true, fusedUnit: fusedRes.unit };
    }
  }

  recomputeFormationOffsets(squad);
  return { unit, fusedTriggered: false };
}

export function canPickTriggerFusion(squad: Squad, heroId: string, copies = 1, clones = false): boolean {
  if (squad.fusionKeys > 0) return true;
  const unfused = squad.units.filter((u) => (clones || u.heroId === heroId) && !u.fused).length;
  return unfused + copies >= 3;
}

export function recomputeFormationOffsets(squad: Squad): void {
  // Reconcile the aura on every membership change. A fused healer replaces three bonuses.
  const total = computeSanadoraHpBonus(squad);
  for (const unit of squad.units) {
    const bonus = total - (unit.heroId === 'battlehealer' ? (unit.fused ? 750 : 400) : 0);
    const delta = bonus - unit.healerBonus;
    unit.maxHp += delta;
    unit.hp = Math.min(unit.maxHp, unit.hp + Math.max(0, delta));
    unit.healerBonus = bonus;
  }

  // Local +Z is forward. Put defenders on the leading edge and ranged units behind them.
  const rank = (u: SquadUnit) => u.def.apkStats?.position === 'defender' ? 0
    : u.def.formation === 'front' ? 1 : u.def.formation === 'mid' ? 2 : 3;
  const ordered = [...squad.units].sort((a, b) => rank(a) - rank(b));
  const count = ordered.length;
  if (!count) return;
  const rows = Math.max(1, Math.round(Math.sqrt(count)));
  const spacing = Math.min(1.65, 5.6 / Math.max(1, Math.ceil(count / rows) - 1));
  let index = 0;
  for (let row = 0; row < rows; row++) {
    const width = Math.ceil((count - index) / (rows - row));
    for (let col = 0; col < width; col++) {
      const u = ordered[index++];
      u.targetOffsetX = (col - (width - 1) / 2) * spacing;
      u.targetOffsetZ = ((rows - 1) / 2 - row) * spacing;
    }
  }
  if (count === 2 && rank(ordered[0]) !== rank(ordered[1])) {
    ordered[0].targetOffsetZ = .72;
    ordered[1].targetOffsetZ = -.72;
  }
}

export function updateSquadRingVisual(squad: Squad, isAttackingEnemy: boolean): void {
  const radius = getSquadAttackRadius(squad);
  squad.ringGroup.position.set(squad.x, 0.08, squad.z);
  const scale = radius / 3.6;
  squad.ringMesh.scale.setScalar(scale);
  if (squad.isPlayer) {
    if (squad.turboActive) {
      squad.ringMat.color.set('#facc15');
      squad.ringMat.opacity = 0.92;
    } else if (isAttackingEnemy) {
      squad.ringMat.color.set('#fb7185');
      squad.ringMat.opacity = 0.9;
    } else if (!squad.isMoving) {
      squad.ringMat.color.set('#38bdf8');
      squad.ringMat.opacity = 0.84;
    } else {
      squad.ringMat.color.set('#7dd3fc');
      squad.ringMat.opacity = 0.56;
    }
  } else {
    squad.ringMat.opacity = squad.alive ? 0.48 : 0;
  }
}
