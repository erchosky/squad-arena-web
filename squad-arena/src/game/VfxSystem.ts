import * as THREE from 'three';
import { InstancePool } from '../world/InstancePool';

export interface FloatingText {
  x: number;
  y: number;
  z: number;
  text: string;
  color: string;
  age: number;
  lifetime: number;
  scale: number;
  /** Set on damage numbers: hits that land together on the same spot add up. */
  damage?: number;
}

interface RingEffect {
  x: number;
  z: number;
  color: THREE.Color;
  age: number;
  duration: number;
  startScale: number;
  endScale: number;
}

interface SparkParticle {
  x: number;
  y: number;
  z: number;
  rot: number;
  color: THREE.Color;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  duration: number;
}

/** Cartoon smoke ball: pops up, drifts and shrinks away while its colour cools down. */
interface Puff {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  age: number;
  duration: number;
  from: THREE.Color;
  to: THREE.Color;
}

interface LightningStrike {
  x: number;
  z: number;
  turn: number;
  age: number;
}

export interface ActiveProjectile {
  bolt: boolean;
  glow: THREE.Color;
  ownerSquadId: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  damage: number;
  splashRadius: number;
  knockback: number;
  color: string;
  age: number;
  maxAge: number;
  hitTargetId?: string;
}

export interface ActiveSpellZone {
  id: string;
  spellId: string;
  ownerSquadId: string;
  x: number;
  z: number;
  radius: number;
  age: number;
  duration: number;
  tickTimer: number;
  mesh: THREE.Mesh;
}

const GEO_RING = new THREE.RingGeometry(0.76, 1.0, 28).rotateX(-Math.PI / 2);
const GEO_DISC = new THREE.CircleGeometry(1, 28);
const GEO_SPARK = new THREE.BoxGeometry(0.22, 0.22, 0.22);
const GEO_PROJ_SPHERE = new THREE.SphereGeometry(0.24, 10, 8);
const GEO_PROJ_BOLT = new THREE.CylinderGeometry(0.07, 0.07, 0.72, 6).rotateX(Math.PI / 2);
// Unit quad lying on the flight path: the head sits at z = 0 and the tail at z = -1.
const GEO_TRAIL = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, -0.5);

const GEO_PUFF = new THREE.IcosahedronGeometry(0.5, 3);
const GEO_LIGHTNING = lightningGeometry();

const MAX_SPARKS = 420;
const MAX_PUFFS = 220;
const LIGHTNING_TIME = 0.3;

/** Parsed once per colour: effects are spawned in bursts with the same handful of strings. */
const colorCache = new Map<string, THREE.Color>();
function colorOf(value: string): THREE.Color {
  let c = colorCache.get(value);
  if (!c) colorCache.set(value, c = new THREE.Color(value));
  return c;
}

