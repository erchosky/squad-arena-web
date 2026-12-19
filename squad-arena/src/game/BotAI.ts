import { isFood } from './Feast';
import type { HeroRarity } from '../data/heroes';
import type { BalanceConfig, BotDifficulty, ModifierId } from '../data/gameConfig';
import {
  canPickTriggerFusion,
  getNextChestCost,
  getSquadAttackRadius,
  getSquadPowerScore,
  getSquadTotalHp,
  squadHasHero,
  type Squad,
} from './SquadSystem';

export interface WorldEntityRef {
  id: string;
  x: number;
  z: number;
  alive: boolean;
  value?: number;
  hp?: number;
}

export interface BotIntent {
  moveX: number;
  moveZ: number;
  turbo: boolean;
  castSpell: boolean;
  /** Where the bot is heading, so the engine can lead it around obstacles. Absent when it just flees. */
  goal?: { x: number; z: number };
}

export interface BotWorldView {
  gardens?: import('./Garden').GardenSite[];
  squads: Squad[];
  chests: { id: string; x: number; z: number; ready: boolean; rarity: HeroRarity }[];
  monsters: { id: string; x: number; z: number; alive: boolean; kind: string; hp: number }[];
  trees: { id: string; x: number; z: number; alive: boolean }[];
  loot: { x: number; z: number; kind: string; collected: boolean }[];
  rings?: { x: number; z: number }[];
  vineRadius: number;
  /** Centre of the vine circle: the gem mine, which is not always at the origin. */
  center: { x: number; z: number };
  remainingSeconds: number;
  balance: BalanceConfig;
  modifier: ModifierId;
}

const CHASE_SECONDS = 4;
const CHASE_BREAK_SECONDS = 9;

function difficultyAggression(diff: BotDifficulty): {
  chaseRatio: number;
  fleeRatio: number;
  decisionCadence: number;
  spellChance: number;
} {
  if (diff === 'top1') {
    return { chaseRatio: 1.18, fleeRatio: 0.78, decisionCadence: 0.28, spellChance: 0.85 };
  }
  if (diff === 'competitivo') {
    return { chaseRatio: 1.32, fleeRatio: 0.72, decisionCadence: 0.45, spellChance: 0.55 };
  }
  return { chaseRatio: 1.55, fleeRatio: 0.65, decisionCadence: 0.75, spellChance: 0.3 };
}

