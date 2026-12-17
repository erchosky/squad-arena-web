#!/usr/bin/env node
/**
 * Syncs decoded Squad Busters APK logic tables (../decoded_csv/csv_logic/*.csv)
 * into a strongly-typed runtime data module: src/data/apkLogicData.ts.
 *
 * Run via: npm run sync-csv
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CSV_DIR = path.resolve(__dirname, '../../decoded_csv/csv_logic');
const OUT_FILE = path.resolve(__dirname, '../src/data/apkLogicData.ts');

/** RFC-4180 CSV parser handling quoted fields and escaped quotes */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      // skip
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function readCsvTable(fileName) {
  const fullPath = path.join(CSV_DIR, fileName);
  const raw = fs.readFileSync(fullPath, 'utf8');
  const rows = parseCsv(raw);
  const headers = rows[0] ?? [];
  const dataRows = rows.slice(2); // row 0 = header, row 1 = types
  const colIdx = Object.fromEntries(headers.map((h, idx) => [h, idx]));
  return { headers, dataRows, colIdx };
}

function num(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) && v !== '' && v !== undefined ? n : fallback;
}

function bool(v, fallback = false) {
  if (!v) return fallback;
  return v.toUpperCase() === 'TRUE';
}

// ---------------------------------------------------------------------------
// 1. GLOBALS (globals.csv)
// ---------------------------------------------------------------------------
function extractGlobals() {
  const { dataRows, colIdx } = readCsvTable('globals.csv');
  const scalars = {};
  const arrays = {};

  for (let i = 0; i < dataRows.length; i++) {
    const r = dataRows[i];
    if (!r || !r[0]) continue;
    const name = r[0];
    const numVal = r[colIdx.NumberValue];
    const boolVal = r[colIdx.BooleanValue];
    const txtVal = r[colIdx.TextValue];
    const arrFirst = r[colIdx.NumberArray];

    if (arrFirst !== undefined && arrFirst !== '') {
      const arr = [num(arrFirst)];
      let j = i + 1;
      while (j < dataRows.length && dataRows[j] && !dataRows[j][0]) {
        const nextVal = dataRows[j][colIdx.NumberArray];
        if (nextVal !== undefined && nextVal !== '') arr.push(num(nextVal));
        j++;
      }
      arrays[name] = arr;
    } else if (numVal !== undefined && numVal !== '') {
      scalars[name] = num(numVal);
    } else if (boolVal !== undefined && boolVal !== '') {
      scalars[name] = bool(boolVal);
    } else if (txtVal !== undefined && txtVal !== '') {
      scalars[name] = txtVal;
    }
  }

  const playerSquadSpeed = scalars.PLAYER_SQUAD_SPEED ?? 2200;
  const turboSpeedAdd = arrays.TURBO_SPEED?.[0] ?? 1650;
  const turboAtkIncreasePct = arrays.TURBO_ATTACK_SPEED_INCREASE?.[0] ?? 120;
  const turboDurationMs = arrays.TURBO_DURATION_MS?.[0] ?? 1800;
  const turboRechargeMs = scalars.TURBO_RECHARGE_TO_FULL_MS ?? 2500;

  return {
    playerSquadSpeedRaw: playerSquadSpeed,
    turboSpeedMultiplier: Number(((playerSquadSpeed + turboSpeedAdd) / playerSquadSpeed).toFixed(3)),
    turboAttackSpeedMultiplier: Number((1 + turboAtkIncreasePct / 100).toFixed(3)),
    turboDurationMs,
    turboRechargeToFullMs: turboRechargeMs,
    bootDrainPerSecond: Number((1000 / turboDurationMs).toFixed(3)),
    bootRegenPerSecond: Number((1000 / turboRechargeMs).toFixed(3)),
    goldenTurboDurationSec: Number(((scalars.GOLDEN_TURBO_DURATION_MS ?? 20000) / 1000).toFixed(1)),
    battleFinalDurationSec: scalars.BATTLE_FINAL_DURATION ?? 60,
    battleChestRerollCount: scalars.BATTLE_CHEST_REROLL_COUNT ?? 3,
    characterDeathGivesTurbo: Boolean(scalars.CHARACTER_DEATH_GIVES_TURBO ?? true),
    spawnFreeChestKeyWhenSquadDown: Boolean(scalars.SPAWN_FREE_CHEST_KEY_WHEN_SQUAD_DOWN ?? true),
    spawnHeartWhenSquadDown: scalars.SPAWN_HEART_WHEN_SQUAD_DOWN ?? 2,
    lootLifetimeSec: scalars.LOOT_LIFETIME ?? 15,
    vinePercentDamagePerSec: scalars.VINE_PERCENT_DAMAGE_PER_SECOND ?? 10,
    vinePercentDamageIncreasePerSec: scalars.VINE_PERCENT_DAMAGE_INCREASE_PER_SECOND ?? 3,
    vineHealEffectivenessPercent: scalars.VINE_HEAL_EFFECTIVENESS_PERCENT ?? 20,
    vineDamageIntervalMs: scalars.VINE_DAMAGE_INTERVAL_MS ?? 250,
    fastMoveToEnemySpeedPercent: scalars.FAST_MOVE_TO_ENEMY_SPEED_MODIFIER_PERCENT ?? 200,
    winStreakExtraTaps: arrays.WIN_STREAK_EXTRA_TAPS ?? [0, 0, 1, 1, 2, 2, 2, 2, 2, 2, 3],
    winStreakShowOnPlayButton: scalars.WIN_STREAK_SHOW_ON_PLAY_BUTTON ?? 2,
    starUpPityCount: scalars.STAR_UP_NUM_CHESTS_USE_PITY_CHANCES ?? 10,
    extraTapCoinCost: scalars.EXTRA_TAP_DIAMOND_COST ?? 500,
    starUpsForMerge: arrays.STAR_UPS_FOR_MERGE ?? [10, 20, 30, 40, 50, 60],
  };
}

