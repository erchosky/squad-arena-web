import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GradingPipeline } from '../core/GradingPipeline';
import { Loop } from '../core/Loop';
import { createRenderer, resizeRenderer } from '../core/Renderer';
import { markOwned, releaseObject3D } from '../utils/dispose';
import { APK_BATTLE_MODES, APK_CHESTS, APK_GLOBALS, APK_NPC_LOOT } from '../data/apkLogicData';
import {
  ALL_DEFAULT_HERO_IDS,
  BOT_NAMES,
  computeHeroLevel,
  CONTINUE_STREAK_COST,
  DEFAULT_BALANCE,
  EXTRA_TAP_COST,
  generateDailyShopDeals,
  getReadyMergeTier,
  getStreakExtraTaps,
  JOURNEY_MILESTONES,
  loadProfile,
  COUNTDOWN_SECONDS,
  countdownStep,
  MIN_LINEUP,
  MODIFIERS,
  PASS_TIERS,
  PLACEMENT_CHEST_TAPS,
  PLAZA_UPGRADES,
  saveProfile,
  SPELL_BY_ID,
  SPELLS,
  SQUAD_LEAGUE_META_DECK,
  STAR_CHEST_COST,
  STAR_CHEST_PITY_COUNT,
  type BalanceConfig,
  type GameSettings,
  type ModifierId,
  type PlayerProfile,
  type SpellId,
} from '../data/gameConfig';
import {
  BABIES_PER_MERGE,
  EVOLUTION_TIERS,
  HERO_BY_ID,
  HERO_ROSTER,
  registerCustomHero,
  type HeroDefinition,
  type HeroRarity,
} from '../data/heroes';
import { SoundFX } from '../systems/SoundFX';
import { createSeededRandom } from '../utils/random';
import { AssetLibrary } from '../world/AssetLibrary';
import { staticModel } from '../world/StaticModels';
import { LootRenderer } from './LootRenderer';
import { Warmup } from '../core/Warmup';
import {
  createChestMesh,
  createHeroMesh,
  createBeeMesh,
  createLootMesh,
  createMonsterMesh,
  createTreeMesh,
  useShowcaseShadow,
  type LootKind,
  type MonsterKind,
  type UnitVisualRefs,
} from '../world/ProceduralModels';
import {
  isTallGrassWorldPos,
  isWalkableWorldPos,
  loadPlazaScene,
  loadWorldMap,
  PLAZA_SCENE_MODELS,
  type ParsedWorldMap,
  type WorldThemeId,
} from '../world/SceneMapLoader';
import { updateAmbient } from '../world/Ambient';
import { Navigator } from './Navigator';
import { chooseBotChestHero, computeBotIntent } from './BotAI';
import {
  addUnitToSquad,
  canPickTriggerFusion,
  createSquad,
  getNextChestCost,
  getSquadAttackRadius,
  getSquadMaxSpellSlots,
  getSquadTotalHp,
  recomputeFormationOffsets,
  squadHasHero,
  updateSquadRingVisual,
  type Squad,
  type SquadUnit,
} from './SquadSystem';
import { VfxSystem } from './VfxSystem';

export type ScreenMode = 'plaza' | 'prematch' | 'playing' | 'paused' | 'results';

export interface ChestEntity {
  id: string;
  rarity: HeroRarity;
  x: number;
  z: number;
  ready: boolean;
  respawnTimer: number;
  mesh: THREE.Group;
  lid: THREE.Mesh;
  glowRing: THREE.Mesh;
}

export interface MonsterEntity {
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
}

const WORLD_BOSS_META: Record<WorldThemeId, { alias: string; name: string }> = {
  grasslands: { alias: 'boss_tree', name: '🌳 ÁRBOL GIGANTE' },
  desert: { alias: 'boss_dragon', name: '🐉 BEBÉ DRAGÓN' },
  beach: { alias: 'boss_kaiju', name: '🦖 KAIJU' },
  citadel: { alias: 'boss_megaknight', name: '⚔️ MEGACABALLERO' },
  snowpeak: { alias: 'boss_yeti', name: '❄️ YETI' },
  lava: { alias: 'boss_pekka', name: '🤖 P.E.K.K.A.' },
  spooky: { alias: 'boss_kaiju_spooky', name: '🎃 KAIJU TENEBROSO' },
};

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
function turnTowards(from: number, to: number, speed: number, dt: number): number {
  const delta = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + delta * (1 - Math.exp(-speed * dt));
}

/** Real globals.csv LOOT_LIFETIME=15s for loose field drops; valuable pickups stay longer, never forever. */
function lootLifetime(kind: LootKind): number {
  return kind === 'coin' || kind === 'boot' || kind === 'heart' ? APK_GLOBALS.lootLifetimeSec : 75;
}

interface LobbedSpell {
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

interface AlliedMinion {
  ownerSquadId: string;
  kind: 'skeleton' | 'bear' | 'turret' | 'undead' | 'megacrab' | 'recruit';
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
  nearbyBoss: { name: string; hp: number; maxHp: number } | null;
  killFeed: KillFeedEvent[];
  result: MatchResultSummary | null;
}

const SQUAD_COLORS = [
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
const CHOPPABLE_TREE_ALIAS: Record<WorldThemeId, string> = {
  grasslands: 'tree',
  desert: 'desert_cactus',
  beach: 'beach_palm',
  citadel: 'citadel_pine',
  snowpeak: 'snowpeak_pine',
  lava: 'tree',
  spooky: 'spooky_tree',
};

export class MatchEngine {
  readonly renderer: THREE.WebGLRenderer;
  private readonly grading: GradingPipeline;
  readonly scene = new THREE.Scene();
  // Tactical Squad Busters camera FOV (42 deg -> crisp heroes AND full tactical sightlines to chests/enemies!)
  readonly camera = new THREE.PerspectiveCamera(42, 1, 0.5, 220);
  readonly sound = new SoundFX();
  readonly vfx = new VfxSystem();

  profile: PlayerProfile = loadProfile();
  balance: BalanceConfig = { ...DEFAULT_BALANCE };

  private readonly loop: Loop;
  private readonly overlayCanvas: HTMLCanvasElement;
  private readonly overlayCtx: CanvasRenderingContext2D;
  private readonly minimapCanvas: HTMLCanvasElement;
  private readonly minimapCtx: CanvasRenderingContext2D;
  private readonly hudSpriteCoin = new Image();
  private readonly hudSpriteGem = new Image();
  private readonly hudSpriteKey = new Image();

  private mapRoot = new THREE.Group();
  private plazaMapRoot = new THREE.Group();
  readonly plazaReady: Promise<void>;
  private currentMap: ParsedWorldMap | null = null;
  private readonly worldGroup = new THREE.Group();
  private readonly plazaGroup = new THREE.Group();

  private screen: ScreenMode = 'plaza';
  private rng = createSeededRandom(42);
  private readonly plazaRng = createSeededRandom(17);
  private frame = 0;
  private matchElapsed = 0;
  private remainingSeconds = DEFAULT_BALANCE.matchDurationSeconds;
  private countdownSeconds = 0;
  private finalMinuteTriggered = false;
  private chestPhase: HeroRarity = 'common';
  private gemMineEruptTimer = 0;
  private vineRadius = 62;
  private activeModifier: ModifierId = 'doble_problema';
  private turboDustAccum = 0;
  private matchMonstersBusted = 0;
  private matchTreesChopped = 0;
  private matchCoinsCollected = 0;

  // Entities
  private squads: Squad[] = [];
  private playerSquad: Squad | null = null;
  private chests: ChestEntity[] = [];
  private monsters: MonsterEntity[] = [];
  private trees: TreeEntity[] = [];
  private loot: LootEntity[] = [];
  private readonly lootView = new LootRenderer();
  private readonly viewPlanes = new THREE.Frustum();
  private readonly viewMatrix = new THREE.Matrix4();
  private readonly viewSphere = new THREE.Sphere();
  private simTime = 0;
  // Canvas size in CSS pixels. Reading clientWidth every frame forced a layout whenever the HUD changed.
  private viewWidth = 1;
  private viewHeight = 1;
  private sizeDirty = true;
  private readonly resizeObserver = new ResizeObserver(() => { this.sizeDirty = true; });
  private readonly handleWindowResize = () => { this.sizeDirty = true; };
  private readonly handleContextRestored = () => { this.frameDirty = true; };
  /** A still picture (pause, menu covering the plaza) is drawn once and then left alone. */
  private frameDirty = true;
  private readonly warmup: Warmup;
  private plazaCovered = false;
  /** The arena is being swapped in: hold the last picture under the loading message. */
  private preparing = false;
  private lobbedSpells: LobbedSpell[] = [];
  private rollingLogs: {
    ownerSquadId: string;
    x: number;
    z: number;
    vx: number;
    vz: number;
    life: number;
    damage: number;
    hitIds: Set<string>;
    mesh: THREE.Mesh;
  }[] = [];
  private meteorSeq = 0;
  private meteorTimer = 12;
  private minions: AlliedMinion[] = [];
  private killFeed: KillFeedEvent[] = [];
  private killFeedSeq = 1;
  private lootSeq = 1;

  // Live 3D Hero Showcase Stage (used inside Escuadrón menu!)
  private showcaseGroup = new THREE.Group();
  private showcaseHeroId: string | null = null;
  private showcaseUnit: UnitVisualRefs | null = null;
  private showcaseAttackTimer = 0;

  // Target lock visual ring under player's current attack target
  private targetLockRing: THREE.Mesh;

  // Pending chest / starter picker
  private pendingOffer: PendingChestOffer | null = null;
  private lastResult: MatchResultSummary | null = null;

  // Lighting rig (follows player for razor-sharp shadows + adapts to all 6 biomes!)
  private hemiLight!: THREE.HemisphereLight;
  private sunLight!: THREE.DirectionalLight;
  private rimFillLight!: THREE.DirectionalLight;
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;
  private currentFov = 42;

  // Input state
  private keys = new Set<string>();
  private stickX = 0;
  private stickZ = 0;
  private turboButtonHeld = false;
  private cameraShake = 0;
  private hitstopTimer = 0;
  private cameraPos = new THREE.Vector3(0, 16, 14);
  private cameraTarget = new THREE.Vector3(0, 0, 0);
  private readonly projectTmp = new THREE.Vector3();
  // Objects detached from the scene this frame; freed after render if nobody re-attached them.
  private readonly pendingRelease = new Set<THREE.Object3D>();
  private readonly trackRemoval = (event: { child: THREE.Object3D }) => {
    this.pendingRelease.add(event.child);
  };
  private static readonly SHADOW_FIT_HEIGHTS = [0, 5];
  private readonly shadowFitRay = new THREE.Vector3();
  private readonly shadowFitHit = new THREE.Vector3();
  // Light-view basis for a sun at target + (20, 44, 24) looking at the target (same math as Matrix4.lookAt).
  private readonly shadowFitRight = new THREE.Vector3(0, 1, 0)
    .cross(new THREE.Vector3(20, 44, 24).normalize())
    .normalize();
  private readonly shadowFitUp = new THREE.Vector3(20, 44, 24).normalize().cross(this.shadowFitRight).normalize();
  private minimapTerrain: HTMLCanvasElement | null = null;
  private minimapTerrainKey: unknown = null;
  private minimapVisible = false;
  private navigator: Navigator | null = null;

  // Strolling animated showcase units in the REAL Plaza (interactive tap-to-react!)
  private plazaUnits: {
    key: string;
    heroId: string;
    refs: UnitVisualRefs;
    x: number;
    z: number;
    targetX: number;
    targetZ: number;
    waitTimer: number;
    jumpAnim: number;
  }[] = [];
  private readonly raycaster = new THREE.Raycaster();
  private readonly ptrNdc = new THREE.Vector2();

  // UI listener
  private onStateChange?: (snap: EngineSnapshot) => void;
  private uiSyncAccum = 0;
  private startingMatch: Promise<void> | null = null;
  private pausedForScreenshot = false;
  private reducedMotion = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    overlayCanvas: HTMLCanvasElement,
    minimapCanvas: HTMLCanvasElement,
  ) {
    this.renderer = createRenderer(canvas);
    this.renderer.toneMappingExposure = 1.12;
    // Count the scene, shadows and final grade together, not just the fullscreen triangle.
    this.renderer.info.autoReset = false;
    this.grading = new GradingPipeline(this.renderer, this.scene, this.camera);
    this.grading.setSceneGrading('plaza');
    this.warmup = new Warmup(this.renderer, this.scene);
    this.overlayCanvas = overlayCanvas;
    const oCtx = overlayCanvas.getContext('2d');
    if (!oCtx) throw new Error('Failed to get 2D overlay context');
    this.overlayCtx = oCtx;

    this.minimapCanvas = minimapCanvas;
    const mCtx = minimapCanvas.getContext('2d');
    if (!mCtx) throw new Error('Failed to get minimap 2D context');
    this.minimapCtx = mCtx;

    this.hudSpriteCoin.src = '/local-converted/ui/icon_coin.png';
    this.hudSpriteGem.src = '/local-converted/ui/icon_gem.png';
    this.hudSpriteKey.src = '/local-converted/ui/icon_key.png';

    this.sound.setMuted(this.profile.muted);

    this.setupLighting();
    for (const parent of [this.scene, this.worldGroup, this.plazaGroup, this.showcaseGroup]) {
      parent.addEventListener('childremoved', this.trackRemoval);
    }
    this.applyWorldLighting('plaza');
    this.scene.add(this.mapRoot);
    this.scene.add(this.plazaMapRoot);
    this.scene.add(this.worldGroup);
    this.scene.add(this.plazaGroup);
    this.scene.add(this.showcaseGroup);
    this.showcaseGroup.visible = false;
    this.scene.add(this.vfx.group);
    this.scene.add(this.lootView.group);
    this.mapRoot.visible = false;

    this.targetLockRing = new THREE.Mesh(
      new THREE.RingGeometry(0.95, 1.28, 24),
      new THREE.MeshBasicMaterial({
        color: '#ef4444',
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide, forceSinglePass: true,
        depthWrite: false,
      }),
    );
    this.targetLockRing.rotation.x = -Math.PI / 2;
    this.targetLockRing.position.y = 0.12;
    this.targetLockRing.visible = false;
    this.scene.add(this.targetLockRing);

    this.rebuildPlazaShowcase();
    this.bindKeyboard();
    this.canvas.addEventListener('pointerdown', this.handlePlazaTap);
    this.canvas.addEventListener('webglcontextrestored', this.handleContextRestored);
    this.resizeObserver.observe(canvas);
    window.addEventListener('resize', this.handleWindowResize);
    this.syncRenderSize(true);

    // First only what the lobby shows; the other 180-odd files follow in the background.
    this.plazaReady = AssetLibrary.preload([...PLAZA_SCENE_MODELS, ...this.plazaModels()]).then(async () => {
      const plazaScene = await loadPlazaScene();
      while (this.plazaMapRoot.children.length > 0) {
        this.plazaMapRoot.remove(this.plazaMapRoot.children[0]);
      }
      this.plazaMapRoot.add(plazaScene);
      if (this.screen === 'plaza') {
        this.plazaMapRoot.visible = !this.showcaseHeroId;
        this.mapRoot.visible = false;
        this.rebuildPlazaShowcase();
      }
      this.emitSnapshot();
      void AssetLibrary.preloadAll().then(() => {
        this.queueWarmup();
        this.preloadSelectedWorld(0);
      });
    });

    this.loop = new Loop(
      (dt, elapsed) => this.update(dt, elapsed),
      () => this.render(),
    );

    this.installTestHooks();
    this.publishDiagnostics();
  }

  /** Models needed to show a hero in the lobby at its current level. */
  private heroModels(id: string): string[] {
    const def = HERO_BY_ID[id];
    if (!def) return [];
    const fused = (this.profile.heroLevels[id] ?? 1) >= 4 && def.fusedModelAlias;
    return fused ? [def.modelAlias, fused] : [def.modelAlias];
  }

  /** Models of the strolling heroes and of the buildings the player owns. */
  private plazaModels(): string[] {
    const heroes = this.profile.activeLineup.filter((id) => HERO_BY_ID[id]).slice(0, 8);
    const buildings = PLAZA_UPGRADES.filter((b) => this.profile.unlockedPlazaBuildings.includes(b.id));
    return [...heroes.flatMap((id) => this.heroModels(id)), ...buildings.map((b) => b.modelAlias)];
  }

  private worldQueue: Promise<unknown> = Promise.resolve();

  /** Loads run one after another, so a background preload can never overwrite the world a match asked for. */
  private loadThemeWorld(worldId: WorldThemeId): Promise<ParsedWorldMap> {
    const next = this.worldQueue.then(async () => {
      if (this.currentMap?.theme.id === worldId) return this.currentMap;
      const map = await loadWorldMap(worldId);
      while (this.mapRoot.children.length > 0) {
        const old = this.mapRoot.children[0];
        this.mapRoot.remove(old);
        releaseObject3D(old, true); // whole procedural arena (ground texture, instanced props…) is discarded
      }
      if (this.minimapTerrainKey !== map) this.minimapTerrain = null;
      this.currentMap = map;
      this.navigator = new Navigator(map);
      this.mapRoot.add(map.group);
      return map;
    });
    this.worldQueue = next.catch(() => undefined);
    return next;
  }

  private worldPreloadTimer = 0;

  /** Gets the chosen arena ready while the player is still in the lobby. */
  private preloadSelectedWorld(delay: number): void {
    clearTimeout(this.worldPreloadTimer);
    this.worldPreloadTimer = window.setTimeout(() => {
      if (this.screen !== 'plaza' || this.startingMatch || this.currentMap?.theme.id === this.balance.selectedWorld) return;
      void this.loadThemeWorld(this.balance.selectedWorld).then((map) => {
        if (this.currentMap === map) this.warmup.later(() => map.group);
      }).catch(() => undefined);
    }, delay);
  }

  private readonly warmedHeroes = new Set<string>();

  private warmHero(id: string): void {
    const alias = HERO_BY_ID[id]?.modelAlias;
    if (!alias || this.warmedHeroes.has(alias)) return;
    this.warmedHeroes.add(alias);
    this.warmup.later(() => AssetLibrary.instantiate(alias, 1)?.root);
  }

  private queueWarmup(): void {
    const { warmup } = this;
    this.lootView.warm();
    for (const alias of ['chest_common', 'chest_rare', 'chest_epic', 'crate', 'skeleton', 'golem', 'pinata', 'hatchling',
      'monster_bowler', 'monster_minipekka', 'goblin', 'golden_boot']) warmup.later(() => staticModel(alias, 1));
    warmup.later(() => {
      // Samples of every effect are drawn offscreen and removed within this same step, so a match that has
      // already started never sees them nor loses its own projectiles.
      this.vfx.prime();
      this.lootView.prime();
      warmup.now(this.vfx.group);
      warmup.now(this.lootView.group);
      this.vfx.sync(this.isInView);
      this.lootView.clear();
      return null;
    });
    warmup.later(() => this.getShowcasePedestal());
    // Phones have little video memory: there, hero textures load with the offers instead of all at once.
    if (matchMedia('(pointer: coarse)').matches) return;
    const heroes = new Set([...this.profile.activeLineup, ...HERO_ROSTER.map((h) => h.id)]);
    for (const id of heroes) {
      this.warmHero(id);
    }
    for (const alias of ['nita_bear', 'jessie_turret', 'megacrab', 'royalrecruit']) warmup.later(() => staticModel(alias, 1));
    warmup.later(() => AssetLibrary.instantiate('barbarian_fused', 1)?.root);
  }

  setOnStateChange(cb: (snap: EngineSnapshot) => void): void {
    this.onStateChange = cb;
    cb(this.getSnapshot());
  }

  start(): void {
    this.loop.start();
  }

  dispose(): void {
    this.loop.stop();
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    window.removeEventListener('resize', this.handleWindowResize);
    this.resizeObserver.disconnect();
    this.canvas.removeEventListener('pointerdown', this.handlePlazaTap);
    this.canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);
    document.removeEventListener('visibilitychange', this.handleVisibility);
    delete window.advanceTime;
    delete window.render_game_to_text;
    delete window.__THREE_GAME_TEST_HOOKS__;
    this.envRenderTarget?.dispose();
    this.sunLight.shadow.dispose();
    this.sound.dispose();
    clearTimeout(this.worldPreloadTimer);
    this.warmup.dispose();
    this.grading.dispose();
    this.renderer.dispose();
  }

  // ===== Public Input & UI Actions =====

  setStickVector(x: number, z: number): void {
    this.stickX = x;
    this.stickZ = z;
  }

  setTurboHeld(held: boolean): void {
    this.turboButtonHeld = held;
  }

  toggleMute(): boolean {
    this.profile.muted = !this.profile.muted;
    this.sound.setMuted(this.profile.muted);
    saveProfile(this.profile);
    this.emitSnapshot();
    return this.profile.muted;
  }

  evolveHero(heroId: string): { newTierName: string; starTokens: number; portalEnergy: number } | null {
    const inv = this.profile.heroProgress[heroId];
    const readyTier = getReadyMergeTier(inv);
    if (!inv || readyTier === null) return null;

    if (readyTier === 1) {
      inv.babies -= BABIES_PER_MERGE;
      inv.classics += 1;
    } else if (readyTier === 2) {
      inv.classics -= BABIES_PER_MERGE;
      inv.supers += 1;
    } else if (readyTier === 3) {
      inv.supers -= BABIES_PER_MERGE;
      inv.ultras += 1;
    } else if (readyTier === 4) {
      inv.ultras -= BABIES_PER_MERGE;
      inv.ultimates += 1;
    }

    const tierDef = EVOLUTION_TIERS[readyTier]; // readyTier 1 -> EVOLUTION_TIERS[1] (Clásico), etc.
    this.profile.heroLevels[heroId] = computeHeroLevel(inv);
    this.profile.starTokens += tierDef.mergeStarTokens;
    this.profile.portalEnergy += tierDef.mergePortalEnergy;
    saveProfile(this.profile);
    this.sound.evolve();
    this.rebuildPlazaShowcase();
    this.emitSnapshot();
    return {
      newTierName: tierDef.name,
      starTokens: tierDef.mergeStarTokens,
      portalEnergy: tierDef.mergePortalEnergy,
    };
  }

  openStarChest(useCoinsForMissing = false): StarChestReveal | null {
    const missing = Math.max(0, STAR_CHEST_COST - this.profile.starTokens);
    const coinCost = missing * 100;
    if (missing > 0) {
      if (!useCoinsForMissing || this.profile.coins < coinCost) return null;
      this.profile.coins -= coinCost;
      this.profile.starTokens = 0;
    } else {
      this.profile.starTokens -= STAR_CHEST_COST;
    }

    this.profile.starChestsOpened += 1;
    const wasPity = this.profile.starChestsOpened % STAR_CHEST_PITY_COUNT === 0;
    const roll = Math.random();
    let tierLevel: 3 | 4 | 5;
    if (wasPity) {
      tierLevel = roll < 0.1 ? 5 : 4;
    } else {
      tierLevel = roll < 0.02 ? 5 : roll < 0.15 ? 4 : 3;
    }

    const pool = HERO_ROSTER;
    const hero = pool[Math.floor(Math.random() * pool.length)] ?? HERO_ROSTER[0];
    const inv =
      this.profile.heroProgress[hero.id] ??
      (this.profile.heroProgress[hero.id] = { babies: 0, classics: 1, supers: 0, ultras: 0, ultimates: 0 });
    if (tierLevel === 3) inv.supers += 1;
    else if (tierLevel === 4) inv.ultras += 1;
    else inv.ultimates += 1;

    this.profile.heroLevels[hero.id] = computeHeroLevel(inv);
    this.profile.portalEnergy += tierLevel === 5 ? 250 : tierLevel === 4 ? 120 : 60;
    saveProfile(this.profile);
    this.sound.starChestOpen();
    this.rebuildPlazaShowcase();
    this.emitSnapshot();

    return {
      heroId: hero.id,
      tierLevel,
      tierName: EVOLUTION_TIERS[tierLevel - 1].name,
      wasPity,
    };
  }

  buyPlazaUpgrade(buildingId: string): boolean {
    const def = PLAZA_UPGRADES.find((b) => b.id === buildingId);
    if (!def) return false;
    if (this.profile.unlockedPlazaBuildings.includes(def.id)) return false;
    if (this.profile.coins < def.cost) return false;
    this.profile.coins -= def.cost;
    this.profile.unlockedPlazaBuildings.push(def.id);
    this.profile.portalEnergy += def.portalEnergy;
    this.profile.starTokens += def.starTokens;
    saveProfile(this.profile);
    this.sound.evolve();
    this.rebuildPlazaShowcase();
    this.emitSnapshot();
    return true;
  }

  buyDailyDeal(dealId: string): boolean {
    const deal = this.profile.dailyDeals.find((d) => d.id === dealId);
    if (!deal || deal.bought) return false;
    if (this.profile.coins < deal.cost) return false;

    this.profile.coins -= deal.cost;
    deal.bought = true;

    if ((deal.kind === 'free_gift' || deal.kind === 'hero_babies') && deal.heroId) {
      const inv =
        this.profile.heroProgress[deal.heroId] ??
        (this.profile.heroProgress[deal.heroId] = { babies: 0, classics: 1, supers: 0, ultras: 0, ultimates: 0 });
      inv.babies += deal.amount;
      this.profile.heroLevels[deal.heroId] = computeHeroLevel(inv);
      this.sound.purchase();
    } else if (deal.kind === 'chest_tickets') {
      this.profile.chestTickets = Math.min(this.profile.maxChestTickets + 6, this.profile.chestTickets + deal.amount);
      this.sound.purchase();
    } else if (deal.kind === 'chest_multiplier' && deal.multiplierValue) {
      if (deal.multiplierValue === 2) this.profile.chestMultipliers.x2 += deal.amount;
      else if (deal.multiplierValue === 3) this.profile.chestMultipliers.x3 += deal.amount;
      else if (deal.multiplierValue === 4) this.profile.chestMultipliers.x4 += deal.amount;
      this.sound.purchase();
    }

    saveProfile(this.profile);
    this.emitSnapshot();
    return true;
  }

  refreshDailyDeals(): void {
    this.profile.dailyDeals = generateDailyShopDeals(this.profile.activeLineup);
    saveProfile(this.profile);
    this.sound.reroll();
    this.emitSnapshot();
  }

  cycleArmedMultiplier(): 1 | 2 | 3 | 4 {
    const options: (1 | 2 | 3 | 4)[] = [1];
    if (this.profile.chestMultipliers.x2 > 0) options.push(2);
    if (this.profile.chestMultipliers.x3 > 0) options.push(3);
    if (this.profile.chestMultipliers.x4 > 0) options.push(4);
    const idx = options.indexOf(this.profile.armedMultiplier);
    this.profile.armedMultiplier = options[(idx + 1) % options.length];
    saveProfile(this.profile);
    this.sound.click();
    this.emitSnapshot();
    return this.profile.armedMultiplier;
  }

  claimQuest(questId: string): boolean {
    const q = this.profile.quests.find((item) => item.id === questId);
    if (!q || q.claimed || q.current < q.target) return false;
    q.claimed = true;
    this.profile.coins += q.rewardCoins;
    this.profile.portalEnergy += q.rewardPortalEnergy;
    saveProfile(this.profile);
    this.sound.reward();
    this.emitSnapshot();
    return true;
  }

  resetCompletedQuests(): void {
    for (const q of this.profile.quests) {
      if (q.claimed) {
        q.current = 0;
        q.claimed = false;
      }
    }
    saveProfile(this.profile);
    this.sound.click();
    this.emitSnapshot();
  }

