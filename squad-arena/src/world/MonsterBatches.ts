import * as THREE from 'three';
import { InstancePool } from './InstancePool';

type Part = { local: THREE.Matrix4; pool: InstancePool };
type Actor = { root: THREE.Group; parts: Part[]; height: number; casts: boolean };
type InView = (x: number, y: number, z: number, radius: number) => boolean;

/** Camp enemies keep their individual simulation transforms. Their rigid models and
 * contact shadows are drawn once per shared primitive instead of once per enemy. */
export class MonsterBatches {
  private readonly actors: Actor[] = [];
  private readonly pools = new Map<string, InstancePool>();
  private readonly matrix = new THREE.Matrix4();

  constructor(private readonly parent: THREE.Group) {}

  register(root: THREE.Group): boolean {
    const [shadow, model] = root.children;
    // Keep procedural fallbacks, bosses and large enemies on the normal scene path.
    if (!model?.userData.assetLibraryClone || model.scale.y > 2.4 || !model.children.length) return false;
    const parts: Part[] = [];
    let casts = false;
    const add = (mesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material>, parent?: THREE.Matrix4) => {
      const key = mesh.geometry.id + '/' + mesh.material.uuid + '/' + Number(mesh.castShadow);
      let pool = this.pools.get(key);
      if (!pool) {
        pool = new InstancePool(this.parent, mesh.geometry, mesh.material, {
          castShadow: mesh.castShadow, receiveShadow: mesh.receiveShadow,
        });
        this.pools.set(key, pool);
      }
      mesh.updateMatrix();
      parts.push({ local: parent ? parent.clone().multiply(mesh.matrix) : mesh.matrix, pool });
      casts ||= mesh.castShadow;
    };
    add(shadow as THREE.Mesh<THREE.BufferGeometry, THREE.Material>);
    model.updateMatrix();
    for (const part of model.children) add(part as THREE.Mesh<THREE.BufferGeometry, THREE.Material>, model.matrix);
    this.actors.push({ root, parts, height: model.scale.y, casts });
    return true;
  }

  /** Stops drawing an actor that left the battle for good (summoned allies). */
  release(root: THREE.Object3D): boolean {
    const i = this.actors.findIndex((a) => a.root === root);
    if (i < 0) return false;
    this.actors.splice(i, 1);
    return true;
  }

  sync(inView: InView): void {
    for (const pool of this.pools.values()) pool.begin();
    for (const { root, parts, height, casts } of this.actors) {
      if (!root.visible) continue;
      const { x, y, z } = root.position;
      // Preserve silhouettes just offscreen whose projected shadows reach the camera.
      if (!inView(x, y + height * .5, z, height * .95)
        && !(casts && inView(x - height * .23, 0, z - height * .27, height * .94))) continue;
      root.updateMatrix();
      for (const part of parts) part.pool.push(this.matrix.multiplyMatrices(root.matrix, part.local));
    }
    for (const pool of this.pools.values()) pool.end();
  }
}
