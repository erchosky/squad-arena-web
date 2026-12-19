import { Group } from 'three';
import { staticModel } from '../world/StaticModels';

// Companion skins in skins.csv stop at Evo2, even if a hero can go further.
export function companionParts(hero: string, level: number, outfit?: string): string[] {
  const tier = Math.min(4, level);
  if (hero === 'nita') {
    if (outfit === 'skin_nitatoy') return ['bear_toy'];
    if (outfit === 'skin_nita_raccoon') return ['bear_raccoon'];
    return [tier === 2 ? 'nita_bear' : 'bear_' + tier];
  }
  if (hero === 'drt') return [tier === 2 ? 'megacrab' : 'megacrab_' + tier];
  if (hero === 'jessie') return [tier === 2 ? 'jessie_turret' : 'turret_' + tier, 'turretbase_' + tier];
  return [];
}

export function companionModel(parts: string[], height: number): Group | null {
  if (parts.length !== 2) return parts.length ? staticModel(parts[0], height) : null;
  const head = staticModel(parts[0], height * .71);
  const base = staticModel(parts[1], height * .4);
  if (!head || !base) return null;
  const turret = new Group();
  head.position.y = height * .29;
  turret.add(base, head);
  return turret;
}
