import chicks from '../data/chicks.json' with { type: 'json' };
import type { Squad } from './SquadSystem';
import { Group } from 'three';
import { BossMotion } from './BossAttack';
import { staticModel } from '../world/StaticModels';

export const companions = {
  nita: 'bear', jessie: 'turret', drt: 'megacrab', royaleking: 'recruit', witch: 'skeleton', chicken: 'chick',
} as const;
export type Companion = typeof companions[keyof typeof companions];
export type MinionKind = Companion | 'canon' | 'undead';

export function allyModel(hero: string, level: number, outfit?: string) {
  const kind = companions[hero as keyof typeof companions];
  if (!kind) return;
  if (kind === 'bear') {
    if (outfit === 'skin_nitatoy') return 'ally_bear_toy';
    if (outfit === 'skin_nita_raccoon') return 'ally_bear_raccoon';
  }
  if (kind === 'chick') return 'ally_chick';
  if (kind === 'recruit' || kind === 'skeleton') return 'ally_' + kind + (level >= 4 ? '_elite' : '');
  return 'ally_' + kind + '_' + Math.min(level, 4);
}

export function summonedModel(sq: Squad, kind: MinionKind) {
  if (!sq.isPlayer || kind === 'canon' || kind === 'undead') return;
  const caster = sq.units.find(u => companions[u.heroId as keyof typeof companions] === kind);
  if (caster) return allyModel(caster.heroId, caster.level, sq.outfits?.[caster.heroId]);
}

// One shared charge per squad so extra copies cannot bypass the brood limit.
export function brood(sq: Squad, dt: number) {
  const chicken = sq.units.find(u => u.heroId === 'chicken' && u.level >= chicks.tiers[0].level);
  if (!chicken) {
    sq.chickTimer = 0;
    return;
  }
  const tier = chicken.level >= chicks.tiers[1].level ? chicks.tiers[1] : chicks.tiers[0];
  sq.chickTimer += dt;
  if (sq.chickTimer < tier.seconds) return;
  sq.chickTimer %= tier.seconds;
  return { limit: tier.limit, count: sq.units.some(u => u.heroId === 'chicken' && u.fused) ? tier.fused : tier.count };
}


export function allyMotion(alias: string, size: number) {
  const turret = alias.startsWith('ally_turret_');
  const motion = BossMotion.create(alias, turret ? size * .71 : size);
  if (!motion) return;
  motion.body.userData.modelAlias = alias;
  if (turret) {
    const base = staticModel('turretbase_' + alias.slice(-1), size * .4);
    if (!base) return;
    const gun = motion.body;
    gun.position.y = size * .29;
    const mount = new Group();
    mount.add(base, gun);
    return { motion, body: mount };
  }
  return { motion, body: motion.body };
}
