import * as THREE from 'three';
import { AssetLibrary } from './AssetLibrary';
import { bakeRigidModel, INSTANCED_DEPTH, instancedVariant } from './SkinMerge';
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
    const mesh = new THREE.InstancedMesh(geometry, instancedVariant(material), list.length);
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

// A faded material belongs to the same cache as its source. Only swap the material
// on this copy so a tree in front of the player never fades the rest of the forest.
const ghostMaterials = new WeakMap<THREE.Material, THREE.Material>();
const normalMaterials = new WeakMap<THREE.Mesh, THREE.Material>();
const transparent = new WeakSet<THREE.Object3D>();

export function revealPlayer(root: THREE.Object3D, occluding: boolean): void {
  if (transparent.has(root) === occluding) return;
  if (occluding) transparent.add(root);
  else transparent.delete(root);
  root.traverse(obj => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    if (!occluding) {
      const original = normalMaterials.get(mesh);
      if (original) mesh.material = original;
      return;
    }
    const original = mesh.material;
    if (original.transparent && original.opacity < .7) return;
    let ghost = ghostMaterials.get(original);
    if (!ghost) {
      ghost = original.clone();
      ghost.transparent = true;
      ghost.depthWrite = true;
      ghost.opacity = .18;
      ghost.side = THREE.FrontSide;
      ghostMaterials.set(original, ghost);
      original.addEventListener('dispose', ghost.dispose.bind(ghost));
    }
    normalMaterials.set(mesh, original);
    mesh.material = ghost;
  });
}

/** A single flat-shaded rock with a recessed band below the bevelled turf.
 * Vertex colours give it a shaded foot and rim without extra materials or textures. */
export function cliffGeometry(rockColor: string, topColor: string): THREE.BufferGeometry {
  const rock = new THREE.Color(rockColor);
  const turf = new THREE.Color(topColor);
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const point = (angle: number, radius: number, height: number, color: THREE.Color, light: number) => {
    positions.push(Math.sin(angle) * radius, height, Math.cos(angle) * radius);
    colors.push(color.r * light, color.g * light, color.b * light);
  };
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4;
    const b = (i + 1) * Math.PI / 4;
    const strip = (r0: number, h0: number, r1: number, h1: number, color: THREE.Color, lo: number, hi: number) => {
      const n = positions.length / 3;
      point(a, r0, h0, color, lo);
      point(b, r0, h0, color, lo);
      point(a, r1, h1, color, hi);
      point(b, r1, h1, color, hi);
      indices.push(n, n+1, n+2, n+2, n+1, n+3);
    };
    strip(.74, 0, .68, .68, rock, .58, 1.17);
    strip(.68, .68, .67, .78, rock, .87, .50);
    strip(.72, .78, .72, .91, turf, .52, .9);
    strip(.72, .91, .635, 1, turf, 1.20, 1.06);
    const n = positions.length / 3;
    point(a, .635, 1, turf, 1);
    point(b, .635, 1, turf, 1);
    point(0, 0, 1, turf, 1);
    indices.push(n, n+1, n+2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}