// ---------------------------------------------------------------------------
// 2. BATTLE MODES (battle_modes.csv)
// ---------------------------------------------------------------------------
function extractBattleModes() {
  const { dataRows, colIdx } = readCsvTable('battle_modes.csv');
  const modes = {};
  const wanted = { GemHunt: 'gem_hunt', Showdown: 'showdown' };

  for (let i = 0; i < dataRows.length; i++) {
    const r = dataRows[i];
    if (!r || !wanted[r[0]]) continue;
    const key = wanted[r[0]];

    const readArrayCol = (colName) => {
      const idx = colIdx[colName];
      if (idx === undefined) return [];
      const out = [];
      if (r[idx]) out.push(num(r[idx]));
      let j = i + 1;
      while (j < dataRows.length && dataRows[j] && !dataRows[j][0]) {
        if (dataRows[j][idx]) out.push(num(dataRows[j][idx]));
        j++;
      }
      return out;
    };

    modes[key] = {
      csvName: r[0],
      teamCount: num(r[colIdx.TeamCount], 10),
      battleDurationSec: num(r[colIdx.BattleDuration], 240),
      chestsToRareTimeSec: num(r[colIdx.ChestsToRareTimeSeconds], 120),
      chestsToEpicTimeSec: num(r[colIdx.ChestsToEpicTimeSeconds], 180),
      minGemsOnSquadDown: num(r[colIdx.MinGemsOnSquadDown], 3),
      commonChestCosts: readArrayCol('CommonChestCosts'),
      rareChestCosts: readArrayCol('RareChestCosts'),
      epicChestCosts: readArrayCol('EpicChestCosts'),
    };
  }
  return modes;
}