  toggleLineupHero(heroId: string): boolean {
    const idx = this.profile.activeLineup.indexOf(heroId);
    if (idx !== -1) {
      if (this.profile.activeLineup.filter((id) => HERO_BY_ID[id]).length <= MIN_LINEUP) return false;
      this.profile.activeLineup.splice(idx, 1);
    } else {
      this.profile.activeLineup.push(heroId);
    }
    saveProfile(this.profile);
    this.sound.click();
    this.rebuildPlazaShowcase();
    this.emitSnapshot();
    return true;
  }

  updateBalance(patch: Partial<BalanceConfig>): void {
    // Only switch the arena on match start. An async preview must never replace a live map.
    this.balance = { ...this.balance, ...patch };
    if (patch.selectedWorld) this.preloadSelectedWorld(500);
    this.emitSnapshot();
  }

  resetBalance(): void {
    this.balance = { ...DEFAULT_BALANCE };
    this.emitSnapshot();
  }

  setPlayerName(name: string): void {
    const clean = name.trim().slice(0, 18);
    if (!clean) return;
    this.profile.playerName = clean;
    saveProfile(this.profile);
    this.emitSnapshot();
  }

  updateSettings(patch: Partial<GameSettings>): void {
    this.profile.settings = { ...this.profile.settings, ...patch };
    saveProfile(this.profile);
    // Toggling the light (not shadowMap.enabled) rebuilds the shaders, so old shadows never stay painted.
    this.sunLight.castShadow = this.profile.settings.highGraphics;
    this.frameDirty = true;
    this.syncRenderSize();
    this.emitSnapshot();
  }

  buyShopOffer(cost: number, kind: 'hero_upgrade' | 'coin_bonus', heroId?: string): boolean {
    if (this.profile.coins < cost) return false;
    this.profile.coins -= cost;
    if (kind === 'hero_upgrade' && heroId) {
      const cur = this.profile.heroLevels[heroId] ?? 1;
      this.profile.heroLevels[heroId] = Math.min(4, cur + 1);
      this.sound.fusion();
      this.rebuildPlazaShowcase();
    } else if (kind === 'coin_bonus') {
      this.profile.portalEnergy += 120;
      this.sound.chestOpen();
    }
    saveProfile(this.profile);
    this.emitSnapshot();
    return true;
  }

  claimMilestone(milestoneId: number): boolean {
    const ms = JOURNEY_MILESTONES.find((m) => m.id === milestoneId);
    if (!ms) return false;
    if (this.profile.portalEnergy < ms.energy) return false;
    if (this.profile.claimedMilestones.includes(milestoneId)) return false;
    this.profile.claimedMilestones.push(milestoneId);
    this.profile.coins += ms.rewardCoins;
    saveProfile(this.profile);
    this.sound.reward();
    this.emitSnapshot();
    return true;
  }

  claimPassTier(tierId: number): boolean {
    const tier = PASS_TIERS.find((t) => t.id === tierId);
    if (!tier || this.profile.portalEnergy < tier.energy) return false;
    if (this.profile.claimedMilestones.includes(tierId)) return false;
    this.profile.claimedMilestones.push(tierId);
    this.profile.coins += tier.coins;
    saveProfile(this.profile);
    this.sound.reward();
    this.emitSnapshot();
    return true;
  }

  get currentScreen(): ScreenMode {
    return this.screen;
  }

  createCustomHero(hero: HeroDefinition): void {
    registerCustomHero(hero);
    this.profile.heroProgress[hero.id] = { babies: 10, classics: 2, supers: 1, ultras: 0, ultimates: 0 };
    this.profile.heroLevels[hero.id] = 3; // Start at Súper!
    if (!this.profile.activeLineup.includes(hero.id)) {
      this.profile.activeLineup.unshift(hero.id);
    }
    saveProfile(this.profile);
    this.sound.starChestOpen();
    this.rebuildPlazaShowcase();
    this.emitSnapshot();
  }

  setActiveLineupPreset(preset: 'all' | 'meta15'): void {
    if (preset === 'meta15') {
      this.profile.activeLineup = SQUAD_LEAGUE_META_DECK.filter((id) => Boolean(HERO_BY_ID[id]));
    } else {
      const allIds = new Set<string>([...ALL_DEFAULT_HERO_IDS, ...HERO_ROSTER.map((h) => h.id)]);
      this.profile.activeLineup = [...allIds].filter((id) => Boolean(HERO_BY_ID[id]));
    }
    saveProfile(this.profile);
    this.sound.click();
    this.rebuildPlazaShowcase();
    this.emitSnapshot();
  }

  private emoteSeq = 0;

  triggerPlayerEmote(customEmoji?: string): void {
    if (this.screen !== 'playing' || !this.playerSquad || !this.playerSquad.alive) return;
    const emotes = ['😎 ¡GG!', '🔥 ¡TOP 1 ES!', '👑 ¡VAMOS!', '💎 ¡MÍAS!', '😂 ¡JAJA!', '⚡ ¡TURBO!'];
    const label = customEmoji ?? emotes[this.emoteSeq++ % emotes.length];
    this.vfx.spawnFloatingText(this.playerSquad.x, 3.6, this.playerSquad.z, label, '#fde047', 1.45);
    this.vfx.spawnRing(this.playerSquad.x, this.playerSquad.z, '#fde047', 0.8, 4.2, 0.36);
    this.sound.click();
  }

  private showcasePedestal: THREE.Group | null = null;
  private readonly showcaseCache = new Map<string, UnitVisualRefs>();

  /** Chunky glowing Supercell pedestal, built once. */
  private getShowcasePedestal(): THREE.Group {
    if (this.showcasePedestal) return this.showcasePedestal;
    const pedestal = new THREE.Group();
    const pedBase = new THREE.Mesh(
      new THREE.CylinderGeometry(2.45, 2.85, 0.55, 48),
      new THREE.MeshStandardMaterial({ color: '#1e3a8a', roughness: 0.45, metalness: 0.15 }),
    );
    pedBase.position.y = -0.28;
    pedBase.receiveShadow = true;

    const pedTop = new THREE.Mesh(
      new THREE.CylinderGeometry(2.15, 2.25, 0.14, 48),
      new THREE.MeshStandardMaterial({ color: '#38bdf8', emissive: '#0284c7', emissiveIntensity: 0.35, roughness: 0.3 }),
    );
    pedTop.position.y = 0.02;
    pedTop.receiveShadow = true;

    const pedRing = new THREE.Mesh(
      new THREE.RingGeometry(2.18, 2.42, 56),
      new THREE.MeshBasicMaterial({ color: '#fde047', side: THREE.DoubleSide, forceSinglePass: true }),
    );
    pedRing.rotation.x = -Math.PI / 2;
    pedRing.position.y = 0.11;
    pedestal.add(pedBase, pedTop, pedRing);
    this.showcaseGroup.add(pedestal);
    return this.showcasePedestal = pedestal;
  }

  setShowcaseHero(heroId: string | null): void {
    const def = heroId ? HERO_BY_ID[heroId] : undefined;
    const show = def !== undefined && this.screen === 'plaza';
    this.showcaseHeroId = show ? heroId : null;
    this.frameDirty = true;
    if (this.showcaseUnit) this.showcaseUnit.group.visible = false;
    this.showcaseUnit = null;
    this.showcaseGroup.visible = show;
    if (this.screen === 'plaza') {
      this.plazaMapRoot.visible = !show;
      this.plazaGroup.visible = !show;
      this.scene.background = show ? null : new THREE.Color('#6fd0ff');
    }
    this.grading.setShowcase(show ? '#1348bd' : null);
    if (!show || !heroId) return;

    this.getShowcasePedestal();
    const fused = (this.profile.heroLevels[heroId] ?? 1) >= 4;
    const key = heroId + fused + def.modelAlias;
    let refs = this.showcaseCache.get(key);
    const models = this.heroModels(heroId);
    if (!refs && !models.every((alias) => AssetLibrary.settled(alias))) {
      // Opened before its model arrived: fetch it ahead of the rest and show it as soon as it is here.
      void AssetLibrary.preload(models).then(() => {
        if (this.showcaseHeroId === heroId) this.setShowcaseHero(heroId);
      });
      return;
    }
    if (!refs) {
      refs = createHeroMesh(def, fused);
      useShowcaseShadow(refs.group);
      // Fused bodies already have a larger native scale. Keep their weapon
      // swing and crown within the same preview space.
      refs.group.scale.setScalar(fused ? 1.12 : 1.62);
      refs.group.position.set(0, 0.1, 0);
      this.showcaseGroup.add(refs.group);
      if (this.showcaseCache.size >= 10) {
        const [oldest, unit] = this.showcaseCache.entries().next().value!;
        this.showcaseGroup.remove(unit.group);
        this.showcaseCache.delete(oldest);
      }
    } else {
      this.showcaseCache.delete(key); // re-inserted below as the most recent
    }
    this.showcaseCache.set(key, refs);
    refs.group.visible = true;
    refs.setAnimState?.('idle', 1.0);
    this.showcaseUnit = refs;
    this.showcaseAttackTimer = (refs.actions?.attack?.getClip().duration ?? 1) / 1.15;
  }

  triggerShowcaseAttack(): void {
    if (!this.showcaseUnit) return;
    const attack = this.showcaseUnit.actions?.attack;
    this.showcaseAttackTimer = (attack?.getClip().duration ?? 1.2) / 1.15;
    if (attack) attack.time = 0;
    this.showcaseUnit.setAnimState?.('attack', 1.15);
    this.sound.click();
  }

  enterFromSplash(): void {
    this.sound.unlock();
    this.sound.playGo();
    this.sound.playPlazaMusic();
  }

  startMatch(): Promise<void> {
    if (this.startingMatch) return this.startingMatch;
    this.startingMatch = this.prepareMatch().finally(() => {
      this.startingMatch = null;
      this.preparing = false;
      this.frameDirty = true;
    });
    return this.startingMatch;
  }

  private async prepareMatch(): Promise<void> {
    this.sound.unlock();
    this.sound.playGo();
    await AssetLibrary.preloadAll();
    const map = await this.loadThemeWorld(this.balance.selectedWorld);
    this.preparing = true;
    this.setShowcaseHero(null);
    this.grading.setSceneGrading(map.theme.id);
    this.applyWorldLighting(map.theme.id);
    this.clearMatchWorld();
    this.plazaGroup.visible = false;
    this.plazaMapRoot.visible = false;
    this.mapRoot.visible = true;
    this.lastResult = null;
    this.matchElapsed = 0;
    this.matchMonstersBusted = 0;
    this.matchTreesChopped = 0;
    this.matchCoinsCollected = 0;
    this.remainingSeconds = this.balance.matchDurationSeconds;
    this.finalMinuteTriggered = false;
    this.chestPhase = 'common';
    this.gemMineEruptTimer = 0;
    this.vineRadius = map.worldSize * 0.52;
    map.setVineRadius(this.vineRadius);
    this.killFeed = [];

    if (this.balance.selectedModifier === 'random') {
      this.activeModifier = MODIFIERS[Math.floor(this.rng() * MODIFIERS.length)].id;
    } else {
      this.activeModifier = this.balance.selectedModifier;
    }

    this.populateArenaWorld(map);
    this.spawnSquads(map);

    // Pre-match: offer 3 Common starting heroes (exact Squad Busters opening!)
    const starterPool = this.profile.activeLineup.filter(
      (id) => HERO_BY_ID[id] && HERO_BY_ID[id].rarity === 'common',
    );
    const fallbackPool = HERO_ROSTER.filter((h) => h.rarity === 'common').map((h) => h.id);
    const choices = this.pickUniqueRandom(starterPool.length >= 3 ? starterPool : fallbackPool, 3);
    this.pendingOffer = {
      chestId: null,
      rarity: 'common',
      cost: 0,
      choices: choices.map((heroId) => ({ heroId, willFuse: false })),
    };

    // Give bots their starting hero (+ Free Fused Greg in Crystal Forest modifier!)
    for (const sq of this.squads) {
      if (this.activeModifier === 'crystal_forest') {
        addUnitToSquad({
          squad: sq,
          heroId: 'greg',
          heroLevel: 3,
          balance: this.balance,
          scene: this.worldGroup as unknown as THREE.Scene,
          fused: true,
        });
      }
      if (!sq.isPlayer) {
        const botStarter = choices[Math.floor(this.rng() * choices.length)] ?? 'barbarian';
        addUnitToSquad({
          squad: sq,
          heroId: botStarter,
          heroLevel: this.balance.botDifficulty === 'top1' ? 3 : this.balance.botDifficulty === 'competitivo' ? 2 : 1,
          balance: this.balance,
          scene: this.worldGroup as unknown as THREE.Scene,
        });
      }
    }

    if (this.playerSquad) {
      // Cinematic aerial fly-in from high above the 64x64 world down to your squad!
      this.cameraTarget.set(this.playerSquad.x, 0, this.playerSquad.z);
      this.cameraPos.set(this.playerSquad.x, 38.0, this.playerSquad.z + 28.0);
      this.camera.position.copy(this.cameraPos);
      this.camera.lookAt(this.cameraTarget);
    }
    this.meteorTimer = 11;

    // Anything the lobby did not get to prepare is finished behind the loading message.
    await this.warmup.finish([this.mapRoot, this.worldGroup]);

    this.screen = 'prematch';
    this.countdownSeconds = 0;
    this.sound.modifierReveal();
    this.emitSnapshot();
  }

  rerollCurrentOffer(): void {
    if (!this.pendingOffer || !this.playerSquad || !this.playerSquad.alive) return;
    if (this.pendingOffer.chestId === null) return; // Don't reroll starter
    if (this.playerSquad.chestRerollsLeft <= 0) return;

    this.playerSquad.chestRerollsLeft -= 1;
    const prevIds = new Set(this.pendingOffer.choices.map((c) => c.heroId));
    const choices = this.rollChestChoices(this.playerSquad, this.pendingOffer.rarity, prevIds);
    this.pendingOffer = {
      ...this.pendingOffer,
      choices: choices.map((heroId) => ({
        heroId,
        willFuse: canPickTriggerFusion(this.playerSquad!, heroId),
      })),
    };
    this.sound.reroll();
    this.emitSnapshot();
  }

  selectOfferChoice(index: number): void {
    if (!this.pendingOffer || !this.playerSquad || !this.playerSquad.alive) return;
    const picked = this.pendingOffer.choices[index];
    if (!picked) return;

    const isStarter = this.pendingOffer.chestId === null;
    if (!isStarter) {
      const chest = this.chests.find(c => c.id === this.pendingOffer?.chestId);
      if (this.screen !== 'playing' || !chest?.ready ||
          Math.hypot(this.playerSquad.x - chest.x, this.playerSquad.z - chest.z) > 3.5) return;
      const cost = getNextChestCost(this.playerSquad, this.balance, this.activeModifier, chest.rarity);
      if (this.playerSquad.freeChestKeys > 0) {
        this.playerSquad.freeChestKeys -= 1;
        this.vfx.spawnFloatingText(this.playerSquad.x, 2.7, this.playerSquad.z, '🗝️ ¡COFRE GRATIS!', '#fde047', 1.15);
      } else {
        if (this.playerSquad.coins < cost) return;
        this.playerSquad.coins -= cost;
      }
      this.playerSquad.chestsOpened += 1;

      chest.ready = false;
      const chestDef = APK_CHESTS[chest.rarity];
      chest.respawnTimer = this.finalMinuteTriggered
        ? chestDef.lastMinuteSpawnIntervalSec
        : chestDef.spawnIntervalSec;
      chest.mesh.visible = false;
      this.vfx.spawnSparks(chest.x, 1.3, chest.z, '#fde047', 12, this.rng);

      if (squadHasHero(this.playerSquad, 'battlehealer')) {
        this.healSquad(this.playerSquad, 380);
      }
      if (squadHasHero(this.playerSquad, 'pam')) {
        this.triggerPamHealingStation(this.playerSquad);
      }
      if (squadHasHero(this.playerSquad, 'royaleking')) {
        this.triggerRoyaleKingRecruits(this.playerSquad);
      }

      if (this.activeModifier === 'lluvia_gemas') {
        this.spawnLootBurst(this.playerSquad.x, this.playerSquad.z, 'gem', 3);
      }
    }

    const copies = !isStarter && this.activeModifier === 'doble_problema' ? 2 : 1;
    this.recruitHeroForSquad(this.playerSquad, picked.heroId, copies);

    this.pendingOffer = null;

    if (isStarter) {
      this.screen = 'playing';
      this.countdownSeconds = COUNTDOWN_SECONDS;
      this.sound.countdown(3);
      this.sound.playBattleMusic(this.balance.selectedWorld, false);
    } else {
      this.sound.chestOpen();
    }

    this.emitSnapshot();
  }

  castPlayerSpell(slotIndex = 0): void {
    if (this.screen !== 'playing' || !this.playerSquad || !this.playerSquad.alive) return;
    const spellId = this.playerSquad.spells[slotIndex];
    if (!spellId) return;
    this.playerSquad.spells.splice(slotIndex, 1);
    this.launchSpellArc(this.playerSquad, spellId);
    this.emitSnapshot();
  }

  setPaused(paused: boolean): void {
    if (this.screen !== 'playing' && this.screen !== 'paused') return;
    if (paused === (this.screen === 'paused')) return;
    this.handleBlur();
    this.frameDirty = true;
    this.screen = paused ? 'paused' : 'playing';
    this.sound.click();
    this.emitSnapshot();
  }

  returnToPlaza(): void {
    this.sound.click();
    this.clearMatchWorld();
    this.pendingOffer = null;
    this.lastResult = null;
    this.screen = 'plaza';
    this.plazaGroup.visible = true;
    this.plazaMapRoot.visible = true;
    this.mapRoot.visible = false;
    this.grading.setSceneGrading('plaza');
    this.applyWorldLighting('plaza');
    this.scene.background = new THREE.Color('#67c8ff');
    this.scene.fog = new THREE.Fog('#8ad8ff', 62, 130);
    this.targetLockRing.visible = false;
    this.rebuildPlazaShowcase();
    this.sound.playPlazaMusic();
    this.emitSnapshot();
  }

  // ===== Lighting & Showcase =====

  private setupLighting(): void {
    // Soft neutral studio IBL via RoomEnvironment (restrained intensity so shadows stay rich & saturated!)
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envRenderTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRenderTarget.texture;
    this.scene.environmentIntensity = 0.35;
    pmrem.dispose();

    this.scene.background = new THREE.Color('#67c8ff');
    this.scene.fog = new THREE.Fog('#8ad8ff', 62, 132);

    this.hemiLight = new THREE.HemisphereLight('#ffffff', '#3d7332', 0.74);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#fff5d6', 1.48);
    this.sunLight.position.set(22, 46, 26);
    this.sunLight.castShadow = this.profile.settings.highGraphics;
    const resolution = matchMedia('(pointer: coarse)').matches ? 1024 : 2048;
    this.sunLight.shadow.mapSize.set(resolution, resolution);
    this.sunLight.shadow.radius = 1.6;
    this.sunLight.shadow.camera.near = 6;
    this.sunLight.shadow.camera.far = 120;
    // Tight 56m x 56m shadow frustum that follows the player = 2.5x sharper Supercell shadows!
    const d = 28;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.03;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Subtle cool sky back-rim fill so dark silhouettes stay colorful without washing out midtones
    this.rimFillLight = new THREE.DirectionalLight('#93c5fd', 0.28);
    this.rimFillLight.position.set(-24, 20, -28);
    this.scene.add(this.rimFillLight);
  }

  private applyWorldLighting(worldId: WorldThemeId | 'plaza'): void {
    if (!this.hemiLight || !this.sunLight || !this.rimFillLight) return;
    const presets: Record<
      WorldThemeId | 'plaza',
      { sky: string; fog: string; hemiSky: string; hemiGround: string; sun: string; sunInt: number; rim: string; rimInt: number }
    > = {
      plaza: { sky: '#58bdf8', fog: '#8ad8ff', hemiSky: '#f8fafc', hemiGround: '#4a8540', sun: '#fff4cf', sunInt: 1.42, rim: '#93c5fd', rimInt: 0.26 },
      grasslands: { sky: '#58bdf8', fog: '#8ad8ff', hemiSky: '#f8fafc', hemiGround: '#3d7a34', sun: '#fff3cc', sunInt: 1.48, rim: '#93c5fd', rimInt: 0.28 },
      desert: { sky: '#6ec4ff', fog: '#efc98a', hemiSky: '#fff7e0', hemiGround: '#b56e2d', sun: '#ffe4ad', sunInt: 1.52, rim: '#fbbf24', rimInt: 0.3 },
      beach: { sky: '#44b8f5', fog: '#82dff8', hemiSky: '#ecfeff', hemiGround: '#b89452', sun: '#fff4d0', sunInt: 1.46, rim: '#38bdf8', rimInt: 0.28 },
      citadel: { sky: '#65b4f8', fog: '#9ecbff', hemiSky: '#f1f5f9', hemiGround: '#476182', sun: '#fff2d2', sunInt: 1.44, rim: '#a78bfa', rimInt: 0.28 },
      snowpeak: { sky: '#7ec8f8', fog: '#c7e6fa', hemiSky: '#e0f2fe', hemiGround: '#6c98bc', sun: '#f8fafc', sunInt: 1.38, rim: '#7dd3fc', rimInt: 0.34 },
      lava: { sky: '#3d1528', fog: '#6e251c', hemiSky: '#fdba74', hemiGround: '#752012', sun: '#ffb066', sunInt: 1.55, rim: '#fb7185', rimInt: 0.42 },
      spooky: { sky: '#2c1e4a', fog: '#4a326f', hemiSky: '#c4b5fd', hemiGround: '#2e1065', sun: '#e0e7ff', sunInt: 1.32, rim: '#34d399', rimInt: 0.45 },
    };
    const p = presets[worldId] ?? presets.grasslands;
    this.scene.background = new THREE.Color(p.sky);
    this.scene.fog = new THREE.Fog(p.fog, 58, 128);
    this.hemiLight.color.set(p.hemiSky);
    this.hemiLight.groundColor.set(p.hemiGround);
    this.sunLight.color.set(p.sun);
    this.sunLight.intensity = p.sunInt;
    this.rimFillLight.color.set(p.rim);
    this.rimFillLight.intensity = p.rimInt;
    // Reset sun target to plaza center when outside battle
    if (worldId === 'plaza') {
      this.sunLight.position.set(22, 46, 26);
      this.sunLight.target.position.set(0, 0, 0);
      this.sunLight.target.updateMatrixWorld();
      this.resetShadowFrustum();
    }
  }

  private readonly plazaBuildings = new Map<string, THREE.Object3D>();

  /** Matches the plaza to the profile, touching only the heroes and buildings that changed. */
  private rebuildPlazaShowcase(): void {
    const wanted = this.profile.activeLineup.filter((id) => HERO_BY_ID[id]).slice(0, 8);
    const late = this.plazaModels().filter((alias) => !AssetLibrary.settled(alias));
    if (late.length > 0) {
      // Heroes and buildings appear together once their models are in.
      void AssetLibrary.preload(late).then(() => this.rebuildPlazaShowcase());
      return;
    }
    const keyOf = (id: string) => id + ((this.profile.heroLevels[id] ?? 1) >= 4) + AssetLibrary.has(HERO_BY_ID[id].modelAlias);
    const kept = new Map(this.plazaUnits.map((u) => [u.key, u]));
    this.plazaUnits = wanted.map((heroId, idx) => {
      const key = keyOf(heroId);
      const current = kept.get(key);
      if (current) {
        kept.delete(key);
        return current;
      }
      const refs = createHeroMesh(HERO_BY_ID[heroId], (this.profile.heroLevels[heroId] ?? 1) >= 4);
      const angle = (idx / wanted.length) * Math.PI * 2;
      const r = 4.6 + (idx % 2) * 2.1;
      const x = Math.cos(angle) * r;
      const z = Math.sin(angle) * r;
      refs.group.position.set(x, 0, z);
      refs.group.rotation.y = Math.atan2(-x, -z) + Math.PI;
      refs.setAnimState?.('idle', 1);
      this.plazaGroup.add(refs.group);
      return { key, heroId, refs, x, z, targetX: x, targetZ: z, waitTimer: 0.8 + idx * 0.45, jumpAnim: 0 };
    });
    for (const gone of kept.values()) this.plazaGroup.remove(gone.refs.group);

    // Place user's unlocked REAL 3D Plaza Upgrade buildings directly in the sunny 3D Plaza!
    for (const bid of this.profile.unlockedPlazaBuildings) {
      const def = PLAZA_UPGRADES.find((b) => b.id === bid);
      if (!def || this.plazaBuildings.has(bid)) continue;
      const building = staticModel(def.modelAlias, def.scale);
      if (building) {
        building.position.set(def.posX, 0, def.posZ);
        building.rotation.y = def.rotY;
        this.plazaGroup.add(building);
        this.plazaBuildings.set(bid, building);
      }
    }
  }

  private clearMatchWorld(): void {
    this.handleBlur();
    this.hitstopTimer = this.cameraShake = this.turboDustAccum = this.uiSyncAccum = 0;
    this.camera.fov = this.currentFov = 42;
    this.camera.updateProjectionMatrix();
    while (this.worldGroup.children.length > 0) {
      this.worldGroup.remove(this.worldGroup.children[0]);
    }
    for (const ls of this.lobbedSpells) {
      this.scene.remove(ls.mesh);
      this.scene.remove(ls.reticle);
    }
    this.lobbedSpells = [];
    for (const rl of this.rollingLogs) {
      this.worldGroup.remove(rl.mesh);
    }
    this.rollingLogs = [];
    for (const mn of this.minions) {
      this.worldGroup.remove(mn.mesh);
    }
    this.minions = [];
    this.vfx.clear();
    this.squads = [];
    this.playerSquad = null;
    this.chests = [];
    this.monsters = [];
    this.trees = [];
    this.loot = [];
    this.lootView.clear();
    this.targetLockRing.visible = false;
  }

