import * as THREE from 'three';
import rules from '../data/battleRules.json' with { type: 'json' };
import { AssetLibrary } from '../world/AssetLibrary';
import type { Squad } from './SquadSystem';

type Point = { x: number; z: number };
type Ring = Point & { unlock: number; mesh: THREE.Group };

export class PowerRings {
  readonly ground: Ring[] = [];
  private spawned = 0;
  private readonly origin: Point;

  constructor(private readonly root: THREE.Group, mine: Point,
    private readonly walkable: (x: number, z: number) => Point) {
    // Place the pickup at the foot of the mine, clear of the mine mesh.
    this.origin = walkable(mine.x, mine.z + 3.5);
    this.spawn(0);
  }

  private place(point: Point, unlock: number) {
    const mesh = new THREE.Group();
    const model = AssetLibrary.combatModel('gemRing')?.clone();
    if (model) {
      model.scale.setScalar(2.6);
      model.rotation.x = -Math.PI / 2;
      mesh.add(model);
    }
    mesh.position.set(point.x, 1.8, point.z);
    this.root.add(mesh);
    this.ground.push({x:point.x, z:point.z, mesh, unlock});
  }

  private spawn(now: number) {
    const before = this.spawned;
    while (this.spawned < rules.spawns.length && now >= rules.spawns[this.spawned]) {
      this.place(this.origin, 0);
      this.spawned++;
    }
    return before !== this.spawned;
  }

  untilNext(now: number, remaining: number) {
    const seconds = rules.spawns[this.spawned] - now;
    return seconds < remaining ? Math.max(0, Math.ceil(seconds)) : null;
  }

  // A casualty exposes one ring. A wiped squad must release its entire stack
  // before regular gem drops are calculated.
  drop(sq: Squad, casualties: number, now: number): number {
    const n = sq.units.length ? Math.min(casualties, sq.rings) : sq.rings;
    for (let i = 0; i < n; i++) {
      const angle = 2 * Math.PI * i / n;
      const r = n === 1 ? 0 : 1.6;
      this.place(this.walkable(sq.x + r * Math.cos(angle), sq.z + r * Math.sin(angle)), now + rules.delayMs / 1000);
    }
    sq.rings -= n;
    sq.gems -= n * rules.value;
    return n;
  }

  update(now: number, squads: Squad[], reduced: boolean, collect: (owner: Squad) => void) {
    const spawned = this.spawn(now);
    for (let i = this.ground.length - 1; i >= 0; i--) {
      const ring = this.ground[i];
      const locked = now < ring.unlock;
      ring.mesh.position.y = locked ? .85 : reduced ? 1.8 : 1.8 + .25 * Math.sin(now * 4);
      ring.mesh.rotation.y = reduced ? 0 : .6 * Math.sin(now * 2);
      if (locked) continue;
      let closest: Squad | undefined;
      let distance = 2.4 ** 2;
      for (const sq of squads) {
        if (!sq.alive) continue;
        const d = (sq.x - ring.x) ** 2 + (sq.z - ring.z) ** 2;
        if (d < distance) { closest = sq; distance = d; }
      }
      if (!closest) continue;
      closest.rings++;
      closest.gems += rules.value;
      this.root.remove(ring.mesh);
      this.ground.splice(i, 1);
      collect(closest);
    }
    return spawned;
  }

  target(player: Squad, squads: Squad[], safe: (p: Point) => boolean): Point | undefined {
    let best = Infinity, goal: Point | undefined;
    for (const item of [...this.ground, ...squads]) {
      if ('rings' in item && (!item.alive || !item.rings || item === player)) continue;
      if (!safe(item)) continue;
      const d = Math.hypot(item.x - player.x, item.z - player.z) + ('rings' in item ? 20 : 0);
      if (d < best) { best = d; goal = item; }
    }
    return goal;
  }
}
