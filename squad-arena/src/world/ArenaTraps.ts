import * as THREE from 'three';
import { markOwned } from '../utils/dispose';
import { AssetLibrary } from './AssetLibrary';

export type TrapKind = 'sand' | 'spikes' | 'fire';
export type TrapState = 'idle' | 'warning' | 'active';
type Point = { x: number; z: number };

export function trapKind(name: string): TrapKind | null {
  switch (name) {
    case 'Beach Sand Trap 1': return 'sand';
    case 'Citadel Spikes': return 'spikes';
    case 'Lava Fire Trap 1': return 'fire';
    default: return null;
  }
}

export const trapInfo = {
  sand: { color: '#b46521', hint: 'Usa el turbo para cruzar la arena sin perder velocidad.', label: 'ARENA · USA TURBO' },
  spikes: { color: '#b856dd', hint: 'Sal de las placas cuando se iluminen. Después suben los pinchos.', label: '¡PINCHOS!' },
  fire: { color: '#ff511f', hint: 'Las rejillas se iluminan antes de lanzar fuego. Cruza cuando se apaguen.', label: '¡FUEGO!' },
};

/** One source of time for the contact test, warning and 3D animation. */
export function trapState(kind: TrapKind, time: number): TrapState {
  if (kind === 'sand') return 'active';
  const phase = time % 7;
  return phase < 4 ? 'idle' : phase < 5.5 ? 'warning' : 'active';
}

export class ArenaTraps {
  readonly group = new THREE.Group();
  private readonly plate: THREE.MeshStandardMaterial;
  private readonly moving?: THREE.InstancedMesh;
  private readonly jets?: THREE.InstancedMesh;
  private readonly heat?: THREE.MeshStandardMaterial;

  constructor(readonly kind: TrapKind, readonly sites: Point[]) {
    const sand = kind === 'sand', spikes = kind === 'spikes';
    const batch = (id: string, size: number, height: number) => {
      const m = AssetLibrary.combatModel(id);
      if (!m) return;
      const mat = markOwned((m.material as THREE.MeshStandardMaterial).clone());
      const layer = new THREE.InstancedMesh(m.geometry, mat, sites.length);
      layer.userData.assetLibraryClone = true;
      layer.receiveShadow = true;
      const matrix = new THREE.Matrix4().makeRotationX(-Math.PI / 2).scale(new THREE.Vector3(size, size, size));
      sites.forEach((p, i) => layer.setMatrixAt(i, matrix.setPosition(p.x, height, p.z)));
      this.group.add(layer);
      return layer;
    };
    const base = batch(sand ? 'sandTrap' : spikes ? 'spikeTrap_platform' : 'fireTrap_platform', 1.99, sand ? .04 : .07);
    if (!base) {
      // Preserve a readable telegraph if the optional GLB is unavailable.
      const material = new THREE.MeshStandardMaterial({ color: trapInfo[kind].color });
      const tiles = new THREE.InstancedMesh(new THREE.BoxGeometry(1.95, .08, 1.95), material, sites.length);
      sites.forEach((p, i) => tiles.setMatrixAt(i, new THREE.Matrix4().makeTranslation(p.x, .04, p.z)));
      this.group.add(tiles);
      this.plate = material;
    } else this.plate = base.material;
    if (sand) {
      this.plate.color.setHex(0xf2994a);
      this.plate.side = THREE.DoubleSide;
      const hole = batch('sandHole', 1.25, .18);
      if (hole) {
        hole.material.side = THREE.DoubleSide;
        hole.material.color.setHex(0x9c5e33);
      }
      return;
    }
    this.moving = batch(spikes ? 'spikeTrap_spikes' : 'fireTrap_holes', spikes ? 1.75 : 1.96, spikes ? .39 : .135);
    this.heat = this.moving?.material as THREE.MeshStandardMaterial | undefined;
    if (!spikes) {
      // Single batch for all jets. Lift together with the original grates.
      const jets = new THREE.InstancedMesh(new THREE.ConeGeometry(.23, 1, 5),
        new THREE.MeshBasicMaterial({ color: '#ffdb4f' }), sites.length * 4);
      const m = new THREE.Matrix4();
      sites.forEach((p, i) => {
        for (let j = 0; j < 4; j++) jets.setMatrixAt(i * 4 + j, m.makeTranslation(p.x + (j % 2 - .5) * .8, .5, p.z + (j < 2 ? -.4 : .4)));
      });
      this.jets = jets;
      this.group.add(jets);
    }
    this.update(0, false);
  }

  update(time: number, reduced: boolean): void {
    if (this.kind === 'sand') return;
    const state = trapState(this.kind, time);
    const active = state === 'active';
    const pulse = reduced ? .7 : .55 + .3 * Math.sin(time * 10);
    this.plate.emissive.setHex(active ? 0xff3000 : 0xff9f14);
    this.plate.emissiveIntensity = active ? .85 : state === 'warning' ? pulse : 0;
    if (this.heat) {
      this.heat.emissive.setHex(active ? 0xff6d1b : 0xffac20);
      this.heat.emissiveIntensity = state === 'idle' ? 0 : active ? 1 : pulse;
    }
    if (this.moving && this.kind === 'spikes') {
      this.moving.position.y = active ? 0 : state === 'warning' ? -.42 : -.57;
      this.moving.updateMatrix();
    }
    if (this.jets) {
      this.jets.visible = active;
      this.jets.scale.y = reduced ? 1 : 1.15 + .35 * Math.sin(time * 15);
      this.jets.updateMatrix();
    }
  }
}
