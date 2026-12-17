import * as THREE from 'three';
import { AssetLibrary } from './AssetLibrary';
import { bakeRigidModel, INSTANCED_DEPTH } from './SkinMerge';
import { inTheWind } from './Ambient';

const templates = new Map<string, THREE.Group>();

// Props, monsters and chests move as rigid objects. Capture just the indexed vertices of their
// resting pose once, keeping the animated hero rig and the original GLB untouched.
export function staticModel(alias: string, height: number): THREE.Group | null {
  let template = templates.get(alias);
  if (!template) {
    const source = AssetLibrary.instantiate(alias, 1);
    if (!source) return null;
    template = new THREE.Group();
    template.userData.assetLibraryClone = true;
    for (const { geometry, material } of bakeRigidModel(source.root)) {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = alias;
      mesh.castShadow = mesh.receiveShadow = true;
      template.add(mesh);
    }
    templates.set(alias, template);
  }
  const model = template.clone();
  model.scale.setScalar(height);
  return model;
}

/** One instanced batch per map cell, so offscreen cells still get culled. */
export function instanceInCells(
  group: THREE.Group, geometry: THREE.BufferGeometry, material: THREE.Material, matrices: THREE.Matrix4[],
  opts: { cell?: number; castShadow?: boolean; assetOwned?: boolean } = {},
): void {
  const size = opts.cell ?? 12;
  const cells = new Map<string, THREE.Matrix4[]>();
  for (const m of matrices) {
    const key = Math.floor(m.elements[12] / size) + ',' + Math.floor(m.elements[14] / size);
    const list = cells.get(key);
    if (list) list.push(m);
    else cells.set(key, [m]);
  }
  for (const list of cells.values()) {
    const mesh = new THREE.InstancedMesh(geometry, material, list.length);
    if (opts.assetOwned) mesh.userData.assetLibraryClone = true;
    mesh.castShadow = opts.castShadow === true;
    mesh.customDepthMaterial = INSTANCED_DEPTH;
    mesh.receiveShadow = true;
    list.forEach((m, i) => mesh.setMatrixAt(i, m));
    group.add(mesh);
  }
}

export interface PropPlacement { alias: string; size: number; x: number; y?: number; z: number; rot?: number }

/** Static scenery that never changes: every copy of a model in a map cell shares one draw call per material. */
export function placeProps(group: THREE.Group, props: PropPlacement[], opts: { cell?: number; castShadow?: boolean; wind?: boolean } = {}): void {
  const byAlias = new Map<string, PropPlacement[]>();
  for (const p of props) {
    const list = byAlias.get(p.alias);
    if (list) list.push(p);
    else byAlias.set(p.alias, [p]);
  }
  for (const [alias, list] of byAlias) {
    const source = staticModel(alias, 1);
    if (!source) continue;
    const matrices = list.map((p) => new THREE.Matrix4()
      .makeRotationY(p.rot ?? 0).scale(new THREE.Vector3(p.size, p.size, p.size)).setPosition(p.x, p.y ?? 0, p.z));
    for (const part of source.children as THREE.Mesh[]) {
      const material = part.material as THREE.Material;
      instanceInCells(group, part.geometry, opts.wind ? inTheWind(material) : material, matrices,
        { cell: opts.cell ?? 22, castShadow: opts.castShadow ?? true, assetOwned: true });
    }
  }
}

/** What grows in the tall-grass tiles is ice or fire pots in some worlds: only plants sway. */
const LEAFY = new Set(['world_bush', 'world_highgrass', 'desert_bush', 'beach_bamboo']);

// Split foliage into small batches so offscreen patches still get culled.
export function plantPatches(group: THREE.Group, alias: string, size: number, positions: THREE.Vector3[]): void {
  // ground contact already baked, so no shadow pass
  placeProps(group, positions.map((p) => ({
    alias, size, x: p.x, y: p.y, z: p.z, rot: Math.sin(p.x*45 + p.z*17) * .32,
  })), { cell: 12, castShadow: false, wind: LEAFY.has(alias) });
}
