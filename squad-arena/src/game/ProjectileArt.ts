import * as THREE from 'three';
import { AssetLibrary } from '../world/AssetLibrary';
import { InstancePool } from '../world/InstancePool';

interface ShotStyle {
  model?: string;
  size?: number;
  trail?: string;
  spin?: boolean;
}

// Projectiles are authored facing -Y. The simulation aligns +Z with velocity.
const styles: Record<string, ShotStyle> = {
  archer: { model: 'archer_arrow', size: 1.55, trail: 'archer' },
  archerqueen: { model: 'archer_arrow', size: 1.8, trail: 'archer' },
  bo: { model: 'bo_arrow', size: 1.7, trail: 'Bo' },
  bea: { model: 'bea_bee_projectile', size: 0.94, trail: 'bea' },
  colt: { model: 'colt_bullet', size: 0.6, trail: 'colt' },
  shelly: { model: 'shelly_bullet', size: 0.57, trail: 'rifleman_elite' },
  dynamike: { model: 'dynamike_bomb', size: 1.08, trail: 'dynamike', spin: true },
  wizard: { model: 'wizard_fireball', size: 1.2, trail: 'dynamike' },
  icewizard: { model: 'icewizard_bullet', size: 1.35, trail: 'icewizard' },
  leon: { model: 'leon_shuriken', size: 1.05, trail: 'leon', spin: true },
  mavis: { model: 'mavis_carrot', size: 1.25, trail: 'mavis', spin: true },
  medic: { model: 'medic_bomb', size: 0.95, trail: 'warrior_heal' },
  poco: { model: 'poco_bullet', size: 1.0, trail: 'warrior_heal' },
  pam: { model: 'pam_bullet', size: 0.68, trail: 'rifleman_dark' },
  trader: { model: 'trader_coin', size: 0.8, trail: 'penny', spin: true },
  turret: { model: 'turret_bullet', size: 0.68, trail: 'jessie' },
  tank: { model: 'cannon_ball', size: 0.93, trail: 'midrobot' },
  witch: { model: 'witch_fireball', size: 0.85, trail: 'witch' },
  jessie: { trail: 'jessie' }, max: { trail: 'max' }, penny: { trail: 'penny' },
  elita: { trail: 'elita' }, heavy: { trail: 'rifleman_dark' }, ruffs: { trail: 'midrobot' },
};

export function shotStyle(hero?: string): ShotStyle | undefined {
  return hero ? styles[hero] : undefined;
}

const axis = new THREE.Vector3(0, 0, 1);
const roll = new THREE.Quaternion();
const pose = new THREE.Quaternion();
const size = new THREE.Vector3();
const matrix = new THREE.Matrix4();

/** One shared strip atlas. Slot zero is the gradient fallback while the PNGs load. */
export class ProjectileArt {
  private readonly models = new Map<string, InstancePool>();
  private readonly slots = new Map<string, number>();
  private readonly trails: InstancePool;

  constructor(private readonly parent: THREE.Group, strip: THREE.BufferGeometry, fallback: HTMLCanvasElement) {
    const atlas = document.createElement('canvas');
    const names = [...new Set(Object.values(styles).map(s => s.trail).filter((t): t is string => !!t))];
    const count = names.length + 1;
    atlas.width = count * 32;
    atlas.height = 64;
    const ctx = atlas.getContext('2d')!;
    ctx.drawImage(fallback, 0, 0, 32, 64);
    const texture = new THREE.CanvasTexture(atlas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.generateMipmaps = false;
    texture.minFilter = THREE.LinearFilter;
    names.forEach((name, i) => {
      const img = new Image();
      img.onload = () => {
        ctx.setTransform(1, 0, 0, -1, 32 * (i + 1), 64);
        ctx.drawImage(img, 0, 0, 32, 64);
        texture.needsUpdate = true;
        this.slots.set(name, i + 1);
      };
      img.src = '/local-assets/image/' + name + (name === 'penny' ? '_trail.png' : '_trail01.png');
    });
    const material = new THREE.MeshBasicMaterial({
      map: texture, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      forceSinglePass: true, blending: THREE.AdditiveBlending,
    });
    // A scalar per instance selects the atlas column.
    material.customProgramCacheKey = () => 'shot-strips-' + count;
    material.onBeforeCompile = shader => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float instanceStrip;')
        .replace('#include <uv_vertex>', `#include <uv_vertex>
          vMapUv.x = (instanceStrip + mix(0.016, 0.984, vMapUv.x)) / ${count}.0;`);
    };
    this.trails = new InstancePool(parent, strip, material, { tinted: true, strip: true, capacity: 96, renderOrder: 2 });
  }

  begin(): void {
    this.trails.begin();
    for (const pool of this.models.values()) pool.begin();
  }

  model(style: ShotStyle | undefined, at: THREE.Vector3, direction: THREE.Quaternion, age: number): boolean {
    const id = style?.model;
    if (!id) return false;
    let pool = this.models.get(id);
    if (!pool) {
      const mesh = AssetLibrary.combatModel(id);
      if (!mesh) return false;
      pool = new InstancePool(this.parent, mesh.geometry, mesh.material as THREE.Material, { capacity: 16 });
      this.models.set(id, pool);
    }
    pose.copy(direction).multiply(this.forward);
    if (style.spin) pose.multiply(roll.setFromAxisAngle(axis, age * 16));
    pool.push(matrix.compose(at, pose, size.setScalar(style.size ?? 1)));
    return true;
  }

  private readonly forward = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
  private readonly white = new THREE.Color(1, 1, 1);

  trail(transform: THREE.Matrix4, style: ShotStyle | undefined, tint: THREE.Color): void {
    const slot = style?.trail && this.slots.get(style.trail);
    this.trails.push(transform, slot ? this.white : tint, slot || 0);
  }

  end(): void {
    this.trails.end();
    for (const pool of this.models.values()) pool.end();
  }
}