/** Projectiles and fire glow in their own colour; the emissive term follows the instance colour. */
function glowingMaterial(roughness: number, glow: number): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness });
  mat.customProgramCacheKey = () => `instance_glow_${glow}`;
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * ${glow.toFixed(2)};`,
    );
  };
  return mat;
}

/** Zigzag ribbon from the sky to the ground, crossed with a second one so it reads from any side. */
function lightningGeometry(): THREE.BufferGeometry {
  const path = [[0, 0], [0.5, 1.7], [-0.15, 2.2], [0.55, 4.6], [-0.2, 5.2], [0.35, 8], [-0.1, 8.8], [0.3, 13]];
  const positions: number[] = [];
  for (const flip of [0, 1]) {
    for (let i = 1; i < path.length; i++) {
      const [x0, y0] = path[i - 1];
      const [x1, y1] = path[i];
      const w0 = i === 1 ? 0.03 : 0.2;
      const quad = [[x0 - w0, y0], [x0 + w0, y0], [x1 + 0.2, y1], [x0 - w0, y0], [x1 + 0.2, y1], [x1 - 0.2, y1]];
      for (const [x, y] of quad) positions.push(flip ? 0 : x, y, flip ? x : 0);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return geometry;
}

function trailTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const px = ctx.createImageData(32, 128);
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 32; x++) {
      const along = y / 127; // 1 at the head (canvas bottom → v = 0 → +z)
      const side = 1 - Math.abs(x - 15.5) / 16;
      const i = (y * 32 + x) * 4;
      px.data[i] = px.data[i + 1] = px.data[i + 2] = 255;
      px.data[i + 3] = 255 * Math.pow(along, 1.7) * Math.pow(side, 1.4 + (1 - along) * 2);
    }
  }
  ctx.putImageData(px, 0, 0);
  return new THREE.CanvasTexture(c);
}

const tmpMatrix = new THREE.Matrix4();
const tmpPos = new THREE.Vector3();
const tmpScale = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();
const tmpEuler = new THREE.Euler();
const tmpDir = new THREE.Vector3();
const FORWARD = new THREE.Vector3(0, 0, 1);
const UP = new THREE.Vector3(0, 1, 0);
const tmpColor = new THREE.Color();

export class VfxSystem {
  readonly group = new THREE.Group();
  readonly projectiles: ActiveProjectile[] = [];
  readonly spellZones: ActiveSpellZone[] = [];
  readonly floatingTexts: FloatingText[] = [];

  private readonly rings: RingEffect[] = [];
  private readonly sparks: SparkParticle[] = [];
  private readonly ringPool = new InstancePool(this.group, GEO_RING, new THREE.MeshBasicMaterial({
    transparent: true, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false,
  }), { tinted: true, fade: true, capacity: 32, renderOrder: 1 });
  private readonly sparkPool = new InstancePool(this.group, GEO_SPARK, new THREE.MeshBasicMaterial(), { tinted: true, capacity: 128 });
  private readonly spherePool = new InstancePool(this.group, GEO_PROJ_SPHERE, glowingMaterial(0.25, 0.75), { tinted: true, capacity: 48 });
  private readonly boltPool = new InstancePool(this.group, GEO_PROJ_BOLT, glowingMaterial(0.25, 0.75), { tinted: true, capacity: 48 });
  private readonly trailPool = new InstancePool(this.group, GEO_TRAIL, new THREE.MeshBasicMaterial({
    map: trailTexture(), transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, blending: THREE.AdditiveBlending,
  }), { tinted: true, fade: true, capacity: 96, renderOrder: 2 });
  private readonly puffs: Puff[] = [];
  private readonly strikes: LightningStrike[] = [];
  private readonly puffPool = new InstancePool(this.group, GEO_PUFF, glowingMaterial(1, 0.35), { tinted: true, capacity: 96 });
  private readonly lightningPool = new InstancePool(this.group, GEO_LIGHTNING, new THREE.MeshBasicMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
  }), { tinted: true, fade: true, capacity: 8, renderOrder: 3 });

  spawnPuff(x: number, y: number, z: number, size: number, from: string, to = from, spread = 1, duration = 0.5): void {
    if (this.puffs.length >= MAX_PUFFS) return;
    const angle = Math.random() * Math.PI * 2;
    const speed = spread * (0.4 + Math.random() * 0.6);
    this.puffs.push({
      x, y, z,
      vx: Math.cos(angle) * speed,
      vy: 0.6 + Math.random() * spread,
      vz: Math.sin(angle) * speed,
      size: size * (0.7 + Math.random() * 0.6),
      age: 0,
      duration: duration * (0.75 + Math.random() * 0.5),
      from: colorOf(from),
      to: colorOf(to),
    });
  }

  /** A hero or monster vanishing in a small cloud. */
  spawnPoof(x: number, z: number, size = 1): void {
    for (let i = 0; i < 7; i++) this.spawnPuff(x, 0.5 * size + (i % 3) * 0.4 * size, z, 0.95 * size, '#ffffff', '#cbd5e1', 2.6 * size, 0.42);
  }

  /** Fireball: a bright core that opens up and cools into dark smoke. */
  spawnBlast(x: number, z: number, radius: number): void {
    const n = Math.round(14 + radius * 4);
    for (let i = 0; i < n; i++) {
      const hot = i % 3;
      this.spawnPuff(x, 0.5 + Math.random() * 0.8, z, radius * (hot ? 0.24 : 0.32),
        hot === 0 ? '#fff3a0' : hot === 1 ? '#ffb020' : '#ff6a1a', hot === 0 ? '#ff7a1a' : '#4a3f48', radius * 2.6, 0.5);
    }
    this.spawnRing(x, z, '#ffd27a', radius * 0.2, radius * 1.25, 0.4);
  }

  spawnLightning(x: number, z: number): void {
    this.strikes.push({ x, z, turn: Math.random() * Math.PI * 2, age: 0 });
  }

  spawnRing(x: number, z: number, color: string, startRadius: number, endRadius: number, duration = 0.45): void {
    this.rings.push({ x, z, color: colorOf(color), age: 0, duration, startScale: startRadius, endScale: endRadius });
  }

  spawnSparks(x: number, y: number, z: number, color: string, count = 6, rng: () => number = Math.random): void {
    const tint = colorOf(color);
    for (let i = 0; i < count; i++) {
      const angle = rng() * Math.PI * 2;
      const spd = 2.5 + rng() * 5.2;
      const vy = 3.4 + rng() * 4.5;
      const duration = 0.35 + rng() * 0.25;
      if (this.sparks.length >= MAX_SPARKS) continue;
      this.sparks.push({
        x, y, z,
        rot: 0,
        color: tint,
        vx: Math.cos(angle) * spd,
        vy,
        vz: Math.sin(angle) * spd,
        age: 0,
        duration,
      });
    }
  }

  spawnProjectile(opts: {
    ownerSquadId: string;
    x: number;
    y: number;
    z: number;
    targetX: number;
    targetZ: number;
    speed: number;
    damage: number;
    splashRadius?: number;
    knockback?: number;
    color: string;
    bolt?: boolean;
    /** Falls from the sky and lands on the target after this many seconds. */
    fallTime?: number;
  }): void {
    const dx = opts.targetX - opts.x;
    const dz = opts.targetZ - opts.z;
    const dist = Math.max(0.01, Math.hypot(dx, dz));
    const fall = opts.fallTime;
    this.projectiles.push({
      bolt: opts.bolt === true,
      glow: colorOf(opts.color),
      ownerSquadId: opts.ownerSquadId,
      x: opts.x,
      y: opts.y,
      z: opts.z,
      vx: fall ? dx / fall : (dx / dist) * opts.speed,
      vy: fall ? (0.5 - opts.y) / fall : 0,
      vz: fall ? dz / fall : (dz / dist) * opts.speed,
      damage: opts.damage,
      splashRadius: opts.splashRadius ?? 0,
      knockback: opts.knockback ?? 0,
      color: opts.color,
      age: 0,
      maxAge: fall ?? Math.min(1.4, (dist + 3.5) / opts.speed),
    });
  }

  spawnSpellZone(
    spellId: string,
    ownerSquadId: string,
    x: number,
    z: number,
    radius: number,
    duration: number,
    color: string,
  ): void {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.32,
      side: THREE.DoubleSide, forceSinglePass: true,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(GEO_DISC, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.11, z);
    mesh.scale.setScalar(radius);
    this.group.add(mesh);

    this.spawnRing(x, z, color, radius * 0.3, radius * 1.08, 0.35);

    this.spellZones.push({
      id: `${spellId}-${Date.now()}-${Math.random()}`,
      spellId,
      ownerSquadId,
      x,
      z,
      radius,
      age: 0,
      duration,
      tickTimer: 0,
      mesh,
    });
  }

  spawnFloatingText(x: number, y: number, z: number, text: string, color: string, scale = 1): void {
    if (this.floatingTexts.length > 48) {
      this.floatingTexts.shift();
    }
    this.floatingTexts.push({
      x,
      y,
      z,
      text,
      color,
      age: 0,
      lifetime: 0.95,
      scale,
    });
  }

  spawnDamage(x: number, y: number, z: number, amount: number, color: string, scale: number): void {
    for (const f of this.floatingTexts) {
      if (f.damage === undefined || f.color !== color || f.age > 0.18) continue;
      if (Math.abs(f.x - x) > 0.9 || Math.abs(f.z - z) > 0.9) continue;
      f.damage += amount;
      f.text = `-${f.damage}`;
      f.scale = Math.min(scale * 1.5, f.scale + 0.05);
      return;
    }
    this.spawnFloatingText(x, y, z, `-${amount}`, color, scale);
    this.floatingTexts[this.floatingTexts.length - 1].damage = amount;
  }

  update(dt: number): void {
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.age += dt;
      if (r.age >= r.duration) removeFast(this.rings, i);
    }
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.age += dt;
      if (s.age >= s.duration) {
        removeFast(this.sparks, i);
        continue;
      }
      s.vy -= 14 * dt;
      s.x += s.vx * dt;
      s.y = Math.max(0.08, s.y + s.vy * dt);
      s.z += s.vz * dt;
      s.rot += dt;
    }

    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const p = this.puffs[i];
      p.age += dt;
      if (p.age >= p.duration) {
        removeFast(this.puffs, i);
        continue;
      }
      const drag = Math.exp(-3.2 * dt);
      p.vx *= drag;
      p.vz *= drag;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
    }
    for (let i = this.strikes.length - 1; i >= 0; i--) {
      this.strikes[i].age += dt;
      if (this.strikes[i].age >= LIGHTNING_TIME) removeFast(this.strikes, i);
    }

    // Floating texts
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const f = this.floatingTexts[i];
      f.age += dt;
      f.y += dt * 2.1;
      if (f.age >= f.lifetime) {
        this.floatingTexts.splice(i, 1);
      }
    }
  }

  /** Rewrites the instance buffers. Call once per rendered frame, after the simulation. */
  sync(visible: (x: number, y: number, z: number, radius: number) => boolean = () => true): void {
    this.ringPool.begin();
    for (const r of this.rings) {
      if (!visible(r.x, 0, r.z, r.endScale)) continue;
      const t = Math.min(1, r.age / r.duration);
      const size = r.startScale + (r.endScale - r.startScale) * (1 - Math.pow(1 - t, 3));
      tmpMatrix.makeScale(size, size, size).setPosition(r.x, 0.14, r.z);
      this.ringPool.push(tmpMatrix, r.color, 0.88 * (1 - t));
    }
    this.ringPool.end();

    this.sparkPool.begin();
    for (const s of this.sparks) {
      if (!visible(s.x, s.y, s.z, 0.3)) continue;
      tmpQuat.setFromEuler(tmpEuler.set(s.rot * 7, s.rot * 5, 0));
      tmpScale.setScalar(Math.max(0.01, 1 - s.age / s.duration));
      this.sparkPool.push(tmpMatrix.compose(tmpPos.set(s.x, s.y, s.z), tmpQuat, tmpScale), s.color);
    }
    this.sparkPool.end();

    this.puffPool.begin();
    for (const p of this.puffs) {
      if (!visible(p.x, p.y, p.z, p.size)) continue;
      const t = p.age / p.duration;
      // Quick pop, short hold, then it melts away.
      const size = p.size * Math.min(1, 0.35 + t * 5) * (1 - Math.pow(Math.max(0, t - 0.25) / 0.75, 2));
      tmpMatrix.makeScale(size, size, size).setPosition(p.x, p.y, p.z);
      this.puffPool.push(tmpMatrix, tmpColor.lerpColors(p.from, p.to, Math.min(1, t * 1.6)));
    }
    this.puffPool.end();

    this.lightningPool.begin();
    for (const l of this.strikes) {
      if (!visible(l.x, 3, l.z, 6)) continue;
      const t = l.age / LIGHTNING_TIME;
      // Two flickers: a white one and a golden one, each with its own shape.
      const second = t > 0.4;
      tmpQuat.setFromAxisAngle(UP, l.turn + (second ? 1.9 : 0));
      tmpMatrix.compose(tmpPos.set(l.x, 0.1, l.z), tmpQuat, tmpScale.set(second ? 0.8 : 1.15, 1, second ? 0.8 : 1.15));
      this.lightningPool.push(tmpMatrix, second ? colorOf('#ffe45c') : colorOf('#ffffff'), second ? (1 - t) / 0.6 : 1);
    }
    this.lightningPool.end();

    this.spherePool.begin();
    this.boltPool.begin();
    this.trailPool.begin();
    for (const p of this.projectiles) {
      if (!visible(p.x, p.y, p.z, 3)) continue;
      const speed = Math.hypot(p.vx, p.vy, p.vz);
      tmpQuat.setFromUnitVectors(FORWARD, tmpDir.set(p.vx, p.vy, p.vz).divideScalar(speed || 1));
      tmpPos.set(p.x, p.y, p.z);
      (p.bolt ? this.boltPool : this.spherePool).push(tmpMatrix.compose(tmpPos, tmpQuat, tmpScale.setScalar(1)), p.glow);
      const length = Math.min(p.bolt ? 2.6 : 2.0, speed * p.age);
      if (length > 0.1) {
        tmpScale.set(p.bolt ? 0.42 : 0.72, 1, length);
        this.trailPool.push(tmpMatrix.compose(tmpPos, tmpQuat, tmpScale), p.glow, 0.7);
      }
    }
    this.spherePool.end();
    this.boltPool.end();
    this.trailPool.end();
  }

  removeProjectileAt(index: number): void {
    removeFast(this.projectiles, index);
  }

  removeSpellZoneAt(index: number): void {
    const z = this.spellZones[index];
    this.group.remove(z.mesh);
    (z.mesh.material as THREE.Material).dispose();
    this.spellZones.splice(index, 1);
  }

  /** Puts one copy of every effect in the batches so they can be compiled before the first fight. */
  prime(): void {
    const lists: unknown[][] = [this.rings, this.sparks, this.puffs, this.strikes, this.projectiles];
    const live = lists.map((list) => list.splice(0));
    this.spawnRing(0, 0, '#ffffff', 1, 1);
    this.spawnSparks(0, 1, 0, '#ffffff', 1);
    this.spawnPuff(0, 1, 0, 1, '#ffffff');
    this.spawnLightning(0, 0);
    for (const bolt of [true, false]) {
      this.spawnProjectile({ ownerSquadId: '', x: 0, y: 1, z: 0, targetX: 0, targetZ: 5, speed: 10, damage: 0, color: '#ffffff', bolt });
    }
    for (const p of this.projectiles) p.age = 0.1;
    this.sync();
    lists.forEach((list, i) => list.splice(0, list.length, ...live[i]));
  }

  clear(): void {
    this.projectiles.length = 0;
    while (this.spellZones.length > 0) this.removeSpellZoneAt(0);
    this.rings.length = 0;
    this.sparks.length = 0;
    this.puffs.length = 0;
    this.strikes.length = 0;
    this.floatingTexts.length = 0;
    this.sync();
  }
}

/** Order does not matter for effects, so removal never shifts the array. */
function removeFast<T>(list: T[], index: number): void {
  const last = list.pop()!;
  if (index < list.length) list[index] = last;
}
