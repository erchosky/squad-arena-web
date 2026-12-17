import { MeshStandardMaterial, SkinnedMesh, Vector3 } from 'three';
import { HERO_ROSTER } from '../src/data/heroes';
import { AssetLibrary } from '../src/world/AssetLibrary';
import { createHeroMesh } from '../src/world/ProceduralModels';

export async function checkHeroAssets() {
  await AssetLibrary.preloadAll();
  const issues: string[] = [];
  let animations = 0;
  let textures = 0;
  for (const hero of HERO_ROSTER) {
    const unit = createHeroMesh(hero, false);
    const mixer = unit.mixer;
    if (!mixer) {
      issues.push(hero.id + ' missing mixer');
      continue;
    }
    const meshes: SkinnedMesh[] = [];
    unit.bodyPivot.traverseVisible(obj => {
      if (!(obj instanceof SkinnedMesh)) return;
      meshes.push(obj);
      const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of materials) {
        if (!(mat instanceof MeshStandardMaterial) || mat.name === 'tx_glass') continue;
        const image = mat.map?.image as ImageBitmap | HTMLImageElement | undefined;
        if (image?.width && image.height) textures++;
        else issues.push(hero.id + ' missing texture on ' + obj.name);
      }
    });
    const sample = () => {
      const positions: number[] = [];
      const v = new Vector3();
      unit.group.updateMatrixWorld(true);
      for (const mesh of meshes) {
        const { index, attributes } = mesh.geometry;
        const count = index?.count ?? attributes.position.count;
        for (let i = 0; i < count; i += Math.max(1, Math.floor(count / 40))) {
          mesh.getVertexPosition(index ? index.getX(i) : i, v).applyMatrix4(mesh.matrixWorld);
          positions.push(v.x, v.y, v.z);
        }
      }
      return positions;
    };
    let idlePose: number[] = [];
    for (const kind of ['idle', 'run', 'attack'] as const) {
      const clip = unit.actions?.[kind]?.getClip();
      unit.setAnimState?.(kind);
      if (!clip?.duration || unit.currentAnim !== kind) {
        issues.push(hero.id + ' missing ' + kind);
        continue;
      }
      mixer.update(0.15);
      const start = sample();
      if (kind === 'idle') idlePose = start;
      if (kind === 'attack' && start.every((value, i) => value === idlePose[i])) {
        issues.push(hero.id + ' uses idle for attack');
      }
      let movement = 0;
      for (let i = 0; i < 7; i++) {
        mixer.update(clip.duration / 8);
        const pose = sample();
        for (let j = 0; j < pose.length; j++) movement = Math.max(movement, Math.abs(pose[j] - start[j]));
      }
      if (!Number.isFinite(movement) || movement < 0.0001) issues.push(hero.id + ' frozen or invalid ' + kind);
      animations++;
    }
    mixer.stopAllAction();
  }
  return { heroes: HERO_ROSTER.length, animations, textures, issues };
}
