import * as THREE from 'three';

/**
 * three.js shares one depth material between every shadow caster and looks its program up again each time
 * the kind of object changes. One material per kind keeps the shadow pass from doing that all the time.
 */
export const SKINNED_DEPTH = new THREE.MeshDepthMaterial();
export const INSTANCED_DEPTH = new THREE.MeshDepthMaterial();

const instancedCopies = new WeakMap<THREE.Material, THREE.Material>();

/**
 * The same holds for colour materials: one drawn by plain and by instanced meshes in the same frame gets its
 * shader looked up again at every switch. Instanced meshes get their own copy, which shares the textures.
 */
export function instancedVariant<T extends THREE.Material>(material: T): T {
  let copy = instancedCopies.get(material) as T | undefined;
  if (!copy) {
    copy = material.clone() as T;
    copy.onBeforeCompile = material.onBeforeCompile;
    copy.customProgramCacheKey = material.customProgramCacheKey;
    material.addEventListener('dispose', () => copy!.dispose());
    instancedCopies.set(material, copy);
  }
  return copy;
}

type Source = { mesh: THREE.Mesh; material: THREE.Material };

/** Materials that look the same can share a draw call even when the GLB lists them separately. */
export function materialKey(m: THREE.Material): string {
  const s = m as THREE.MeshStandardMaterial;
  if (!s.isMeshStandardMaterial) return m.uuid;
  const maps = [s.map, s.normalMap, s.emissiveMap, s.roughnessMap, s.metalnessMap, s.aoMap, s.alphaMap]
    .map((t) => (t ? `${t.source.uuid}/${t.offset.toArray()}/${t.repeat.toArray()}/${t.rotation}/${t.channel}` : '-'));
  return [
    s.type, maps.join('|'), s.color.getHex(), s.emissive.getHex(), s.emissiveIntensity, s.roughness, s.metalness,
    s.side, s.transparent, s.opacity, s.alphaTest, s.depthWrite, s.vertexColors, s.flatShading,
  ].join(';');
}

const ATTRIBUTES = [
  ['position', 3], ['normal', 3], ['uv', 2], ['uv1', 2], ['color', 4], ['tangent', 4],
] as const;

/**
 * PERF: the converted heroes come split into up to 16 skinned primitives, each with its own skeleton,
 * so one hero cost up to 32 draw calls and 16 bone textures per frame. This rewrites the model as one
 * SkinnedMesh per material, all driven by a single shared skeleton, with the same world positions:
 *   world = Σ weight · bone.matrixWorld · boneInverse · bindMatrix · vertex
 * Every distinct (bone, inverse·bind) pair becomes one entry of the shared skeleton. Rigid parts are
 * skinned to their own node. Nodes that no longer drive anything are pruned.
 */
