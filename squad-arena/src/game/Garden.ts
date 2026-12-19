import * as THREE from 'three';
import { AssetLibrary } from '../world/AssetLibrary';
import { isWalkableWorldPos, type ParsedWorldMap } from '../world/SceneMapLoader';
import type { Squad } from './SquadSystem';

type Point = { x: number; z: number };
type Kind = 'hive' | 'carrot';
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
export const specialists = ['mavis', 'bea', 'pam'];
export const tips: Record<string, string> = {
  mavis: 'Párate en el huerto',
  bea: 'Recoge colmenas',
  pam: 'Abre cofres para curarte',
};

// Shared geometry in combat.glb is centred and Z-up, including the rig's resting pose.
export function gardenProp(name: string, size: number, height: number) {
  const group = new THREE.Group();
  const part = AssetLibrary.combatModel(name)?.clone();
  if (part) {
    part.rotation.x = -Math.PI / 2;
    part.scale.setScalar(size);
    part.position.y = height;
    group.add(part);
  }
  return group;
}

export function beeLimit(sq: Squad) {
  return Math.min(12, sq.units.reduce((n, u) => n + (u.heroId === 'bea'
    ? (u.level >= 2 ? 3 : 2) * (u.fused ? 2 : 1) : 0), 0));
}

export class GardenSite {
  readonly mesh = new THREE.Group();
  readonly x: number;
  readonly z: number;
  readonly produce: THREE.Group[] = [];
  cooldown = 0;
  remaining = 3;
  elapsed = 0;
  picker?: Squad;

  constructor(p: Point, readonly kind: Kind, index: number) {
    this.x = p.x;
    this.z = p.z;
    this.mesh.position.set(p.x, 0, p.z);
    if (kind === 'hive') {
      this.mesh.add(gardenProp('beeHive', 1.65, 0));
    } else {
      this.mesh.add(gardenProp(['garden', 'farm2', 'farm3'][index % 3], 3.4, .14));
      for (let i = 0; i < 3; i++) {
        const root = gardenProp('carrotLeaves', 1.55, .68);
        root.position.set((i - 1) * .93, .12, i === 1 ? -.56 : .48);
        root.rotation.z = (1 - i) * .24;
        this.produce.push(root);
        this.mesh.add(root);
      }
    }
  }

  usable(s: Squad) {
    return this.cooldown <= 0 && (this.kind === 'hive'
      ? s.bees < beeLimit(s) : s.units.some(u => u.heroId === 'mavis'));
  }

  // Only the nearest eligible squad can claim the next carrot or hive. Moving cancels the pull.
  step(squads: Squad[], dt: number, time: number, reduced: boolean): Squad | undefined {
    if (this.cooldown > 0) {
      this.cooldown = Math.max(0, this.cooldown - dt);
      if (this.cooldown) return;
      this.mesh.visible = true;
      this.remaining = 3;
      for (const root of this.produce) root.visible = true;
    }
    const hive = this.kind === 'hive';
    if (hive) {
      this.mesh.position.y = reduced ? 1 : 1 + .18 * Math.sin(time * 3 + this.x);
      this.mesh.rotation.y = reduced ? 0 : .35 * Math.sin(time * 2);
    }
    let nearest: Squad | undefined;
    let best = hive ? 2.45 : 3.35;
    for (const s of squads) {
      if (!s.alive || s.inVines || (!hive && s.isMoving)) continue;
      const d = distance(s, this);
      if (d < best && this.usable(s)) { best = d; nearest = s; }
    }
    if (nearest !== this.picker) this.elapsed = 0;
    this.picker = nearest;
    const carrot = this.produce[this.remaining - 1];
    if (carrot) carrot.position.y = reduced ? .12 : .12 + this.elapsed * .85;
    if (!nearest) return;
    if (!hive) {
      this.elapsed += dt;
      const fused = nearest.units.some(u => u.heroId === 'mavis' && u.fused);
      if (this.elapsed < (fused ? .22 : .4)) return;
      this.elapsed = 0;
      carrot.visible = false;
      carrot.position.y = .12;
      this.remaining--;
    }
    if (hive || !this.remaining) {
      this.cooldown = hive ? 18 : 24;
      this.picker = undefined;
      this.mesh.visible = !hive;
    }
    return nearest;
  }
}

// Spread pairs around the starting lanes and the mine without changing the map RNG.
export function plant(map: ParsedWorldMap, squads: Squad[], obstacles: Point[], kinds: Kind[]) {
  const sites: GardenSite[] = [];
  const anchors = [...squads, map.minePos];
  const slots = [...map.outerSpawns, ...map.innerSpawns];
  for (const anchor of anchors) {
    const near = slots.filter(p => distance(p, anchor) < 21).sort((a,b) => distance(a, anchor) - distance(b, anchor));
    for (const kind of kinds) {
      const spot = near.find(p => anchors.every(a => distance(p, a) > 5)
        && sites.every(a => distance(p, a) > 5) && obstacles.every(a => distance(p, a) > 3.2)
        && isWalkableWorldPos(map, p.x, p.z)
        && (kind === 'hive' || [[1,1],[1,-1],[-1,1],[-1,-1]].every(([dx,dz]) => isWalkableWorldPos(map,p.x+dx,p.z+dz))));
      if (spot) sites.push(new GardenSite(spot,kind,sites.length));
    }
  }
  return sites;
}

// loot_drops.csv, Carrot and CarrotPatch. Return coins followed by gems.
export function harvest(rng: () => number, last: boolean, level: number) {
  const r = rng() * 25;
  let coins = r < 6 ? 3 : r < 22 ? 2 : 1;
  let gems = r < 6 ? 0 : r < 14 ? 1 : r < 22 ? 0 : 2;
  if (last && level >= 2) {
    const extra = rng();
    if (level >= 4) {
      coins += extra < 16/19 ? 2 : 1;
      gems += extra < 8/19 ? 1 : extra < 16/19 ? 0 : 2;
    } else if (extra < .7) coins++;
    else gems++;
  }
  return {coins, gems};
}