// ---------------------------------------------------------------------------
// 3. CHESTS (chests.csv)
// ---------------------------------------------------------------------------
function extractChests() {
  const { dataRows, colIdx } = readCsvTable('chests.csv');
  const chests = {};
  const wanted = { Common: 'common', Rare: 'rare', Epic: 'epic' };

  for (let i = 0; i < dataRows.length; i++) {
    const r = dataRows[i];
    if (!r || !wanted[r[0]]) continue;
    const key = wanted[r[0]];

    const slotWeights = [
      { common: 0, rare: 0, epic: 0 },
      { common: 0, rare: 0, epic: 0 },
      { common: 0, rare: 0, epic: 0 },
    ];

    const collectRow = (row) => {
      for (let s = 0; s < 3; s++) {
        const rName = (row[colIdx[`Slot${s + 1}Rarities`]] ?? '').toLowerCase();
        const w = num(row[colIdx[`Slot${s + 1}RarityWeights`]], 0);
        if (rName === 'common' || rName === 'rare' || rName === 'epic') {
          slotWeights[s][rName] += w;
        }
      }
    };

    collectRow(r);
    let j = i + 1;
    while (j < dataRows.length && dataRows[j] && !dataRows[j][0]) {
      collectRow(dataRows[j]);
      j++;
    }

    chests[key] = {
      spawnIntervalSec: num(r[colIdx.SpawnIntervalSec], 8),
      lastMinuteSpawnIntervalSec: num(r[colIdx.LastMinuteSpawnIntervalSec], 4),
      slotWeights,
    };
  }
  return chests;
}

// ---------------------------------------------------------------------------
// 4. HEROES (characters.csv + character_attacks.csv + character_fusions.csv + character_abilities.csv + projectiles.csv)
// ---------------------------------------------------------------------------
const HERO_CSV_MAP = [
  { id: 'barbarian', csv: 'Barbarian', attack: 'Barbarian', eliteAttack: 'EliteBarbarian' },
  { id: 'goblin', csv: 'Goblin', attack: 'Goblin' },
  { id: 'greg', csv: 'Greg', attack: 'Greg', specialAttack: 'GregTree' },
  { id: 'colt', csv: 'Colt', attack: 'Colt', superAttack: 'Colt_SUPER_MOVE' },
  { id: 'primo', csv: 'ElPrimo', attack: 'ElPrimo', superAttack: 'ElPrimo_SUPER_MOVE' },
  { id: 'shelly', csv: 'Shelly', attack: 'Shelly', superAttack: 'Shelly_SUPER_MOVE' },
  { id: 'chicken', csv: 'Chicken', attack: 'Chicken' },
  { id: 'archer', csv: 'Archer', attack: 'Archer' },
  { id: 'hogrider', csv: 'Hog Rider', attack: 'Hog Rider' },
  { id: 'wizard', csv: 'Wizard', attack: 'Wizard' },
  { id: 'medic', csv: 'Medic', attack: 'Medic', healAttack: 'MedicHeal', healFusionAttack: 'MedicHeal_FUSION' },
  { id: 'dynamike', csv: 'Dynamike', attack: 'Dynamike', upgradeAttack: 'Dynamike_UPGRADE1' },
  { id: 'battlehealer', csv: 'BattleHealer', attack: 'BattleHealer' },
  { id: 'witch', csv: 'Witch', attack: 'Witch' },
  { id: 'archerqueen', csv: 'Archer Queen', attack: 'Archer Queen', superAttack: 'ArcherQueen_SUPER_MOVE' },
  { id: 'barbarianking', csv: 'Barbarian King', attack: 'Barbarian King', superAttack: 'Barbarian King_SUPER_MOVE' },
  { id: 'mavis', csv: 'Mavis', attack: 'Mavis' },
  { id: 'trader', csv: 'Trader', attack: 'Trader' },
  { id: 'icewizard', csv: 'IceWizard', attack: 'IceWizard', superAttack: 'IceWizard_SUPER_MOVE' },
  { id: 'max', csv: 'Max', attack: 'Max' },
  { id: 'bandit', csv: 'Bandit', attack: 'Bandit' },
  { id: 'ruffs', csv: 'Colonel Ruffs', attack: 'Colonel Ruffs' },
  { id: 'leon', csv: 'Leon', attack: 'Leon' },
  { id: 'bea', csv: 'Bea', attack: 'Bea' },
];