export function mergeSkinnedModel(root: THREE.Object3D, sphere: THREE.Sphere): void {
  root.updateMatrixWorld(true);
  const groups = new Map<string, Source[]>();
  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
  if (!meshes.some((m) => (m as THREE.SkinnedMesh).isSkinnedMesh)) return;
  if (meshes.some((m) => Array.isArray(m.material) || m.morphTargetInfluences?.length)) return;

  const visible = new Set<THREE.Object3D>();
  root.traverseVisible((o) => visible.add(o));
  for (const mesh of meshes) {
    if (!visible.has(mesh)) continue;
    const material = mesh.material as THREE.Material;
    const key = materialKey(material);
    const list = groups.get(key);
    if (list) list.push({ mesh, material });
    else groups.set(key, [{ mesh, material }]);
  }

  const bones: THREE.Object3D[] = [];
  const inverses: THREE.Matrix4[] = [];
  const slots = new Map<THREE.Object3D, number[]>();
  const slotFor = (bone: THREE.Object3D, inverse: THREE.Matrix4): number => {
    let known = slots.get(bone);
    if (!known) slots.set(bone, known = []);
    for (const i of known) {
      if (inverses[i].elements.every((v, k) => Math.abs(v - inverse.elements[k]) < 1e-5)) return i;
    }
    bones.push(bone);
    inverses.push(inverse);
    known.push(bones.length - 1);
    return bones.length - 1;
  };

  const merged: THREE.SkinnedMesh[] = [];
  for (const sources of groups.values()) {
    const chunks = sources.map(({ mesh }) => {
      const geo = mesh.geometry;
      const index = geo.index;
      const count = index?.count ?? geo.attributes.position.count;
      // Primitives of one GLB share big vertex buffers: keep only the vertices this one draws.
      const remap = new Map<number, number>();
      const used: number[] = [];
      const indices = new Array<number>(count);
      for (let i = 0; i < count; i++) {
        const v = index ? index.getX(i) : i;
        let n = remap.get(v);
        if (n === undefined) { n = used.length; used.push(v); remap.set(v, n); }
        indices[i] = n;
      }
      return { mesh, geo, used, indices };
    });
    const vertices = chunks.reduce((n, c) => n + c.used.length, 0);
    const geometry = new THREE.BufferGeometry();
    for (const [name, size] of ATTRIBUTES) {
      if (!chunks.some((c) => c.geo.attributes[name])) continue;
      const out = new Float32Array(vertices * size).fill(name === 'color' ? 1 : 0);
      let at = 0;
      for (const { geo, used } of chunks) {
        const attr = geo.attributes[name];
        for (const v of used) {
          if (attr) for (let k = 0; k < Math.min(size, attr.itemSize); k++) out[at + k] = attr.getComponent(v, k);
          if (name === 'normal') {
            const len = Math.hypot(out[at], out[at + 1], out[at + 2]) || 1;
            out[at] /= len; out[at + 1] /= len; out[at + 2] /= len;
          }
          at += size;
        }
      }
      geometry.setAttribute(name, new THREE.BufferAttribute(out, size));
    }
    const skinIndex = new Uint16Array(vertices * 4);
    const skinWeight = new Float32Array(vertices * 4);
    const indices: number[] = [];
    let base = 0;
    for (const { mesh, geo, used, indices: own } of chunks) {
      const sm = mesh as THREE.SkinnedMesh;
      const slotOf = new Map<number, number>();
      const rigid = !sm.isSkinnedMesh || !geo.attributes.skinIndex;
      const rigidSlot = rigid ? slotFor(mesh, new THREE.Matrix4()) : 0;
      used.forEach((v, n) => {
        const at = (base + n) * 4;
        if (rigid) { skinIndex[at] = rigidSlot; skinWeight[at] = 1; return; }
        let total = 0;
        for (let k = 0; k < 4; k++) {
          const w = geo.attributes.skinWeight.getComponent(v, k);
          if (w <= 0) continue;
          const joint = geo.attributes.skinIndex.getComponent(v, k);
          let slot = slotOf.get(joint);
          if (slot === undefined) {
            slot = slotFor(sm.skeleton.bones[joint], sm.skeleton.boneInverses[joint].clone().multiply(sm.bindMatrix));
            slotOf.set(joint, slot);
          }
          skinIndex[at + k] = slot;
          skinWeight[at + k] = w;
          total += w;
        }
        if (total > 0) for (let k = 0; k < 4; k++) skinWeight[at + k] /= total;
        else skinWeight[at] = 1;
      });
      for (const i of own) indices.push(base + i);
      base += used.length;
    }
    geometry.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndex, 4));
    geometry.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));
    geometry.setIndex(indices);
    geometry.boundingSphere = sphere.clone();

    const mesh = new THREE.SkinnedMesh(geometry, sources[0].material);
    mesh.name = sources[0].mesh.name;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.boundingSphere = sphere.clone();
    merged.push(mesh);
  }

  // Swap the original meshes for plain nodes, then drop whatever no longer drives a vertex.
  const replaced = new Map<THREE.Object3D, THREE.Object3D>();
  for (const mesh of meshes) {
    const node = new THREE.Object3D();
    node.name = mesh.name;
    node.position.copy(mesh.position);
    node.quaternion.copy(mesh.quaternion);
    node.scale.copy(mesh.scale);
    const parent = mesh.parent!;
    parent.add(node);
    for (const child of [...mesh.children]) node.add(child);
    parent.remove(mesh);
    replaced.set(mesh, node);
  }
  const drivers = bones.map((b) => replaced.get(b) ?? b) as THREE.Bone[];
  const needed = new Set<THREE.Object3D>();
  for (const b of drivers) for (let o: THREE.Object3D | null = b; o && !needed.has(o); o = o.parent) needed.add(o);
  const prune = (o: THREE.Object3D) => {
    for (const child of [...o.children]) {
      if (needed.has(child)) prune(child);
      else o.remove(child);
    }
  };
  prune(root);

  const skeleton = new THREE.Skeleton(drivers, inverses);
  const identity = new THREE.Matrix4();
  for (const mesh of merged) {
    root.add(mesh);
    mesh.bind(skeleton, identity);
  }
  // The renderer walks every visible node twice per frame. Bones never draw anything, so hide their branch.
  for (const child of root.children) if (!merged.includes(child as THREE.SkinnedMesh)) child.visible = false;
  root.updateMatrixWorld(true);
}

const noop = () => {};

/** parent · local for affine matrices (last row 0 0 0 1), written into `out`. */
function multiplyAffine(a: number[], b: number[], out: number[]): void {
  const a0 = a[0], a1 = a[1], a2 = a[2], a4 = a[4], a5 = a[5], a6 = a[6], a8 = a[8], a9 = a[9], a10 = a[10];
  for (let c = 0; c < 16; c += 4) {
    const x = b[c], y = b[c + 1], z = b[c + 2];
    out[c] = a0 * x + a4 * y + a8 * z;
    out[c + 1] = a1 * x + a5 * y + a9 * z;
    out[c + 2] = a2 * x + a6 * y + a10 * z;
    out[c + 3] = 0;
  }
  out[12] += a[12];
  out[13] += a[13];
  out[14] += a[14];
  out[15] = 1;
}

