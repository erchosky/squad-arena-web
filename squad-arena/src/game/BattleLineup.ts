import { HERO_BY_ID, HERO_ROSTER, type HeroRarity } from '../data/heroes';
import { APK_CHESTS, APK_GLOBALS } from '../data/apkLogicData';
import type { PlayerProfile } from '../data/gameConfig';
import type { Squad } from './SquadSystem';

export const rarities = ['common', 'rare', 'epic'] as const;

// A completed battle advances the window. Opening menus or restarting cannot change the draw.
export function battleLineup(profile: Pick<PlayerProfile, 'activeLineup' | 'matchesPlayed'>): string[] {
  const active = [...new Set(profile.activeLineup)].filter(id => HERO_BY_ID[id]);
  if (active.length < 3) return HERO_ROSTER.slice(0, 6).map(h => h.id);
  const selected: string[] = [];
  for (const rarity of rarities) {
    const pool = active.filter(id => HERO_BY_ID[id].rarity === rarity);
    const start = pool.length > 5 ? (profile.matchesPlayed * 5) % pool.length : 0;
    for (let i = 0; i < Math.min(5, pool.length); i++) selected.push(pool[(start + i) % pool.length]);
  }
  // Keep a full redraw possible with a custom single-rarity deck.
  if (selected.length < 6) selected.push(...active.filter(id => !selected.includes(id)).slice(0, 6 - selected.length));
  return selected;
}

export function drawCards(pool: string[], squad: Squad, rarity: HeroRarity, rng: () => number,
  excluded = new Set<string>(), starter = false): string[] {
  const available = pool.filter(id => !excluded.has(id));
  const picks: string[] = [];
  // Resolve the guaranteed third slot first so a small deck cannot spend its only rare early.
  for (const slot of [2, 0, 1]) {
    const w = APK_CHESTS[rarity].slotWeights[slot];
    const roll = rng() * (w.common + w.rare + w.epic);
    const target = starter ? 'common' : roll < w.common ? 'common' : roll < w.common + w.rare ? 'rare' : 'epic';
    const same = available.filter(id => HERO_BY_ID[id].rarity === target);
    const candidates = same.length ? same : available;
    const weights = candidates.map(id => {
      const copies = squad.units.filter(u => u.heroId === id && !u.fused).length;
      return 1 + Math.min(copies, APK_GLOBALS.extraOddsLimit) * APK_GLOBALS.extraOddsPerCopy;
    });
    let cursor = rng() * weights.reduce((sum, weight) => sum + weight, 0);
    const chosen = candidates[weights.findIndex(weight => (cursor -= weight) < 0)];
    picks[slot] = chosen;
    available.splice(available.indexOf(chosen), 1);
  }
  return picks;
}
