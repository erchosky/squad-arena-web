import { AssetLibrary, type AnimKind } from '../world/AssetLibrary';
import * as THREE from 'three';
import type { WorldThemeId } from '../world/SceneMapLoader';

type Point = { x: number; z: number };
interface Attack {
  name: string;
  target: 'self' | 'prey';
  radius: number;
  hole: number;
  windup: number;
  damage: number;
  color: string;
}

export const attacks: Record<WorldThemeId, Attack> = {
  grasslands: { name: 'Raíces', target: 'prey', radius: 4.3, hole: 0, windup: 1.55, damage: 210, color: '#b5ef53' },
  desert: { name: 'Llamarada', target: 'prey', radius: 4.8, hole: 0, windup: 1.65, damage: 230, color: '#ff9736' },
  beach: { name: 'Maremoto', target: 'self', radius: 9.5, hole: 4, windup: 1.8, damage: 220, color: '#28e4ff' },
  citadel: { name: 'Pisotón', target: 'self', radius: 6.3, hole: 0, windup: 1.65, damage: 250, color: '#ffc547' },
  snowpeak: { name: 'Avalancha', target: 'prey', radius: 4.1, hole: 0, windup: 1.5, damage: 175, color: '#91f6ff' },
  lava: { name: 'Impacto', target: 'self', radius: 6.8, hole: 0, windup: 1.8, damage: 280, color: '#ff5240' },
  spooky: { name: 'Eclipse', target: 'self', radius: 10, hole: 3.8, windup: 1.85, damage: 230, color: '#d481ff' },
};

const plane = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);

/** The same locked centre and radii drive the decal, player warning, AI and damage test. */
export class BossAttack {
  readonly spec: Attack;
  readonly marker: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  x = 0;
  z = 0;
  playerAtRisk = false;
  private strikeQueued = false;
  remaining = 0;
  recovery = 0;
  private cooldown = 1.6;

  constructor(readonly world: WorldThemeId, readonly motion?: BossMotion) {
    this.spec = attacks[world];
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { progress: { value: 0 }, hole: { value: this.spec.hole / this.spec.radius } },
      vertexShader: `
        varying vec2 local;
        void main(){
          local = position.xz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }`,
      fragmentShader: `
        varying vec2 local;
        uniform float progress, hole;
        void main(){
          float r = length(local);
          if(r > 1. || r < hole) discard;
          float d = (r - hole) / (1. - hole);
          float angle = atan(local.y, local.x);
          float edge = max(step(.955, d), hole > 0. ? 1. - step(.05, d) : 0.);
          float stripe = smoothstep(.44, .54, fract(angle * 3.81972 + r * 2.));
          float ticks = step(.885, d) * stripe;
          float sweep = 1. - smoothstep(.012, .032, abs(d - progress));
          vec3 ink = mix(vec3(1.,.017,.06), vec3(1.,.74,.22), max(ticks,sweep));
          float alpha = .20 + .19 * step(d, progress) + .1 * progress;
          gl_FragColor = vec4(ink, max(alpha, max(edge, max(ticks,sweep)) * .96));
          #include <colorspace_fragment>
        }`,
    });
    this.marker = new THREE.Mesh(plane, material);
    this.marker.visible = false;
    this.marker.renderOrder = 3;
    this.marker.scale.setScalar(this.spec.radius);
  }

  contains(p: Point, margin = 0): boolean {
    const d = Math.hypot(p.x - this.x, p.z - this.z);
    return d >= this.spec.hole - margin && d <= this.spec.radius + margin;
  }

  reset(): void {
    this.marker.visible = false;
    this.cooldown = 1.6;
    this.playerAtRisk = false;
    this.remaining = this.recovery = 0;
  }

  /** No movement or ordinary melee while telegraphing or vulnerable. */
  step(dt: number, boss: Point, prey: Point | null): 'ready' | 'start' | 'charging' | 'hit' | 'rest' {
    if (this.remaining > 0) {
      this.remaining = Math.max(0, this.remaining - dt);
      if (!this.strikeQueued && this.remaining <= 0.46) {
        this.strikeQueued = true;
        this.motion?.strike();
      }
      this.marker.material.uniforms.progress.value = 1 - this.remaining / this.spec.windup;
      if (this.remaining > 0) return 'charging';
      this.marker.visible = false;
      this.recovery = 1.9;
      this.cooldown = 4;
      return 'hit';
    }
    if (this.recovery > 0) {
      this.recovery = Math.max(0, this.recovery - dt);
      return 'rest';
    }
    if (!prey) return 'ready';
    this.cooldown -= dt;
    if (this.cooldown > 0) return 'ready';
    const center = this.spec.target === 'prey' ? prey : boss;
    this.x = center.x;
    this.z = center.z;
    this.strikeQueued = false;
    this.remaining = this.spec.windup;
    this.marker.position.set(center.x, 0.16, center.z);
    this.marker.material.uniforms.progress.value = 0;
    this.marker.visible = true;
    return 'start';
  }

  dodge(p: Point, reaction: number): Point | null {
    if (!this.remaining || this.spec.windup - this.remaining < reaction || !this.contains(p, 0.65)) return null;
    const dx = p.x - this.x, dz = p.z - this.z;
    const distance = Math.hypot(dx, dz);
    if (distance < 0.01) return { x: 1, z: 0 };
    const inward = this.spec.hole > 0 && distance < (this.spec.radius + this.spec.hole) * 0.5;
    const factor = (inward ? -1 : 1) / distance;
    return { x: dx * factor, z: dz * factor };
  }
}


