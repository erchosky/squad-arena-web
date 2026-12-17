import * as THREE from 'three';
import { INSTANCED_DEPTH } from './SkinMerge';

/**
 * Many small short-lived copies of one geometry in a single draw call. The owner refills it every
 * frame: begin() → push() per visible copy → end(). Grows on demand, never allocates per frame.
 */
export class InstancePool {
  private mesh: THREE.InstancedMesh;
  private alpha: THREE.InstancedBufferAttribute | null = null;
  private count = 0;

  constructor(
    private readonly parent: THREE.Object3D,
    private readonly geometry: THREE.BufferGeometry,
    private readonly material: THREE.Material,
    private readonly opts: { capacity?: number; tinted?: boolean; fade?: boolean; castShadow?: boolean; receiveShadow?: boolean; renderOrder?: number } = {},
  ) {
    if (opts.fade) addInstanceAlpha(material);
    this.mesh = this.build(opts.capacity ?? 32);
  }

  private build(capacity: number): THREE.InstancedMesh {
    // Per-instance alpha lives on the geometry, so faded pools need their own copy of it.
    const geometry = this.opts.fade ? this.geometry.clone() : this.geometry;
    const mesh = new THREE.InstancedMesh(geometry, this.material, capacity);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (this.opts.tinted) {
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
      mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    }
    if (this.opts.fade) {
      this.alpha = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
      this.alpha.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute('instanceAlpha', this.alpha);
    }
    mesh.userData.assetLibraryClone = true; // geometry and material outlive the mesh
    mesh.customDepthMaterial = INSTANCED_DEPTH;
    mesh.castShadow = this.opts.castShadow === true;
    mesh.receiveShadow = this.opts.receiveShadow === true;
    mesh.renderOrder = this.opts.renderOrder ?? 0;
    mesh.frustumCulled = false; // callers skip offscreen copies themselves
    mesh.matrixAutoUpdate = false;
    mesh.visible = false;
    mesh.count = 0;
    this.parent.add(mesh);
    return mesh;
  }

  begin(): void {
    this.count = 0;
  }

  push(matrix: THREE.Matrix4, color?: THREE.Color, alpha = 1): void {
    const capacity = this.mesh.instanceMatrix.count;
    if (this.count >= capacity) {
      const old = this.mesh;
      const oldAlpha = this.alpha;
      this.mesh = this.build(capacity * 2);
      this.mesh.instanceMatrix.array.set(old.instanceMatrix.array);
      if (old.instanceColor) this.mesh.instanceColor!.array.set(old.instanceColor.array);
      if (oldAlpha) this.alpha!.array.set(oldAlpha.array);
      this.parent.remove(old);
      old.dispose();
      if (this.opts.fade) old.geometry.dispose();
    }
    matrix.toArray(this.mesh.instanceMatrix.array, this.count * 16);
    if (color && this.mesh.instanceColor) color.toArray(this.mesh.instanceColor.array, this.count * 3);
    if (this.alpha) this.alpha.array[this.count] = alpha;
    this.count++;
  }

  end(): void {
    const { mesh, count } = this;
    mesh.count = count;
    mesh.visible = count > 0;
    if (count === 0) return;
    upload(mesh.instanceMatrix, count);
    if (mesh.instanceColor) upload(mesh.instanceColor, count);
    if (this.alpha) upload(this.alpha, count);
  }

  clear(): void {
    this.begin();
    this.end();
  }
}

function upload(attr: THREE.InstancedBufferAttribute, count: number): void {
  attr.clearUpdateRanges();
  attr.addUpdateRange(0, count * attr.itemSize);
  attr.needsUpdate = true;
}

function addInstanceAlpha(material: THREE.Material): void {
  material.customProgramCacheKey = () => 'instance_alpha_v1';
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float instanceAlpha;\nvarying float vInstanceAlpha;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvInstanceAlpha = instanceAlpha;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vInstanceAlpha;')
      .replace('#include <opaque_fragment>', 'diffuseColor.a *= vInstanceAlpha;\n#include <opaque_fragment>');
  };
}
