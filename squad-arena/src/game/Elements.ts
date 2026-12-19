import * as THREE from 'three';
import { SPELL_BY_ID } from '../data/gameConfig';
import { AssetLibrary } from '../world/AssetLibrary';
import { releaseObject3D } from '../utils/dispose';
import { BossMotion } from './BossAttack';
import type { MonsterEntity } from './MatchTypes';
import type { Squad } from './SquadSystem';
import type { Navigator } from './Navigator';
import type { VfxSystem } from './VfxSystem';

type Point = { x: number; z: number };
type Furnace = Point & { owner: Squad; body: THREE.Group; life: number; timer: number; action?: THREE.AnimationAction };
type Spirit = Point & { owner: Squad | null; motion: BossMotion; life: number; fuse: number; ring: THREE.Mesh };
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
const circle = new THREE.RingGeometry(.9, 1, 36).rotateX(-Math.PI / 2);
const ally = new THREE.MeshBasicMaterial({ color: '#40f7ff' });
const danger = new THREE.MeshBasicMaterial({ color: '#ff3052' });
const heat = SPELL_BY_ID.horno;
const protection = 5;

export class Elements {
  readonly ovens: Furnace[] = [];
  readonly spirits: Spirit[] = [];
  melted = 0;

  constructor(private parent: THREE.Group, private fx: VfxSystem) {}

  private discard(body: THREE.Object3D) {
    this.parent.remove(body);
    releaseObject3D(body);
  }

  clear() {
    for (const oven of this.ovens) this.discard(oven.body);
    for (const spirit of this.spirits) this.discard(spirit.motion.body);
    this.ovens.length = this.spirits.length = this.melted = 0;
  }

  deploy(owner: Squad, x: number, z: number) {
    const rig = AssetLibrary.instantiate('furnace', 2.65);
    if (!rig) return;
    const i = this.ovens.findIndex(o => o.owner === owner);
    if (i !== -1) this.discard(this.ovens.splice(i, 1)[0].body);
    const clip = AssetLibrary.propClip('furnace', 'active');
    const action = clip && new THREE.AnimationMixer(rig.clonedScene).clipAction(clip).setLoop(THREE.LoopOnce, 1);
    const body = rig.root;
    body.position.set(x, 0, z);
    body.rotation.y = Math.atan2(owner.facingX, owner.facingZ);
    const base = new THREE.Mesh(circle, owner.isPlayer ? ally : danger);
    base.scale.setScalar(1.65);
    base.position.y = .12;
    body.add(base);
    this.parent.add(body);
    this.ovens.push({owner, body, x, z, action, life: heat.duration, timer: .25});
  }

  private spawn(owner: Squad | null, point: Point) {
    const motion = BossMotion.create(owner ? 'ember' : 'frost', 1.55);
    if (!motion) return;
    const ring = new THREE.Mesh(circle, owner?.isPlayer ? ally : danger);
    ring.position.y = .13;
    ring.scale.setScalar(.76);
    motion.body.add(ring);
    motion.body.position.set(point.x, 0, point.z);
    this.parent.add(motion.body);
    this.spirits.push({x: point.x, z: point.z, owner, motion, ring, life: 6, fuse: -1});
  }

  wave(boss: Point, nav: Navigator) {
    for (const angle of [0, 2.094, 4.189]) {
      this.spawn(null, nav.nearestWalkable(boss.x + Math.cos(angle)*3, boss.z + Math.sin(angle)*3));
    }
  }

  private melt(spirit: Spirit, owner: Squad) {
    if (spirit.life <= 0) return;
    spirit.life = 0;
    owner.gems += 3;
    this.fx.spawnRing(spirit.x, spirit.z, '#77eeff', .3, 2, .3);
    if (owner.isPlayer) {
      this.melted++;
      this.fx.spawnFloatingText(spirit.x, 2, spirit.z, '+3 💎', '#85fffa', 1);
    }
  }

  update(dt: number, nav: Navigator, squads: Squad[], monsters: MonsterEntity[],
    move: (s: Point, dx: number, dz: number) => void,
    blast: (owner: Squad, x: number, z: number) => void) {
    for (let i = this.ovens.length - 1; i >= 0; i--) {
      const o = this.ovens[i];
      if ((o.life -= dt) <= 0 || !o.owner.alive) {
        this.discard(o.body);
        this.ovens.splice(i, 1);
        continue;
      }
      if ((o.timer -= dt) <= 0) {
        o.timer += 3;
        o.action?.reset().play();
        this.spawn(o.owner, o);
        this.fx.spawnRing(o.x, o.z, heat.color, 1, protection, .65);
      }
      o.action?.getMixer().update(dt);
    }

    for (let i = this.spirits.length - 1; i >= 0; i--) {
      const s = this.spirits[i];
      const {owner, motion} = s;
      s.life -= dt;
      if (!owner && s.life > 0) {
        const oven = this.ovens.find(o => distance(s, o) <= protection);
        if (oven) this.melt(s, oven.owner);
      }
      if (s.life > 0 && (!owner || owner.alive)) {
        if (s.fuse < 0) {
          let target: Point | undefined;
          let best = 15;
          const consider = (p: Point) => {
            const d = distance(p, s);
            if (d < best) { best = d; target = p; }
          };
          if (owner) for (const other of this.spirits) {
            if (!other.owner && other.life > 0) consider(other);
          }
          if (!target) for (const squad of squads) {
            if (squad.alive && squad !== owner) consider(squad);
          }
          if (!target && owner) for (const m of monsters) {
            if (m.alive && m.damage > 0) consider(m);
          }
          if (target && best < 2.3) {
            // Lock the warning circle to the ground so the opponent can escape.
            s.fuse = .48;
            motion.strike();
            s.ring.scale.setScalar(heat.radius);
          } else if (target) {
            const dir = nav.direction('spirit-' + (owner?.id ?? 'ice'), s.x, s.z, target.x, target.z);
            if (dir) {
              const step = (owner ? 9 : 5.2) * dt;
              move(s, dir.x * step, dir.z * step);
              motion.body.rotation.y = Math.atan2(dir.x, dir.z);
              motion.body.position.set(s.x, 0, s.z);
            }
          }
          motion.tick(dt, !!target && s.fuse < 0);
          continue;
        }
        motion.tick(dt, false);
        if ((s.fuse -= dt) > 0) continue;
        if (owner) {
          for (const other of this.spirits) {
            if (!other.owner && distance(s, other) <= heat.radius) this.melt(other, owner);
          }
          blast(owner, s.x, s.z);
          this.fx.spawnBlast(s.x, s.z, heat.radius);
        } else {
          this.fx.spawnRing(s.x, s.z, '#54dfff', .4, heat.radius, .38);
          for (const sq of squads) if (sq.alive && distance(s, sq) <= heat.radius) {
            sq.freezeTimer = Math.max(sq.freezeTimer, 1.65);
            if (sq.isPlayer) this.fx.spawnFloatingText(s.x, 2, s.z, '¡HELADO!', '#91f6ff', .8);
          }
        }
      }
      this.discard(motion.body);
      this.spirits.splice(i, 1);
    }
  }
}