function extractHeroes() {
  const chars = readCsvTable('characters.csv');
  const attacks = readCsvTable('character_attacks.csv');
  const fusions = readCsvTable('character_fusions.csv');
  const abilities = readCsvTable('character_abilities.csv');
  const projs = readCsvTable('projectiles.csv');

  const charByName = Object.fromEntries(chars.dataRows.filter((r) => r?.[0]).map((r) => [r[0], r]));
  const atkByName = Object.fromEntries(attacks.dataRows.filter((r) => r?.[0]).map((r) => [r[0], r]));
  const fusByName = Object.fromEntries(fusions.dataRows.filter((r) => r?.[0]).map((r) => [r[0], r]));
  const projByName = Object.fromEntries(projs.dataRows.filter((r) => r?.[0]).map((r) => [r[0], r]));

  // Group abilities by character name
  const abByName = {};
  let curChar = '';
  for (const r of abilities.dataRows) {
    if (r?.[0]) curChar = r[0];
    if (!curChar) continue;
    const abName = r[abilities.colIdx.Ability];
    if (!abName || abName === 'NO_ABILITY' || abName === 'CHANGE_BASIC_ATTACK') continue;
    if (!abByName[curChar]) abByName[curChar] = [];
    abByName[curChar].push({
      evo: num(r[abilities.colIdx.Evolution], 0),
      ability: abName,
      v1: num(r[abilities.colIdx.Value1], 0),
      fv1: num(r[abilities.colIdx.FusionValue1], 0),
      v2: num(r[abilities.colIdx.Value2], 0),
      fv2: num(r[abilities.colIdx.FusionValue2], 0),
      superCounter: num(r[abilities.colIdx.SuperCounterValue], 0),
      superChargeType: r[abilities.colIdx.SuperChargeType] || '',
    });
  }

  const rarityFromInt = (v) => (v === 2 ? 'epic' : v === 1 ? 'rare' : 'common');
  const formationFromPos = (pos) => (pos === 'back' ? 'back' : pos === 'defender' || pos === 'front' ? 'front' : 'mid');

  const out = {};
  for (const spec of HERO_CSV_MAP) {
    const cr = charByName[spec.csv];
    const ar = atkByName[spec.attack];
    const fr = fusByName[spec.csv];
    if (!cr || !ar) {
      throw new Error(`Missing CSV row for hero ${spec.id} (${spec.csv} / ${spec.attack})`);
    }

    const hp = num(cr[chars.colIdx.Health], 1500);
    const rarity = rarityFromInt(num(cr[chars.colIdx.Rarity], 0));
    const position = cr[chars.colIdx.Position] || 'front';
    const isRanged = (cr[chars.colIdx.FormationRole] || 'melee') === 'ranged';
    const dps = num(ar[attacks.colIdx.DPS], 140);
    const preHitMs = num(ar[attacks.colIdx.PreHitMs], 250);
    const rawRange = num(ar[attacks.colIdx.AttackRange], isRanged ? 4000 : 1550);
    // Supercell 1000 units = ~1.85 world units in Squad Arena (melee 1550 -> 2.35, ranged 4000 -> 7.4, 4500 -> 8.3)
    const attackRange = isRanged
      ? Number(((rawRange / 1000) * 1.85).toFixed(2))
      : Number(Math.max(2.2, (rawRange / 1000) * 1.5).toFixed(2));
    const projName = ar[attacks.colIdx.Projectile] || '';
    const pr = projByName[projName];
    const projSpeedRaw = pr ? num(pr[projs.colIdx.Speed], 6000) : 6000;
    const projectileSpeed = isRanged ? Number(((projSpeedRaw / 1000) * 3.8).toFixed(1)) : undefined;
    const rawSplash = pr ? num(pr[projs.colIdx.AreaDamageRadius], 0) : 0;
    const splashRadius = rawSplash > 0 ? Number(((rawSplash / 1000) * 2.2).toFixed(2)) : undefined;
    const pelletCount = Math.max(1, num(ar[attacks.colIdx.ProjectileCount], 1));
    const burstCount = Math.max(1, num(ar[attacks.colIdx.BurstCount], 1));
    // Attack cooldown derived from real PreHitMs cadence (keeps authentic attack tempo while matching real DPS!)
    const attackCooldown = Number(Math.max(0.52, Math.min(1.05, (preHitMs * 2.6) / 1000)).toFixed(2));
    // Per-attack hit damage calibrated so (damage / attackCooldown) == real APK DPS!
    const damage = Math.round(dps * attackCooldown);

    const fusionBuffHpPct = fr ? num(fr[fusions.colIdx.BuffHealth], 200) : 200;
    const fusionBuffDmgPct = fr ? num(fr[fusions.colIdx.BuffDamage], 100) : 100;
    const fusionSizePct = fr ? num(fr[fusions.colIdx.IncreaseSize], 40) : 40;
    const fusionFillSuper = fr ? bool(fr[fusions.colIdx.FillSuper], false) : false;

    const extras = {};
    if (spec.eliteAttack && atkByName[spec.eliteAttack]) {
      extras.eliteDps = num(atkByName[spec.eliteAttack][attacks.colIdx.DPS], 250);
    }
    if (spec.specialAttack && atkByName[spec.specialAttack]) {
      extras.specialDps = num(atkByName[spec.specialAttack][attacks.colIdx.DPS], 450);
    }
    if (spec.superAttack && atkByName[spec.superAttack]) {
      extras.superDps = num(atkByName[spec.superAttack][attacks.colIdx.DPS], dps);
    }
    if (spec.healAttack && atkByName[spec.healAttack]) {
      extras.healPerTick = num(atkByName[spec.healAttack][attacks.colIdx.DPS], 195);
    }
    if (spec.healFusionAttack && atkByName[spec.healFusionAttack]) {
      extras.healFusionPerTick = num(atkByName[spec.healFusionAttack][attacks.colIdx.DPS], 488);
    }

    // Key per-hero evolution ability numbers from character_abilities.csv
    const heroAbs = abByName[spec.csv] ?? [];
    const joinCoinsByEvo = heroAbs
      .filter((a) => a.ability === 'DROP_PICKUP_ON_JOIN')
      .map((a) => ({ evo: a.evo, normal: a.v1, fused: a.fv1 || a.v1 }));
    if (joinCoinsByEvo.length > 0) extras.joinDropByEvo = joinCoinsByEvo;

    const restHeal = heroAbs.find((a) => a.ability === 'HEAL_WHILE_RESTING');
    if (restHeal) {
      extras.restHealPerSec = restHeal.v1;
      extras.restHealFusedPerSec = restHeal.fv1 || restHeal.v1;
    }

    out[spec.id] = {
      csvName: spec.csv,
      hp,
      dps,
      damage,
      attackCooldown,
      attackRange,
      rarity,
      position,
      formation: formationFromPos(position),
      isRanged,
      pelletCount,
      burstCount,
      ...(projectileSpeed ? { projectileSpeed } : {}),
      ...(splashRadius ? { splashRadius } : {}),
      fusionHpMult: Number((1 + fusionBuffHpPct / 100).toFixed(2)),
      fusionDmgMult: Number((1 + fusionBuffDmgPct / 100).toFixed(2)),
      fusionScaleMult: Number((1 + fusionSizePct / 100).toFixed(2)),
      fusionFillSuper,
      ...extras,
    };
  }
  return out;
}