  private populateArenaWorld(map: ParsedWorldMap): void {
    // 1. Real Chest Slots from the 64x64 map with rarity colors (Common / Rare / Epic)!
    const chosenChests = map.chestSlots.length >= 10
      ? map.chestSlots.slice(0, 24)
      : [
          { x: -18, z: -18, isInner: false },
          { x: 18, z: -18, isInner: false },
          { x: -18, z: 18, isInner: false },
          { x: 18, z: 18, isInner: false },
          { x: 0, z: -26, isInner: false },
          { x: 0, z: 26, isInner: false },
          { x: -26, z: 0, isInner: false },
          { x: 26, z: 0, isInner: false },
          { x: -9, z: -9, isInner: true },
          { x: 9, z: 9, isInner: true },
        ];

    chosenChests.forEach((slot, idx) => {
      const rarity: HeroRarity =
        this.activeModifier === 'epic_overload'
          ? 'epic'
          : slot.isInner
            ? idx % 2 === 0
              ? 'epic'
              : 'rare'
            : idx % 3 === 0
              ? 'rare'
              : 'common';
      const c = createChestMesh(rarity);
      c.group.position.set(slot.x, 0, slot.z);
      c.group.rotation.y = Math.atan2(-slot.x, -slot.z);
      this.worldGroup.add(c.group);
      this.chests.push({
        id: `chest-${idx}`,
        rarity,
        x: slot.x,
        z: slot.z,
        ready: true,
        respawnTimer: 0,
        mesh: c.group,
        lid: c.lid,
        glowRing: c.glowRing,
      });
    });

    // 2. Choppable Trees (for Leñador)
    const treeSample = this.pickUniqueRandom(map.treeSlots, 22);
    treeSample.forEach((pos, idx) => {
      const mesh = createTreeMesh(0.95 + (idx % 3) * 0.12, map.theme.treeLeafColors, CHOPPABLE_TREE_ALIAS[map.theme.id]);
      mesh.position.set(pos.x, 0, pos.z);
      this.worldGroup.add(mesh);
      const treeHp = APK_NPC_LOOT.tree.hp ?? 225;
      this.trees.push({
        id: `tree-${idx}`,
        x: pos.x,
        z: pos.z,
        hp: treeHp,
        maxHp: treeHp,
        alive: true,
        respawnTimer: 0,
        wobble: 0,
        mesh,
      });
    });

    // 3. Monsters & Blue Loot Boxes + Official World-Specific 3D Bosses (all 7 worlds!)
    let mId = 1;
    const bossMeta = WORLD_BOSS_META[map.theme.id] ?? WORLD_BOSS_META.grasslands;
    const addMonster = (kind: MonsterKind, x: number, z: number) => {
      const stats: Record<
        MonsterKind,
        { hp: number; dmg: number; cd: number; r: number; coins: number; gems: number; label?: string }
      > = {
        crate: { hp: APK_NPC_LOOT.crate.hp ?? 400, dmg: 0, cd: 99, r: 1.05, coins: Math.max(2, APK_NPC_LOOT.crate.coins + 2), gems: APK_NPC_LOOT.crate.gems },
        slime: { hp: APK_NPC_LOOT.slime.hp ?? 600, dmg: 55, cd: 1.15, r: 1.1, coins: APK_NPC_LOOT.slime.coins, gems: APK_NPC_LOOT.slime.gems },
        skeleton: { hp: APK_NPC_LOOT.skeleton.hp ?? 300, dmg: 75, cd: 1.0, r: 1.05, coins: APK_NPC_LOOT.skeleton.coins, gems: APK_NPC_LOOT.skeleton.gems },
        bowler: { hp: 1450, dmg: 120, cd: 1.2, r: 1.35, coins: 6, gems: 4, label: '🪨 LANZARROCAS' },
        minipekka: { hp: 1250, dmg: 145, cd: 0.95, r: 1.2, coins: 5, gems: 4, label: '🤖 MINI P.E.K.K.A.' },
        hatchling: { hp: 200, dmg: 0, cd: 99, r: 0.9, coins: 2, gems: 3 },
        golem: { hp: APK_NPC_LOOT.golem.hp ?? 6000, dmg: 165, cd: 1.25, r: 1.7, coins: APK_NPC_LOOT.golem.coins, gems: APK_NPC_LOOT.golem.gems, label: '🪨 GÓLEM DE GEMAS' },
        boss: { hp: APK_NPC_LOOT.boss.hp ?? 10000, dmg: 250, cd: 1.35, r: 2.4, coins: APK_NPC_LOOT.boss.coins, gems: APK_NPC_LOOT.boss.gems, label: bossMeta.name },
        pinata: { hp: 1600, dmg: 0, cd: 99, r: 1.45, coins: 12, gems: 10 },
        loot_goblin: { hp: 650, dmg: 40, cd: 1.4, r: 1.0, coins: 10, gems: 6 },
      };
      const st = stats[kind];
      const mesh = createMonsterMesh(kind, kind === 'boss' ? bossMeta.alias : undefined);
      mesh.position.set(x, 0, z);
      this.worldGroup.add(mesh);
      this.monsters.push({
        id: `mon-${mId++}`,
        kind,
        x,
        z,
        homeX: x,
        homeZ: z,
        hp: st.hp,
        maxHp: st.hp,
        damage: st.dmg,
        attackCooldown: st.cd,
        attackTimer: 0.5,
        radius: st.r,
        coinsDrop: st.coins,
        gemsDrop: st.gems,
        alive: true,
        respawnTimer: 0,
        mesh,
        customLabel: st.label,
      });
    };

    // Place a juicy Blue Loot Box AND a guaranteed starter Common Chest near player spawn (classic 5-second opening!)
    map.playerSpawns.forEach((sp, spIdx) => {
      const towardCenterX = map.minePos.x - sp.x;
      const towardCenterZ = map.minePos.z - sp.z;
      const len = Math.max(0.01, Math.hypot(towardCenterX, towardCenterZ));
      const nx = towardCenterX / len;
      const nz = towardCenterZ / len;
      const bx = sp.x + nx * 4.5;
      const bz = sp.z + nz * 4.5;
      if (isWalkableWorldPos(map, bx, bz)) {
        addMonster('crate', bx, bz);
      }
      // Guarantee an immediately visible Common Chest right beside the player's opening lane!
      if (spIdx === 0) {
        const cx = sp.x + nx * 8.5 - nz * 4.0;
        const cz = sp.z + nz * 8.5 + nx * 4.0;
        if (isWalkableWorldPos(map, cx, cz)) {
          const c = createChestMesh('common');
          c.group.position.set(cx, 0, cz);
          this.worldGroup.add(c.group);
          this.chests.unshift({
            id: 'chest-starter-near',
            rarity: 'common',
            x: cx,
            z: cz,
            ready: true,
            respawnTimer: 0,
            mesh: c.group,
            lid: c.lid,
            glowRing: c.glowRing,
          });
        }
      }
    });

    // Never spawn an attacker on a squad, a chest, or another encounter.
    const empty = (p: { x: number; z: number }) =>
      !map.playerSpawns.some(sp => Math.hypot(p.x - sp.x, p.z - sp.z) < 6) &&
      !this.monsters.some(m => Math.hypot(p.x - m.x, p.z - m.z) < 2.5) &&
      !this.chests.some(c => Math.hypot(p.x - c.x, p.z - c.z) < 3);
    // High-density outer crates, slimes & skeletons (constant action every 2 seconds!)
    const outerPts = this.pickUniqueRandom(map.outerSpawns.filter(empty), 38);
    outerPts.forEach((p, idx) => {
      addMonster(idx % 3 === 0 ? 'crate' : idx % 3 === 1 ? 'slime' : 'skeleton', p.x, p.z);
    });

    // Inner golems, Bowlers, Mini PEKKAs & World-Specific Mega Bosses around the central island
    const innerPts = this.pickUniqueRandom(map.innerSpawns.filter(empty), 14);
    const bossCount = this.activeModifier === 'gigantes_centro' ? 4 : 2;
    innerPts.forEach((p, idx) => {
      if (idx < bossCount) addMonster('boss', p.x, p.z);
      else if (idx < bossCount + 4) addMonster('golem', p.x, p.z);
      else addMonster(idx % 2 === 0 ? 'bowler' : 'minipekka', p.x, p.z);
    });

    // Spells & Golden Turbo Boots scattered along lanes
    const spellSpots = this.pickUniqueRandom([...map.outerSpawns, ...map.innerSpawns].filter(empty), 10);
    spellSpots.forEach((p) => {
      const sp = SPELLS[Math.floor(this.rng() * SPELLS.length)].id;
      this.spawnLootItem(p.x, p.z, 'spell', sp);
    });

    const bootCount = this.activeModifier === 'sobrecarga_turbo' ? 20 : 9;
    const bootSpots = this.pickUniqueRandom([...map.outerSpawns, ...map.innerSpawns].filter(empty), bootCount);
    bootSpots.forEach((p) => this.spawnLootItem(p.x, p.z, 'boot'));

    // Modifier: Fiesta de Piñatas -> 8 REAL 3D colorful Piñatas across the arena!
    if (this.activeModifier === 'pinata_party') {
      const pinataSpots = this.pickUniqueRandom([...map.outerSpawns, ...map.innerSpawns].filter(empty), 8);
      pinataSpots.forEach((p) => addMonster('pinata', p.x, p.z));
    }
    // Modifier: Fiebre de Duendes -> 10 high-loot Goblins!
    if (this.activeModifier === 'loot_goblin_rush') {
      const gobSpots = this.pickUniqueRandom([...map.outerSpawns, ...map.innerSpawns].filter(empty), 10);
      gobSpots.forEach((p) => addMonster('loot_goblin', p.x, p.z));
    }
    // Modifier: Rebaño de Pollitos -> 14 adorable 3D Hatchlings to rescue for instant +3 Gems!
    if (this.activeModifier === 'hatchling_herder') {
      const hSpots = this.pickUniqueRandom([...map.outerSpawns, ...map.innerSpawns].filter(empty), 14);
      hSpots.forEach((p) => addMonster('hatchling', p.x, p.z));
    }
  }

  private spawnSquads(map: ParsedWorldMap): void {
    const totalSquads = Math.min(map.playerSpawns.length, 1 + this.balance.botCount);
    const shuffledNames = this.pickUniqueRandom(BOT_NAMES, BOT_NAMES.length);

    for (let i = 0; i < totalSquads; i++) {
      const sp = map.playerSpawns[i];
      const isPlayer = i === 0;
      const squad = createSquad({
        id: isPlayer ? 'player' : `bot-${i}`,
        name: isPlayer ? this.profile.playerName : shuffledNames[(i - 1) % shuffledNames.length],
        isPlayer,
        color: SQUAD_COLORS[i % SQUAD_COLORS.length],
        x: sp.x,
        z: sp.z,
        balance: this.balance,
      });
      this.worldGroup.add(squad.ringGroup);
      this.squads.push(squad);
      if (isPlayer) {
        this.playerSquad = squad;
      }
    }
  }

  // ===== Main Loop =====

  private refreshView(): void {
    this.camera.updateMatrixWorld();
    this.viewMatrix.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    this.viewPlanes.setFromProjectionMatrix(this.viewMatrix);
  }

  private readonly isInView = (x: number, y: number, z: number, radius: number): boolean => {
    this.viewSphere.center.set(x, y, z);
    this.viewSphere.radius = radius;
    return this.viewPlanes.intersectsSphere(this.viewSphere);
  };

  /** Copies the simulation into the instanced batches (effects and pickups), once per drawn frame. */
  private syncInstances(): void {
    this.refreshView();
    this.vfx.sync(this.isInView);
    this.lootView.sync(this.loot, this.simTime, this.isInView, (id) => SPELL_BY_ID[id as SpellId].color, lootLifetime);
  }

  private update(dt: number, elapsed: number): void {
    this.frame += 1;
    if (this.screen === 'playing') this.simTime += dt;
    this.syncRenderSize();

    if (this.pausedForScreenshot) {
      return;
    }

    const animDt = this.reducedMotion ? 0 : dt;

    if (this.screen === 'paused') {
      if (this.frameDirty) this.drawWorldOverlay();
      return;
    }

    updateAmbient(animDt, this.screen === 'plaza' ? null : this.playerSquad);
    if (this.currentMap && this.screen !== 'plaza') {
      this.currentMap.gemMineCrystal.rotation.y += animDt * (this.finalMinuteTriggered ? 3.5 : 1.2);
      this.currentMap.gemMineCrystal.position.y = this.currentMap.gemMineCrystalY + Math.sin(elapsed * 3.2) * 0.24;
    }

    if (this.screen === 'plaza') {
      if (this.plazaCovered || this.preparing) return;
      this.updatePlazaCamera(animDt, elapsed);
      this.clearOverlayCanvas();
      return;
    }

    if (this.screen === 'results' || this.screen === 'prematch') {
      if (this.screen === 'prematch') {
        this.updateBattleCamera(animDt * 0.55);
      }
      this.vfx.update(animDt * 0.25);
      this.drawWorldOverlay();
      return;
    }

    if (this.hitstopTimer > 0) {
      this.hitstopTimer -= dt;
      this.drawWorldOverlay();
      return;
    }

    if (this.countdownSeconds > 0) {
      const step = countdownStep(this.countdownSeconds);
      this.countdownSeconds = Math.max(0, this.countdownSeconds - dt);
      const nextStep = countdownStep(this.countdownSeconds);
      if (nextStep !== step) {
        this.sound.countdown(nextStep);
        this.uiSyncAccum = 1; // the number on screen changes with the voice
      }
      this.updateBattleCamera(dt);
      this.uiSyncAccum += dt;
      if (this.uiSyncAccum > 0.1) {
        this.uiSyncAccum = 0;
        this.emitSnapshot();
      }
      this.drawWorldOverlay();
      this.drawMinimap();
      return;
    }

    this.refreshView();
    this.matchElapsed += dt;
    this.remainingSeconds = Math.max(0, this.remainingSeconds - dt);

    // Final Minute / Showdown Storm Vines + Gem Mine Eruption!
    const mineX = this.currentMap?.minePos.x ?? 0;
    const mineZ = this.currentMap?.minePos.z ?? 0;
    const maxMapR = (this.currentMap?.worldSize ?? 128) * 0.48;

    if (this.balance.gameMode === 'showdown' || this.activeModifier === 'angry_vines') {
      // Showdown or Angry Vines: Vines start closing early from 15s onward!
      const startSec = this.balance.gameMode === 'showdown' ? 10 : 20;
      const prog = Math.min(1, Math.max(0, (this.matchElapsed - startSec) / Math.max(45, this.balance.matchDurationSeconds - 24)));
      this.vineRadius = maxMapR - prog * (maxMapR - 10);
      this.currentMap?.setVineRadius(this.vineRadius);
      if (this.remainingSeconds <= this.balance.finalMinuteSeconds && !this.finalMinuteTriggered) {
        this.finalMinuteTriggered = true;
        this.sound.finalStretch();
        this.sound.playBattleMusic(this.balance.selectedWorld, true);
        this.pushKillFeed(
          this.activeModifier === 'angry_vines'
            ? '🌿 ¡ENREDADERAS FURIOSAS AL MÁXIMO! ¡LUCHA EN EL CENTRO!'
            : '☠️ ¡ZONA FINAL DE SUPERVIVENCIA! ¡SÓLO PUEDE QUEDAR UNO!',
          '#f43f5e',
        );
      }
    } else if (this.remainingSeconds <= this.balance.finalMinuteSeconds) {
      if (!this.finalMinuteTriggered) {
        this.finalMinuteTriggered = true;
        this.sound.gemMineOpen();
        this.sound.playBattleMusic(this.balance.selectedWorld, true);
        this.vfx.spawnRing(mineX, mineZ, '#10b981', 3, 24, 0.9);
        this.pushKillFeed('💎 ¡ÚLTIMO MINUTO! ¡LA MINA DE GEMAS ESTÁ EN ERUPCIÓN!', '#10b981');
      }
      const progress = 1 - this.remainingSeconds / Math.max(1, this.balance.finalMinuteSeconds);
      this.vineRadius = maxMapR - progress * (maxMapR - 13);
      this.currentMap?.setVineRadius(this.vineRadius);

      this.gemMineEruptTimer -= dt;
      if (this.gemMineEruptTimer <= 0) {
        this.gemMineEruptTimer = this.activeModifier === 'super_gem_mine' ? 1.5 : 2.4;
        const burst = this.activeModifier === 'lluvia_gemas' || this.activeModifier === 'super_gem_mine' ? 9 : 5;
        this.spawnLootBurst(mineX, mineZ, 'gem', burst, 9.5);
        this.vfx.spawnRing(mineX, mineZ, '#34d399', 2, 11, 0.5);
      }
    } else if (this.activeModifier === 'super_gem_mine' && this.matchElapsed > 12) {
      // Modifier: Súper Mina de Gemas erupts throughout the ENTIRE match!
      this.gemMineEruptTimer -= dt;
      if (this.gemMineEruptTimer <= 0) {
        this.gemMineEruptTimer = 3.2;
        this.spawnLootBurst(mineX, mineZ, 'gem', 6, 8.8);
        this.vfx.spawnRing(mineX, mineZ, '#22c55e', 1.8, 10, 0.45);
      }
    }

    // Modifier: Meteoros Gólem -> drops fiery meteorites that spawn live 3D Gem Golems!
    if (this.activeModifier === 'golem_meteors' && this.currentMap) {
      this.meteorTimer -= dt;
      if (this.meteorTimer <= 0) {
        this.meteorTimer = 16;
        const spots = this.currentMap.innerSpawns.length > 0 ? this.currentMap.innerSpawns : this.currentMap.outerSpawns;
        const pt = spots[Math.floor(this.rng() * spots.length)] ?? { x: 0, z: 8 };
        this.vfx.spawnRing(pt.x, pt.z, '#f97316', 1.2, 7.5, 0.55);
        this.vfx.spawnSparks(pt.x, 1.5, pt.z, '#facc15', 16, this.rng);
        const golemMesh = createMonsterMesh('golem');
        golemMesh.position.set(pt.x, 0, pt.z);
        this.worldGroup.add(golemMesh);
        this.monsters.push({
          id: `mon-meteor-${this.meteorSeq++}`,
          singleUse: true,
          kind: 'golem',
          x: pt.x,
          z: pt.z,
          homeX: pt.x,
          homeZ: pt.z,
          hp: APK_NPC_LOOT.golem.hp ?? 6000,
          maxHp: APK_NPC_LOOT.golem.hp ?? 6000,
          damage: 165,
          attackCooldown: 1.25,
          attackTimer: 0.6,
          radius: 1.7,
          coinsDrop: 8,
          gemsDrop: 10,
          alive: true,
          respawnTimer: 0,
          mesh: golemMesh,
          customLabel: '☄️ GÓLEM METEORITO',
        });
        this.cameraShake = 0.45;
        this.sound.bossRoar();
        this.pushKillFeed('☄️ ¡UN METEORITO GÓLEM HA CAÍDO EN LA ARENA!', '#f97316');
      }
    }

    this.updateRollingLogs(dt);
    this.updateSquads(dt, elapsed);
    this.updateAlliedMinions(dt);
    this.updateChests(dt);
    this.updateMonsters(dt, elapsed);
    this.updateTrees(dt);
    this.updateLoot(dt);
    this.updateLobbedSpells(dt);
    this.updateProjectiles(dt);
    this.updateSpellZones(dt);
    this.vfx.update(dt);

    for (let i = this.killFeed.length - 1; i >= 0; i--) {
      this.killFeed[i].age += dt;
      if (this.killFeed[i].age > 4.2) this.killFeed.splice(i, 1);
    }

    this.updateBattleCamera(dt);

    const aliveSquads = this.squads.filter((s) => s.alive);
    if (
      this.remainingSeconds <= 0 ||
      (this.playerSquad && !this.playerSquad.alive) ||
      aliveSquads.length <= 1
    ) {
      this.finishMatch();
      return;
    }

    this.drawWorldOverlay();
    this.drawMinimap();

    this.uiSyncAccum += dt;
    if (this.uiSyncAccum >= 0.1) {
      this.uiSyncAccum = 0;
      this.emitSnapshot();
    }

  }

