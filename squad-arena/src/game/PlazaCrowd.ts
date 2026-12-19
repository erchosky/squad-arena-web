import type { UnitVisualRefs } from '../world/ProceduralModels';

/** A hero of the player's lineup walking around the plaza. */
export interface PlazaUnit {
  key: string;
  heroId: string;
  refs: UnitVisualRefs;
  x: number;
  z: number;
  targetX: number;
  targetZ: number;
  waitTimer: number;
  /** 1 → 0 while the hop after a tap plays. */
  jumpAnim: number;
}

/** Heroes stroll to random spots near the centre, wait a little and pick another; a tapped one hops. */
export function strollPlaza(units: PlazaUnit[], dt: number, rng: () => number): void {
  for (const pu of units) {
    pu.refs.mixer?.update(dt);
    if (pu.jumpAnim > 0) {
      pu.jumpAnim = Math.max(0, pu.jumpAnim - dt * 2.2);
      const jumpY = Math.sin(pu.jumpAnim * Math.PI) * 1.45;
      pu.refs.setAnimState?.('attack', 1.25);
      pu.refs.group.position.set(pu.x, jumpY, pu.z);
      continue;
    }
    const dx = pu.targetX - pu.x;
    const dz = pu.targetZ - pu.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 0.3) {
      const spd = 2.4;
      pu.x += (dx / dist) * spd * dt;
      pu.z += (dz / dist) * spd * dt;
      pu.refs.group.position.set(pu.x, 0, pu.z);
      pu.refs.group.rotation.y = Math.atan2(dx, dz);
      pu.refs.setAnimState?.('run', 0.9);
    } else {
      pu.refs.group.position.set(pu.x, 0, pu.z);
      pu.refs.setAnimState?.('idle', 1);
      pu.waitTimer -= dt;
      if (pu.waitTimer <= 0) {
        pu.waitTimer = 2.2 + rng() * 3.5;
        const a = rng() * Math.PI * 2;
        const r = 2.5 + rng() * 5.8;
        pu.targetX = Math.cos(a) * r;
        pu.targetZ = Math.sin(a) * r;
      }
    }
  }
}