// ---------------------------------------------------------------------------
// 5. SPELLS (spells.csv + area_effect_objects.csv)
// ---------------------------------------------------------------------------
function extractSpells() {
  const sp = readCsvTable('spells.csv');
  const ae = readCsvTable('area_effect_objects.csv');
  const spByName = Object.fromEntries(sp.dataRows.filter((r) => r?.[0]).map((r) => [r[0], r]));
  const aeByName = Object.fromEntries(ae.dataRows.filter((r) => r?.[0]).map((r) => [r[0], r]));

  const readSpell = (csvName, fallback) => {
    const r = spByName[csvName];
    if (!r) return fallback;
    const aeRow = aeByName[r[sp.colIdx.AreaEffectObject]];
    const durationSec = aeRow
      ? num(aeRow[ae.colIdx.LifeDuration], num(r[sp.colIdx.DurationMS], fallback.duration * 1000)) / 1000
      : num(r[sp.colIdx.DurationMS], fallback.duration * 1000) / 1000;
    const radius = aeRow ? Number(((num(aeRow[ae.colIdx.Radius], 3000) / 1000) * 2.0).toFixed(1)) : fallback.radius;
    const healPerSec = aeRow ? num(aeRow[ae.colIdx.HealPerSec], 0) : 0;
    const value1 = num(r[sp.colIdx.Value1], 0);
    const value2 = num(r[sp.colIdx.Value2], 0);
    return {
      csvName,
      duration: durationSec > 0 ? Number(durationSec.toFixed(2)) : fallback.duration,
      radius,
      damage: value2 > 0 ? value2 : fallback.damage,
      healPerSec,
      value1,
    };
  };

  return {
    fuego: readSpell('Lightning', { csvName: 'Lightning', duration: 0.6, radius: 5.8, damage: 650, healPerSec: 0, value1: 3 }),
    hielo: readSpell('Freeze', { csvName: 'Freeze', duration: 4.5, radius: 6.0, damage: 220, healPerSec: 0, value1: 0 }),
    furia: readSpell('Rage', { csvName: 'Rage', duration: 6.0, radius: 6.0, damage: 0, healPerSec: 0, value1: 50 }),
    curacion: readSpell('Heal', { csvName: 'Heal', duration: 8.0, radius: 6.0, damage: 0, healPerSec: 120, value1: 0 }),
    bomba: readSpell('Bomb', { csvName: 'Bomb', duration: 0.4, radius: 6.0, damage: 850, healPerSec: 0, value1: 1 }),
  };
}