export function computeBotIntent(
  bot: Squad,
  world: BotWorldView,
  dt: number,
  rng: () => number,
  treasure?: { x: number; z: number } | null,
): BotIntent {
  if (!bot.alive) {
    return { moveX: 0, moveZ: 0, turbo: false, castSpell: false };
  }

  const diff = difficultyAggression(world.balance.botDifficulty);
  bot.aiStateTimer -= dt;

  // 1. Storm Vine safety check (highest priority)
  const { center } = world;
  const fromCenter = (p: { x: number; z: number }) => Math.hypot(p.x - center.x, p.z - center.z);
  const distFromCenter = fromCenter(bot);
  // Retreat a little outside the area where goals are picked; with the same limit the bot would go back and
  // forth on the spot between "leave" and "return".
  const retreatRadius = world.vineRadius - Math.min(3, world.vineRadius * 0.2);
  const goalRadius = retreatRadius - 2.5;
  bot.aiRetreatTimer = Math.max(0, bot.aiRetreatTimer - dt);
  if (distFromCenter > retreatRadius) bot.aiRetreatTimer = 1.5;
  if (bot.aiRetreatTimer > 0 && distFromCenter > goalRadius - 1) {
    const inv = 1 / Math.max(0.01, distFromCenter);
    // Keep walking inwards for a while afterwards, instead of turning straight back to a goal whose way
    // leads through the vines.
    const inner = Math.max(0, goalRadius - 8) * inv;
    bot.aiTargetX = center.x + (bot.x - center.x) * inner;
    bot.aiTargetZ = center.z + (bot.z - center.z) * inner;
    bot.aiStateTimer = 2.2;
    return {
      moveX: (center.x - bot.x) * inv,
      moveZ: (center.z - bot.z) * inv,
      goal: center,
      turbo: bot.boots > 0.4,
      castSpell: false,
    };
  }

  const myPower = getSquadPowerScore(bot);
  const myHp = getSquadTotalHp(bot);
  const myHpRatio = myHp.max > 0 ? myHp.current / myHp.max : 1;
  const attackR = getSquadAttackRadius(bot);

  // 2. Assess nearby enemy squads
  let nearestThreat: Squad | null = null;
  let nearestThreatDist = Infinity;
  let nearestPrey: Squad | null = null;
  let nearestPreyDist = Infinity;
  // Squads of similar strength that come first when both want the same thing.
  const rivals: Squad[] = [];

  for (const other of world.squads) {
    if (other.id === bot.id || !other.alive) continue;
    const d = Math.hypot(other.x - bot.x, other.z - bot.z);
    if (d > (other.rings ? 32 : 20)) continue;
    const otherPower = getSquadPowerScore(other);
    // A badly hurt squad also leaves fights it would otherwise accept.
    const fleeAt = myHpRatio < 0.45 ? myPower * 0.8 : myPower / diff.fleeRatio;
    if (otherPower > fleeAt && d < nearestThreatDist) {
      nearestThreat = other;
      nearestThreatDist = d;
    } else if (myPower > otherPower * (other.rings ? 1 : diff.chaseRatio) && myHpRatio > 0.55 && d < nearestPreyDist
      && fromCenter(other) < goalRadius) {
      nearestPrey = other;
      nearestPreyDist = d;
    } else if (d < 9 && (otherPower > myPower || (otherPower === myPower && other.id < bot.id))) {
      rivals.push(other);
    }
  }

  // Flee stronger enemy if close. Once running, get properly clear of it: with a single distance the bot
  // would tremble on the line between running away and going back to its goal.
  bot.aiFleeTimer = Math.max(0, bot.aiFleeTimer - dt);
  if (nearestThreat && nearestThreatDist < (bot.aiFleeTimer > 0 ? 16 : 11.5)) {
    if (nearestThreatDist < 11.5) bot.aiFleeTimer = 1.6;
    bot.aiStateTimer = 0; // the old goal may lie behind the threat
    let dx = bot.x - nearestThreat.x;
    let dz = bot.z - nearestThreat.z;
    if (distFromCenter > goalRadius - 3) {
      // Next to the vines: run along the edge, never into them.
      const nx = (bot.x - center.x) / Math.max(0.01, distFromCenter);
      const nz = (bot.z - center.z) / Math.max(0.01, distFromCenter);
      const outward = Math.max(0, dx * nx + dz * nz);
      dx -= nx * outward * 1.25;
      dz -= nz * outward * 1.25;
    }
    const len = Math.max(0.01, Math.hypot(dx, dz));
    return {
      moveX: dx / len,
      moveZ: dz / len,
      turbo: bot.boots > 0.25,
      castSpell: bot.spells.length > 0 && nearestThreatDist < 7 && rng() < diff.spellChance * dt * 2,
    };
  }

  // Nothing next to a stronger squad is worth the walk.
  const danger = nearestThreat;
  const safe = (p: { x: number; z: number }) => (!danger || Math.hypot(p.x - danger.x, p.z - danger.z) > 12.5)
    // Squads cannot overlap: two of them after the same chest would push each other forever.
    && !rivals.some((r) => Math.hypot(p.x - r.x, p.z - r.z) < 4.5);

  // Contest the mine once equipped, or grab an exposed ring on the way.
  if (world.rings && nearestPreyDist > 4) {
    let best = bot.units.length > 2 || bot.units.some(u => u.fused) ? 42 : 13;
    let goal;
    for (const item of world.rings) {
      const d = Math.hypot(item.x - bot.x, item.z - bot.z);
      if (d < best && fromCenter(item) < retreatRadius && safe(item)) { best = d; goal = item; }
    }
    if (goal) {
      if (best < 1.8) return {moveX:0, moveZ:0, turbo:false, castSpell:false};
      return {moveX:(goal.x-bot.x)/best, moveZ:(goal.z-bot.z)/best, goal, turbo:best>7 && bot.boots>.6, castSpell:false};
    }
  }

  // Keep the retreat and threat checks above. A key is worth spending before the next dig.
  if (treasure && safe(treasure) && fromCenter(treasure) < retreatRadius
    && !bot.fusionKeys && !bot.freeChestKeys && nearestPreyDist > 4) {
    const dx = treasure.x - bot.x, dz = treasure.z - bot.z;
    const d = Math.hypot(dx, dz);
    if (d < 1.8) return { moveX: 0, moveZ: 0, turbo: false, castSpell: false };
    return { moveX: dx / d, moveZ: dz / d, goal: treasure, turbo: d > 10 && bot.boots > 1, castSpell: false };
  }

  // Fight prey: stop inside attack ring to burst them down, chase if outside!
  const inReach = nearestPreyDist <= Math.max(3.4, attackR * 0.85);
  if (bot.aiChaseTimer < 0) bot.aiChaseTimer = Math.min(0, bot.aiChaseTimer + dt);
  if (nearestPrey && nearestPreyDist < 15 && safe(nearestPrey) && (inReach || bot.aiChaseTimer >= 0)) {
    const castSpell =
      bot.spells.length > 0 && nearestPreyDist < 8.5 && rng() < diff.spellChance * dt * 3;
    // Squads cannot overlap (3.2 m apart at least), so a tiny squad has to stop a bit farther than its ring suggests.
    if (inReach) {
      bot.aiChaseTimer = 0;
      // Stop-to-attack + hold Turbo for attack speed boost!
      return {
        moveX: 0,
        moveZ: 0,
        turbo: bot.boots > 0.35 && world.balance.botDifficulty !== 'normal',
        castSpell,
      };
    }
    // Out of reach for too long: let it go and get on with the gems.
    bot.aiChaseTimer += dt;
    if (bot.aiChaseTimer > CHASE_SECONDS) bot.aiChaseTimer = -CHASE_BREAK_SECONDS;
    const dx = nearestPrey.x - bot.x;
    const dz = nearestPrey.z - bot.z;
    const len = Math.max(0.01, Math.hypot(dx, dz));
    return {
      moveX: dx / len,
      moveZ: dz / len,
      turbo: bot.boots > 0.5 && nearestPreyDist > attackR,
      castSpell,
      goal: nearestPrey,
    };
  }

  // 3. Recompute strategic waypoint periodically
  if (bot.aiStateTimer <= 0) {
    bot.aiStateTimer = diff.decisionCadence * (0.8 + rng() * 0.4);
    bot.aiDesiredTurbo = false;

    // In survival the price depends on the individual chest.
    let bestChest: { x: number; z: number } | null = null;
    let bestDist = Infinity;
    for (const c of world.chests) {
      if (!c.ready || bot.coins < getNextChestCost(bot, world.balance, world.modifier, c.rarity)) continue;
      if (fromCenter(c) > goalRadius || !safe(c)) continue;
      const d = Math.hypot(c.x - bot.x, c.z - bot.z);
      if (d < bestDist) {
        bestDist = d;
        bestChest = c;
      }
    }
    for (const site of world.gardens ?? []) {
      const d = Math.hypot(site.x-bot.x, site.z-bot.z);
      if (d < Math.min(bestDist, 16) && site.usable(bot) && fromCenter(site) <= goalRadius && safe(site)) {
        bestChest = site;
        bestDist = d;
      }
    }
    if (bestChest) {
      bot.aiTargetX = bestChest.x;
      bot.aiTargetZ = bestChest.z;
      bot.aiDesiredTurbo = bestDist > 12 && bot.boots > 1.0;
    } else {
      // Priority B: Grab nearby gems/coins/boots lying on the ground
      let bestLoot: { x: number; z: number } | null = null;
      let bestLootScore = -Infinity;
      for (const l of world.loot) {
        if (l.collected) continue;
        if (fromCenter(l) > goalRadius || !safe(l)) continue;
        const d = Math.hypot(l.x - bot.x, l.z - bot.z);
        if (d > 16) continue;
        const val = l.kind === 'stick' ? 23 : isFood(l.kind) ? (bot.menu.has(l.kind) ? 11 : 27) : l.kind === 'fusionKey' ? 36 : l.kind === 'key' ? 21 : l.kind === 'gem' ? 18 : l.kind === 'spell' ? 14 : l.kind === 'boot' ? 10 : 8;
        const s = val - d;
        if (s > bestLootScore) {
          bestLootScore = s;
          bestLoot = l;
        }
      }

      if (bestLoot) {
        bot.aiTargetX = bestLoot.x;
        bot.aiTargetZ = bestLoot.z;
      } else if (world.remainingSeconds <= world.balance.finalMinuteSeconds + 5 && distFromCenter > 15) {
        // Priority C: Final minute -> contest Central Gem Mine!
        const angle = rng() * Math.PI * 2;
        const r = 6 + rng() * 8;
        bot.aiTargetX = center.x + Math.cos(angle) * r;
        bot.aiTargetZ = center.z + Math.sin(angle) * r;
        bot.aiDesiredTurbo = bot.boots > 1.0;
      } else {
        // Priority D: Farm nearest monster (or tree if bot has Leñador!)
        let bestTarget: { x: number; z: number } | null = null;
        let bestDist = Infinity;

        if (squadHasHero(bot, 'greg')) {
          for (const t of world.trees) {
            if (!t.alive) continue;
            if (fromCenter(t) > goalRadius || !safe(t)) continue;
            const d = Math.hypot(t.x - bot.x, t.z - bot.z);
            if (d < bestDist && d < 18) {
              bestDist = d;
              bestTarget = t;
            }
          }
        }

        for (const m of world.monsters) {
          if (!m.alive) continue;
          if (fromCenter(m) > goalRadius || !safe(m)) continue;
          // Avoid Mega Boss if squad is tiny
          if (m.kind === 'boss' && bot.units.length < 4) continue;
          const d = Math.hypot(m.x - bot.x, m.z - bot.z);
          if (d < bestDist) {
            bestDist = d;
            bestTarget = m;
          }
        }

        if (bestTarget) {
          bot.aiTargetX = bestTarget.x;
          bot.aiTargetZ = bestTarget.z;
        } else {
          const angle = rng() * Math.PI * 2;
          const r = Math.min(goalRadius, 12 + rng() * 18);
          bot.aiTargetX = center.x + Math.cos(angle) * r;
          bot.aiTargetZ = center.z + Math.sin(angle) * r;
        }
      }
    }
  }

  if (world.gardens?.some(s => s.kind === 'carrot' && s.usable(bot) && fromCenter(s) <= goalRadius &&
    Math.hypot(s.x-bot.x, s.z-bot.z) < 3)) return {moveX:0,moveZ:0,turbo:false,castSpell:false};

  // Check if we are already stopped near a monster or tree we are farming -> STOP to attack!
  for (const m of world.monsters) {
    if (!m.alive) continue;
    const d = Math.hypot(m.x - bot.x, m.z - bot.z);
    if (d <= attackR * 0.78 && Math.hypot(bot.aiTargetX - m.x, bot.aiTargetZ - m.z) < 2.2) {
      return {
        moveX: 0,
        moveZ: 0,
        turbo: m.kind === 'boss' && bot.boots > 0.6,
        castSpell: false,
      };
    }
  }

  if (squadHasHero(bot, 'greg')) {
    for (const t of world.trees) {
      if (!t.alive) continue;
      const d = Math.hypot(t.x - bot.x, t.z - bot.z);
      if (d <= attackR * 0.72 && Math.hypot(bot.aiTargetX - t.x, bot.aiTargetZ - t.z) < 2.2) {
        return { moveX: 0, moveZ: 0, turbo: false, castSpell: false };
      }
    }
  }

  // The circle keeps closing after a goal is chosen: bring old goals back inside.
  const goalDist = Math.hypot(bot.aiTargetX - center.x, bot.aiTargetZ - center.z);
  if (goalDist > goalRadius) {
    bot.aiTargetX = center.x + ((bot.aiTargetX - center.x) / goalDist) * goalRadius;
    bot.aiTargetZ = center.z + ((bot.aiTargetZ - center.z) / goalDist) * goalRadius;
  }

  const dx = bot.aiTargetX - bot.x;
  const dz = bot.aiTargetZ - bot.z;
  const dist = Math.hypot(dx, dz);
  if (dist < 1.2) {
    return { moveX: 0, moveZ: 0, turbo: false, castSpell: false };
  }
  return {
    moveX: dx / dist,
    moveZ: dz / dist,
    turbo: bot.aiDesiredTurbo && bot.boots > 0.4,
    castSpell: false,
    goal: { x: bot.aiTargetX, z: bot.aiTargetZ },
  };
}

export function chooseBotChestHero(bot: Squad, choices: string[], rng: () => number): string {
  // Competitive AI priority:
  // 1. Always complete a Fusion if available!
  for (const id of choices) {
    if (canPickTriggerFusion(bot, id)) return id;
  }
  // 2. Grab Epic powerhouse if offered
  for (const id of choices) {
    if (id === 'archerqueen' || id === 'barbarianking' || id === 'battlehealer') return id;
  }
  // 3. Grab Hog Rider / Goblin / Greg early
  if (bot.units.length <= 4) {
    for (const id of choices) {
      if (id === 'goblin' || id === 'greg' || id === 'hogrider') return id;
    }
  }
  // 4. Otherwise pick unit that builds toward a pair or random
  for (const id of choices) {
    if (bot.units.some((u) => u.heroId === id && !u.fused)) return id;
  }
  return choices[Math.floor(rng() * choices.length)];
}
