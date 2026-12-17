import * as THREE from 'three';

export function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((object: THREE.Object3D) => {
    const mesh = object as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }

    const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
    for (const material of materials) {
      disposeMaterial(material);
    }
  });
}

function disposeMaterial(material: THREE.Material): void {
  const values = Object.values(material as unknown as Record<string, unknown>);
  for (const value of values) {
    if (isThreeTexture(value)) {
      value.dispose();
    }
  }
  material.dispose();
}

function isThreeTexture(value: unknown): value is THREE.Texture {
  return Boolean(value && typeof value === 'object' && (value as { isTexture?: boolean }).isTexture);
}

/**
 * Flags a geometry/material as owned by a single game object, so releaseObject3D() may free it.
 * Shared/cached resources (AssetLibrary meshes, toon material cache, module constants) are never flagged.
 */
export function markOwned<T extends THREE.Material | THREE.BufferGeometry>(resource: T): T {
  resource.userData.ownedByInstance = true;
  return resource;
}

/**
 * Frees the GPU memory held by an object that was removed from the scene for good:
 * - every SkinnedMesh's bone texture (always per-clone; three.js rebuilds it on demand if reused),
 * - materials/geometries flagged with markOwned().
 * With `deep`, it also frees every unflagged geometry/material/texture outside AssetLibrary clones
 * (used for a whole procedurally-built map that is being thrown away).
 */
export function releaseObject3D(root: THREE.Object3D, deep = false): void {
  const visit = (obj: THREE.Object3D, insideAsset: boolean) => {
    const inAsset = insideAsset || obj.userData.assetLibraryClone === true;
    if (obj instanceof THREE.InstancedMesh) obj.dispose();
    const sm = obj as THREE.SkinnedMesh;
    if (sm.isSkinnedMesh && sm.skeleton) sm.skeleton.dispose();

    const mesh = obj as THREE.Mesh;
    const geo = mesh.geometry as THREE.BufferGeometry | undefined;
    if (geo && (geo.userData.ownedByInstance || (deep && !inAsset))) geo.dispose();

    const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
    for (const material of materials) {
      if (material.userData.ownedByInstance) material.dispose();
      else if (deep && !inAsset) disposeMaterial(material);
    }
    for (const child of obj.children) visit(child, inAsset);
  };
  visit(root, false);
}
