import { isFood } from './Feast';
import * as THREE from 'three';
import { InstancePool } from '../world/InstancePool';
import { lootParts, type LootKind } from '../world/ProceduralModels';

interface LootView {
  kind: LootKind;
  spellId?: string;
  x: number;
  y: number;
  z: number;
  age: number;
  phase: number;
}

const matrix = new THREE.Matrix4();
const spin = new THREE.Quaternion();
const scale = new THREE.Vector3();
const position = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
/** Pickups lean back so that the high camera sees their face, not their edge. */
const LEAN = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.5);

/** All the coins, gems, hearts… on the ground: one draw call per kind instead of one per piece. */
export class LootRenderer {
  readonly group = new THREE.Group();
  private readonly pools = new Map<string, { base: THREE.Matrix4; pool: InstancePool }[]>();

  private poolsFor(kind: LootKind, color?: string, spellId?: string): { base: THREE.Matrix4; pool: InstancePool }[] {
    const key = kind === 'spell' ? kind + spellId : kind;
    let list = this.pools.get(key);
    if (!list) {
      list = lootParts(kind, color, spellId).map(({ geometry, material, base }) => ({
        base,
        pool: new InstancePool(this.group, geometry, material, {
          capacity: kind === 'coin' || kind === 'gem' ? 96 : 12,
          castShadow: true,
        }),
      }));
      this.pools.set(key, list);
    }
    return list;
  }

  /** Creates the pools up front so the first drop of a match does not compile anything. */
  warm(): void {
    for (const kind of ['coin', 'gem', 'key', 'fusionKey', 'heart', 'boot'] as const) this.poolsFor(kind);
  }

  sync(
    loot: readonly LootView[],
    elapsed: number,
    visible: (x: number, y: number, z: number, radius: number) => boolean,
    spellColor: (id: string) => string,
    lifetime: (kind: LootKind) => number,
  ): void {
    for (const list of this.pools.values()) for (const { pool } of list) pool.begin();
    for (const l of loot) {
      if (!visible(l.x, l.y, l.z, 1.6)) continue;
      const left = lifetime(l.kind) - l.age;
      // Pop in when it drops, shrink away just before it expires.
      const size = Math.min(1, 0.35 + l.age * 5) * THREE.MathUtils.clamp(left / 0.35, 0, 1);
      if (size <= 0) continue;
      position.set(l.x, l.y + Math.sin(elapsed * 4.5 + l.phase) * 0.14, l.z);
      // Keep embossed icons facing the camera so the player can identify the spell before pickup.
      const badge = isFood(l.kind) || l.kind === 'spell' || l.kind === 'key' || l.kind === 'fusionKey' || l.kind === 'heart';
      const angle = badge ? 0.48 * Math.sin(l.phase + elapsed * 2.4) : l.phase + elapsed * 2.8;
      spin.setFromAxisAngle(UP, angle).premultiply(LEAN);
      if (badge) position.y += 0.32;
      matrix.compose(position, spin, scale.setScalar(size));
      for (const { base, pool } of this.poolsFor(l.kind, l.spellId ? spellColor(l.spellId) : undefined, l.spellId)) {
        pool.push(scratch.multiplyMatrices(matrix, base));
      }
    }
    for (const list of this.pools.values()) for (const { pool } of list) pool.end();
  }

  /** One copy of every pickup, only to compile and upload them ahead of time. */
  prime(): void {
    for (const list of this.pools.values()) {
      for (const { pool, base } of list) {
        pool.begin();
        pool.push(base);
        pool.end();
      }
    }
  }

  clear(): void {
    for (const list of this.pools.values()) for (const { pool } of list) pool.clear();
  }
}

const scratch = new THREE.Matrix4();