/** Replaces the recursive matrix update of an armature with one pass over a flat, parent-first list. */
function flattenArmature(armature: THREE.Object3D): void {
  const nodes: THREE.Object3D[] = [];
  armature.traverse((o) => {
    nodes.push(o);
    // Nobody reads the Euler angles of a bone; keeping them in sync cost more than the animation itself.
    o.quaternion._onChange(noop);
  });
  armature.updateMatrixWorld = () => {
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (n.matrixAutoUpdate) n.matrix.compose(n.position, n.quaternion, n.scale);
      multiplyAffine(n.parent!.matrixWorld.elements, n.matrix.elements, n.matrixWorld.elements);
    }
  };
}

/** Like SkeletonUtils.clone, but meshes that share a skeleton keep sharing one in the copy. */
export function cloneRigged(source: THREE.Object3D): THREE.Object3D {
  const copy = source.clone();
  const map = new Map<THREE.Object3D, THREE.Object3D>();
  const pair = (a: THREE.Object3D, b: THREE.Object3D) => {
    map.set(a, b);
    for (let i = 0; i < a.children.length; i++) pair(a.children[i], b.children[i]);
  };
  pair(source, copy);
  const skeletons = new Map<THREE.Skeleton, THREE.Skeleton>();
  for (const [a, b] of map) {
    const from = a as THREE.SkinnedMesh;
    if (!from.isSkinnedMesh) continue;
    let skeleton = skeletons.get(from.skeleton);
    if (!skeleton) {
      skeleton = new THREE.Skeleton(from.skeleton.bones.map((o) => map.get(o) as THREE.Bone), from.skeleton.boneInverses);
      skeletons.set(from.skeleton, skeleton);
    }
    const mesh = b as THREE.SkinnedMesh;
    mesh.bind(skeleton, from.bindMatrix);
    mesh.customDepthMaterial = SKINNED_DEPTH;
  }
  // Only models rewritten by mergeSkinnedModel keep the armature as a hidden sibling of the meshes.
  if (skeletons.size === 1) for (const child of copy.children) if (!child.visible) flattenArmature(child);
  return copy;
}

/**
 * Bakes the resting pose of every visible mesh into one indexed geometry per material.
 * Used by everything that moves as a rigid object (props, chests, monsters, minions).
 */
export function bakeRigidModel(root: THREE.Object3D): { geometry: THREE.BufferGeometry; material: THREE.Material }[] {
  root.updateMatrixWorld(true);
  const groups = new Map<string, { material: THREE.Material; meshes: THREE.Mesh[] }>();
  root.traverseVisible((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const material = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.Material;
    const key = materialKey(material);
    const entry = groups.get(key);
    if (entry) entry.meshes.push(mesh);
    else groups.set(key, { material, meshes: [mesh] });
  });
  const v = new THREE.Vector3();
  const n = new THREE.Vector4();
  const n3 = new THREE.Vector3();
  const normalMatrix = new THREE.Matrix3();
  return [...groups.values()].map(({ material, meshes }) => {
    const has = (name: string) => meshes.some((m) => m.geometry.attributes[name]);
    const names = ATTRIBUTES.filter(([name]) => name !== 'tangent' && has(name));
    const data = new Map<string, number[]>(names.map(([name]) => [name, []]));
    const indices: number[] = [];
    let base = 0;
    for (const mesh of meshes) {
      const geo = mesh.geometry;
      const index = geo.index;
      const count = index?.count ?? geo.attributes.position.count;
      const skinned = (mesh as THREE.SkinnedMesh).isSkinnedMesh ? (mesh as THREE.SkinnedMesh) : null;
      const flip = mesh.matrixWorld.determinant() < 0;
      normalMatrix.getNormalMatrix(mesh.matrixWorld);
      const remap = new Map<number, number>();
      const own: number[] = [];
      for (let i = 0; i < count; i++) {
        const src = index ? index.getX(i) : i;
        let at = remap.get(src);
        if (at === undefined) {
          at = base++;
          remap.set(src, at);
          for (const [name, size] of names) {
            const out = data.get(name)!;
            const attr = geo.attributes[name];
            if (name === 'position') {
              mesh.getVertexPosition(src, v).applyMatrix4(mesh.matrixWorld);
              out.push(v.x, v.y, v.z);
            } else if (name === 'normal') {
              if (attr) n.set(attr.getX(src), attr.getY(src), attr.getZ(src), 0); else n.set(0, 1, 0, 0);
              if (skinned) skinned.applyBoneTransform(src, n);
              n3.set(n.x, n.y, n.z).applyMatrix3(normalMatrix).normalize();
              out.push(n3.x, n3.y, n3.z);
            } else {
              for (let k = 0; k < size; k++) {
                out.push(attr && k < attr.itemSize ? attr.getComponent(src, k) : name === 'color' ? 1 : 0);
              }
            }
          }
        }
        own.push(at);
      }
      if (flip) for (let i = 0; i + 2 < own.length; i += 3) [own[i], own[i + 1]] = [own[i + 1], own[i]];
      for (const i of own) indices.push(i);
    }
    const geometry = new THREE.BufferGeometry();
    for (const [name, size] of names) geometry.setAttribute(name, new THREE.Float32BufferAttribute(data.get(name)!, size));
    geometry.setIndex(indices);
    geometry.computeBoundingSphere();
    return { geometry, material };
  });
}