  private updatePlazaCamera(dt: number, elapsed: number): void {
    if (this.showcaseHeroId && this.showcaseGroup.visible && this.showcaseUnit) {
      // Frame the live rotating 3D hero cleanly on the left with breathing room around head & weapon!
      const portrait = this.viewWidth <= 575;
      this.camera.position.set(portrait ? 0 : 3.25, portrait ? 4.6 : 3.35, portrait ? 17.8 : 9.7);
      this.camera.lookAt(portrait ? 0 : Math.min(3.2, this.camera.aspect * 1.72), portrait ? -0.78 : 1.55, 0);
      this.showcaseUnit.group.rotation.y = Math.sin(elapsed * 0.75) * 0.55 + 0.25;
      if (this.showcaseAttackTimer > 0) {
        this.showcaseAttackTimer -= dt;
        this.showcaseUnit.setAnimState?.('attack', 1.15);
        if (this.showcaseAttackTimer <= 0) {
          this.showcaseUnit.setAnimState?.('idle', 1.0);
        }
      }
      this.showcaseUnit.mixer?.update(dt);
      return;
    }

    // Classic bright Plaza camera looking gently down over your heroes strolling in front of the Castle!
    const sway = Math.sin(elapsed * 0.22) * 3.8;
    const zoom = THREE.MathUtils.clamp(1.35 - this.camera.aspect * .23, 1.05, 1.24);
    this.camera.position.set(sway, 12.8 * zoom, 17.5 * zoom);
    this.camera.lookAt(0, 1.3, -2.5);

    for (const pu of this.plazaUnits) {
      pu.refs.mixer?.update(dt);
      let jumpY = 0;
      if (pu.jumpAnim > 0) {
        pu.jumpAnim = Math.max(0, pu.jumpAnim - dt * 2.2);
        jumpY = Math.sin(pu.jumpAnim * Math.PI) * 1.45;
        pu.refs.setAnimState?.('attack', 1.25);
        pu.refs.group.position.set(pu.x, jumpY, pu.z);
        continue;
      }
      const dx = pu.targetX - pu.x;
      const dz = pu.targetZ - pu.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.3) {
        const spd = 2.4;
        pu.x += (dx / dist) * spd * dt;
        pu.z += (dz / dist) * spd * dt;
        pu.refs.group.position.set(pu.x, 0, pu.z);
        pu.refs.group.rotation.y = Math.atan2(dx, dz);
        pu.refs.setAnimState?.('run', 0.9);
      } else {
        pu.refs.group.position.set(pu.x, 0, pu.z);
        pu.refs.setAnimState?.('idle', 1);
        pu.waitTimer -= dt;
        if (pu.waitTimer <= 0) {
          pu.waitTimer = 2.2 + this.plazaRng() * 3.5;
          const a = this.plazaRng() * Math.PI * 2;
          const r = 2.5 + this.plazaRng() * 5.8;
          pu.targetX = Math.cos(a) * r;
          pu.targetZ = Math.sin(a) * r;
        }
      }
    }
  }

  private updateBattleCamera(dt: number): void {
    if (!this.playerSquad) return;
    const sq = this.playerSquad;
    // Authentic Squad Busters 1.0 framing (~53° isometric pitch): chunky readable heroes + clear surrounding arena!
    const extraZoom = Math.min(7.2, (sq.units.length - 1) * 0.52);
    const portraitZoom = THREE.MathUtils.clamp(1.48 - .48 * this.camera.aspect, 1, 1.28);
    const height = (19.6 + extraZoom * .82) * portraitZoom;
    const zBack = (14.4 + extraZoom * .62) * portraitZoom;

    // Kinetic Turbo FOV punch (42° -> 45.5° smoothly when sprinting with Turbo!)
    const targetFov = sq.turboActive ? 45.5 : 42.0;
    const fovLerp = 1 - Math.exp(-8.0 * dt);
    if (Math.abs(targetFov - this.currentFov) > 0.02) {
      this.currentFov += (targetFov - this.currentFov) * fovLerp;
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    const desiredTargetX = sq.x + sq.vx * 0.24;
    const desiredTargetZ = sq.z + sq.vz * 0.24;
    const lerp = 1 - Math.exp(-9.5 * dt);
    this.cameraTarget.x += (desiredTargetX - this.cameraTarget.x) * lerp;
    this.cameraTarget.z += (desiredTargetZ - this.cameraTarget.z) * lerp;

    this.cameraPos.x += (this.cameraTarget.x - this.cameraPos.x) * lerp;
    this.cameraPos.y += (height - this.cameraPos.y) * lerp;
    this.cameraPos.z += (this.cameraTarget.z + zBack - this.cameraPos.z) * lerp;

    // Keep tight directional sun shadow frustum centered on player (texel-snapped to prevent shadow jitter!)
    // The steps follow the shadow map's own axes: any other grid makes every shadow edge shimmer while moving.
    const shadowCam = this.sunLight.shadow.camera;
    const { shadowFitRight: right, shadowFitUp: up } = this;
    const stepX = (shadowCam.right - shadowCam.left) / this.sunLight.shadow.mapSize.x;
    const stepY = (shadowCam.top - shadowCam.bottom) / this.sunLight.shadow.mapSize.y;
    const along = Math.round(this.cameraTarget.dot(right) / stepX) * stepX;
    const across = Math.round(this.cameraTarget.dot(up) / stepY) * stepY;
    // Solve for the ground point (y = 0) with those two light-space coordinates.
    const det = right.x * up.z - right.z * up.x;
    const sx = (along * up.z - across * right.z) / det;
    const sz = (across * right.x - along * up.x) / det;
    this.sunLight.position.set(sx + 20, 44, sz + 24);
    this.sunLight.target.position.set(sx, 0, sz);
    this.sunLight.target.updateMatrixWorld();

    let shakeX = 0;
    let shakeZ = 0;
    if (this.cameraShake > 0.01) {
      shakeX = (this.rng() - 0.5) * this.cameraShake;
      shakeZ = (this.rng() - 0.5) * this.cameraShake;
      this.cameraShake *= Math.exp(-13 * dt);
    }

    this.camera.position.set(this.cameraPos.x + shakeX, this.cameraPos.y, this.cameraPos.z + shakeZ);
    this.camera.lookAt(this.cameraTarget.x, 0.5, this.cameraTarget.z);
    this.fitShadowToView(sx, sz);
  }

  /**
   * PERF: shrink the sun's shadow frustum from a fixed 56x56 m square to the ground area the camera can
   * actually see (in light space, plus a margin). The shadow pass was ~80% of all draw calls; fewer
   * casters in the frustum = fewer draws, and the same 2048 map now covers ~3x less area (sharper).
   */
  private fitShadowToView(targetX: number, targetZ: number): void {
    const cam = this.camera;
    cam.updateMatrixWorld();
    const right = this.shadowFitRight;
    const up = this.shadowFitUp;
    const ray = this.shadowFitRay;
    const hit = this.shadowFitHit;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < 4; i++) {
      ray.set(i === 0 || i === 3 ? -1 : 1, i < 2 ? -1 : 1, 0.5).unproject(cam).sub(cam.position).normalize();
      if (ray.y > -0.05) ray.y = -0.05; // never let a corner ray run off to the horizon
      for (const h of MatchEngine.SHADOW_FIT_HEIGHTS) {
        const t = (h - cam.position.y) / ray.y;
        hit.copy(ray).multiplyScalar(t).add(cam.position);
        hit.x -= targetX;
        hit.y = h;
        hit.z -= targetZ;
        const lx = hit.dot(right);
        const ly = hit.dot(up);
        if (lx < minX) minX = lx;
        if (lx > maxX) maxX = lx;
        if (ly < minY) minY = ly;
        if (ly > maxY) maxY = ly;
      }
    }
    // Margin covers camera lag/shake; 2 m quantisation keeps the texel size stable between frames.
    const m = 3;
    const q = 2;
    const left = Math.max(-28, Math.floor((minX - m) / q) * q);
    const rightB = Math.min(28, Math.ceil((maxX + m) / q) * q);
    const bottom = Math.max(-28, Math.floor((minY - m) / q) * q);
    const top = Math.min(28, Math.ceil((maxY + m) / q) * q);
    const sc = this.sunLight.shadow.camera;
    if (sc.left !== left || sc.right !== rightB || sc.top !== top || sc.bottom !== bottom) {
      sc.left = left;
      sc.right = rightB;
      sc.top = top;
      sc.bottom = bottom;
      sc.updateProjectionMatrix();
    }
  }

  private resetShadowFrustum(): void {
    const sc = this.sunLight.shadow.camera;
    sc.left = -28;
    sc.right = 28;
    sc.top = 28;
    sc.bottom = -28;
    sc.updateProjectionMatrix();
  }

  // ===== Squad Simulation =====

  private updateSquads(dt: number, elapsed: number): void {
    const map = this.currentMap;
    const worldView = {
      squads: this.squads,
      chests: this.chests,
      monsters: this.monsters,
      trees: this.trees,
      loot: this.loot,
      vineRadius: this.vineRadius,
      center: map?.minePos ?? { x: 0, z: 0 },
      remainingSeconds: this.remainingSeconds,
      balance: this.balance,
      modifier: this.activeModifier,
    };

    this.targetLockRing.visible = false;
    this.turboDustAccum += dt;

    for (const sq of this.squads) {
      if (!sq.alive) continue;

      let moveX = 0;
      let moveZ = 0;
      let wantTurbo = false;

      if (sq.isPlayer) {
        const kb = this.readKeyboardVector();
        moveX = Math.abs(this.stickX) > 0.08 ? this.stickX : kb.x;
        moveZ = Math.abs(this.stickZ) > 0.08 ? this.stickZ : kb.z;
        wantTurbo =
          this.turboButtonHeld ||
          this.keys.has('Space') ||
          this.keys.has('ShiftLeft') ||
          this.keys.has('ShiftRight');
      } else {
        const botIntent = computeBotIntent(sq, worldView, dt, this.rng);
        moveX = botIntent.moveX;
        moveZ = botIntent.moveZ;
        if (this.navigator && (moveX || moveZ)) {
          const { goal } = botIntent;
          const way = (goal && this.navigator.direction(sq.id, sq.x, sq.z, goal.x, goal.z))
            ?? this.navigator.steer(sq.id, sq.x, sq.z, moveX, moveZ);
          moveX = way.x;
          moveZ = way.z;
        }
        wantTurbo = botIntent.turbo;
        if (botIntent.castSpell && sq.spells.length > 0) {
          const sp = sq.spells.shift();
          if (sp) this.launchSpellArc(sq, sp);
        }
      }

      const len = Math.hypot(moveX, moveZ);
      if (len > 1) {
        moveX /= len;
        moveZ /= len;
      }
      const wasMoving = sq.isMoving;
      sq.isMoving = len > 0.12;

      // RAZOR-SHARP STUTTER-STEP: the instant you stop moving, prime every unit to strike immediately (0.06s)!
      if (wasMoving && !sq.isMoving) {
        for (const u of sq.units) {
          if (u.attackTimer > 0.08) u.attackTimer = 0.06;
        }
      }

      // Real map tall-grass detection!
      sq.inGrass = map ? isTallGrassWorldPos(map, sq.x, sq.z) : false;

      if (sq.rageTimer > 0) sq.rageTimer = Math.max(0, sq.rageTimer - dt);
      if (sq.freezeTimer > 0) sq.freezeTimer = Math.max(0, sq.freezeTimer - dt);
      if (sq.shrinkTimer > 0) sq.shrinkTimer = Math.max(0, sq.shrinkTimer - dt);

      // Authentic globals.csv Turbo boot drain & regen + Max & Leon speedster passives!
      const hasJinete = squadHasHero(sq, 'hogrider');
      const hasPollo = squadHasHero(sq, 'chicken');
      const hasLeon = squadHasHero(sq, 'leon');
      const maxUnit = sq.units.find((u) => u.heroId === 'max');
      if (wantTurbo && sq.boots > 0.03) {
        sq.turboActive = true;
        const drainScale = hasJinete && sq.inGrass ? 0.35 : 1.0;
        sq.boots = Math.max(0, sq.boots - this.balance.bootDrainPerSecond * drainScale * dt);
        if (sq.boots <= 0.01) sq.turboActive = false;
      } else {
        sq.turboActive = false;
        let regen = this.balance.bootRegenPerSecond;
        if (this.activeModifier === 'sobrecarga_turbo') regen *= 1.75;
        if (hasPollo) regen *= 1.25;
        if (hasLeon) regen *= 1.2;
        if (hasJinete && sq.inGrass) regen *= 3.2;
        sq.boots = Math.min(sq.maxBoots, sq.boots + regen * dt);
      }

      // MINER (MINERO) ICONIC PRE-2.0 BURROW ERUPTION: When Turbo ends, Miners burst out of the earth!
      // (A real sprint is needed: tapping the button must not give free blasts and healing.)
      if (sq.wasTurboActive && !sq.turboActive && sq.turboSeconds > 0.5) {
        const miners = sq.units.filter((u) => u.heroId === 'miner');
        if (miners.length > 0) {
          for (const mu of miners) {
            mu.leapAnim = 0.85;
            const radius = mu.fused ? 5.2 : 4.2;
            const dmg = Math.round(mu.damage * 2.4);
            this.applyAreaDamage(sq, mu.x, mu.z, radius, dmg, 4.6, '#f59e0b');
            this.vfx.spawnRing(mu.x, mu.z, '#fbbf24', 0.8, radius + 0.5, 0.42);
            this.vfx.spawnSparks(mu.x, 0.9, mu.z, '#d97706', 12, this.rng);
          }
          if (sq.isPlayer) {
            this.cameraShake = 0.4;
            this.sound.heroAbility('miner');
            this.vfx.spawnFloatingText(sq.x, 2.9, sq.z, '⛏️ ¡EMERSIÓN MINERO!', '#fbbf24', 1.28);
          }
        }
        // ELITA-1 CYBERTRON PULSE: When Turbo ends, Elita-1 heals the entire squad!
        if (squadHasHero(sq, 'elita')) {
          this.healSquad(sq, 240);
          this.vfx.spawnRing(sq.x, sq.z, '#ec4899', 0.8, 4.5, 0.38);
          if (sq.isPlayer) {
            this.sound.heroAbility('elita');
            this.vfx.spawnFloatingText(sq.x, 2.8, sq.z, '🩷 ¡CURA ELITA-1!', '#f472b6', 1.15);
          }
        }
      }
      sq.turboSeconds = sq.turboActive ? sq.turboSeconds + dt : 0;
      sq.wasTurboActive = sq.turboActive;

      // Compute speed (Max permanent squad aura!)
      let speed = this.balance.baseMoveSpeed;
      if (maxUnit) speed *= maxUnit.fused ? 1.28 : 1.18;
      if (sq.turboActive) speed *= this.balance.turboSpeedMultiplier;
      if (hasJinete && sq.inGrass) speed *= this.balance.grassJineteSpeedBonus;
      if (sq.freezeTimer > 0) speed *= 0.45;
      if (sq.shrinkTimer > 0) speed *= 0.65;

      const targetVx = moveX * speed;
      const targetVz = moveZ * speed;
      const accel = 1 - Math.exp(-18 * dt);
      sq.vx += (targetVx - sq.vx) * accel;
      sq.vz += (targetVz - sq.vz) * accel;

      // Axis-separated tile walkability collision against rivers & cliffs!
      const nextX = sq.x + sq.vx * dt;
      const nextZ = sq.z + sq.vz * dt;
      if (!map || isWalkableWorldPos(map, nextX, sq.z)) {
        sq.x = nextX;
      } else {
        sq.vx = 0;
      }
      if (!map || isWalkableWorldPos(map, sq.x, nextZ)) {
        sq.z = nextZ;
      } else {
        sq.vz = 0;
      }

      if (sq.isMoving) {
        sq.facingX = moveX;
        sq.facingZ = moveZ;
        if (sq.turboActive && this.turboDustAccum > 0.09) {
          this.vfx.spawnSparks(sq.x, 0.35, sq.z, '#fde047', 1, this.rng);
          this.vfx.spawnPuff(sq.x - moveX * 0.8, 0.25, sq.z - moveZ * 0.8, 0.6, '#f6ead0', '#d9c9a8', 0.8, 0.4);
        }
      }

      // Storm Vines damage (exact globals.csv: 10%/s + 3%/s escalating per second spent in vines!)
      const mineX = map?.minePos.x ?? 0;
      const mineZ = map?.minePos.z ?? 0;
      if (Math.hypot(sq.x - mineX, sq.z - mineZ) > this.vineRadius) {
        sq.inVines = true;
        sq.vineExposureSec += dt;
        const pctPerSec =
          (APK_GLOBALS.vinePercentDamagePerSec +
            APK_GLOBALS.vinePercentDamageIncreasePerSec * sq.vineExposureSec) /
          100;
        for (const u of sq.units) {
          u.hp -= u.maxHp * pctPerSec * dt;
        }
        this.cleanupDeadUnits(sq, null);
        if (!sq.alive) continue;
      } else {
        sq.inVines = false;
        sq.vineExposureSec = Math.max(0, sq.vineExposureSec - dt * 2);
      }

      this.updateSquadPassiveHealing(sq, dt);

      // Combat targeting (instant stop-to-attack + 120° facing preference!)
      let attackingEnemySquad = false;
      const attackRadius = getSquadAttackRadius(sq);
      let combatTarget:
        | { kind: 'squad'; squad: Squad; unit: SquadUnit; x: number; z: number }
        | { kind: 'monster'; monster: MonsterEntity; x: number; z: number }
        | { kind: 'tree'; tree: TreeEntity; x: number; z: number }
        | null = null;

      if (!sq.isMoving) {
        combatTarget = this.findSquadCombatTarget(sq, attackRadius);
        if (combatTarget) {
          if (combatTarget.kind === 'squad') attackingEnemySquad = true;
          if (sq.isPlayer) {
            this.targetLockRing.visible = true;
            this.targetLockRing.position.set(combatTarget.x, 0.14, combatTarget.z);
            this.targetLockRing.rotation.z = elapsed * 3.5;
          }
        }
      }

      const hasReina = squadHasHero(sq, 'archerqueen');
      const hasRey = squadHasHero(sq, 'barbarianking');

      for (let ui = 0; ui < sq.units.length; ui++) {
        const u = sq.units[ui];

        // The target fell to a squadmate a moment ago: the rest go for the next one instead of hitting air.
        if (combatTarget && !(combatTarget.kind === 'squad'
          ? combatTarget.unit.hp > 0
          : combatTarget.kind === 'monster' ? combatTarget.monster.alive : combatTarget.tree.alive)) {
          combatTarget = this.findSquadCombatTarget(sq, attackRadius);
        }

        // AUTHENTIC FastMoveToEnemy (200% speed melee lunge!):
        // When stopped and targeting an enemy/monster/tree, MELEE units physically dash up to the target!
        let desiredX = sq.x + u.targetOffsetX;
        let desiredZ = sq.z + u.targetOffsetZ;
        let lungingToTarget = false;
        if (
          !sq.isMoving &&
          combatTarget &&
          !u.def.isRanged &&
          (combatTarget.kind !== 'tree' || u.heroId === 'greg')
        ) {
          const fanAngle = (ui / Math.max(1, sq.units.length)) * Math.PI * 2;
          const standoff = combatTarget.kind === 'monster' ? combatTarget.monster.radius + 0.9 : 1.35;
          desiredX = combatTarget.x + Math.cos(fanAngle) * standoff;
          desiredZ = combatTarget.z + Math.sin(fanAngle) * standoff;
          lungingToTarget = true;
        }

        const uLerp = 1 - Math.exp(-(lungingToTarget ? 15.5 : 12.0) * dt);
        u.x += (desiredX - u.x) * uLerp;
        u.z += (desiredZ - u.z) * uLerp;

        // Aerial Leap animation (El Primo / Barbarian King / Bandit / Miner eruption) + Miner underground burrow!
        let leapY = 0;
        if (u.heroId === 'miner' && sq.turboActive) {
          leapY = -1.15;
          if (this.turboDustAccum > 0.09) {
            this.vfx.spawnSparks(u.x, 0.25, u.z, '#b45309', 2, this.rng);
          }
        } else if (u.leapAnim > 0) {
          u.leapAnim = Math.max(0, u.leapAnim - dt * 2.8);
          leapY = Math.sin(u.leapAnim * Math.PI) * (u.heroId === 'primo' ? 3.4 : 1.7);
        }
        u.visuals.group.position.set(u.x, leapY, u.z);

        // Authentic Turbo attack speed (+120%!) + Auras
        let atkSpeedMult = 1.0;
        if (sq.turboActive) atkSpeedMult *= this.balance.turboAttackSpeedMultiplier;
        if (sq.rageTimer > 0) atkSpeedMult *= 1.55;
        if (sq.freezeTimer > 0) atkSpeedMult *= 0.45;
        if (u.enrageTimer > 0) atkSpeedMult *= 1.35;
        if (u.heroId === 'elita' && sq.turboActive) atkSpeedMult *= 1.45;
        if (sq.shrinkTimer > 0) atkSpeedMult *= 0.65;
        if (u.def.isRanged && hasReina) atkSpeedMult *= 1.3;
        if (!u.def.isRanged && hasRey) atkSpeedMult *= 1.3;

        const movingFast = sq.isMoving || (lungingToTarget && Math.hypot(desiredX - u.x, desiredZ - u.z) > 0.45);
        const hasRealMixer = Boolean(u.visuals.mixer);
        if (movingFast) {
          if (!hasRealMixer) {
            const hop = Math.abs(Math.sin(elapsed * (sq.turboActive || lungingToTarget ? 18 : 11) + u.targetOffsetX * 2)) * 0.28;
            u.visuals.bodyPivot.position.y = hop;
          } else {
            u.visuals.bodyPivot.position.y = 0;
            u.visuals.setAnimState?.('run', sq.turboActive || lungingToTarget ? 1.55 : 1.05);
          }
          if (sq.isMoving) {
            u.yaw = Math.atan2(sq.facingX, sq.facingZ);
          } else if (combatTarget) {
            u.yaw = Math.atan2(combatTarget.x - u.x, combatTarget.z - u.z);
          }
        } else {
          if (!hasRealMixer) {
            u.visuals.bodyPivot.position.y = Math.sin(elapsed * 4.5 + u.targetOffsetZ) * 0.05;
          } else {
            u.visuals.bodyPivot.position.y = 0;
            if (combatTarget && (combatTarget.kind !== 'tree' || u.heroId === 'greg')) {
              // Match each animation cycle to the same clock as the damage timer.
              const duration = u.visuals.actions?.attack?.getClip().duration ?? u.attackCooldown;
              u.visuals.setAnimState?.('attack', duration * atkSpeedMult / Math.max(0.01, u.attackCooldown));
              u.yaw = Math.atan2(combatTarget.x - u.x, combatTarget.z - u.z);
            } else {
              u.visuals.setAnimState?.('idle', 1.0);
            }
          }
        }

        u.visuals.group.rotation.y = turnTowards(u.visuals.group.rotation.y, u.yaw, 18, dt);
        // The margin keeps shadows of heroes that stand just outside the screen.
        u.visuals.animate(dt, this.isInView(u.x, leapY + 1.2, u.z, u.fused ? 6 : 4.5));

        if (u.visuals.fusionCrown) {
          u.visuals.fusionCrown.rotation.y += dt * 3.0;
        }

        if (u.swingAnim > 0) {
          u.swingAnim = Math.max(0, u.swingAnim - dt * 6.5);
          const punch = Math.sin(u.swingAnim * Math.PI);
          u.visuals.weaponPivot.rotation.x = punch * 1.3;
          if (!hasRealMixer) {
            u.visuals.bodyPivot.rotation.x = u.def.isRanged ? -punch * 0.14 : punch * 0.26;
          }
          u.visuals.bodyPivot.scale.set(1 + punch * 0.06, 1 - punch * 0.04, 1 + punch * 0.06);
        } else {
          u.visuals.weaponPivot.rotation.x = 0;
          u.visuals.bodyPivot.rotation.x = 0;
          u.visuals.bodyPivot.scale.set(1, 1, 1);
        }

        // Crisp white cartoon hit-flash!
        if (u.hitFlashTimer > 0) {
          u.hitFlashTimer = Math.max(0, u.hitFlashTimer - dt);
          const flash = u.hitFlashTimer > 0 ? 0.8 : 0;
          u.visuals.setTint(flash ? '#ffffff' : null, flash);
        }

        if (u.enrageTimer > 0) {
          u.enrageTimer = Math.max(0, u.enrageTimer - dt);
          u.visuals.bodyPivot.scale.setScalar(1.22);
        } else if (sq.shrinkTimer > 0) {
          u.visuals.bodyPivot.scale.setScalar(0.62);
        }
        // Leon stealth glow when Turbo is active
        if (u.heroId === 'leon' && u.hitFlashTimer <= 0) {
          u.visuals.setTint(sq.turboActive ? '#22c55e' : null, 0.45);
        }

        u.attackTimer -= dt * atkSpeedMult;

        if (!sq.isMoving && combatTarget && u.attackTimer <= 0) {
          if (combatTarget.kind === 'tree' && u.heroId !== 'greg') continue;
          // For melee units, wait until close enough from FastMoveToEnemy lunge (within 2.6m)
          if (!u.def.isRanged && Math.hypot(combatTarget.x - u.x, combatTarget.z - u.z) > (combatTarget.kind === 'monster' ? combatTarget.monster.radius + 2.2 : 2.7)) {
            continue;
          }
          u.attackTimer = u.attackCooldown;
          u.swingAnim = 1;
          u.attackCount += 1;
          u.yaw = Math.atan2(combatTarget.x - u.x, combatTarget.z - u.z);
          this.performUnitAttack(sq, u, combatTarget);
        }
      }

      this.updateSquadActiveAbilities(sq, dt, Boolean(combatTarget));
      updateSquadRingVisual(sq, attackingEnemySquad);
    }

    if (this.turboDustAccum > 0.09) this.turboDustAccum = 0;

    // Soft squad separation
    for (let i = 0; i < this.squads.length; i++) {
      const a = this.squads[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < this.squads.length; j++) {
        const b = this.squads[j];
        if (!b.alive) continue;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const d = Math.hypot(dx, dz);
        const minD = 3.2;
        if (d > 0.01 && d < minD) {
          const push = (minD - d) * 0.5;
          const nx = dx / d;
          const nz = dz / d;
          if (!map || isWalkableWorldPos(map, a.x - nx * push, a.z - nz * push)) {
            a.x -= nx * push;
            a.z -= nz * push;
          }
          if (!map || isWalkableWorldPos(map, b.x + nx * push, b.z + nz * push)) {
            b.x += nx * push;
            b.z += nz * push;
          }
        }
      }
    }
  }

  private effectiveTargetScore(sq: Squad, tx: number, tz: number, rawDist: number): number {
    // PREFER_TARGETS_IN_FRONT_OF_SQUADS_VIEW (120 deg cone gets 33% distance discount!)
    const dx = tx - sq.x;
    const dz = tz - sq.z;
    const len = Math.max(0.01, Math.hypot(dx, dz));
    const dot = (dx / len) * sq.facingX + (dz / len) * sq.facingZ;
    return dot > 0.5 ? rawDist * 0.67 : rawDist;
  }

  private findSquadCombatTarget(
    sq: Squad,
    attackRadius: number,
  ):
    | { kind: 'squad'; squad: Squad; unit: SquadUnit; x: number; z: number }
    | { kind: 'monster'; monster: MonsterEntity; x: number; z: number }
    | { kind: 'tree'; tree: TreeEntity; x: number; z: number }
    | null {
    // 1. Enemy Squad Units (front-cone preferred!)
    let bestEnemy: { squad: Squad; unit: SquadUnit; score: number } | null = null;
    for (const other of this.squads) {
      if (other.id === sq.id || !other.alive) continue;
      if (Math.hypot(other.x - sq.x, other.z - sq.z) > attackRadius + 3.8) continue;
      for (const eu of other.units) {
        const d = Math.hypot(eu.x - sq.x, eu.z - sq.z);
        if (d <= attackRadius + 1.3) {
          const score = this.effectiveTargetScore(sq, eu.x, eu.z, d);
          if (!bestEnemy || score < bestEnemy.score) {
            bestEnemy = { squad: other, unit: eu, score };
          }
        }
      }
    }
    if (bestEnemy) {
      return {
        kind: 'squad',
        squad: bestEnemy.squad,
        unit: bestEnemy.unit,
        x: bestEnemy.unit.x,
        z: bestEnemy.unit.z,
      };
    }

    // 2. Monsters / Blue Loot Boxes
    let bestMon: { m: MonsterEntity; score: number } | null = null;
    for (const m of this.monsters) {
      if (!m.alive) continue;
      const d = Math.hypot(m.x - sq.x, m.z - sq.z);
      if (d <= attackRadius + m.radius) {
        const score = this.effectiveTargetScore(sq, m.x, m.z, d);
        if (!bestMon || score < bestMon.score) {
          bestMon = { m, score };
        }
      }
    }
    if (bestMon) {
      return { kind: 'monster', monster: bestMon.m, x: bestMon.m.x, z: bestMon.m.z };
    }

    // 3. Trees (if Greg in squad)
    if (squadHasHero(sq, 'greg')) {
      let bestTree: { t: TreeEntity; dist: number } | null = null;
      for (const t of this.trees) {
        if (!t.alive) continue;
        const d = Math.hypot(t.x - sq.x, t.z - sq.z);
        if (d <= attackRadius + 1.4 && (!bestTree || d < bestTree.dist)) {
          bestTree = { t, dist: d };
        }
      }
      if (bestTree) {
        return { kind: 'tree', tree: bestTree.t, x: bestTree.t.x, z: bestTree.t.z };
      }
    }

    return null;
  }

  private performUnitAttack(
    sq: Squad,
    u: SquadUnit,
    target:
      | { kind: 'squad'; squad: Squad; unit: SquadUnit; x: number; z: number }
      | { kind: 'monster'; monster: MonsterEntity; x: number; z: number }
      | { kind: 'tree'; tree: TreeEntity; x: number; z: number },
  ): void {
    const rageDmgMult = (sq.rageTimer > 0 ? 1.35 : 1.0) * (sq.shrinkTimer > 0 ? 0.55 : 1.0);
    let dmg = Math.round(u.damage * rageDmgMult);

    if (target.kind === 'tree') {
      // Real character_attacks.csv GregTree DPS=450!
      const gregTreeDps = u.def.apkStats?.specialDps ?? 450;
      const chopDmg = Math.round(gregTreeDps * u.attackCooldown * (u.fused ? 2.0 : 1.0));
      target.tree.hp -= chopDmg;
      target.tree.wobble = 1.0;
      if (sq.isPlayer) this.sound.chop();
      this.vfx.spawnSparks(target.tree.x, 1.4, target.tree.z, '#92400e', 4, this.rng);
      if (target.tree.hp <= 0) {
        target.tree.alive = false;
        target.tree.mesh.visible = false;
        target.tree.respawnTimer = 24;
        if (sq.isPlayer) this.matchTreesChopped += 1;
        const gemMult =
          (u.fused ? 2 : 1) *
          (this.activeModifier === 'lluvia_gemas' ? 2 : 1) *
          (this.activeModifier === 'crystal_forest' ? 3 : 1);
        this.spawnLootBurst(target.tree.x, target.tree.z, 'coin', APK_NPC_LOOT.tree.coins);
        this.spawnLootBurst(target.tree.x, target.tree.z, 'gem', APK_NPC_LOOT.tree.gems * gemMult);
        this.spawnLootItem(target.tree.x + 0.6, target.tree.z, 'heart');
        this.vfx.spawnFloatingText(target.tree.x, 2.3, target.tree.z, '🪓 ¡TALADO!', '#4ade80', 1.1);
      }
      return;
    }

    let splash = u.def.splashRadius ?? 0;
    let knockback = 0;
    let customProjectilesFired = false;

    // 1. BÁRBARO — Bárbaro de Élite (Golden Rage + Wide Sword Cleave every 4 hits or with 2+ Barbarians!)
    if (u.heroId === 'barbarian' && (u.attackCount % 4 === 0 || sq.units.filter((x) => x.heroId === 'barbarian').length >= 2)) {
      if (u.enrageTimer <= 0.1) {
        this.vfx.spawnRing(u.x, u.z, '#facc15', 0.6, 3.0, 0.32);
        if (sq.isPlayer) this.vfx.spawnFloatingText(u.x, 2.5, u.z, '⚔️ ¡ÉLITE!', '#fde047', 1.05);
      }
      u.enrageTimer = 4.0;
      dmg = Math.round(dmg * 1.35);
      splash = u.fused ? 3.2 : 2.1;
    }

    // 2. EL PRIMO — Codazo Volador (Real Aerial Leap + Huge Slam Shockwave!)
    if (u.heroId === 'primo' && u.attackCount % 5 === 0) {
      u.leapAnim = 1.0;
      dmg = Math.round(dmg * 2.3);
      splash = u.fused ? 4.4 : 3.4;
      knockback = 4.0;
      this.vfx.spawnRing(target.x, target.z, '#3b82f6', 0.9, splash + 0.5, 0.42);
      this.vfx.spawnRing(target.x, target.z, '#fde047', 0.5, splash * 0.75, 0.3);
      this.vfx.spawnSparks(target.x, 1.0, target.z, '#60a5fa', 12, this.rng);
      if (sq.isPlayer) {
        this.cameraShake = 0.35;
        this.sound.heroAbility('primo');
        this.vfx.spawnFloatingText(target.x, 2.8, target.z, '💪 ¡CODAZO VOLADOR!', '#60a5fa', 1.25);
      }
    }

    // 3. REY BÁRBARO — Súper Puño de Hierro (Leaping Golden Shockwave Slam!)
    if (u.heroId === 'barbarianking' && u.attackCount % 5 === 0) {
      u.leapAnim = 0.85;
      dmg = Math.round(dmg * 2.2);
      splash = u.fused ? 4.8 : 3.8;
      knockback = 4.2;
      this.vfx.spawnRing(target.x, target.z, '#f59e0b', 0.9, splash + 0.6, 0.44);
      this.vfx.spawnSparks(target.x, 1.2, target.z, '#fde047', 14, this.rng);
      if (sq.isPlayer) {
        this.cameraShake = 0.4;
        this.sound.heroAbility('barbarianking');
        this.vfx.spawnFloatingText(target.x, 2.9, target.z, '🦁 ¡PUÑO DE HIERRO!', '#fde047', 1.25);
      }
    }

    // 4. BANDIDA — Asalto Relámpago (Golden Dash Strike!)
    if (u.heroId === 'bandit' && u.attackCount % 4 === 0) {
      u.leapAnim = 0.6;
      dmg = Math.round(dmg * 1.75);
      splash = 2.2;
      this.vfx.spawnRing(target.x, target.z, '#14b8a6', 0.5, 2.8, 0.28);
      if (sq.isPlayer) this.vfx.spawnFloatingText(target.x, 2.5, target.z, '🗡️ ¡ASALTO!', '#2dd4bf', 1.05);
    }

    // 4B. FRANK — Martillazo Sísmico (Every 4 hits colossal purple shockwave + knockback!)
    if (u.heroId === 'frank' && u.attackCount % 4 === 0) {
      u.leapAnim = 0.72;
      dmg = Math.round(dmg * 2.2);
      splash = u.fused ? 5.2 : 4.4;
      knockback = 4.6;
      this.vfx.spawnRing(target.x, target.z, '#a855f7', 1.0, splash + 0.6, 0.45);
      this.vfx.spawnSparks(target.x, 1.1, target.z, '#c084fc', 14, this.rng);
      if (sq.isPlayer) {
        this.cameraShake = 0.42;
        this.sound.heroAbility('frank');
        this.vfx.spawnFloatingText(target.x, 2.9, target.z, '🔨 ¡TERREMOTO FRANK!', '#c084fc', 1.28);
      }
    }

    // 5. COLT — Tormenta de Balas (6-Bullet Rapid Piercing Barrage!)
    if (u.heroId === 'colt' && u.attackCount % 5 === 0) {
      customProjectilesFired = true;
      const baseAngle = Math.atan2(target.z - u.z, target.x - u.x);
      for (let k = 0; k < 6; k++) {
        const spread = (k - 2.5) * 0.085;
        const ang = baseAngle + spread;
        this.vfx.spawnProjectile({
          ownerSquadId: sq.id,
          x: u.x,
          y: 1.2,
          z: u.z,
          targetX: u.x + Math.cos(ang) * 11,
          targetZ: u.z + Math.sin(ang) * 11,
          speed: 33,
          damage: Math.round(dmg * 0.58),
          splashRadius: 1.2,
          knockback: 0.4,
          color: '#facc15',
          bolt: true,
        });
      }
      if (sq.isPlayer) {
        this.sound.heroAbility('colt');
        this.vfx.spawnFloatingText(u.x, 2.6, u.z, '🔫 ¡TORMENTA!', '#fde047', 1.15);
      }
    }

    // 6. SHELLY — Súper Cartucho (5-Pellet Wide Magenta Blast + Big Knockback + Self Heal!)
    if (u.heroId === 'shelly' && u.attackCount % 5 === 0) {
      customProjectilesFired = true;
      const baseAngle = Math.atan2(target.z - u.z, target.x - u.x);
      for (let k = 0; k < 5; k++) {
        const spread = (k - 2) * 0.16;
        const ang = baseAngle + spread;
        this.vfx.spawnProjectile({
          ownerSquadId: sq.id,
          x: u.x,
          y: 1.2,
          z: u.z,
          targetX: u.x + Math.cos(ang) * 9.5,
          targetZ: u.z + Math.sin(ang) * 9.5,
          speed: 27,
          damage: Math.round(dmg * 0.65),
          splashRadius: 1.6,
          knockback: 3.8,
          color: '#e879f9',
          bolt: false,
        });
      }
      u.hp = Math.min(u.maxHp, u.hp + Math.round(u.maxHp * 0.25));
      this.vfx.spawnRing(u.x, u.z, '#a855f7', 0.7, 3.6, 0.35);
      this.vfx.spawnRing(u.x, u.z, '#4ade80', 0.5, 2.4, 0.28);
      if (sq.isPlayer) {
        this.sound.heroAbility('shelly');
        this.vfx.spawnFloatingText(u.x, 2.7, u.z, '💥 ¡SÚPER CARTUCHO!', '#e879f9', 1.2);
      }
    }

    // 7. MAGO DE HIELO — Abanico Gélido (5 Piercing Cyan Ice Shards + Area Freeze!)
    if (u.heroId === 'icewizard' && u.attackCount % 5 === 0) {
      customProjectilesFired = true;
      const baseAngle = Math.atan2(target.z - u.z, target.x - u.x);
      const fanRadius = u.fused ? 5.0 : 4.0;
      for (let k = 0; k < 5; k++) {
        const spread = (k - 2) * 0.2;
        const ang = baseAngle + spread;
        this.vfx.spawnProjectile({
          ownerSquadId: sq.id,
          x: u.x,
          y: 1.25,
          z: u.z,
          targetX: u.x + Math.cos(ang) * 10.5,
          targetZ: u.z + Math.sin(ang) * 10.5,
          speed: 26,
          damage: Math.round(dmg * 0.68),
          splashRadius: 2.2,
          knockback: 0.6,
          color: '#38bdf8',
          bolt: true,
        });
      }
      this.vfx.spawnRing(target.x, target.z, '#38bdf8', 0.9, fanRadius, 0.45);
      for (const other of this.squads) {
        if (other.id !== sq.id && other.alive && Math.hypot(other.x - target.x, other.z - target.z) <= fanRadius + 1.8) {
          other.freezeTimer = Math.max(other.freezeTimer, 2.8);
        }
      }
      if (sq.isPlayer) {
        this.sound.heroAbility('icewizard');
        this.vfx.spawnFloatingText(target.x, 2.7, target.z, '❄️ ¡ABANICO GÉLIDO!', '#7dd3fc', 1.2);
      }
    }

    // 8. ARQUERA — Lluvia de Flechas (6 Arrows Raining onto Target Area!)
    if (u.heroId === 'archer' && u.attackCount % 6 === 0) {
      customProjectilesFired = true;
      const rad = u.fused ? 4.6 : 3.6;
      for (let k = 0; k < 6; k++) {
        const ox = (this.rng() - 0.5) * rad * 1.4;
        const oz = (this.rng() - 0.5) * rad * 1.4;
        this.vfx.spawnProjectile({
          ownerSquadId: sq.id,
          x: target.x + ox * 0.3,
          y: 8.5 + k * 0.5,
          z: target.z + oz * 0.3,
          targetX: target.x + ox,
          targetZ: target.z + oz,
          speed: 24,
          fallTime: 0.28 + k * 0.035,
          damage: Math.round(dmg * 0.55),
          splashRadius: 2.0,
          knockback: 0,
          color: '#f472b6',
          bolt: true,
        });
      }
      this.vfx.spawnRing(target.x, target.z, '#f472b6', 0.8, rad, 0.45);
      if (sq.isPlayer) {
        this.sound.spell('damage');
        this.vfx.spawnFloatingText(target.x, 2.7, target.z, '🏹 ¡LLUVIA DE FLECHAS!', '#f472b6', 1.2);
      }
    }

    // 9. REINA ARQUERA — Flecha Explosiva X-Bow (Works at Classic+ every 4 shots!)
    if (u.heroId === 'archerqueen' && u.attackCount % 4 === 0) {
      dmg = Math.round(dmg * 1.85);
      splash = u.fused ? 4.4 : 3.4;
      knockback = 1.8;
      this.vfx.spawnRing(target.x, target.z, '#c084fc', 0.8, splash, 0.4);
      if (sq.isPlayer) {
        this.sound.heroAbility('archerqueen');
        this.vfx.spawnFloatingText(target.x, 2.7, target.z, '👑 ¡FLECHA EXPLOSIVA!', '#e879f9', 1.2);
      }
    }

    // 10. DYNAMIKE — Barril Gigante Explosivo every 4 throws!
    if (u.heroId === 'dynamike' && u.attackCount % 4 === 0) {
      dmg = Math.round(dmg * 1.85);
      splash = u.fused ? 5.0 : 4.2;
      knockback = 2.4;
      this.vfx.spawnRing(target.x, target.z, '#f97316', 1.0, splash, 0.45);
      if (sq.isPlayer) {
        this.sound.spell('damage');
        this.vfx.spawnFloatingText(target.x, 2.7, target.z, '🧨 ¡BARRIL GIGANTE!', '#fb923c', 1.2);
      }
    }

    // 11. BEA — Aguijón Sobrecargado every 2nd shot (+ Orbiting 3D Bees active constantly!)
    if (u.heroId === 'bea' && u.attackCount % 2 === 0) {
      dmg = Math.round(dmg * 1.85);
      splash = u.fused ? 3.2 : 2.2;
      if (sq.isPlayer) this.vfx.spawnFloatingText(target.x, 2.4, target.z, '🐝 ¡AGUIJÓN!', '#fde047', 1.0);
    }

    // 12. LEÓN — Emboscada con Turbo (1.75x crit shurikens!)
    if (u.heroId === 'leon' && sq.turboActive) {
      dmg = Math.round(dmg * 1.75);
      if (u.attackCount % 3 === 0 && sq.isPlayer) {
        this.vfx.spawnFloatingText(target.x, 2.5, target.z, '🦎 ¡EMBOSCADA!', '#4ade80', 1.1);
      }
    }

    // 13. CORONEL RUFFS — Láser Doble Sobrecargado every 2nd shot!
    if (u.heroId === 'ruffs' && u.attackCount % 2 === 0) {
      dmg = Math.round(dmg * 1.55);
      splash = 2.0;
    }

    // 14. BO — Cazador de Monstruos (+125% vs Monsters/Bosses + Mines every 4th shot!)
    if (u.heroId === 'bo') {
      if (target.kind === 'monster') {
        dmg = Math.round(dmg * 2.25);
      }
      if (u.attackCount % 4 === 0) {
        splash = u.fused ? 3.8 : 2.8;
        knockback = 1.6;
        this.vfx.spawnRing(target.x, target.z, '#facc15', 0.6, splash, 0.34);
        if (sq.isPlayer) {
          this.sound.heroAbility('bo');
          this.vfx.spawnFloatingText(target.x, 2.5, target.z, '🏹 ¡MINA BO!', '#fde047', 1.05);
        }
      }
    }

    // 15. PESO PESADO (HEAVY) — Self-heal + spin-up every 5 bursts!
    if (u.heroId === 'heavy' && u.attackCount % 5 === 0) {
      u.hp = Math.min(u.maxHp, u.hp + (u.fused ? 260 : 140));
      u.enrageTimer = 2.5;
      if (sq.isPlayer) {
        this.sound.heroAbility('heavy');
        this.vfx.spawnFloatingText(u.x, 2.4, u.z, '🔫 ¡METRALLETA!', '#60a5fa', 1.0);
      }
    }

    // 16. POCO — Acorde Sanador Grupal every 4th attack!
    if (u.heroId === 'poco' && u.attackCount % 4 === 0) {
      splash = u.fused ? 4.4 : 3.4;
      this.healSquad(sq, u.fused ? 420 : 260);
      this.vfx.spawnRing(u.x, u.z, '#4ade80', 0.9, 5.2, 0.42);
      if (sq.isPlayer) {
        this.sound.heroAbility('poco');
        this.vfx.spawnFloatingText(u.x, 2.7, u.z, '🎸 ¡ACORDE VITAL!', '#4ade80', 1.2);
      }
    }

    // 17. PENNY — Bolsa Explosiva every 4th shot!
    if (u.heroId === 'penny' && u.attackCount % 4 === 0) {
      dmg = Math.round(dmg * 1.7);
      splash = u.fused ? 4.0 : 3.1;
      this.vfx.spawnRing(target.x, target.z, '#facc15', 0.7, splash, 0.36);
      if (sq.isPlayer) {
        this.sound.heroAbility('penny');
        this.vfx.spawnFloatingText(target.x, 2.5, target.z, '🏴‍☠️ ¡BOLSÓN!', '#fde047', 1.1);
      }
    }

    // 18. CHICA TANQUE — Cañón Sobrecargado every 3rd shot!
    if (u.heroId === 'tank' && u.attackCount % 3 === 0) {
      dmg = Math.round(dmg * 1.85);
      splash = u.fused ? 4.6 : 3.6;
      knockback = 3.2;
      this.vfx.spawnRing(target.x, target.z, '#f97316', 0.9, splash, 0.42);
      if (sq.isPlayer) {
        this.cameraShake = 0.28;
        this.sound.heroAbility('tank');
        this.vfx.spawnFloatingText(target.x, 2.7, target.z, '💥 ¡CAÑÓN TANQUE!', '#fb923c', 1.2);
      }
    }

    // 19. MORTIS — Embestida de Pala + Curación every 4th hit!
    if (u.heroId === 'mortis' && u.attackCount % 4 === 0) {
      u.leapAnim = 0.65;
      dmg = Math.round(dmg * 1.75);
      splash = u.fused ? 3.8 : 2.8;
      u.hp = Math.min(u.maxHp, u.hp + 240);
      this.vfx.spawnRing(target.x, target.z, '#c084fc', 0.6, splash, 0.34);
      if (sq.isPlayer) {
        this.sound.heroAbility('mortis');
        this.vfx.spawnFloatingText(target.x, 2.6, target.z, '🦇 ¡EMBESTIDA!', '#e879f9', 1.15);
      }
    }

    if (customProjectilesFired) {
      return;
    }

    if (u.def.isRanged) {
      if (sq.isPlayer) this.sound.hit(true);
      const pellets = u.def.pelletCount ?? 1;
      for (let p = 0; p < pellets; p++) {
        const spread = pellets > 1 ? (p - (pellets - 1) / 2) * 0.22 : 0;
        const baseAngle = Math.atan2(target.z - u.z, target.x - u.x) + spread;
        const dist = Math.hypot(target.x - u.x, target.z - u.z);
        this.vfx.spawnProjectile({
          ownerSquadId: sq.id,
          x: u.x,
          y: 1.15,
          z: u.z,
          targetX: u.x + Math.cos(baseAngle) * Math.max(4, dist),
          targetZ: u.z + Math.sin(baseAngle) * Math.max(4, dist),
          speed: u.def.projectileSpeed ?? 24,
          damage: pellets > 1 ? Math.round(dmg / (pellets * 0.72)) : dmg,
          splashRadius: splash,
          knockback,
          color: u.heroId === 'ruffs' ? '#38bdf8' : u.heroId === 'leon' ? '#4ade80' : u.def.visuals.accentColor,
          bolt: u.heroId === 'archer' || u.heroId === 'archerqueen' || u.heroId === 'colt' || u.heroId === 'ruffs',
        });
      }
    } else {
      if (sq.isPlayer) this.sound.hit(false);
      this.applyDirectDamage(sq, target, dmg, splash, knockback, u.def.visuals.accentColor);
    }
  }

  private applyDirectDamage(
    attackerSquad: Squad,
    target:
      | { kind: 'squad'; squad: Squad; unit: SquadUnit; x: number; z: number }
      | { kind: 'monster'; monster: MonsterEntity; x: number; z: number },
    damage: number,
    splashRadius: number,
    knockback: number,
    fxColor: string,
  ): void {
    if (splashRadius > 0) {
      this.applyAreaDamage(attackerSquad, target.x, target.z, splashRadius, damage, knockback, fxColor);
      return;
    }
    if (target.kind === 'monster') {
      this.damageMonster(attackerSquad, target.monster, damage, fxColor);
    } else {
      this.damageSquadUnit(attackerSquad, target.squad, target.unit, damage, knockback, fxColor);
    }
  }

  private applyAreaDamage(
    attackerSquad: Squad,
    cx: number,
    cz: number,
    radius: number,
    damage: number,
    knockback: number,
    color: string,
  ): void {
    this.vfx.spawnRing(cx, cz, color, 0.5, radius, 0.34);
    this.vfx.spawnSparks(cx, 1.1, cz, color, 9, this.rng);

    for (const m of this.monsters) {
      if (!m.alive) continue;
      if (Math.hypot(m.x - cx, m.z - cz) <= radius + m.radius) {
        this.damageMonster(attackerSquad, m, damage, color);
      }
    }
    for (const sq of this.squads) {
      if (sq.id === attackerSquad.id || !sq.alive) continue;
      let hit = false;
      for (const u of [...sq.units]) {
        if (Math.hypot(u.x - cx, u.z - cz) <= radius + 1.0) {
          hit = true;
          this.damageSquadUnit(attackerSquad, sq, u, damage, 0, color);
        }
      }
      if (hit && sq.alive) this.knockBack(attackerSquad, sq, knockback);
    }
  }

  private damageMonster(attacker: Squad, m: MonsterEntity, damage: number, fxColor: string): void {
    if (!m.alive) return;
    m.hp -= damage;
    m.squash = 1;
    this.vfx.spawnSparks(m.x, 1.1, m.z, fxColor, 3, this.rng);
    if (attacker.isPlayer) {
      this.vfx.spawnDamage(m.x + (this.rng() - 0.5) * 0.8, 2.0, m.z, damage, '#fef08a', 0.9);
    }

    if (m.hp <= 0) {
      m.alive = false;
      m.mesh.visible = false;
      this.vfx.spawnPoof(m.x, m.z, Math.min(2.4, 0.6 + m.radius * 0.5));
      m.respawnTimer = m.kind === 'boss' ? 36 : m.kind === 'golem' ? 26 : 16;
      if (attacker.isPlayer) this.matchMonstersBusted += 1;
      const gemMult = this.activeModifier === 'lluvia_gemas' ? 2 : 1;
      this.spawnLootBurst(m.x, m.z, 'coin', m.coinsDrop);
      this.spawnLootBurst(m.x, m.z, 'gem', m.gemsDrop * gemMult);
      // Blue Loot Boxes (loot_sets.csv Box): ALWAYS pop 2 Turbo Boots + Coins!
      if (m.kind === 'crate') {
        const bootCount = Math.max(1, APK_NPC_LOOT.crate.turbo);
        for (let b = 0; b < bootCount; b++) {
          this.spawnLootItem(m.x + (b - 0.5) * 0.9, m.z + (b % 2) * 0.4, 'boot');
        }
        if (squadHasHero(attacker, 'mavis')) {
          this.spawnLootBurst(m.x, m.z, 'gem', 2);
          this.healSquad(attacker, 180);
        }
      }
      if (m.kind === 'pinata') {
        this.spawnLootItem(m.x + 0.6, m.z, 'boot');
        this.spawnLootItem(m.x - 0.6, m.z, 'boot');
        this.vfx.spawnRing(m.x, m.z, '#f43f5e', 1.0, 5.5, 0.45);
        if (attacker.isPlayer) {
          this.sound.chestOpen();
          this.vfx.spawnFloatingText(m.x, 2.8, m.z, '🪅 ¡PIÑATA ROTA!', '#fde047', 1.35);
        }
      }
      if (m.kind === 'loot_goblin' && attacker.isPlayer) {
        this.vfx.spawnFloatingText(m.x, 2.5, m.z, '💰 ¡DUENDE DEL BOTÍN!', '#fde047', 1.15);
      }
      // MORTIS: Resurrects defeated monsters as 3D allied minions fighting for your squad!
      if (m.kind !== 'crate' && m.kind !== 'pinata' && squadHasHero(attacker, 'mortis')) {
        this.spawnAlliedMinion(attacker, 'undead', m.x, m.z);
      }
      if (m.kind === 'boss' || m.kind === 'golem') {
        if (squadHasHero(attacker, 'bandit')) {
          this.spawnLootBurst(m.x, m.z, 'gem', 3);
        }
        const sp = SPELLS[Math.floor(this.rng() * SPELLS.length)].id;
        this.spawnLootItem(m.x, m.z, 'spell', sp);
        this.vfx.spawnRing(m.x, m.z, '#f59e0b', 1.2, 6.8, 0.5);
        if (attacker.isPlayer) {
          this.cameraShake = 0.6;
          this.sound.busted();
        }
      }
    }
  }

  /** Pushes a whole squad away. Area attacks call it once per squad, not once per hero they hit. */
  private knockBack(attacker: Squad, victim: Squad, strength: number): void {
    if (strength <= 0) return;
    const dx = victim.x - attacker.x;
    const dz = victim.z - attacker.z;
    const len = Math.max(0.01, Math.hypot(dx, dz));
    const push = strength * 0.35;
    this.moveOnGround(victim, (dx / len) * push, (dz / len) * push);
  }

  private damageSquadUnit(
    attacker: Squad,
    victimSquad: Squad,
    unit: SquadUnit,
    damage: number,
    knockback: number,
    fxColor: string,
  ): void {
    if (!victimSquad.alive || unit.hp <= 0) return;
    unit.hp -= damage;
    unit.hitFlashTimer = 0.14;
    this.vfx.spawnSparks(unit.x, 1.1, unit.z, fxColor, 4, this.rng);

    this.knockBack(attacker, victimSquad, knockback);

    if (attacker.isPlayer) {
      this.vfx.spawnDamage(unit.x + (this.rng() - 0.5) * 0.6, 2.0, unit.z, damage, '#fb7185', 0.95);
    }

    if (unit.hp <= 0) {
      this.cleanupDeadUnits(victimSquad, attacker);
    }
  }

  private cleanupDeadUnits(victimSquad: Squad, killer: Squad | null, monster?: MonsterEntity): void {
    let removedAny = false;
    for (let i = victimSquad.units.length - 1; i >= 0; i--) {
      const u = victimSquad.units[i];
      if (u.hp <= 0) {
        this.worldGroup.remove(u.visuals.group);
        this.vfx.spawnPoof(u.x, u.z, u.fused ? 1.5 : 1);
        victimSquad.units.splice(i, 1);
        removedAny = true;
        this.spawnLootBurst(u.x, u.z, 'coin', u.fused ? 5 : 2);
        this.spawnLootBurst(u.x, u.z, 'gem', u.fused ? 4 : 1);
        // Authentic globals.csv rule: CHARACTER_DEATH_GIVES_TURBO = TRUE!
        if (APK_GLOBALS.characterDeathGivesTurbo) {
          victimSquad.boots = Math.min(victimSquad.maxBoots, victimSquad.boots + 0.75);
        }
      }
    }
    if (removedAny) {
      recomputeFormationOffsets(victimSquad);
    }

    if (victimSquad.units.length === 0 && victimSquad.alive) {
      victimSquad.alive = false;
      victimSquad.bustedAt = this.matchElapsed;
      victimSquad.ringGroup.visible = false;

      // BUSTED! Drop real battle_modes.csv + globals.csv wipe rewards (Gems + Key + 2 Hearts!)
      const minWipeGems = APK_BATTLE_MODES[this.balance.gameMode]?.minGemsOnSquadDown ?? 3;
      const droppedGems = Math.min(
        APK_NPC_LOOT.squadWipe.gems,
        Math.max(minWipeGems, Math.ceil(victimSquad.gems * 0.68)),
      );
      this.spawnLootBurst(victimSquad.x, victimSquad.z, 'gem', droppedGems, 6.5);
      this.spawnLootBurst(victimSquad.x, victimSquad.z, 'coin', 10, 5.5);
      if (APK_GLOBALS.spawnFreeChestKeyWhenSquadDown) {
        this.spawnLootItem(victimSquad.x, victimSquad.z, 'key');
      }
      for (let h = 0; h < APK_GLOBALS.spawnHeartWhenSquadDown; h++) {
        this.spawnLootItem(victimSquad.x + (h - 0.5) * 1.3, victimSquad.z + 0.6, 'heart');
      }
      this.vfx.spawnRing(victimSquad.x, victimSquad.z, '#ef4444', 1.2, 9.0, 0.55);

      if (killer) {
        killer.kills += 1;
        this.pushKillFeed(`💥 ${killer.name} eliminó a ${victimSquad.name}!`, killer.isPlayer ? '#38bdf8' : '#fb7185');
        if (killer.isPlayer) {
          this.sound.busted();
          this.cameraShake = 0.85;
          this.hitstopTimer = 0.055;
          this.vfx.spawnFloatingText(victimSquad.x, 3.2, victimSquad.z, '💥 ¡BUSTED! +🗝️', '#fde047', 1.45);
        }
      } else if (monster) {
        this.pushKillFeed(`👹 ${victimSquad.name} cayó ante ${monster.customLabel ?? 'los monstruos'}`, '#fb923c');
      } else {
        this.pushKillFeed(`🌿 ${victimSquad.name} cayó en las enredaderas`, '#c084fc');
      }

      if (victimSquad.isPlayer) {
        this.sound.busted();
        this.cameraShake = 1.0;
      }
    }
  }

  private spawnAlliedMinion(
    sq: Squad,
    kind: AlliedMinion['kind'],
    sx: number,
    sz: number,
  ): void {
    const ownedCount = this.minions.filter((m) => m.ownerSquadId === sq.id).length;
    if (ownedCount >= 7) return;

    const spec =
      kind === 'bear'
        ? { alias: 'nita_bear', size: 1.95, hp: 1450, dmg: 165, life: 24, color: '#38bdf8', label: '🐻 ¡OSO BRUCE!' }
        : kind === 'turret'
          ? { alias: 'jessie_turret', size: 1.45, hp: 1100, dmg: 140, life: 22, color: '#38bdf8', label: '🔧 ¡TORRETA SCRAPPY!' }
          : kind === 'megacrab'
            ? { alias: 'megacrab', size: 2.35, hp: 2400, dmg: 210, life: 28, color: '#f43f5e', label: '🦀 ¡MEGACANGREJO!' }
            : kind === 'recruit'
              ? { alias: 'royalrecruit', size: 1.45, hp: 950, dmg: 140, life: 22, color: '#3b82f6', label: '' }
              : kind === 'undead'
                ? { alias: 'skeleton', size: 1.35, hp: 700, dmg: 135, life: 20, color: '#c084fc', label: '🦇 ¡RESUCITADO!' }
                : { alias: 'skeleton', size: 1.15, hp: 420, dmg: 115, life: 16, color: '#a855f7', label: '' };

    const real = staticModel(spec.alias, spec.size);
    let mesh: THREE.Object3D;
    if (real) {
      mesh = real;
    } else {
      const g = new THREE.Group();
      const body = new THREE.Mesh(
        markOwned(new THREE.CapsuleGeometry(0.32, 0.5, 4, 8)),
        markOwned(new THREE.MeshStandardMaterial({ color: spec.color, roughness: 0.6 })),
      );
      body.position.y = 0.65;
      g.add(body);
      mesh = g;
    }
    mesh.position.set(sx, 0, sz);
    this.worldGroup.add(mesh);
    this.minions.push({
      ownerSquadId: sq.id,
      kind,
      x: sx,
      z: sz,
      hp: spec.hp,
      damage: spec.dmg,
      attackTimer: 0.35,
      life: spec.life,
      mesh,
    });
    this.vfx.spawnRing(sx, sz, spec.color, 0.7, 3.4, 0.36);
    if (sq.isPlayer && spec.label) {
      if (kind === 'bear') this.sound.heroAbility('nita');
      else if (kind === 'turret') this.sound.heroAbility('jessie');
      else if (kind === 'undead') this.sound.heroAbility('mortis');
      else if (kind === 'megacrab') this.sound.heroAbility('drt');
      this.vfx.spawnFloatingText(sx, 2.7, sz, spec.label, spec.color, 1.15);
    }
  }

  private triggerPamHealingStation(sq: Squad): void {
    this.vfx.spawnSpellZone('curacion', sq.id, sq.x, sq.z, 4.6, 5.5, '#4ade80');
    this.healSquad(sq, 280);
    if (sq.isPlayer) {
      this.sound.heroAbility('pam');
      this.vfx.spawnFloatingText(sq.x, 2.8, sq.z, '🔧 ¡ESTACIÓN PAM!', '#4ade80', 1.18);
    }
  }

  private triggerRoyaleKingRecruits(sq: Squad): void {
    this.spawnAlliedMinion(sq, 'recruit', sq.x - 1.6, sq.z + 1.4);
    this.spawnAlliedMinion(sq, 'recruit', sq.x + 1.6, sq.z + 1.4);
    if (sq.isPlayer) {
      this.sound.heroAbility('royaleking');
      this.vfx.spawnFloatingText(sq.x, 2.8, sq.z, '🤴 ¡RECLUTAS REALES!', '#60a5fa', 1.18);
    }
  }

  private spawnWitchSkeletons(sq: Squad, count: number): void {
    const ownedCount = this.minions.filter((m) => m.ownerSquadId === sq.id).length;
    const allowed = Math.max(0, 7 - ownedCount);
    const toSpawn = Math.min(count, allowed);
    if (toSpawn <= 0) return;

    for (let i = 0; i < toSpawn; i++) {
      const ang = (i / toSpawn) * Math.PI * 2 + this.rng() * 0.5;
      this.spawnAlliedMinion(sq, 'skeleton', sq.x + Math.cos(ang) * 2.4, sq.z + Math.sin(ang) * 2.4);
    }
    if (sq.isPlayer) {
      this.sound.heroAbility('witch');
      this.vfx.spawnFloatingText(sq.x, 2.7, sq.z, `💀 +${toSpawn} ESQUELETOS`, '#e879f9', 1.1);
    }
  }

  private updateSquadActiveAbilities(sq: Squad, dt: number, inCombat: boolean): void {
    // 1. WITCH — Periodically summons 3D marching Skeletons!
    const witches = sq.units.filter((u) => u.heroId === 'witch');
    if (witches.length > 0) {
      sq.witchSummonTimer -= dt;
      if (sq.witchSummonTimer <= 0) {
        sq.witchSummonTimer = 7.2;
        const fused = witches.some((w) => w.fused);
        this.spawnWitchSkeletons(sq, fused ? 3 : 2);
      }
    }

    // 2. BEA — REAL 3D Orbiting Golden Bees slicing enemies around the squad!
    const beas = sq.units.filter((u) => u.heroId === 'bea');
    const desiredBees = beas.reduce((acc, b) => acc + (b.fused ? 3 : 2), 0);
    while (sq.beeMeshes.length < Math.min(5, desiredBees)) {
      const bee = createBeeMesh();
      this.worldGroup.add(bee);
      sq.beeMeshes.push(bee);
    }
    while (sq.beeMeshes.length > Math.min(5, desiredBees)) {
      const b = sq.beeMeshes.pop();
      if (b) this.worldGroup.remove(b);
    }
    if (sq.beeMeshes.length > 0) {
      sq.beeAngle += dt * 4.2;
      sq.beeHitCooldown = Math.max(0, sq.beeHitCooldown - dt);
      const orbitR = 4.15;
      sq.beeMeshes.forEach((bee, idx) => {
        const ang = sq.beeAngle + (idx / sq.beeMeshes.length) * Math.PI * 2;
        const bx = sq.x + Math.cos(ang) * orbitR;
        const bz = sq.z + Math.sin(ang) * orbitR;
        bee.position.set(bx, 1.25 + Math.sin(sq.beeAngle * 3 + idx) * 0.2, bz);
        bee.rotation.y = -ang;
        bee.children[1].scale.y = 0.55 + Math.abs(Math.sin(sq.beeAngle * 9 + idx)) * 0.6;
        if (sq.beeHitCooldown <= 0) {
          for (const m of this.monsters) {
            if (m.alive && Math.hypot(m.x - bx, m.z - bz) < m.radius + 1.0) {
              this.damageMonster(sq, m, 165, '#facc15');
              sq.beeHitCooldown = 0.28;
              break;
            }
          }
          for (const other of this.squads) {
            if (other.id === sq.id || !other.alive) continue;
            for (const eu of other.units) {
              if (Math.hypot(eu.x - bx, eu.z - bz) < 1.35) {
                this.damageSquadUnit(sq, other, eu, 165, 0.4, '#facc15');
                sq.beeHitCooldown = 0.28;
                break;
              }
            }
          }
        }
      });
    }

    // 3. MEDIC — Visible Medpack Toss heal burst onto wounded allies!
    if (squadHasHero(sq, 'medic')) {
      sq.medicPackTimer -= dt;
      if (sq.medicPackTimer <= 0) {
        const wounded = sq.units.some((u) => u.hp < u.maxHp * 0.92);
        if (wounded) {
          sq.medicPackTimer = 4.5;
          const fused = sq.units.some((u) => u.heroId === 'medic' && u.fused);
          this.healSquad(sq, fused ? 380 : 220);
          if (sq.isPlayer) this.vfx.spawnFloatingText(sq.x, 2.9, sq.z, '💚 ¡BOTIQUÍN!', '#4ade80', 1.05);
        } else {
          sq.medicPackTimer = 1.0;
        }
      }
    }

    // 4. BARBARIAN KING / ARCHER QUEEN — Heal While Resting (exact character_abilities.csv!)
    if (!inCombat) {
      for (const u of sq.units) {
        if (u.heroId === 'barbarianking' || u.heroId === 'archerqueen') {
          u.hp = Math.min(u.maxHp, u.hp + (u.heroId === 'barbarianking' ? 160 : 85) * dt);
        }
      }
    }

    // 5. HOG RIDER — Visible Grass Turbo burst when entering tall grass!
    sq.grassTurboFxTimer = Math.max(0, sq.grassTurboFxTimer - dt);
    if (sq.inGrass && squadHasHero(sq, 'hogrider') && sq.grassTurboFxTimer <= 0) {
      sq.grassTurboFxTimer = 1.6;
      this.vfx.spawnRing(sq.x, sq.z, '#4ade80', 0.8, 3.8, 0.35);
      if (sq.isPlayer) this.vfx.spawnFloatingText(sq.x, 2.5, sq.z, '🐗 ¡TURBO HIERBA!', '#4ade80', 1.0);
    }

    // 6. MAX — Visible Speed Surge lightning ring!
    if (squadHasHero(sq, 'max')) {
      sq.maxSurgeTimer -= dt;
      if (sq.maxSurgeTimer <= 0) {
        sq.maxSurgeTimer = 6.5;
        sq.boots = Math.min(sq.maxBoots, sq.boots + 0.65);
        this.vfx.spawnRing(sq.x, sq.z, '#38bdf8', 0.9, 4.4, 0.4);
        if (sq.isPlayer) this.vfx.spawnFloatingText(sq.x, 2.6, sq.z, '⚡ ¡IMPULSO MAX!', '#38bdf8', 1.05);
      }
    }

    // 7. OPTIMUS PRIME — Autobot Shield & Heal Pulse every 6s!
    if (squadHasHero(sq, 'optimus')) {
      sq.optimusPulseTimer -= dt;
      if (sq.optimusPulseTimer <= 0) {
        sq.optimusPulseTimer = 6.0;
        const fused = sq.units.some((u) => u.heroId === 'optimus' && u.fused);
        this.healSquad(sq, fused ? 520 : 320);
        this.vfx.spawnRing(sq.x, sq.z, '#38bdf8', 1.0, 5.2, 0.45);
        this.vfx.spawnRing(sq.x, sq.z, '#ef4444', 0.6, 3.6, 0.35);
        if (sq.isPlayer) {
          this.sound.heroAbility('optimus');
          this.vfx.spawnFloatingText(sq.x, 2.9, sq.z, '🤖 ¡PULSO AUTOBOT!', '#38bdf8', 1.18);
        }
      }
    }
  }

  private updateAlliedMinions(dt: number): void {
    for (let i = this.minions.length - 1; i >= 0; i--) {
      const mn = this.minions[i];
      mn.life -= dt;
      const owner = this.squads.find((s) => s.id === mn.ownerSquadId);
      if (mn.life <= 0 || mn.hp <= 0 || !owner || !owner.alive) {
        this.vfx.spawnSparks(mn.x, 0.8, mn.z, '#a855f7', 5, this.rng);
        this.worldGroup.remove(mn.mesh);
        this.minions.splice(i, 1);
        continue;
      }

      let bestX = owner.x + owner.facingX * 4;
      let bestZ = owner.z + owner.facingZ * 4;
      let bestDist = 18;
      let targetSquad: { sq: Squad; unit: SquadUnit } | null = null;
      let targetMonster: MonsterEntity | null = null;

      for (const sq of this.squads) {
        if (sq.id === owner.id || !sq.alive) continue;
        for (const eu of sq.units) {
          const d = Math.hypot(eu.x - mn.x, eu.z - mn.z);
          if (d < bestDist) {
            bestDist = d;
            bestX = eu.x;
            bestZ = eu.z;
            targetSquad = { sq, unit: eu };
            targetMonster = null;
          }
        }
      }
      if (!targetSquad) {
        for (const m of this.monsters) {
          if (!m.alive) continue;
          const d = Math.hypot(m.x - mn.x, m.z - mn.z);
          if (d < bestDist) {
            bestDist = d;
            bestX = m.x;
            bestZ = m.z;
            targetMonster = m;
          }
        }
      }

      const dx = bestX - mn.x;
      const dz = bestZ - mn.z;
      const dist = Math.hypot(dx, dz);
      // Stationary Ranged Scrappy Turret (Jessie) fires cyan plasma bolts from up to 10.5m!
      if (mn.kind === 'turret') {
        mn.mesh.rotation.y = turnTowards(mn.mesh.rotation.y, Math.atan2(dx, dz), 12, dt);
        mn.attackTimer -= dt;
        if (mn.attackTimer <= 0 && dist < 10.5 && (targetSquad || targetMonster)) {
          mn.attackTimer = 0.52;
          this.vfx.spawnProjectile({
            ownerSquadId: owner.id,
            x: mn.x,
            y: 1.0,
            z: mn.z,
            targetX: bestX,
            targetZ: bestZ,
            speed: 28,
            damage: mn.damage,
            splashRadius: 1.0,
            knockback: 0.2,
            color: '#38bdf8',
            bolt: true,
          });
        }
        continue;
      }

      if (dist > 1.35) {
        const spd = mn.kind === 'bear' ? 8.2 : mn.kind === 'megacrab' ? 6.8 : 7.4;
        this.moveOnGround(mn, (dx / dist) * spd * dt, (dz / dist) * spd * dt);
        // Stuck behind a river or a cliff: hop back to the squad.
        if (Math.hypot(owner.x - mn.x, owner.z - mn.z) > 20) {
          mn.x = owner.x;
          mn.z = owner.z;
          this.vfx.spawnSparks(mn.x, 0.8, mn.z, '#a855f7', 4, this.rng);
        }
        mn.mesh.position.set(mn.x, Math.abs(Math.sin(mn.life * 14)) * 0.15, mn.z);
        mn.mesh.rotation.y = turnTowards(mn.mesh.rotation.y, Math.atan2(dx, dz), 12, dt);
      } else {
        mn.attackTimer -= dt;
        if (mn.attackTimer <= 0) {
          mn.attackTimer = 0.82;
          const col =
            mn.kind === 'bear'
              ? '#38bdf8'
              : mn.kind === 'megacrab'
                ? '#f43f5e'
                : mn.kind === 'recruit'
                  ? '#60a5fa'
                  : '#e879f9';
          const kb = mn.kind === 'megacrab' ? 2.2 : mn.kind === 'bear' ? 1.2 : 0.3;
          if (targetSquad) {
            this.damageSquadUnit(owner, targetSquad.sq, targetSquad.unit, mn.damage, kb, col);
          } else if (targetMonster) {
            this.damageMonster(owner, targetMonster, mn.damage, col);
          }
        }
      }
    }
  }

  private updateSquadPassiveHealing(sq: Squad, dt: number): void {
    let healPerSec = 0;
    for (const u of sq.units) {
      // Real character_attacks.csv MedicHeal (195 / fused 488) scaled to continuous per-second cadence
      if (u.heroId === 'medic') {
        const baseTick = u.def.apkStats?.healPerTick ?? 195;
        const fusTick = u.def.apkStats?.healFusionPerTick ?? 488;
        healPerSec += u.fused ? fusTick * 0.45 : baseTick * 0.5;
      }
      if (u.heroId === 'battlehealer' && u.fused) healPerSec += 55;
      // Real character_abilities.csv HEAL_WHILE_RESTING (e.g. Archer Queen 90 HP/s, fused 225 HP/s)
      if (!sq.isMoving && u.def.apkStats?.restHealPerSec) {
        healPerSec += u.fused
          ? (u.def.apkStats.restHealFusedPerSec ?? u.def.apkStats.restHealPerSec)
          : u.def.apkStats.restHealPerSec;
      }
    }
    if (healPerSec <= 0) return;
    // Real globals.csv: VINE_HEAL_EFFECTIVENESS_PERCENT = 20% while standing inside vines!
    if (sq.inVines) {
      healPerSec *= APK_GLOBALS.vineHealEffectivenessPercent / 100;
    }

    let lowest: SquadUnit | null = null;
    let lowestRatio = 1;
    for (const u of sq.units) {
      const r = u.hp / u.maxHp;
      if (r < lowestRatio) {
        lowestRatio = r;
        lowest = u;
      }
    }
    if (lowest) {
      lowest.hp = Math.min(lowest.maxHp, lowest.hp + healPerSec * dt);
    }
  }

  private healSquad(sq: Squad, amount: number): void {
    const effective = sq.inVines
      ? Math.round(amount * (APK_GLOBALS.vineHealEffectivenessPercent / 100))
      : amount;
    for (const u of sq.units) {
      u.hp = Math.min(u.maxHp, u.hp + effective);
    }
    this.vfx.spawnRing(sq.x, sq.z, '#4ade80', 1.0, 4.6, 0.4);
    if (sq.isPlayer) {
      this.sound.heal();
      this.vfx.spawnFloatingText(sq.x, 2.5, sq.z, `+${effective} 💚`, '#4ade80', 1.05);
    }
  }

  private recruitHeroForSquad(sq: Squad, heroId: string, copies: number): void {
    const heroLevel = sq.isPlayer
      ? (this.profile.heroLevels[heroId] ?? 1)
      : this.balance.botDifficulty === 'top1'
        ? 3
        : 2;

    // ICONIC PRE-2.0 MODIFIER: DOPPELGÄNGERS (Clones)! Transform ENTIRE existing squad into the newly picked hero!
    if (this.activeModifier === 'doppelgangers' && sq.units.length > 0 && HERO_BY_ID[heroId]) {
      const prevCount = sq.units.length;
      const prevFused = sq.units.filter((u) => u.fused).length;
      for (const old of sq.units) {
        this.worldGroup.remove(old.visuals.group);
      }
      sq.units = [];
      for (let i = 0; i < prevCount; i++) {
        addUnitToSquad({
          squad: sq,
          heroId,
          heroLevel,
          balance: this.balance,
          scene: this.worldGroup as unknown as THREE.Scene,
          fused: i < prevFused,
        });
      }
      this.vfx.spawnRing(sq.x, sq.z, '#ec4899', 1.2, 6.2, 0.45);
      if (sq.isPlayer) {
        this.vfx.spawnFloatingText(sq.x, 3.0, sq.z, `👯 ¡CLONES: ${HERO_BY_ID[heroId].name.toUpperCase()}!`, '#f472b6', 1.35);
      }
    }

    for (let c = 0; c < copies; c++) {
      const res = addUnitToSquad({
        squad: sq,
        heroId,
        heroLevel,
        balance: this.balance,
        scene: this.worldGroup as unknown as THREE.Scene,
      });

      if (heroId === 'goblin') {
        // Real character_abilities.csv DROP_PICKUP_ON_JOIN by evolution tier (5/7/7/12, fused 5/7/15/15/30)
        const drops = HERO_BY_ID.goblin?.apkStats?.joinDropByEvo;
        const evoIdx = Math.max(0, heroLevel - 1);
        const matchEvo = drops?.find((d) => d.evo === evoIdx) ?? drops?.[drops.length - 1];
        const bonusCoins = matchEvo
          ? res.fusedTriggered
            ? matchEvo.fused
            : matchEvo.normal
          : res.fusedTriggered
            ? 15
            : 7;
        this.spawnLootBurst(sq.x, sq.z, 'coin', bonusCoins, 3.8);
        if (sq.isPlayer) this.vfx.spawnFloatingText(sq.x, 2.7, sq.z, `💰 +${bonusCoins} MONEDAS`, '#fde047', 1.15);
      }
      if (heroId === 'chicken') {
        const bootDrops = res.fusedTriggered ? 3 : 2;
        for (let b = 0; b < bootDrops; b++) {
          this.spawnLootItem(sq.x + (b - 0.5) * 1.4, sq.z + 1.0, 'boot');
        }
        if (sq.isPlayer) this.vfx.spawnFloatingText(sq.x, 2.7, sq.z, `🐔 +${bootDrops} BOTAS TURBO!`, '#38bdf8', 1.15);
      }
      if (heroId === 'witch') {
        this.spawnWitchSkeletons(sq, res.fusedTriggered ? 3 : 2);
      }
      if (heroId === 'battlehealer') {
        this.vfx.spawnRing(sq.x, sq.z, '#fde047', 1.0, 5.2, 0.45);
        if (sq.isPlayer) this.vfx.spawnFloatingText(sq.x, 2.8, sq.z, '🛡️ +VIDA MÁXIMA!', '#fde047', 1.2);
      }
      if (heroId === 'bandit') {
        const starGems = heroLevel >= 3 ? 5 : 3;
        const bonusGems = res.fusedTriggered ? 12 : starGems;
        this.spawnLootBurst(sq.x, sq.z, 'gem', bonusGems, 4.0);
        if (sq.isPlayer) this.vfx.spawnFloatingText(sq.x, 2.7, sq.z, `💎 +${bonusGems} GEMAS`, '#34d399', 1.15);
      }
      if (heroId === 'wizard') {
        const sp = SPELLS[Math.floor(this.rng() * SPELLS.length)].id;
        this.giveSpellToSquad(sq, sp);
        if (sq.isPlayer) this.vfx.spawnFloatingText(sq.x, 2.7, sq.z, '🔥 +HECHIZO GRATIS!', '#fb923c', 1.15);
      }
      if (heroId === 'icewizard') {
        this.giveSpellToSquad(sq, 'hielo');
        if (sq.isPlayer) this.vfx.spawnFloatingText(sq.x, 2.7, sq.z, '❄️ +HECHIZO HIELO!', '#7dd3fc', 1.15);
      }
      if (heroId === 'barbarianking') {
        this.giveSpellToSquad(sq, 'furia');
        if (sq.isPlayer) this.vfx.spawnFloatingText(sq.x, 2.8, sq.z, '🦁 +SÚPER FURIA!', '#fde047', 1.2);
      }
      if (heroId === 'archerqueen') {
        this.giveSpellToSquad(sq, 'fuego');
        if (sq.isPlayer) this.vfx.spawnFloatingText(sq.x, 2.8, sq.z, '👑 +AURA RANGO!', '#e879f9', 1.2);
      }
      if (heroId === 'nita') {
        this.spawnAlliedMinion(sq, 'bear', sq.x + 1.8, sq.z + 1.2);
      }
      if (heroId === 'jessie') {
        this.spawnAlliedMinion(sq, 'turret', sq.x, sq.z + 1.4);
      }
      if (heroId === 'pam') {
        this.triggerPamHealingStation(sq);
      }
      if (heroId === 'royaleking') {
        this.triggerRoyaleKingRecruits(sq);
      }
      if (heroId === 'drt') {
        this.spawnAlliedMinion(sq, 'megacrab', sq.x + 2.0, sq.z + 1.4);
      }
      if (heroId === 'optimus') {
        this.healSquad(sq, 350);
        this.vfx.spawnRing(sq.x, sq.z, '#38bdf8', 1.0, 5.0, 0.45);
        if (sq.isPlayer) {
          this.sound.heroAbility('optimus');
          this.vfx.spawnFloatingText(sq.x, 2.9, sq.z, '🤖 ¡AUTOBOTS, A RODAR!', '#38bdf8', 1.25);
        }
      }
      if (heroId === 'penny') {
        const cDrop = res.fusedTriggered ? 12 : 6;
        const gDrop = res.fusedTriggered ? 8 : 4;
        this.spawnLootBurst(sq.x, sq.z, 'coin', cDrop, 4.0);
        this.spawnLootBurst(sq.x, sq.z, 'gem', gDrop, 4.2);
        this.spawnLootItem(sq.x + 1.2, sq.z, 'heart');
        if (sq.isPlayer) {
          this.sound.heroAbility('penny');
          this.vfx.spawnFloatingText(sq.x, 2.8, sq.z, `🏴‍☠️ ¡TESORO +${cDrop}🪙 +${gDrop}💎!`, '#fde047', 1.2);
        }
      }
      // ICONIC PRE-2.0 COLONEL RUFFS: Instantly fuses a random non-fused unit in your squad!
      if (heroId === 'ruffs' && !res.fusedTriggered) {
        const candidate = sq.units.find((u) => !u.fused && u.uid !== res.unit.uid);
        if (candidate) {
          this.worldGroup.remove(candidate.visuals.group);
          const cIdx = sq.units.indexOf(candidate);
          if (cIdx !== -1) sq.units.splice(cIdx, 1);
          sq.fusionsCount += 1;
          addUnitToSquad({
            squad: sq,
            heroId: candidate.heroId,
            heroLevel,
            balance: this.balance,
            scene: this.worldGroup as unknown as THREE.Scene,
            fused: true,
          });
          this.vfx.spawnRing(sq.x, sq.z, '#fde047', 1.2, 6.8, 0.55);
          if (sq.isPlayer) {
            this.sound.fusion();
            this.vfx.spawnFloatingText(
              sq.x,
              3.4,
              sq.z,
              `🎖️ ¡RUFFS FUSIONA A ${candidate.def.name.toUpperCase()}!`,
              '#fde047',
              1.35,
            );
          }
        }
      }

      if (res.fusedTriggered) {
        this.vfx.spawnRing(sq.x, sq.z, '#fde047', 1.2, 6.8, 0.55);
        this.vfx.spawnSparks(sq.x, 1.9, sq.z, '#fde047', 16, this.rng);
        if (sq.isPlayer) {
          this.sound.fusion();
          this.cameraShake = 0.5;
          this.vfx.spawnFloatingText(
            sq.x,
            3.3,
            sq.z,
            `★ ¡FUSIÓN ${HERO_BY_ID[heroId].name.toUpperCase()}! ★`,
            '#fde047',
            1.4,
          );
        }
      }
    }
  }

  private giveSpellToSquad(sq: Squad, spellId: SpellId): void {
    const maxSlots = getSquadMaxSpellSlots(sq);
    if (sq.spells.length < maxSlots) {
      sq.spells.push(spellId);
    } else {
      sq.spells[sq.spells.length - 1] = spellId;
    }
  }

  private launchSpellArc(sq: Squad, spellId: SpellId): void {
    const def = SPELL_BY_ID[spellId];
    if (!def) return;

    let tx = sq.x + sq.facingX * 6.0;
    let tz = sq.z + sq.facingZ * 6.0;
    if (spellId === 'furia' || spellId === 'curacion') {
      tx = sq.x;
      tz = sq.z;
    } else {
      let nearestEnemy: Squad | null = null;
      let bestD = 14;
      for (const other of this.squads) {
        if (other.id === sq.id || !other.alive) continue;
        const d = Math.hypot(other.x - sq.x, other.z - sq.z);
        if (d < bestD) {
          bestD = d;
          nearestEnemy = other;
        }
      }
      if (nearestEnemy) {
        tx = nearestEnemy.x;
        tz = nearestEnemy.z;
      }
    }

    const orb = createLootMesh('spell', def.color);
    orb.position.set(sq.x, 1.8, sq.z);
    this.scene.add(orb);

    const reticle = new THREE.Mesh(
      markOwned(new THREE.RingGeometry(def.radius * 0.88, def.radius, 32)),
      markOwned(
        new THREE.MeshBasicMaterial({
          color: def.color,
          transparent: true,
          opacity: 0.72,
          side: THREE.DoubleSide, forceSinglePass: true,
          depthWrite: false,
        }),
      ),
    );
    reticle.rotation.x = -Math.PI / 2;
    reticle.position.set(tx, 0.14, tz);
    this.scene.add(reticle);

    this.lobbedSpells.push({
      ownerSquadId: sq.id,
      spellId,
      startX: sq.x,
      startZ: sq.z,
      targetX: tx,
      targetZ: tz,
      age: 0,
      duration: spellId === 'furia' || spellId === 'curacion' ? 0.16 : 0.42,
      mesh: orb,
      reticle,
    });
  }

  private updateLobbedSpells(dt: number): void {
    for (let i = this.lobbedSpells.length - 1; i >= 0; i--) {
      const ls = this.lobbedSpells[i];
      ls.age += dt;
      const t = Math.min(1, ls.age / ls.duration);
      const x = ls.startX + (ls.targetX - ls.startX) * t;
      const z = ls.startZ + (ls.targetZ - ls.startZ) * t;
      const arcY = 1.6 + Math.sin(t * Math.PI) * 5.2;
      ls.mesh.position.set(x, arcY, z);
      ls.mesh.rotation.x += dt * 8;
      ls.mesh.rotation.y += dt * 6;

      if (t >= 1) {
        this.scene.remove(ls.mesh);
        this.scene.remove(ls.reticle);
        ls.reticle.geometry.dispose();
        (ls.reticle.material as THREE.Material).dispose();
        const owner = this.squads.find((s) => s.id === ls.ownerSquadId);
        if (owner) {
          this.detonateSpell(owner, ls.spellId, ls.targetX, ls.targetZ);
        }
        this.lobbedSpells.splice(i, 1);
      }
    }
  }

  private detonateSpell(sq: Squad, spellId: SpellId, tx: number, tz: number): void {
    const def = SPELL_BY_ID[spellId];
    if (!def) return;

    if (sq.isPlayer) {
      this.sound.spell(spellId === 'furia' || spellId === 'curacion' ? 'buff' : 'damage', spellId);
      this.vfx.spawnFloatingText(tx, 2.8, tz, `${def.icon} ${def.name}!`, def.color, 1.25);
    }

    if (spellId === 'fuego' || spellId === 'bomba') {
      this.applyAreaDamage(sq, tx, tz, def.radius, def.damage, 4.5, def.color);
      this.vfx.spawnBlast(tx, tz, def.radius);
      if (spellId === 'bomba') {
        for (const t of this.trees) {
          if (t.alive && Math.hypot(t.x - tx, t.z - tz) <= def.radius + 1) {
            t.alive = false;
            t.mesh.visible = false;
            t.respawnTimer = 24;
            if (sq.isPlayer) this.matchTreesChopped += 1;
            this.spawnLootBurst(t.x, t.z, 'coin', 3);
            this.spawnLootBurst(t.x, t.z, 'gem', 2);
          }
        }
      }
      if (sq.isPlayer) this.cameraShake = 0.6;
      return;
    }

    if (spellId === 'hielo') {
      this.applyAreaDamage(sq, tx, tz, def.radius, def.damage, 0, def.color);
      for (const other of this.squads) {
        if (other.id === sq.id || !other.alive) continue;
        if (Math.hypot(other.x - tx, other.z - tz) <= def.radius + 1.5) {
          other.freezeTimer = def.duration;
        }
      }
      this.vfx.spawnSpellZone(spellId, sq.id, tx, tz, def.radius, def.duration, def.color);
      return;
    }

    if (spellId === 'furia') {
      sq.rageTimer = def.duration;
      this.vfx.spawnSpellZone(spellId, sq.id, tx, tz, def.radius, def.duration, def.color);
      return;
    }

    if (spellId === 'curacion') {
      this.healSquad(sq, 400);
      this.vfx.spawnSpellZone(spellId, sq.id, tx, tz, def.radius, def.duration, def.color);
      return;
    }

    // NEW PRE-2.0 SPELL: RAYO (Lightning — 3 rapid bolts striking strongest nearby targets!)
    if (spellId === 'rayo') {
      const targets: { x: number; z: number; hp: number; strike: () => void }[] = [];
      for (const other of this.squads) {
        if (other.id === sq.id || !other.alive) continue;
        for (const eu of other.units) {
          if (Math.hypot(eu.x - tx, eu.z - tz) <= def.radius + 3.0) {
            targets.push({ x: eu.x, z: eu.z, hp: 1e6 + eu.hp, strike: () => this.damageSquadUnit(sq, other, eu, def.damage, 1.5, '#facc15') });
          }
        }
      }
      for (const m of this.monsters) {
        if (m.alive && Math.hypot(m.x - tx, m.z - tz) <= def.radius + 3.0) {
          targets.push({ x: m.x, z: m.z, hp: m.hp, strike: () => this.damageMonster(sq, m, def.damage, '#facc15') });
        }
      }
      // Rival heroes first, the healthiest ones before the rest.
      const chosen = targets.sort((a, b) => b.hp - a.hp).slice(0, 3);
      for (const t of chosen) {
        t.strike();
        this.vfx.spawnLightning(t.x, t.z);
        this.vfx.spawnRing(t.x, t.z, '#facc15', 0.5, 3.2, 0.32);
        this.vfx.spawnSparks(t.x, 1.6, t.z, '#38bdf8', 10, this.rng);
      }
      this.vfx.spawnRing(tx, tz, '#facc15', 1.0, def.radius, 0.4);
      if (sq.isPlayer) this.cameraShake = 0.5;
      return;
    }

    // NEW PRE-2.0 SPELL: ENCOGIMIENTO (Shrink — shrinks enemy squads for 5s!)
    if (spellId === 'encoger') {
      this.applyAreaDamage(sq, tx, tz, def.radius, def.damage, 0, '#a855f7');
      for (const other of this.squads) {
        if (other.id === sq.id || !other.alive) continue;
        if (Math.hypot(other.x - tx, other.z - tz) <= def.radius + 1.8) {
          other.shrinkTimer = def.duration;
          if (sq.isPlayer) {
            this.vfx.spawnFloatingText(other.x, 2.6, other.z, '🔻 ¡ENCOGIDO!', '#c084fc', 1.2);
          }
        }
      }
      this.vfx.spawnSpellZone(spellId, sq.id, tx, tz, def.radius, def.duration, '#a855f7');
      return;
    }

    // NEW PRE-2.0 SPELL: EL TRONCO (The Log — giant 3D rolling log crushing a lane!)
    if (spellId === 'tronco') {
      const dx = tx - sq.x;
      const dz = tz - sq.z;
      const len = Math.max(0.01, Math.hypot(dx, dz));
      const nx = dx / len;
      const nz = dz / len;
      const logMesh = new THREE.Mesh(
        markOwned(new THREE.CylinderGeometry(0.68, 0.68, 3.8, 12)),
        markOwned(new THREE.MeshStandardMaterial({ color: '#92400e', roughness: 0.72 })),
      );
      logMesh.rotation.order = 'YXZ'; // yaw last: the log rolls around its own axis in any direction
      logMesh.rotation.z = Math.PI / 2;
      logMesh.rotation.y = Math.atan2(nx, nz);
      logMesh.position.set(sq.x + nx * 1.5, 0.72, sq.z + nz * 1.5);
      logMesh.castShadow = true;
      this.worldGroup.add(logMesh);
      this.rollingLogs.push({
        ownerSquadId: sq.id,
        x: sq.x + nx * 1.5,
        z: sq.z + nz * 1.5,
        vx: nx * 15.5,
        vz: nz * 15.5,
        life: 1.05,
        damage: def.damage,
        hitIds: new Set<string>(),
        mesh: logMesh,
      });
      if (sq.isPlayer) this.cameraShake = 0.35;
    }
  }

  private updateRollingLogs(dt: number): void {
    for (let i = this.rollingLogs.length - 1; i >= 0; i--) {
      const rl = this.rollingLogs[i];
      rl.life -= dt;
      rl.x += rl.vx * dt;
      rl.z += rl.vz * dt;
      rl.mesh.position.set(rl.x, 0.72, rl.z);
      rl.mesh.rotation.x += dt * 14;
      const owner = this.squads.find((s) => s.id === rl.ownerSquadId);
      if (owner) {
        for (const other of this.squads) {
          if (other.id === owner.id || !other.alive || rl.hitIds.has(other.id)) continue;
          if (Math.hypot(other.x - rl.x, other.z - rl.z) < 2.8) {
            rl.hitIds.add(other.id);
            for (const eu of [...other.units]) {
              this.damageSquadUnit(owner, other, eu, rl.damage, 0, '#b45309');
            }
            if (other.alive) this.knockBack(owner, other, 5.2);
          }
        }
        for (const m of this.monsters) {
          if (!m.alive || rl.hitIds.has(m.id)) continue;
          if (Math.hypot(m.x - rl.x, m.z - rl.z) < m.radius + 2.2) {
            rl.hitIds.add(m.id);
            this.damageMonster(owner, m, rl.damage, '#b45309');
          }
        }
      }
      if (rl.life <= 0) {
        this.vfx.spawnSparks(rl.x, 0.9, rl.z, '#b45309', 10, this.rng);
        this.worldGroup.remove(rl.mesh);
        this.rollingLogs.splice(i, 1);
      }
    }
  }

  // ===== Chests, Monsters, Trees, Loot, Projectiles =====

  private updateChests(dt: number): void {
    let nearest: ChestEntity | undefined;
    let nearestDistance = Infinity;

    // Real battle_modes.csv Chest Phase Progression (Common -> Rare -> Epic)
    const modeDef = APK_BATTLE_MODES[this.balance.gameMode] ?? APK_BATTLE_MODES.gem_hunt;
    const durationScale = this.balance.matchDurationSeconds / Math.max(60, modeDef.battleDurationSec);
    const rareAt = modeDef.chestsToRareTimeSec * durationScale;
    const epicAt = modeDef.chestsToEpicTimeSec * durationScale;
    const desiredPhase: HeroRarity =
      this.matchElapsed >= epicAt ? 'epic' : this.matchElapsed >= rareAt ? 'rare' : 'common';
    if (desiredPhase !== this.chestPhase) {
      this.chestPhase = desiredPhase;
      for (const c of this.chests) {
        if (c.rarity === desiredPhase || c.rarity === 'epic') continue;
        const next = createChestMesh(desiredPhase);
        next.group.position.copy(c.mesh.position);
        next.group.rotation.copy(c.mesh.rotation);
        next.group.visible = c.ready;
        this.worldGroup.remove(c.mesh);
        this.worldGroup.add(next.group);
        c.rarity = desiredPhase;
        c.mesh = next.group;
        c.glowRing = next.glowRing;
        c.lid = next.lid;
      }
      this.pushKillFeed(
        desiredPhase === 'epic'
          ? '🟣 ¡FASE ÉPICA! Todos los cofres ahora son ÉPICOS'
          : '🟠 ¡FASE RARA! Los cofres del mapa suben a RAROS',
        desiredPhase === 'epic' ? '#e879f9' : '#fb923c',
      );
      this.sound.modifierReveal();
    }

    for (const c of this.chests) {
      if (!c.ready) {
        c.respawnTimer -= dt;
        if (c.respawnTimer <= 0) {
          c.ready = true;
          c.mesh.visible = true;
          c.lid.rotation.x = -Math.PI / 2;
          c.glowRing.visible = true;
        }
        continue;
      }

      c.glowRing.rotation.z += dt * 1.6;

      for (const sq of this.squads) {
        if (!sq.alive) continue;
        const d = Math.hypot(sq.x - c.x, sq.z - c.z);
        if (d > 3.5) continue;

        const cost = getNextChestCost(sq, this.balance, this.activeModifier, c.rarity);
        if (sq.coins < cost && sq.freeChestKeys <= 0) continue;

        if (sq.isPlayer) {
          if (d < nearestDistance) {
            nearestDistance = d;
            nearest = c;
          }
        } else {
          if (sq.freeChestKeys > 0) sq.freeChestKeys -= 1;
          else sq.coins -= cost;
          sq.chestsOpened += 1;
          c.ready = false;
          const chestDef = APK_CHESTS[c.rarity];
          c.respawnTimer = this.finalMinuteTriggered
            ? chestDef.lastMinuteSpawnIntervalSec
            : chestDef.spawnIntervalSec;
          c.mesh.visible = false;
          const choices = this.rollChestChoices(sq, c.rarity);
          const pick = chooseBotChestHero(sq, choices, this.rng);
          const copies = this.activeModifier === 'doble_problema' ? 2 : 1;
          this.recruitHeroForSquad(sq, pick, copies);
          if (squadHasHero(sq, 'battlehealer')) this.healSquad(sq, 380);
          if (squadHasHero(sq, 'pam')) this.triggerPamHealingStation(sq);
          if (squadHasHero(sq, 'royaleking')) this.triggerRoyaleKingRecruits(sq);
          break;
        }
      }
    }

    // Resolve only one offer, after all bots have finished claiming chests.
    const player = this.playerSquad;
    if (nearest?.ready && player?.alive) {
      const cost = getNextChestCost(player, this.balance, this.activeModifier, nearest.rarity);
      if (this.pendingOffer?.chestId === nearest.id && this.pendingOffer.rarity === nearest.rarity) {
        this.pendingOffer.cost = cost;
        return;
      }
      this.pendingOffer = {
        chestId: nearest.id,
        rarity: nearest.rarity,
        cost,
        choices: this.rollChestChoices(player, nearest.rarity).map(heroId => ({
          heroId, willFuse: canPickTriggerFusion(player, heroId),
        })),
      };
      for (const c of this.pendingOffer.choices) this.warmHero(c.heroId);
      this.emitSnapshot();
    } else if (this.pendingOffer) {
      this.pendingOffer = null;
      this.emitSnapshot();
    }
  }

  /**
   * Real chests.csv 3-slot weighted rarity draft:
   * - Common: Slot 1-3 = 34/5/1 (Common/Rare/Epic)
   * - Rare:   Slot 1-2 = 15/22/3, Slot 3 = 100% Rare guarantee
   * - Epic:   Slot 1-2 = 7/12/11, Slot 3 = 100% Epic guarantee
   */
  private rollChestChoices(sq: Squad, rarity: HeroRarity, exclude?: Set<string>): string[] {
    const basePool = sq.isPlayer ? this.profile.activeLineup : HERO_ROSTER.map((h) => h.id);
    const chestDef = APK_CHESTS[rarity];
    const picked: string[] = [];

    const rollSlotRarity = (slotIdx: number): HeroRarity => {
      const w = chestDef?.slotWeights[slotIdx];
      if (!w) return rarity;
      const total = w.common + w.rare + w.epic;
      if (total <= 0) return rarity;
      let r = this.rng() * total;
      if (r < w.common) return 'common';
      r -= w.common;
      if (r < w.rare) return 'rare';
      return 'epic';
    };

    for (let slot = 0; slot < 3; slot++) {
      const targetRarity = rollSlotRarity(slot);
      const candidates = basePool.filter(
        (id) => HERO_BY_ID[id]?.rarity === targetRarity && !picked.includes(id) && !exclude?.has(id),
      );
      const fallbackSame = HERO_ROSTER.filter(
        (h) => h.rarity === targetRarity && !picked.includes(h.id) && !exclude?.has(h.id),
      ).map((h) => h.id);
      const fallbackAny = basePool.filter((id) => HERO_BY_ID[id] && !picked.includes(id) && !exclude?.has(id));

      const pool = candidates.length > 0 ? candidates : fallbackSame.length > 0 ? fallbackSame : fallbackAny;
      if (pool.length > 0) {
        picked.push(pool[Math.floor(this.rng() * pool.length)]);
      }
    }

    for (const h of HERO_ROSTER) {
      if (picked.length >= 3) break;
      if (!picked.includes(h.id)) picked.push(h.id);
    }
    return picked.slice(0, 3);
  }

  /** Moves something over walkable ground, sliding along walls. Already being inside one never traps it. */
  private moveOnGround(e: { x: number; z: number }, dx: number, dz: number): void {
    const map = this.currentMap;
    if (!map || isWalkableWorldPos(map, e.x + dx, e.z + dz) || !isWalkableWorldPos(map, e.x, e.z)) {
      e.x += dx;
      e.z += dz;
    } else if (isWalkableWorldPos(map, e.x + dx, e.z)) {
      e.x += dx;
    } else if (isWalkableWorldPos(map, e.x, e.z + dz)) {
      e.z += dz;
    }
  }

  private insideVines(x: number, z: number, margin: number): boolean {
    const mine = this.currentMap?.minePos;
    return Math.hypot(x - (mine?.x ?? 0), z - (mine?.z ?? 0)) > this.vineRadius - margin;
  }

  private updateMonsters(dt: number, elapsed: number): void {
    for (let i = this.monsters.length - 1; i >= 0; i--) {
      const m = this.monsters[i];
      if (!m.alive) {
        if (m.singleUse) {
          this.worldGroup.remove(m.mesh);
          this.monsters.splice(i, 1);
          continue;
        }
        m.respawnTimer -= dt;
        if (m.respawnTimer <= 0 && !this.insideVines(m.homeX, m.homeZ, 3)) {
          m.alive = true;
          m.hp = m.maxHp;
          m.x = m.homeX;
          m.z = m.homeZ;
          m.squash = 0;
          m.mesh.scale.setScalar(1);
          m.mesh.position.set(m.x, 0, m.z);
          m.mesh.visible = true;
        }
        continue;
      }

      if (m.squash) {
        m.squash = Math.max(0, m.squash - dt * 6);
        const s = Math.sin(m.squash * Math.PI) * 0.12;
        m.mesh.scale.set(1 + s, 1 - s, 1 + s);
      }
      if (m.kind === 'slime') {
        m.mesh.scale.y = 0.9 + Math.sin(elapsed * 5.2 + m.x) * 0.12;
      }

      if (m.kind === 'hatchling') {
        m.mesh.position.y = Math.abs(Math.sin(elapsed * 6.5 + m.x)) * 0.25;
        m.mesh.rotation.y = elapsed * 1.4 + m.z;
        for (const sq of this.squads) {
          if (!sq.alive) continue;
          if (Math.hypot(sq.x - m.x, sq.z - m.z) < 3.1) {
            m.alive = false;
            m.mesh.visible = false;
            m.respawnTimer = 18;
            sq.gems += 3;
            sq.coins += 2;
            this.vfx.spawnRing(m.x, m.z, '#facc15', 0.6, 3.0, 0.32);
            if (sq.isPlayer) {
              this.sound.gem();
              this.vfx.spawnFloatingText(m.x, 2.5, m.z, '🐣 ¡POLLITO +3💎!', '#fde047', 1.2);
            }
            break;
          }
        }
        continue;
      }
      if (m.damage <= 0) continue;

      m.attackTimer -= dt;
      let nearestSq: Squad | null = null;
      let nearestDist = m.kind === 'boss' ? 10.5 : 7.5;
      for (const sq of this.squads) {
        if (!sq.alive) continue;
        const d = Math.hypot(sq.x - m.x, sq.z - m.z);
        if (d < nearestDist) {
          nearestDist = d;
          nearestSq = sq;
        }
      }

      // Chase inside the territory; once the prey leaves it (or nobody is around), walk back home.
      const leash = 9;
      const spd = m.kind === 'boss' ? 2.5 : 3.3;
      const homeDist = Math.hypot(m.x - m.homeX, m.z - m.homeZ);
      const inReach = nearestSq !== null && nearestDist <= m.radius + 2.5;
      const preyAtHome = nearestSq !== null
        && Math.hypot(nearestSq.x - m.homeX, nearestSq.z - m.homeZ) < leash + m.radius + 2;
      let goal: { x: number; z: number } | null = null;
      if (nearestSq && preyAtHome && nearestDist > m.radius + 1.8) goal = nearestSq;
      else if (!inReach && homeDist > 0.4) goal = { x: m.homeX, z: m.homeZ };

      const face = inReach ? nearestSq : goal ?? nearestSq;
      if (face) m.mesh.rotation.y = turnTowards(m.mesh.rotation.y, Math.atan2(face.x - m.x, face.z - m.z), 9, dt);
      if (goal) {
        const dx = goal.x - m.x;
        const dz = goal.z - m.z;
        const len = Math.max(0.01, Math.hypot(dx, dz));
        this.moveOnGround(m, (dx / len) * spd * dt, (dz / len) * spd * dt);
      }
      const hop = goal ? Math.abs(Math.sin(elapsed * 9 + m.homeX)) * 0.12 : 0;
      m.mesh.position.set(m.x, m.kind === 'boss' ? Math.sin(elapsed * 2.5) * 0.15 : hop, m.z);

      if (nearestSq && inReach && m.attackTimer <= 0) {
        let victim: SquadUnit | null = null;
        let victimDist = Infinity;
        for (const u of nearestSq.units) {
          const d = Math.hypot(u.x - m.x, u.z - m.z);
          if (d < victimDist) {
            victimDist = d;
            victim = u;
          }
        }
        if (victim) {
          m.attackTimer = m.attackCooldown;
          victim.hp -= m.damage;
          victim.hitFlashTimer = 0.14;
          this.vfx.spawnSparks(victim.x, 1.0, victim.z, '#ef4444', 4, this.rng);
          if (victim.hp <= 0) this.cleanupDeadUnits(nearestSq, null, m);
        }
      }
    }
  }

  private updateTrees(dt: number): void {
    for (const t of this.trees) {
      if (!t.alive) {
        t.respawnTimer -= dt;
        if (t.respawnTimer <= 0 && !this.insideVines(t.x, t.z, 3)) {
          t.alive = true;
          t.hp = t.maxHp;
          t.mesh.visible = true;
        }
        continue;
      }
      if (t.wobble > 0) {
        t.wobble = Math.max(0, t.wobble - dt * 5);
        t.mesh.rotation.z = Math.sin(t.wobble * Math.PI * 3) * 0.2 * t.wobble;
      }
    }
  }

  private spawnLootBurst(x: number, z: number, kind: LootKind, count: number, spread = 4.2): void {
    for (let i = 0; i < count; i++) {
      const angle = this.rng() * Math.PI * 2;
      const spd = 1.6 + this.rng() * spread;
      const item = this.spawnLootItem(x, z, kind);
      item.vx = Math.cos(angle) * spd;
      item.vy = 5.6 + this.rng() * 3.4;
      item.vz = Math.sin(angle) * spd;
    }
  }

  private spawnLootItem(atX: number, atZ: number, kind: LootKind, spellId?: SpellId): LootEntity {
    // Nothing may drop where no squad can pick it up.
    const { x, z } = this.navigator?.nearestWalkable(atX, atZ) ?? { x: atX, z: atZ };
    const entity: LootEntity = {
      id: `loot-${this.lootSeq++}`,
      kind,
      spellId,
      x,
      y: 0.55,
      z,
      vx: 0,
      vy: 0,
      vz: 0,
      age: 0,
      collected: false,
      phase: this.lootSeq * 0.7,
    };
    this.loot.push(entity);
    return entity;
  }

  private updateLoot(dt: number): void {
    const map = this.currentMap;
    for (let i = this.loot.length - 1; i >= 0; i--) {
      const l = this.loot[i];
      if (l.collected) {
        this.loot.splice(i, 1);
        continue;
      }

      l.age += dt;
      // Real globals.csv LOOT_LIFETIME=15s for loose field drops (keep spells slightly longer)
      if (l.age > lootLifetime(l.kind)) {
        this.loot.splice(i, 1);
        continue;
      }
      if (l.y > 0.55 || l.vy > 0) {
        l.vy -= 18 * dt;
        if (!map || isWalkableWorldPos(map, l.x + l.vx * dt, l.z)) l.x += l.vx * dt;
        else l.vx *= -0.5;
        if (!map || isWalkableWorldPos(map, l.x, l.z + l.vz * dt)) l.z += l.vz * dt;
        else l.vz *= -0.5;
        l.y = Math.max(0.55, l.y + l.vy * dt);
        if (l.y <= 0.55) {
          l.vx *= 0.3;
          l.vz *= 0.3;
          l.vy = 0;
        }
      }

      // The closest squad attracts it and keeps it.
      let sq: Squad | null = null;
      let d = 5.4;
      for (const other of this.squads) {
        if (!other.alive) continue;
        const dist = Math.hypot(other.x - l.x, other.z - l.z);
        if (dist < d) {
          d = dist;
          sq = other;
        }
      }
      if (sq) {
        if (l.age > 0.2) {
          const pull = (1 - d / 5.4) * 20 * dt;
          l.x += ((sq.x - l.x) / Math.max(0.05, d)) * pull;
          l.z += ((sq.z - l.z) / Math.max(0.05, d)) * pull;
        }
        if (d < 2.35 && l.age > 0.14) {
          l.collected = true;
          if (l.kind === 'coin') {
            sq.coins += 1;
            if (sq.isPlayer) {
              this.matchCoinsCollected += 1;
              this.sound.coin();
            }
            // ICONIC PRE-2.0 TRADER (MERCADER): Every 15 coins pops +2/+3/+4 free Gems & heals (Classic +200, Ultra +350)!
            const traderUnits = sq.units.filter((u) => u.heroId === 'trader');
            if (traderUnits.length > 0) {
              sq.traderCoinProgress += 1;
              if (sq.traderCoinProgress >= 15) {
                sq.traderCoinProgress = 0;
                const traderLvl = sq.isPlayer ? (this.profile.heroLevels.trader ?? 2) : 2;
                const perUnit = traderLvl >= 3 ? 3 : 2;
                const gemGain = traderUnits.reduce((acc, tu) => acc + (tu.fused ? perUnit * 2 : perUnit), 0);
                this.spawnLootBurst(sq.x, sq.z, 'gem', gemGain, 3.2);
                if (traderLvl >= 2) {
                  this.healSquad(sq, traderLvl >= 4 ? 350 : 200);
                }
                if (sq.isPlayer) {
                  this.vfx.spawnFloatingText(sq.x, 2.8, sq.z, `💎 MERCADER +${gemGain}`, '#34d399', 1.15);
                }
              }
            }
            // DR. T: Every 20 coins spawns a Giant 3D MegaCrab!
            if (squadHasHero(sq, 'drt')) {
              sq.drtCoinProgress += 1;
              if (sq.drtCoinProgress >= 20) {
                sq.drtCoinProgress = 0;
                this.spawnAlliedMinion(sq, 'megacrab', sq.x + 2.0, sq.z + 1.5);
              }
            }
          } else if (l.kind === 'gem') {
            sq.gems += 1;
            if (sq.isPlayer) this.sound.gem();
          } else if (l.kind === 'boot') {
            sq.boots = Math.min(sq.maxBoots, sq.boots + 1.0);
            if (sq.isPlayer) {
              this.sound.boot();
              this.vfx.spawnFloatingText(sq.x, 2.3, sq.z, '⚡ +TURBO', '#38bdf8', 1.0);
            }
          } else if (l.kind === 'key') {
            sq.freeChestKeys += 1;
            if (sq.isPlayer) {
              this.sound.keyPickup();
              this.vfx.spawnFloatingText(sq.x, 2.6, sq.z, '🗝️ +LLAVE GRATIS', '#fde047', 1.2);
            }
          } else if (l.kind === 'heart') {
            this.healSquad(sq, 260);
          } else if (l.kind === 'spell' && l.spellId) {
            this.giveSpellToSquad(sq, l.spellId);
            if (sq.isPlayer) {
              this.sound.gem();
              const sp = SPELL_BY_ID[l.spellId];
              this.vfx.spawnFloatingText(sq.x, 2.4, sq.z, `${sp.icon} ${sp.name}`, sp.color, 1.05);
            }
          }
        }
      }
    }
  }

  private updateProjectiles(dt: number): void {
    for (let i = this.vfx.projectiles.length - 1; i >= 0; i--) {
      const p = this.vfx.projectiles[i];
      p.age += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      // Arrows raining from the sky only connect once they come down.
      const owner = this.squads.find((s) => s.id === p.ownerSquadId);
      let hit = false;

      if (owner && p.y < 2.4) {
        for (const sq of this.squads) {
          if (sq.id === owner.id || !sq.alive) continue;
          // Units stay close to their squad: skip whole squads that are out of reach.
          if (Math.abs(sq.x - p.x) > 14 || Math.abs(sq.z - p.z) > 14) continue;
          for (const u of sq.units) {
            if (Math.hypot(u.x - p.x, u.z - p.z) < 1.15) {
              if (p.splashRadius > 0) {
                this.applyAreaDamage(owner, p.x, p.z, p.splashRadius, p.damage, p.knockback, p.color);
              } else {
                this.damageSquadUnit(owner, sq, u, p.damage, p.knockback, p.color);
              }
              hit = true;
              break;
            }
          }
          if (hit) break;
        }

        if (!hit) {
          for (const m of this.monsters) {
            if (!m.alive) continue;
            if (Math.hypot(m.x - p.x, m.z - p.z) < m.radius + 0.6) {
              if (p.splashRadius > 0) {
                this.applyAreaDamage(owner, p.x, p.z, p.splashRadius, p.damage, p.knockback, p.color);
              } else {
                this.damageMonster(owner, m, p.damage, p.color);
              }
              hit = true;
              break;
            }
          }
        }
      }

      if (hit || p.age >= p.maxAge) {
        this.vfx.removeProjectileAt(i);
      }
    }
  }

  private updateSpellZones(dt: number): void {
    for (let i = this.vfx.spellZones.length - 1; i >= 0; i--) {
      const z = this.vfx.spellZones[i];
      z.age += dt;
      z.tickTimer -= dt;
      const mat = z.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = 0.3 * (1 - z.age / z.duration);

      if (z.tickTimer <= 0) {
        z.tickTimer = 0.6;
        const owner = this.squads.find((s) => s.id === z.ownerSquadId);
        if (owner && owner.alive) {
          if (z.spellId === 'curacion' && Math.hypot(owner.x - z.x, owner.z - z.z) <= z.radius + 1.5) {
            this.healSquad(owner, 185);
          }
          if (z.spellId === 'hielo') {
            for (const other of this.squads) {
              if (other.id === owner.id || !other.alive) continue;
              if (Math.hypot(other.x - z.x, other.z - z.z) <= z.radius + 1.5) {
                other.freezeTimer = Math.max(other.freezeTimer, 1.4);
              }
            }
          }
        }
      }

      if (z.age >= z.duration) {
        this.vfx.removeSpellZoneAt(i);
      }
    }
  }

  private finishMatch(): void {
    if (this.screen !== 'playing' || !this.playerSquad) return;
    const sorted = this.getSortedLeaderboard();
    const playerIdx = sorted.findIndex((s) => s.isPlayer);
    const rank = playerIdx === -1 ? sorted.length : playerIdx + 1;
    const isTop5 = rank <= 5;
    const isWin = rank === 1;
    const ps = this.playerSquad;
    const busted = ps ? !ps.alive : false;

    const trophyTable = [120, 85, 60, 40, 20, -10, -20, -30, -40, -50];
    const trophyDelta = trophyTable[Math.min(trophyTable.length - 1, rank - 1)];
    const coinsEarned = Math.max(250, (11 - rank) * 180 + (ps?.gems ?? 0) * 6 + (ps?.kills ?? 0) * 220);

    // Exact globals.csv placement taps & win streak taps!
    const placementTaps = PLACEMENT_CHEST_TAPS[Math.min(PLACEMENT_CHEST_TAPS.length - 1, rank - 1)];
    let brokenStreakBeforeLoss = 0;
    if (isTop5) {
      this.profile.winStreak += 1;
      this.profile.bestWinStreak = Math.max(this.profile.bestWinStreak, this.profile.winStreak);
    } else {
      brokenStreakBeforeLoss = this.profile.winStreak;
      this.profile.winStreak = 0;
    }
    const streakExtraTaps = isTop5 ? getStreakExtraTaps(this.profile.winStreak) : 0;

    // Consume armed Chest Multiplier (x2 / x3 / x4) if equipped
    const mult = this.profile.armedMultiplier;
    let chestMultiplierUsed: 1 | 2 | 3 | 4 = 1;
    if (mult === 2 && this.profile.chestMultipliers.x2 > 0) {
      this.profile.chestMultipliers.x2 -= 1;
      chestMultiplierUsed = 2;
    } else if (mult === 3 && this.profile.chestMultipliers.x3 > 0) {
      this.profile.chestMultipliers.x3 -= 1;
      chestMultiplierUsed = 3;
    } else if (mult === 4 && this.profile.chestMultipliers.x4 > 0) {
      this.profile.chestMultipliers.x4 -= 1;
      chestMultiplierUsed = 4;
    }
    this.profile.armedMultiplier = 1;

    // Consume a chest ticket (auto-refills to 3 when empty in offline practice so player never gets stuck)
    if (this.profile.chestTickets > 0) {
      this.profile.chestTickets -= 1;
    }
    if (this.profile.chestTickets <= 0) {
      this.profile.chestTickets = this.profile.maxChestTickets;
    }

    // Update Quests progress from this match
    for (const q of this.profile.quests) {
      if (q.claimed) continue;
      if (q.type === 'open_chests') q.current = Math.min(q.target, q.current + (ps?.chestsOpened ?? 0));
      else if (q.type === 'bust_monsters') q.current = Math.min(q.target, q.current + this.matchMonstersBusted);
      else if (q.type === 'chop_trees') q.current = Math.min(q.target, q.current + this.matchTreesChopped);
      else if (q.type === 'bust_squads') q.current = Math.min(q.target, q.current + (ps?.kills ?? 0));
      else if (q.type === 'collect_coins') q.current = Math.min(q.target, q.current + this.matchCoinsCollected);
    }

    this.profile.matchesPlayed += 1;
    if (isWin) this.profile.wins += 1;
    if (isTop5) this.profile.top5Finishes += 1;
    this.profile.trophies = Math.max(0, this.profile.trophies + trophyDelta);
    this.profile.portalEnergy += Math.max(30, (11 - rank) * 20 + (ps?.kills ?? 0) * 25);
    this.profile.coins += coinsEarned;
    saveProfile(this.profile);

    this.lastResult = {
      rank,
      totalSquads: sorted.length,
      isTop5,
      isWin,
      busted,
      gems: ps?.gems ?? 0,
      kills: ps?.kills ?? 0,
      fusions: ps?.fusionsCount ?? 0,
      chestsOpened: ps?.chestsOpened ?? 0,
      trophyDelta,
      coinsEarned,
      placementTaps,
      streakExtraTaps,
      winStreakAfter: this.profile.winStreak,
      brokenStreakBeforeLoss,
      chestMultiplierUsed,
      modifier: this.activeModifier,
      worldId: this.balance.selectedWorld,
      leaderboard: sorted.map((s) => ({
        name: s.name,
        gems: s.gems,
        isPlayer: s.isPlayer,
        alive: s.alive,
        units: s.units,
      })),
    };

    this.pendingOffer = null;
    this.targetLockRing.visible = false;
    this.screen = 'results';
    this.sound.battleEnd();
    this.emitSnapshot();
  }

  claimPostMatchBabyChest(heroId: string, babiesCount: number): void {
    const inv =
      this.profile.heroProgress[heroId] ??
      (this.profile.heroProgress[heroId] = { babies: 0, classics: 1, supers: 0, ultras: 0, ultimates: 0 });
    inv.babies += babiesCount;
    this.profile.heroLevels[heroId] = computeHeroLevel(inv);
    saveProfile(this.profile);
    this.sound.chestOpen();
    this.emitSnapshot();
  }

  buyExtraChestTap(): boolean {
    if (this.profile.coins < EXTRA_TAP_COST) return false;
    this.profile.coins -= EXTRA_TAP_COST;
    saveProfile(this.profile);
    this.sound.click();
    this.emitSnapshot();
    return true;
  }

  saveWinStreak(previousStreak: number): boolean {
    if (previousStreak <= 0 || this.profile.coins < CONTINUE_STREAK_COST) return false;
    this.profile.coins -= CONTINUE_STREAK_COST;
    this.profile.winStreak = previousStreak;
    saveProfile(this.profile);
    this.sound.reward();
    this.emitSnapshot();
    return true;
  }

  // ===== 2D World Overlay (Chunky Cartoon Badges, Unit HP Bars, Chest Prices) =====

  private syncOverlaySize(): void {
    const w = this.canvas.width;
    const h = this.canvas.height;
    if (this.overlayCanvas.width !== w || this.overlayCanvas.height !== h) {
      this.overlayCanvas.width = w;
      this.overlayCanvas.height = h;
      this.overlayBlank = true;
    }
    this.overlayCtx.setTransform(w / this.viewWidth, 0, 0, h / this.viewHeight, 0, 0);
  }

  private overlayBlank = true;

  private clearOverlayCanvas(): void {
    if (this.overlayBlank) return;
    this.overlayBlank = true;
    this.overlayCtx.clearRect(0, 0, this.overlayCanvas.width, this.overlayCanvas.height);
  }

  private projectToScreen(x: number, y: number, z: number): { sx: number; sy: number; visible: boolean } {
    const vec = this.projectTmp.set(x, y, z).project(this.camera);
    const w = this.viewWidth;
    const h = this.viewHeight;
    const sx = (vec.x * 0.5 + 0.5) * w;
    const sy = (-vec.y * 0.5 + 0.5) * h;
    // The margin leaves room for labels that are wider than their anchor point.
    const onScreen = sx > -160 && sx < w + 160 && sy > -60 && sy < h + 60;
    return { sx, sy, visible: onScreen && vec.z >= -1 && vec.z <= 1 };
  }

  private drawWorldOverlay(): void {
    this.camera.updateMatrixWorld();
    const ctx = this.overlayCtx;
    this.overlayBlank = false;
    ctx.clearRect(0, 0, this.overlayCanvas.width, this.overlayCanvas.height);
    if (!this.playerSquad) return;

    let leaderId = '';
    let leaderGems = 0;
    for (const sq of this.squads) {
      if (sq.alive && sq.gems > leaderGems) {
        leaderGems = sq.gems;
        leaderId = sq.id;
      }
    }

    const coinReady = this.hudSpriteCoin.complete && this.hudSpriteCoin.naturalWidth > 0;
    const gemReady = this.hudSpriteGem.complete && this.hudSpriteGem.naturalWidth > 0;
    const keyReady = this.hudSpriteKey.complete && this.hudSpriteKey.naturalWidth > 0;

    // 1. Official Squad Busters Chest Price Bubbles (SquadLatin + real APK Coin/Key icon)
    for (const c of this.chests) {
      if (!c.ready) continue;
      if (Math.hypot(c.x - this.playerSquad.x, c.z - this.playerSquad.z) > 30) continue;
      const p = this.projectToScreen(c.x, 2.35, c.z);
      if (!p.visible) continue;
      const playerCost = getNextChestCost(this.playerSquad, this.balance, this.activeModifier, c.rarity);
      const isFree = playerCost === 0 || this.playerSquad.freeChestKeys > 0;
      const canAfford = isFree || this.playerSquad.coins >= playerCost;
      const numText = isFree ? 'GRATIS' : String(playerCost);
      const sprite = isFree ? (keyReady ? this.hudSpriteKey : null) : coinReady ? this.hudSpriteCoin : null;

      ctx.save();
      ctx.font = '900 15px "SquadLatin", "SupercellText", system-ui, sans-serif';
      const icoSize = sprite ? 18 : 0;
      const gap = sprite ? 4 : 0;
      const textW = ctx.measureText(numText).width;
      const tw = Math.max(46, textW + icoSize + gap + 18);
      const th = 27;
      const rx = p.sx - tw / 2;
      const ry = p.sy - th / 2;

      ctx.fillStyle = isFree ? '#f59e0b' : canAfford ? '#22c55e' : 'rgba(30, 41, 59, 0.88)';
      ctx.strokeStyle = '#1a1126';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.roundRect(rx, ry, tw, th, 11);
      ctx.fill();
      ctx.stroke();

      if (canAfford) {
        ctx.strokeStyle = isFree ? '#fef08a' : '#86efac';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(rx + 2, ry + 2, tw - 4, th - 4, 9);
        ctx.stroke();
      }

      const contentW = icoSize + gap + textW;
      let cursorX = p.sx - contentW / 2;
      if (sprite) {
        ctx.drawImage(sprite, cursorX, p.sy - icoSize / 2, icoSize, icoSize);
        cursorX += icoSize + gap;
      }
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = '#1a1126';
      ctx.strokeText(numText, cursorX, p.sy + 0.5);
      ctx.fillStyle = isFree ? '#ffffff' : canAfford ? '#fef08a' : '#cbd5e1';
      ctx.fillText(numText, cursorX, p.sy + 0.5);
      ctx.restore();
    }

    // 2. Monster HP bars
    for (const m of this.monsters) {
      if (!m.alive) continue;
      if (m.hp >= m.maxHp && m.kind !== 'boss') continue;
      if (Math.hypot(m.x - this.playerSquad.x, m.z - this.playerSquad.z) > 28) continue;
      const p = this.projectToScreen(m.x, m.kind === 'boss' ? 4.5 : 2.3, m.z);
      if (!p.visible) continue;
      const bw = m.kind === 'boss' ? 88 : 50;
      const bh = m.kind === 'boss' ? 10 : 7;
      const ratio = Math.max(0, m.hp / m.maxHp);
      ctx.fillStyle = '#1a1126';
      ctx.beginPath();
      ctx.roundRect(p.sx - bw / 2 - 2, p.sy - 2, bw + 4, bh + 4, 5);
      ctx.fill();
      ctx.fillStyle = m.kind === 'boss' ? '#ef4444' : '#f97316';
      ctx.beginPath();
      ctx.roundRect(p.sx - bw / 2, p.sy, bw * ratio, bh, 3);
      ctx.fill();
    }

    // 3. Individual Injured Unit Mini HP Bars + Authentic Squad Busters 1.0 Floating Name & Green Gem Badge
    for (const sq of this.squads) {
      if (!sq.alive) continue;
      if (!sq.isPlayer && Math.hypot(sq.x - this.playerSquad.x, sq.z - this.playerSquad.z) > 32) {
        continue;
      }

      // Mini HP bars on injured individual units (toggleable in Settings!)
      if (this.profile.settings.showUnitHpBars && sq.units.length > 1) {
        for (const u of sq.units) {
          if (u.hp >= u.maxHp * 0.98) continue;
          const up = this.projectToScreen(u.x, u.fused ? 2.8 : 2.1, u.z);
          if (!up.visible) continue;
          const w = u.fused ? 36 : 24;
          ctx.fillStyle = '#1a1126';
          ctx.fillRect(up.sx - w / 2 - 1, up.sy - 1, w + 2, 6);
          ctx.fillStyle = sq.isPlayer ? '#4ade80' : '#fb7185';
          ctx.fillRect(up.sx - w / 2, up.sy, w * Math.max(0, u.hp / u.maxHp), 4);
        }
      }

      const p = this.projectToScreen(sq.x, 3.3, sq.z);
      if (!p.visible) continue;
      const hp = getSquadTotalHp(sq);
      const ratio = hp.max > 0 ? Math.max(0, hp.current / hp.max) : 0;
      const isLeader = sq.id === leaderId && sq.gems > 0;
      const nameLabel = isLeader ? `★ ${sq.name}` : sq.name;
      const gemText = String(sq.gems);

      ctx.save();
      // Floating Squad Name (crisp outlined SquadLatin, no bulky box!)
      ctx.font = '900 13px "SquadLatin", "SupercellText", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#1a1126';
      ctx.strokeText(nameLabel, p.sx, p.sy - 29);
      ctx.fillStyle = sq.isPlayer ? '#fef08a' : isLeader ? '#fde047' : '#ffffff';
      ctx.fillText(nameLabel, p.sx, p.sy - 29);

      // Authentic Green Gem Pill Badge right below name
      ctx.font = '900 13px "SquadLatin", "SupercellText", system-ui, sans-serif';
      const gIco = gemReady ? 16 : 0;
      const gGap = gemReady ? 4 : 0;
      const gW = ctx.measureText(gemText).width;
      const pillW = Math.max(46, gIco + gGap + gW + 16);
      const pillH = 21;
      const pillX = p.sx - pillW / 2;
      const pillY = p.sy - 19;

      ctx.fillStyle = sq.isPlayer ? '#16a34a' : '#0f766e';
      ctx.strokeStyle = isLeader ? '#fde047' : '#1a1126';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.roundRect(pillX, pillY, pillW, pillH, 9);
      ctx.fill();
      ctx.stroke();

      let gx = p.sx - (gIco + gGap + gW) / 2;
      if (gemReady) {
        ctx.drawImage(this.hudSpriteGem, gx, pillY + (pillH - gIco) / 2, gIco, gIco);
        gx += gIco + gGap;
      }
      ctx.textAlign = 'left';
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#1a1126';
      ctx.strokeText(gemText, gx, pillY + pillH / 2 + 0.5);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(gemText, gx, pillY + pillH / 2 + 0.5);

      // Chunky outlined Squad HP bar
      ctx.fillStyle = '#1a1126';
      ctx.beginPath();
      ctx.roundRect(p.sx - 38, p.sy + 4, 76, 8, 4);
      ctx.fill();
      ctx.fillStyle = sq.isPlayer ? '#4ade80' : '#ef4444';
      ctx.beginPath();
      ctx.roundRect(p.sx - 36, p.sy + 5.5, 72 * ratio, 5, 2.5);
      ctx.fill();
      ctx.restore();
    }

    // 4. Floating Comic Popups (Official SquadLatin)
    for (const f of this.vfx.floatingTexts) {
      const p = this.projectToScreen(f.x, f.y, f.z);
      if (!p.visible) continue;
      // Pops in a little oversized, stays readable and only then fades out.
      const t = f.age / f.lifetime;
      const alpha = Math.min(1, Math.max(0, (1 - t) / 0.45));
      const pop = 1 + 0.45 * Math.max(0, 1 - f.age / 0.12);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `900 ${Math.round(16 * f.scale * pop)}px "SquadLatin", "SupercellText", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 4.5;
      ctx.strokeStyle = '#1a1126';
      ctx.strokeText(f.text, p.sx, p.sy);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, p.sx, p.sy);
      ctx.restore();
    }
  }

  /** The radar starts hidden; drawing it then would be wasted work. */
  setMinimapVisible(visible: boolean): void {
    this.minimapVisible = visible;
    if (visible && this.currentMap) this.drawMinimap();
  }

  private drawMinimap(): void {
    if (!this.minimapVisible) return;
    const ctx = this.minimapCtx;
    const size = this.minimapCanvas.width;
    const half = size / 2;
    const mapHalf = (this.currentMap?.worldSize ?? 128) / 2;
    const scale = (half - 6) / mapHalf;

    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.beginPath();
    ctx.arc(half, half, half - 2, 0, Math.PI * 2);
    ctx.fillStyle = '#2d6a32';
    ctx.fill();
    ctx.clip();

    // Draw real map water/cliffs lightly on minimap (static: rasterised once per map/size, then blitted)
    if (this.currentMap) {
      if (!this.minimapTerrain || this.minimapTerrainKey !== this.currentMap || this.minimapTerrain.width !== size) {
        const layer = document.createElement('canvas');
        layer.width = size;
        layer.height = size;
        const lctx = layer.getContext('2d');
        if (lctx) {
          const step = 2;
          const cell = (size / this.currentMap.width) * step;
          lctx.fillStyle = 'rgba(20, 60, 80, 0.55)';
          for (let y = 0; y < this.currentMap.height; y += step) {
            for (let x = 0; x < this.currentMap.width; x += step) {
              if (!this.currentMap.walkable[y][x]) {
                lctx.fillRect((x / this.currentMap.width) * size, (y / this.currentMap.height) * size, cell, cell);
              }
            }
          }
        }
        this.minimapTerrain = layer;
        this.minimapTerrainKey = this.currentMap;
      }
      ctx.drawImage(this.minimapTerrain, 0, 0);
    }

    const mineX = half + (this.currentMap?.minePos.x ?? 0) * scale;
    const mineZ = half + (this.currentMap?.minePos.z ?? 0) * scale;

    // Closing Vine circle
    ctx.strokeStyle = '#c084fc';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(mineX, mineZ, Math.max(4, this.vineRadius * scale), 0, Math.PI * 2);
    ctx.stroke();

    // Central Gem Mine
    ctx.fillStyle = '#34d399';
    ctx.beginPath();
    ctx.arc(mineX, mineZ, 4.5, 0, Math.PI * 2);
    ctx.fill();

    // Chests colored by rarity!
    for (const c of this.chests) {
      if (!c.ready) continue;
      ctx.fillStyle = c.rarity === 'epic' ? '#d946ef' : c.rarity === 'rare' ? '#fb923c' : '#38bdf8';
      ctx.fillRect(half + c.x * scale - 2, half + c.z * scale - 2, 4, 4);
    }

    // Squads
    for (const sq of this.squads) {
      if (!sq.alive) continue;
      ctx.fillStyle = sq.isPlayer ? '#fde047' : '#ef4444';
      ctx.beginPath();
      ctx.arc(half + sq.x * scale, half + sq.z * scale, sq.isPlayer ? 5 : 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#1a1126';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    ctx.restore();
  }

  // ===== Helpers & Snapshot =====

  private getSortedLeaderboard() {
    return [...this.squads]
      .sort((a, b) => {
        if (a.alive !== b.alive) return a.alive ? -1 : 1;
        if (b.gems !== a.gems) return b.gems - a.gems;
        return (b.bustedAt ?? 9999) - (a.bustedAt ?? 9999);
      })
      .map((s) => ({
        id: s.id,
        name: s.name,
        gems: s.gems,
        isPlayer: s.isPlayer,
        alive: s.alive,
        units: s.units.length,
      }));
  }

  getSnapshot(): EngineSnapshot {
    const leaderboard = this.getSortedLeaderboard();
    const pIdx = leaderboard.findIndex((s) => s.isPlayer);
    const nextChestCost = this.playerSquad
      ? getNextChestCost(this.playerSquad, this.balance, this.activeModifier, this.pendingOffer?.rarity ?? this.chestPhase)
      : this.balance.chestCostCurve[0];

    let nearbyBoss: { name: string; hp: number; maxHp: number } | null = null;
    if (this.playerSquad && this.playerSquad.alive) {
      let bestDist = 24;
      for (const m of this.monsters) {
        if (!m.alive || (m.kind !== 'boss' && m.kind !== 'golem')) continue;
        const d = Math.hypot(m.x - this.playerSquad.x, m.z - this.playerSquad.z);
        if (d < bestDist) {
          bestDist = d;
          nearbyBoss = {
            name: m.customLabel ?? (m.kind === 'boss' ? '👹 MEGA JEFE' : '🪨 GÓLEM DE GEMAS'),
            hp: Math.max(0, Math.round(m.hp)),
            maxHp: Math.round(m.maxHp),
          };
        }
      }
    }

    return {
      screen: this.screen,
      profile: { ...this.profile },
      balance: { ...this.balance },
      activeModifier: this.activeModifier,
      activeWorld: this.balance.selectedWorld,
      remainingSeconds: this.remainingSeconds,
      matchElapsed: this.matchElapsed,
      finalMinuteActive: this.finalMinuteTriggered,
      countdownSeconds: this.countdownSeconds,
      playerSquad: this.playerSquad,
      playerRank: pIdx === -1 ? 1 : pIdx + 1,
      aliveSquads: this.squads.filter((s) => s.alive).length,
      leaderboard,
      pendingOffer: this.pendingOffer,
      nextChestCost,
      nearbyBoss,
      killFeed: [...this.killFeed],
      result: this.lastResult,
    };
  }

  private emitSnapshot(): void {
    this.onStateChange?.(this.getSnapshot());
  }

  private pushKillFeed(text: string, accent: string): void {
    this.killFeed.unshift({ id: this.killFeedSeq++, text, accent, age: 0 });
    if (this.killFeed.length > 4) this.killFeed.pop();
    this.emitSnapshot();
  }

  private pickUniqueRandom<T>(arr: T[], count: number): T[] {
    const copy = [...arr];
    const out: T[] = [];
    while (out.length < count && copy.length > 0) {
      const i = Math.floor(this.rng() * copy.length);
      out.push(copy[i]);
      copy.splice(i, 1);
    }
    return out;
  }

  /**
   * Single source of truth for the drawing-buffer size. Previously update() resized with a max DPR of 2
   * and render() with 1.25 (low graphics), so both reallocated the framebuffers every frame.
   */
  private syncRenderSize(force = false): void {
    const dpr = Math.min(window.devicePixelRatio || 1, this.profile.settings.highGraphics ? 2 : 1.25);
    if (!force && !this.sizeDirty && this.renderer.getPixelRatio() === dpr) return;
    this.sizeDirty = false;
    const width = Math.max(1, Math.floor(this.canvas.clientWidth || window.innerWidth));
    const height = Math.max(1, Math.floor(this.canvas.clientHeight || window.innerHeight));
    if (!force && width === this.viewWidth && height === this.viewHeight && this.renderer.getPixelRatio() === dpr) return;
    this.viewWidth = width;
    this.viewHeight = height;
    resizeRenderer(this.renderer, this.camera, width, height, dpr);
    this.grading.resize(width, height, dpr);
    this.syncOverlaySize();
    this.frameDirty = true;
  }

  private flushReleasedObjects(): void {
    if (this.pendingRelease.size === 0) return;
    for (const obj of this.pendingRelease) {
      if (obj.parent === null) releaseObject3D(obj);
    }
    this.pendingRelease.clear();
  }

  private render(): void {
    this.flushReleasedObjects();
    this.syncRenderSize();
    if (this.preparing) return;
    if (this.warmup.pending > 0 && this.screen !== 'paused' && this.screen !== 'results') this.warmup.step(this.screen === 'plaza' ? 3 : 1);
    // Nothing moves behind the pause menu or an opaque lobby panel: keep the picture that is already there.
    const still = this.screen === 'paused' || (this.screen === 'plaza' && this.plazaCovered);
    if (still && !this.frameDirty) return;
    this.frameDirty = false;
    this.renderer.info.reset();
    const inArena = this.screen !== 'plaza';
    this.vfx.group.visible = this.lootView.group.visible = inArena;
    if (inArena) this.syncInstances();
    this.grading.render();
  }

  /** The UI reports when a full-screen panel hides the 3D plaza completely. */
  setPlazaCovered(covered: boolean): void {
    if (this.plazaCovered === covered) return;
    this.plazaCovered = covered;
    this.frameDirty = true;
  }

  private bindKeyboard(): void {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    document.addEventListener('visibilitychange', this.handleVisibility);
  }

  private readonly handlePlazaTap = (e: PointerEvent) => {
    if (this.screen !== 'plaza' || this.showcaseHeroId) return;
    const rect = this.canvas.getBoundingClientRect();
    this.ptrNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.ptrNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.ptrNdc, this.camera);
    // A point test per hero: exact triangle picking would skin every vertex on the CPU.
    let nearest: (typeof this.plazaUnits)[number] | null = null;
    let nearestDepth = Infinity;
    for (const pu of this.plazaUnits) {
      this.projectTmp.set(pu.x, pu.refs.group.position.y + 1, pu.z);
      if (this.raycaster.ray.distanceToPoint(this.projectTmp) > 1.05) continue;
      const depth = this.projectTmp.distanceTo(this.camera.position);
      if (depth < nearestDepth) {
        nearestDepth = depth;
        nearest = pu;
      }
    }
    if (!nearest) return;
    nearest.jumpAnim = 1.0;
    this.profile.coins += 250;
    saveProfile(this.profile);
    this.sound.heroAbility(nearest.heroId);
    this.sound.coin();
    this.emitSnapshot();
  };

  private readonly handleKeyDown = (e: KeyboardEvent) => {
    if (e.defaultPrevented || this.startingMatch || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target instanceof HTMLElement && e.target.closest('input, textarea, select, [contenteditable=true]')) return;
    if (this.screen !== 'playing' && this.screen !== 'prematch' && this.screen !== 'paused') return;
    // Let the browser cancel the topmost dialog (including the balance editor).
    if (document.querySelector('dialog[open]')) return;
    if (e.code === 'Escape' || e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    if (e.repeat) return;
    if (this.screen === 'playing') this.keys.add(e.code);
    if (this.screen === 'playing' || this.screen === 'prematch') {
      if (e.code === 'Digit1') this.selectOfferChoice(0);
      if (e.code === 'Digit2') this.selectOfferChoice(1);
      if (e.code === 'Digit3') this.selectOfferChoice(2);
      if (e.code === 'KeyR') this.rerollCurrentOffer();
    }
    if (this.screen === 'playing') {
      if (e.code === 'KeyE') this.castPlayerSpell(0);
      if (e.code === 'KeyQ') this.castPlayerSpell(1);
      if (e.code === 'KeyG') this.triggerPlayerEmote();
      if (e.code === 'Escape') this.setPaused(true);
    } else if (this.screen === 'paused' && e.code === 'Escape') {
      this.setPaused(false);
    }
  };

  private readonly handleKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private readonly handleVisibility = () => {
    if (document.hidden && this.screen === 'playing') this.setPaused(true);
    this.sound.setHidden(document.hidden);
    this.frameDirty = true; // a still picture may have been dropped meanwhile
  };

  private readonly handleBlur = () => {
    this.keys.clear();
    this.turboButtonHeld = false;
    this.stickX = 0;
    this.stickZ = 0;
  };

  private readKeyboardVector(): { x: number; z: number } {
    let x = 0;
    let z = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) z -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) z += 1;
    const len = Math.hypot(x, z);
    return len > 1 ? { x: x / len, z: z / len } : { x, z };
  }

  private installTestHooks(): void {
    window.advanceTime = (ms) => this.loop.advance(ms);
    window.render_game_to_text = () => {
      const p = this.playerSquad;
      const nearby = (entity: { x: number; z: number }) =>
        !!p && Math.hypot(entity.x - p.x, entity.z - p.z) < 20;
      const pos = ({ x, z }: { x: number; z: number }) => ({ x: +x.toFixed(2), z: +z.toFixed(2) });
      return JSON.stringify({
        screen: document.querySelector('#screen-splash:not([hidden])') ? 'splash' : this.screen,
        axes: 'origin at arena center, +x right, +z down',
        world: this.screen === 'plaza' ? 'plaza' : this.currentMap?.theme.id,
        seconds: this.remainingSeconds, countdown: this.countdownSeconds, offer: this.pendingOffer,
        player: p && { ...pos(p), vx: p.vx, vz: p.vz, coins: p.coins, gems: p.gems,
          boots: p.boots, turbo: p.turboActive, spells: p.spells, keys: p.freeChestKeys,
          units: p.units.map(u => ({ hero: u.heroId, hp: u.hp, fused: u.fused })) },
        rivals: this.squads.filter(s => !s.isPlayer && s.alive && nearby(s)).map(s => ({ ...pos(s), gems: s.gems })),
        monsters: this.monsters.filter(m => m.alive && nearby(m)).map(m => ({ ...pos(m), kind: m.kind, hp: m.hp })),
        chests: this.chests.filter(c => c.ready && nearby(c)).map(c => ({ ...pos(c), rarity: c.rarity })),
        loot: this.loot.filter(nearby).map(l => ({ ...pos(l), kind: l.kind })),
        rank: this.lastResult?.rank,
      });
    };
    window.__THREE_GAME_TEST_HOOKS__ = {
      seed: (value: number) => {
        this.rng = createSeededRandom(value);
      },
      setState: async (name: string) => {
        if (!['plaza', 'active-play', 'complete'].includes(name)) throw new Error('Unknown state: ' + name);
        document.querySelector<HTMLButtonElement>('#btn-enter-plaza')?.click();
        if (name === 'plaza') {
          await this.plazaReady;
          this.returnToPlaza();
          this.updatePlazaCamera(0, 0);
        } else {
          if (name === 'active-play' || this.screen !== 'playing') {
            await this.startMatch();
            this.selectOfferChoice(0);
            this.countdownSeconds = 0;
            this.updateBattleCamera(1);
            this.camera.updateMatrixWorld();
            this.drawWorldOverlay();
            this.drawMinimap();
            this.emitSnapshot();
          }
          if (name === 'complete') this.finishMatch();
        }
        this.render();
        return { state: name };
      },
      setPausedForScreenshot: (paused: boolean) => {
        this.pausedForScreenshot = paused;
      },
      setReducedMotion: (enabled: boolean) => {
        this.reducedMotion = enabled;
        this.frameDirty = true;
        this.render();
      },
      hideDebugUi: () => {},
    };
  }

  /** Read-only view for the automated tests; the values are computed only when somebody looks. */
  private publishDiagnostics(): void {
    const engine = this;
    window.__THREE_GAME_DIAGNOSTICS__ = {
      get frame() { return engine.frame; },
      get elapsed() { return engine.matchElapsed; },
      get score() { return engine.playerSquad?.gems ?? 0; },
      targetScore: 50,
      get complete() { return engine.screen === 'results'; },
      get player() {
        const ps = engine.playerSquad;
        return {
          position: { x: ps?.x ?? 0, y: 0, z: ps?.z ?? 0 },
          speed: ps ? Math.hypot(ps.vx, ps.vz) : 0,
        };
      },
      get renderer() {
        const { render, memory } = engine.renderer.info;
        return { calls: render.calls, triangles: render.triangles, geometries: memory.geometries, textures: memory.textures };
      },
      get canvas() {
        return {
          clientWidth: engine.canvas.clientWidth,
          clientHeight: engine.canvas.clientHeight,
          width: engine.canvas.width,
          height: engine.canvas.height,
          dpr: engine.renderer.getPixelRatio(),
        };
      },
    };
  }
}
