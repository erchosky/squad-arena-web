import * as THREE from 'three';
import { AssetLibrary } from '../world/AssetLibrary';
import { markOwned } from '../utils/dispose';

export function makeCannon(friendly: boolean): THREE.Group {
  const root = new THREE.Group();
  const base = AssetLibrary.combatModel('cannonBase')?.clone();
  const gun = AssetLibrary.combatModel(friendly ? 'cannonBlue' : 'cannonRed')?.clone();
  if (base && gun) {
    base.scale.setScalar(2.4);
    base.position.y = .48;
    gun.scale.setScalar(1.98);
    gun.position.y = 1.94;
    root.add(base, gun);
  } else {
    const fallback = AssetLibrary.instantiate('jessie_turret', 1.6);
    if (fallback) root.add(fallback.root);
  }
  const clock = new THREE.Mesh(markOwned(new THREE.RingGeometry(1.5, 1.68, 48)),
    markOwned(new THREE.MeshBasicMaterial({ color: friendly ? '#53ecff' : '#ff364c' })));
  clock.rotation.x = -Math.PI / 2;
  clock.position.y = .12;
  root.add(clock);
  root.userData.animateGun = (remaining: number, cooldown: number, yaw: number) => {
    if (gun) {
      gun.rotation.y = yaw;
      const recoil = Math.max(0, cooldown - .85) * .95;
      gun.position.set(-Math.sin(yaw) * recoil, 1.94, -Math.cos(yaw) * recoil);
    }
    clock.geometry.setDrawRange(0, Math.ceil(48 * remaining) * 6);
  };
  return root;
}
