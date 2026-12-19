import data from './monsterBook.json' with { type: 'json' };
import type { WorldThemeId } from '../world/SceneMapLoader';
import type { MonsterKind } from '../world/ProceduralModels';
import type { ModifierId } from './gameConfig';
import { WORLD_BOSS_META } from './bosses';

export type Species = keyof typeof data.groups;
export type Tallies = Partial<Record<Species, number>>;
export interface Quarry {
  id: Species;
  name: string;
  alias: string;
  kind: MonsterKind;
  world?: WorldThemeId;
  modifier?: ModifierId;
}
const bosses: Record<WorldThemeId, Species> = {
  grasslands:'TreeGemBoss', desert:'BabyDragon', beach:'Kaiju', citadel:'MegaKnight',
  snowpeak:'Yeti', lava:'Pekka', spooky:'KaijuSpooky',
};
export const book: Quarry[] = [
  { id:'Skeleton', name:'Esqueleto', kind:'skeleton', alias:'skeleton' },
  { id:'Guard', name:'Guardia', kind:'slime', alias:'monster_guard' },
  { id:'Bowler', name:'Lanzarrocas', kind:'bowler', alias:'monster_bowler' },
  { id:'MiniPekka', name:'Mini P.E.K.K.A.', kind:'minipekka', alias:'monster_minipekka' },
  { id:'Golem', name:'Gólem de gemas', kind:'golem', alias:'golem' },
  { id:'SneakyGoblin', name:'Duende saqueador', kind:'loot_goblin', alias:'monster_sneakygoblin', modifier:'loot_goblin_rush' },
  { id:'Pinata', name:'Piñata', kind:'pinata', alias:'pinata', modifier:'pinata_party' },
  ...(Object.keys(bosses) as WorldThemeId[]).map((world): Quarry => ({
    id: bosses[world], world, name: WORLD_BOSS_META[world].name.split(' ').slice(1).join(' '),
    kind:'boss', alias:WORLD_BOSS_META[world].alias, modifier:'gigantes_centro',
  })),
];

export function readTallies(raw?: Tallies): Tallies {
  const clean: Tallies = {};
  for (const {id} of book) {
    const n = raw?.[id];
    if (n && Number.isSafeInteger(n) && n > 0) clean[id] = n;
  }
  return clean;
}

// The first auto-complete step is discovery. Subsequent BustCharacter steps
// have independent counts, including the second one-kill step on big monsters.
export function milestone(id: Species, count: number) {
  const tiers = data.tiers[data.groups[id] as keyof typeof data.tiers];
  let level = 0, energy = 0, target = 0;
  for (const [needed, reward] of tiers) {
    target += needed;
    if (count < target) return {level, energy, target, reward};
    level++;
    energy += reward;
  }
  return {level, energy, target, reward:0};
}

export function settleBook(saved: Tallies, round: Tallies) {
  let energy = 0, kills = 0, levels = 0;
  for (const {id} of book) {
    const delta = round[id];
    if (!delta) continue;
    const count = saved[id] ?? 0;
    const before = milestone(id, count);
    saved[id] = count + delta;
    const after = milestone(id, count + delta);
    kills += delta;
    energy += after.energy - before.energy;
    levels += after.level - before.level;
  }
  return {energy, kills, levels};
}