// ---------------------------------------------------------------------------
// 6. NPCS & LOOT TABLES (characters.csv + loot_sets.csv + loot_drops.csv)
// ---------------------------------------------------------------------------
function extractNpcAndLoot() {
  const chars = readCsvTable('characters.csv');
  const lootSets = readCsvTable('loot_sets.csv');
  const lootDrops = readCsvTable('loot_drops.csv');

  const charByName = Object.fromEntries(chars.dataRows.filter((r) => r?.[0]).map((r) => [r[0], r]));
  const dropByName = Object.fromEntries(lootDrops.dataRows.filter((r) => r?.[0]).map((r) => [r[0], r]));

  const sets = {};
  let cur = '';
  for (const r of lootSets.dataRows) {
    if (r?.[0]) cur = r[0];
    if (!cur) continue;
    const dropName = r[lootSets.colIdx.PickupDrops];
    const count = num(r[lootSets.colIdx.Counts], 0);
    if (!dropName || count <= 0) continue;
    if (!sets[cur]) sets[cur] = { coins: 0, gems: 0, turbo: 0, keys: 0 };
    const dr = dropByName[dropName];
    const pickup = dr ? dr[lootDrops.colIdx.Pickup] : dropName;
    const perDrop = dr ? Math.max(1, num(dr[lootDrops.colIdx.PickupCount], 1)) : 1;
    if (dropName === 'Coin' || pickup === 'Coins') {
      if (!dropName.includes('Chance')) sets[cur].coins += count * perDrop;
    } else if (dropName === 'Gem' || pickup === 'Gems') {
      if (!dropName.includes('Chance')) sets[cur].gems += count * perDrop;
    } else if (dropName === 'Turbo' || pickup === 'Turbo') {
      sets[cur].turbo += count * perDrop;
    } else if (dropName === 'Key' || pickup === 'Key') {
      sets[cur].keys += count * perDrop;
    }
  }

  const getHp = (name, fallback) => {
    const r = charByName[name];
    return r ? num(r[chars.colIdx.Health], fallback) : fallback;
  };

  return {
    crate: { csvName: 'Box', hp: getHp('Box', 400), ...(sets.Box ?? { coins: 1, gems: 0, turbo: 2, keys: 0 }) },
    tree: { csvName: 'Tree', hp: getHp('Tree', 225), ...(sets.Tree ?? { coins: 6, gems: 2, turbo: 0, keys: 0 }) },
    slime: { csvName: 'Guard', hp: getHp('Guard', 600), ...(sets.MidNPC ?? { coins: 5, gems: 1, turbo: 0, keys: 0 }) },
    skeleton: { csvName: 'Skeleton', hp: getHp('Skeleton', 300), ...(sets.SmallNPC ?? { coins: 2, gems: 0, turbo: 0, keys: 0 }) },
    golem: { csvName: 'Golem', hp: getHp('Golem', 6000), ...(sets.Boss ?? { coins: 10, gems: 6, turbo: 0, keys: 0 }) },
    boss: { csvName: 'Kaiju', hp: getHp('Kaiju', 10000), ...(sets.Superboss ?? { coins: 15, gems: 12, turbo: 0, keys: 0 }) },
    squadWipe: sets.SquadWipe ?? { coins: 0, gems: 25, turbo: 0, keys: 1 },
  };
}