/** Each boss owns its pose. The geometry, skin and clips come from the shared model cache. */
export class BossMotion {
  readonly body: THREE.Group;
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions: Record<AnimKind, THREE.AnimationAction>;
  private current: AnimKind = 'idle';
  private attackLeft = 0;

  static create(alias: string, height = 4.5): BossMotion | undefined {
    const clips = AssetLibrary.getHeroAnimations(alias);
    if (alias.startsWith('ally_turret_') && clips?.attack) {
      const rest = new THREE.AnimationClip('rest', 1, []);
      return BossMotion.fromClips(alias, height, { idle: rest, run: rest, attack: clips.attack });
    }
    if (!clips?.idle || !clips.run || !clips.attack) return;
    return BossMotion.fromClips(alias, height, clips as Record<AnimKind, THREE.AnimationClip>);
  }

  private static fromClips(alias: string, height: number, clips: Record<AnimKind, THREE.AnimationClip>) {
    const rig = AssetLibrary.instantiate(alias, height);
    if (!rig) return;
    return new BossMotion(rig.root, rig.clonedScene, clips);
  }

  private constructor(body: THREE.Group, root: THREE.Object3D, clips: Record<AnimKind, THREE.AnimationClip>) {
    this.body = body;
    this.mixer = new THREE.AnimationMixer(root);
    this.actions = {
      idle: this.mixer.clipAction(clips.idle),
      run: this.mixer.clipAction(clips.run),
      attack: this.mixer.clipAction(clips.attack).setLoop(THREE.LoopOnce, 1),
    };
    this.actions.attack.clampWhenFinished = true;
    this.actions.idle.play();
    this.mixer.update(0);
  }

  strike(duration = 0.9): void {
    this.actions.attack.timeScale = this.actions.attack.getClip().duration / duration;
    this.attackLeft = duration;
    if (this.current === 'attack') this.actions.attack.reset().play();
  }

  tick(dt: number, moving: boolean): void {
    const next = this.attackLeft > 0 ? 'attack' : moving ? 'run' : 'idle';
    this.attackLeft = Math.max(0, this.attackLeft - dt);
    if (next !== this.current) {
      this.actions[this.current].fadeOut(0.13);
      this.actions[next].reset().fadeIn(0.13).play();
      this.current = next;
    }
    this.mixer.update(dt);
  }
}
