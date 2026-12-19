import * as THREE from 'three';
import { markOwned } from '../utils/dispose';
import { AssetLibrary } from '../world/AssetLibrary';
import { TILE_SIZE, tileToWorld, type ParsedWorldMap } from '../world/SceneMapLoader';
import type { Navigator } from './Navigator';
import type { Squad } from './SquadSystem';

type Point = { x: number; z: number };
type Site = Point & { cell: number; radius: number; clear: boolean };
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
const DIG_RADIUS = 2.4;
const BONUS_TIME = 20;
export const TREASURES = ['goldenHeart', 'gemRing', 'fusionKey'] as const;
export type DigReward = { item: typeof TREASURES[number]; bonus: boolean; at: Point };

export class TreasureRoute {
  found = 0;
  fast = 0;
  progress = 0;
  seconds = BONUS_TIME;
  target: Site | null = null;
  readonly visited: Site[] = [];

  constructor(private readonly sites: Site[], private readonly nav: Navigator, private readonly rng: () => number) {}

  locate(squad: Squad, radius: number): void {
    // All squads get similar travel distances even on maps split by rivers.
    const steps = this.nav.distancesFrom(squad.x, squad.z);
    const limit = Math.max(6, Math.min(radius - 7, [52, 34, 17][this.found]));
    let best = Infinity;
    for (const site of this.sites) {
      if (site.radius > limit || this.visited.includes(site) || steps[site.cell] < 2) continue;
      const travel = steps[site.cell] * TILE_SIZE;
      const score = Math.abs(travel - [18, 24, 26][this.found]) + this.rng() * 9
        + (site.clear ? 0 : 25) + Math.max(0, 12 - dist(squad, site)) * 3
        + this.visited.reduce((sum, p) => sum + Math.max(0, 12 - dist(site, p)), 0);
      if (score < best) { best = score; this.target = site; }
    }
  }

  update(squad: Squad, radius: number, dt: number): DigReward | null {
    if (!this.target || !squad.alive) return null;
    // Keep earned progress and the original bonus deadline if the storm swallows a site.
    if (this.target.radius > radius - DIG_RADIUS) this.locate(squad, radius);
    this.seconds = Math.max(0, this.seconds - dt);
    if (squad.isMoving || squad.inVines || dist(squad, this.target) > DIG_RADIUS) {
      this.progress = Math.max(0, this.progress - dt * 1.6);
      return null;
    }
    this.progress += dt / 1.2;
    if (this.progress < 1) return null;
    const reward = { item: TREASURES[this.found], bonus: this.seconds > 0, at: this.target };
    this.visited.push(this.target);
    this.target = null;
    this.found++;
    if (reward.bonus) this.fast++;
    this.progress = 0;
    this.seconds = BONUS_TIME;
    if (this.found < TREASURES.length) this.locate(squad, radius);
    return reward;
  }
}

/** Computed once for the whole match. Avoid bridges, chests and the mine itself. */
export function digSites(map: ParsedWorldMap, obstacles: Point[]): Site[] {
  const sites: Site[] = [];
  for (let y = 1; y < map.height - 1; y++) {
    for (let x = 1; x < map.width - 1; x++) {
      if (!map.walkable[y][x] || map.waterGrid[y][x] || map.trapGrid[y][x]) continue;
      const p = tileToWorld(x, y, map.width, map.height);
      const radius = dist(p, map.minePos);
      if (radius < 3.8 || radius > 52 || obstacles.some(o => dist(p, o) < 3)) continue;
      const clear = map.walkable[y-1][x] && map.walkable[y+1][x] && map.walkable[y][x-1]
        && map.walkable[y][x+1] && !map.tallGrass[y][x] && !obstacles.some(o => dist(p, o) < 5);
      sites.push({ ...p, radius, clear, cell: y * map.width + x });
    }
  }
  return sites;
}

/** Only the local squad sees its map. Reuse its meshes for all three digs. */
export class TreasureMarker extends THREE.Group {
  private readonly sign = new THREE.Group();
  private readonly cross = AssetLibrary.combatModel('treasureCross')?.clone();
  private readonly ring = new THREE.Mesh(markOwned(new THREE.RingGeometry(DIG_RADIUS - .18, DIG_RADIUS, 56)),
    markOwned(new THREE.MeshBasicMaterial({ color: 0xffdc46, side: THREE.DoubleSide })));
  private readonly prize = new THREE.Group();
  private remaining = 0;

  constructor() {
    super();
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = .12;
    this.add(this.ring, this.sign, this.prize);
    if (this.cross) {
      this.cross.rotation.x = -Math.PI / 2;
      this.cross.position.y = .14;
      this.cross.scale.setScalar(3.2);
      this.add(this.cross);
    }
    for (const id of ['treasureMap', 'blueTimer']) {
      const m = AssetLibrary.combatModel(id)?.clone();
      if (!m) continue;
      m.rotation.x = -Math.PI / 2;
      m.scale.setScalar(id === 'treasureMap' ? 2.2 : 1.65);
      this.sign.add(m);
    }
  }

  sync(route: TreasureRoute, elapsed: number, dt: number, reward: DigReward | null): void {
    if (reward) {
      this.remaining = 1.35;
      this.prize.clear();
      const mesh = AssetLibrary.combatModel(reward.item)?.clone();
      if (mesh) {
        mesh.rotation.x = -Math.PI / 2;
        mesh.scale.setScalar(2.4);
        this.prize.add(mesh);
      }
      this.prize.position.set(reward.at.x, 0, reward.at.z);
    }
    this.remaining = Math.max(0, this.remaining - dt);
    this.prize.visible = this.remaining > 0;
    if (this.prize.visible) {
      const t = 1 - this.remaining / 1.35;
      this.prize.position.y = 1 + 6 * (2 * t - t * t);
      this.prize.rotation.y = Math.sin(t * Math.PI * 2) * .55;
      this.prize.scale.setScalar(Math.min(1, this.remaining * 4));
    }
    this.sign.visible = this.ring.visible = !!route.target;
    if (this.cross) this.cross.visible = !!route.target;
    if (!route.target) return;
    const { x, z } = route.target;
    this.ring.position.set(x, .12, z);
    this.ring.material.color.setHex(route.progress ? 0x52ffb6 : 0xffdc46);
    this.cross?.position.set(x, .14, z);
    this.sign.position.set(x, 2.7 + .25 * Math.sin(elapsed * 3), z);
    this.sign.rotation.set(-.6, Math.sin(elapsed * 2) * .38, 0);
    for (const m of this.sign.children) m.visible = (m.name === 'blueTimer') === (route.progress > 0);
  }
}