const globalsData = extractGlobals();
const modesData = extractBattleModes();
const chestsData = extractChests();
const heroesData = extractHeroes();
const spellsData = extractSpells();
const npcLootData = extractNpcAndLoot();

const tsSource = `/* eslint-disable */
// AUTO-GENERATED FROM decoded_csv/csv_logic/*.csv via scripts/sync-apk-csv.mjs
// Source APK: Squad Busters v10 build 671 (1.0 Classic)
// Do not hand-edit numbers here — re-run \`npm run sync-csv\` to refresh from decoded CSVs.

export interface ApkHeroStats {
  csvName: string;
  hp: number;
  dps: number;
  damage: number;
  attackCooldown: number;
  attackRange: number;
  rarity: 'common' | 'rare' | 'epic';
  position: string;
  formation: 'front' | 'mid' | 'back';
  isRanged: boolean;
  pelletCount: number;
  burstCount: number;
  projectileSpeed?: number;
  splashRadius?: number;
  fusionHpMult: number;
  fusionDmgMult: number;
  fusionScaleMult: number;
  fusionFillSuper: boolean;
  eliteDps?: number;
  specialDps?: number;
  superDps?: number;
  healPerTick?: number;
  healFusionPerTick?: number;
  joinDropByEvo?: { evo: number; normal: number; fused: number }[];
  restHealPerSec?: number;
  restHealFusedPerSec?: number;
}

export interface ApkChestSlotWeights {
  common: number;
  rare: number;
  epic: number;
}

export interface ApkChestDef {
  spawnIntervalSec: number;
  lastMinuteSpawnIntervalSec: number;
  slotWeights: [ApkChestSlotWeights, ApkChestSlotWeights, ApkChestSlotWeights];
}

export interface ApkBattleModeDef {
  csvName: string;
  teamCount: number;
  battleDurationSec: number;
  chestsToRareTimeSec: number;
  chestsToEpicTimeSec: number;
  minGemsOnSquadDown: number;
  commonChestCosts: number[];
  rareChestCosts: number[];
  epicChestCosts: number[];
}

export interface ApkNpcLootDef {
  csvName?: string;
  hp?: number;
  coins: number;
  gems: number;
  turbo: number;
  keys: number;
}

export const APK_GLOBALS = ${JSON.stringify(globalsData, null, 2)} as const;

export const APK_BATTLE_MODES: Record<'gem_hunt' | 'showdown', ApkBattleModeDef> = ${JSON.stringify(modesData, null, 2)};

export const APK_CHESTS: Record<'common' | 'rare' | 'epic', ApkChestDef> = ${JSON.stringify(chestsData, null, 2)};

export const APK_HERO_STATS: Record<string, ApkHeroStats> = ${JSON.stringify(heroesData, null, 2)};

export const APK_SPELLS = ${JSON.stringify(spellsData, null, 2)} as const;

export const APK_NPC_LOOT: Record<'crate' | 'tree' | 'slime' | 'skeleton' | 'golem' | 'boss' | 'squadWipe', ApkNpcLootDef> = ${JSON.stringify(npcLootData, null, 2)};
`;

fs.writeFileSync(OUT_FILE, tsSource, 'utf8');
console.log(`Synced APK CSV logic -> ${OUT_FILE}`);
console.log(`  Heroes synced: ${Object.keys(heroesData).length}`);
console.log(`  GemHunt duration=${modesData.gem_hunt.battleDurationSec}s, rare@${modesData.gem_hunt.chestsToRareTimeSec}s, epic@${modesData.gem_hunt.chestsToEpicTimeSec}s`);
console.log(`  GemHunt chest costs: [${modesData.gem_hunt.commonChestCosts.join(', ')}]`);
console.log(`  Globals: turbo=${globalsData.turboSpeedMultiplier}x speed, ${globalsData.turboAttackSpeedMultiplier}x atkSpd, deathTurbo=${globalsData.characterDeathGivesTurbo}`);
