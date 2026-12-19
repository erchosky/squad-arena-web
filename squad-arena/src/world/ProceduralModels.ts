import { staticModel } from './StaticModels';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { HeroDefinition, HeroRarity } from '../data/heroes';
import { AssetLibrary, type AnimKind } from './AssetLibrary';

export type MonsterKind =
  | 'crate'
  | 'skeleton'
  | 'slime'
  | 'golem'
  | 'boss'
  | 'pinata'
  | 'loot_goblin'
  | 'bowler'
  | 'minipekka'
  | 'hatchling';
export type LootKind = import('../game/Feast').Food | 'stick' | 'coin' | 'gem' | 'boot' | 'heart' | 'spell' | 'key' | 'fusionKey';

const matCache = new Map<string, THREE.MeshToonMaterial>();
const basicMatCache = new Map<string, THREE.MeshBasicMaterial>();
const OUTLINE_MAT = new THREE.MeshBasicMaterial({
  color: '#1a1126',
  side: THREE.BackSide,
});

// Crisp 3-band toon gradient map for bold Supercell cartoon lighting!
function createToonGradient(): THREE.DataTexture {
  const data = new Uint8Array([
    130, 130, 145, 255,
    210, 210, 215, 255,
    255, 255, 255, 255,
  ]);
  const tex = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

const TOON_GRADIENT = createToonGradient();

function toonMat(color: string, emissive = '#000000', emissiveIntensity = 0): THREE.MeshToonMaterial {
  const key = `${color}|${emissive}|${emissiveIntensity}`;
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshToonMaterial({
      color,
      gradientMap: TOON_GRADIENT,
      emissive,
      emissiveIntensity,
    });
    matCache.set(key, m);
  }
  return m;
}

function basicMat(color: string, opacity = 1): THREE.MeshBasicMaterial {
  const key = `${color}|${opacity}`;
  let m = basicMatCache.get(key);
  if (!m) {
    m = new THREE.MeshBasicMaterial({
      color,
      transparent: opacity < 1,
      opacity,
      depthWrite: opacity >= 1,
    });
    basicMatCache.set(key, m);
  }
  return m;
}

function addOutline(parent: THREE.Object3D, mesh: THREE.Mesh, thickness = 1.09): void {
  const outline = new THREE.Mesh(mesh.geometry, OUTLINE_MAT);
  outline.position.copy(mesh.position);
  outline.rotation.copy(mesh.rotation);
  outline.scale.copy(mesh.scale).multiplyScalar(thickness);
  parent.add(outline);
}

// Soft feathered radial ground contact shadow (Supercell toybox grounding!)
function createSoftShadowMaterial(): THREE.MeshBasicMaterial {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 10, 64, 64, 60);
  grad.addColorStop(0, 'rgba(12, 18, 28, 0.56)');
  grad.addColorStop(0.55, 'rgba(12, 18, 28, 0.34)');
  grad.addColorStop(0.85, 'rgba(12, 18, 28, 0.10)');
  grad.addColorStop(1, 'rgba(12, 18, 28, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
  });
}

const SOFT_SHADOW_MAT = createSoftShadowMaterial();
const CHEST_PEDESTAL_STONE_MAT = new THREE.MeshStandardMaterial({
  color: '#cbd5e1',
  roughness: 0.72,
  metalness: 0.06,
});
const CHEST_PEDESTAL_TRIM_MAT = new THREE.MeshStandardMaterial({
  color: '#64748b',
  roughness: 0.78,
  metalness: 0.08,
});

// Chunky Chibi shared geometries (big readable heads & toy proportions!)
/**
 * The hero showcase used to blend this shadow straight on the canvas, in display space. It is composed in
 * linear light now, where the same alpha looks much fainter, so the alpha is converted to match.
 */
const SHOWCASE_SHADOW_MAT = SOFT_SHADOW_MAT.clone();
SHOWCASE_SHADOW_MAT.onBeforeCompile = (shader) => {
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <opaque_fragment>',
    'diffuseColor.a = 1.0 - pow(1.0 - diffuseColor.a, 2.2);\n#include <opaque_fragment>',
  );
};

export function useShowcaseShadow(root: THREE.Object3D): void {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.material === SOFT_SHADOW_MAT) mesh.material = SHOWCASE_SHADOW_MAT;
  });
}

const GEO_SHADOW = new THREE.PlaneGeometry(1.65, 1.65);
/** The soft disc under every hero, so a match can draw all of them in one call. */
export const CONTACT_SHADOW = { geometry: GEO_SHADOW, material: SOFT_SHADOW_MAT };
const GEO_BODY = new THREE.CapsuleGeometry(0.36, 0.28, 6, 12);
const GEO_HEAD = new THREE.SphereGeometry(0.46, 16, 14);
const GEO_EYE_WHITE = new THREE.SphereGeometry(0.11, 8, 8);
const GEO_EYE_PUPIL = new THREE.SphereGeometry(0.065, 8, 8);
const GEO_FOOT = new THREE.SphereGeometry(0.17, 8, 8);
// Shared chest pedestal pieces (were rebuilt for every chest spawn and never freed)
const GEO_PED_BASE = new THREE.BoxGeometry(2.75, 0.22, 2.75);
const GEO_PED_TOP = new THREE.BoxGeometry(2.42, 0.08, 2.42);
const GEO_PED_INLAY = new THREE.BoxGeometry(2.02, 0.03, 2.02);
const GEO_PED_RING = new THREE.RingGeometry(1.72, 2.08, 28);
// One pair for every fused hero (they used to leak a new ring and star per fusion)
const GEO_FUSION_AURA = new THREE.RingGeometry(0.85, 1.12, 28);
const GEO_FUSION_STAR = new THREE.OctahedronGeometry(0.32, 0);

/** Hero root that can sleep: offscreen heroes skip the matrix update of their ~80 bones. */
class UnitGroup extends THREE.Group {
  asleep = false;

  updateMatrixWorld(force?: boolean): void {
    if (!this.asleep) super.updateMatrixWorld(force);
  }
}

export interface UnitVisualRefs {
  group: THREE.Group;
  bodyPivot: THREE.Group;
  weaponPivot: THREE.Group;
  fusionCrown?: THREE.Group;
  /** Shared glowing variant of every material (hit flash, stealth glow); null restores the normal look. */
  setTint: (color: string | null, intensity?: number) => void;
  /** Advances the skeleton. Offscreen heroes bank the time and catch up when they are seen again. */
  animate: (dt: number, onScreen?: boolean) => void;
  mixer?: THREE.AnimationMixer;
  actions?: Partial<Record<AnimKind, THREE.AnimationAction>>;
  currentAnim?: AnimKind;
  setAnimState?: (state: AnimKind, timeScale?: number) => void;
}

export function createHeroMesh(hero: HeroDefinition, isFused: boolean, outfit?: string): UnitVisualRefs {
  const v = hero.visuals;
  const group = new UnitGroup();
  let mixer: THREE.AnimationMixer | undefined;
  let banked = 0;
  const animate = (dt: number, onScreen = true) => {
    group.asleep = !onScreen;
    group.visible = onScreen;
    banked += dt;
    if (!onScreen) return;
    mixer?.update(banked);
    banked = 0;
  };
  const baseScale = v.scale * (isFused ? 1.52 : 1.12);

  // Try REAL converted Squad Busters 3D GLB model + REAL skeletal animations!
  const alias = outfit && AssetLibrary.has(outfit) ? outfit
    : isFused && hero.fusedModelAlias && AssetLibrary.has(hero.fusedModelAlias)
    ? hero.fusedModelAlias
    : hero.modelAlias;
  const targetHeight = (isFused ? 2.65 : 1.82) * v.scale;
  group.userData.modelAlias = alias;
  const glb = AssetLibrary.instantiate(alias, targetHeight);
  if (glb) {
    const shadow = new THREE.Mesh(GEO_SHADOW, SOFT_SHADOW_MAT);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.04;
    shadow.scale.setScalar(baseScale * 1.15);
    group.add(shadow);
    group.userData.contactShadow = shadow;

    const bodyPivot = new THREE.Group();
    bodyPivot.add(glb.root);
    group.add(bodyPivot);

    const weaponPivot = new THREE.Group();
    bodyPivot.add(weaponPivot);

    let fusionCrown: THREE.Group | undefined;
    if (isFused) {
      const aura = new THREE.Mesh(
        GEO_FUSION_AURA,
        basicMat('#fde047', 0.92),
      );
      aura.rotation.x = -Math.PI / 2;
      aura.position.y = 0.06;
      group.add(aura);

      fusionCrown = new THREE.Group();
      fusionCrown.position.y = targetHeight + 0.42;
      const star = new THREE.Mesh(
        GEO_FUSION_STAR,
        toonMat('#fde047', '#f59e0b', 0.78),
      );
      fusionCrown.add(star);
      group.add(fusionCrown);
    }

    // Bind REAL skeletal animations (idle / run / attack) via AnimationMixer!
    const clips = AssetLibrary.getHeroAnimations(alias);
    let actions: Partial<Record<AnimKind, THREE.AnimationAction>> | undefined;
    let currentAnim: AnimKind | undefined;
    let setAnimState: ((state: AnimKind, timeScale?: number) => void) | undefined;

    if (clips && (clips.idle || clips.run || clips.attack)) {
      mixer = new THREE.AnimationMixer(glb.clonedScene);
      actions = {};
      if (clips.idle) actions.idle = mixer.clipAction(clips.idle);
      if (clips.run) actions.run = mixer.clipAction(clips.run);
      if (clips.attack) actions.attack = mixer.clipAction(clips.attack);

      const startAction = actions.idle ?? actions.run ?? actions.attack;
      if (startAction) {
        startAction.play();
        mixer.update(0);
        currentAnim = actions.idle ? 'idle' : actions.run ? 'run' : 'attack';
      }

      setAnimState = (next: AnimKind, timeScale = 1) => {
        if (!actions) return;
        const actual = actions[next] ? next : actions.idle ? 'idle' : actions.run ? 'run' : 'attack';
        const targetAction = actions[actual];
        if (!targetAction) return;
        targetAction.timeScale = timeScale;
        if (currentAnim === actual) return;
        const prevAction = currentAnim ? actions[currentAnim] : undefined;
        targetAction.reset().setEffectiveTimeScale(timeScale).setEffectiveWeight(1).play();
        if (prevAction && prevAction !== targetAction) {
          prevAction.crossFadeTo(targetAction, 0.12, false);
        }
        currentAnim = actual;
      };
    }

    return {
      group,
      bodyPivot,
      weaponPivot,
      fusionCrown,
      setTint: glb.setTint,
      animate,
      mixer,
      actions,
      get currentAnim() { return currentAnim; },
      setAnimState,
    };
  }

  // Fallback procedural chibi hero if local GLB not present
  const shadow = new THREE.Mesh(GEO_SHADOW, SOFT_SHADOW_MAT);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.04;
  shadow.scale.setScalar(baseScale);
  group.add(shadow);
  group.userData.contactShadow = shadow;

  const bodyPivot = new THREE.Group();
  bodyPivot.scale.setScalar(baseScale);
  group.add(bodyPivot);

  let yOffset = 0;

  // Jinete rides a chunky cartoon boar!
  if (hero.id === 'jinete') {
    const boar = new THREE.Group();
    const boarBody = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.38, 0.5, 6, 12),
      toonMat('#8c4519'),
    );
    boarBody.rotation.x = Math.PI / 2;
    boarBody.position.set(0, 0.44, 0);
    boarBody.castShadow = true;
    boar.add(boarBody);
    addOutline(boar, boarBody, 1.08);

    const snout = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.24, 10), toonMat('#f59e0b'));
    snout.rotation.x = Math.PI / 2;
    snout.position.set(0, 0.42, 0.52);
    boar.add(snout);

    const tuskGeo = new THREE.ConeGeometry(0.06, 0.25, 6);
    const tuskMat = toonMat('#fffbeb');
    for (const side of [-1, 1]) {
      const tusk = new THREE.Mesh(tuskGeo, tuskMat);
      tusk.position.set(side * 0.18, 0.43, 0.56);
      tusk.rotation.x = Math.PI / 3;
      boar.add(tusk);
    }
    bodyPivot.add(boar);
    yOffset = 0.38;
  }

  // Chunky boots/feet
  const bootMat = toonMat('#33241c');
  for (const s of [-1, 1]) {
    const foot = new THREE.Mesh(GEO_FOOT, bootMat);
    foot.scale.set(1, 0.72, 1.35);
    foot.position.set(s * 0.19, 0.13 + yOffset, 0.06);
    bodyPivot.add(foot);
  }

  // Torso (cloned mat for hit-flash support)
  const bodyMat = toonMat(v.bodyColor).clone();
  const torso = new THREE.Mesh(GEO_BODY, bodyMat);
  torso.position.y = 0.52 + yOffset;
  torso.castShadow = true;
  bodyPivot.add(torso);
  addOutline(bodyPivot, torso, 1.09);

  // Belt / sash accent
  const belt = new THREE.Mesh(
    new THREE.CylinderGeometry(0.38, 0.39, 0.16, 12),
    toonMat(v.accentColor),
  );
  belt.position.y = 0.46 + yOffset;
  bodyPivot.add(belt);

  // Big Chibi Head with cartoon outline!
  const skinMat = toonMat(v.skinColor).clone();
  const head = new THREE.Mesh(GEO_HEAD, skinMat);
  head.position.y = 1.15 + yOffset;
  head.castShadow = true;
  bodyPivot.add(head);
  addOutline(bodyPivot, head, 1.07);

  // Expressive Cartoon Eyes (white sclera + dark pupils + brows!)
  const whiteMat = toonMat('#ffffff');
  const pupilMat = toonMat('#111827');
  for (const side of [-1, 1]) {
    const ew = new THREE.Mesh(GEO_EYE_WHITE, whiteMat);
    ew.position.set(side * 0.16, 1.18 + yOffset, 0.37);
    bodyPivot.add(ew);

    const ep = new THREE.Mesh(GEO_EYE_PUPIL, pupilMat);
    ep.position.set(side * 0.16, 1.18 + yOffset, 0.44);
    bodyPivot.add(ep);

    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.055, 0.06), toonMat(v.hairOrHatColor));
    brow.position.set(side * 0.16, 1.3 + yOffset, 0.42);
    brow.rotation.z = side * -0.18;
    bodyPivot.add(brow);
  }

  // Iconic Headgear / Hair Silhouettes
  const hatMat = toonMat(v.hairOrHatColor);
  switch (v.hatStyle) {
    case 'viking': {
      const hair = new THREE.Mesh(
        new THREE.SphereGeometry(0.49, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
        hatMat,
      );
      hair.position.y = 1.19 + yOffset;
      bodyPivot.add(hair);
      addOutline(bodyPivot, hair, 1.07);
      // Iconic thick golden horseshoe mustache!
      const stache = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.14, 0.16), hatMat);
      stache.position.set(0, 1.02 + yOffset, 0.4);
      bodyPivot.add(stache);
      break;
    }
    case 'hood': {
      const hood = new THREE.Mesh(new THREE.ConeGeometry(0.54, 0.68, 10), hatMat);
      hood.position.set(0, 1.56 + yOffset, -0.05);
      hood.rotation.x = -0.22;
      bodyPivot.add(hood);
      addOutline(bodyPivot, hood, 1.08);
      break;
    }
    case 'beanie': {
      const beanie = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.47, 0.32, 12), hatMat);
      beanie.position.y = 1.5 + yOffset;
      bodyPivot.add(beanie);
      addOutline(bodyPivot, beanie, 1.08);
      const beard = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.24, 0.18), hatMat);
      beard.position.set(0, 0.96 + yOffset, 0.36);
      bodyPivot.add(beard);
      break;
    }
    case 'feathers': {
      const comb = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.34, 0.46), hatMat);
      comb.position.set(0, 1.62 + yOffset, 0.04);
      bodyPivot.add(comb);
      addOutline(bodyPivot, comb, 1.1);
      const beak = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.34, 6), toonMat('#f59e0b'));
      beak.rotation.x = Math.PI / 2;
      beak.position.set(0, 1.08 + yOffset, 0.49);
      bodyPivot.add(beak);
      break;
    }
    case 'bandana': {
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.09, 6, 16), toonMat('#facc15'));
      band.rotation.x = Math.PI / 2;
      band.position.y = 1.38 + yOffset;
      bodyPivot.add(band);
      const hair = new THREE.Mesh(new THREE.SphereGeometry(0.42, 10, 10), hatMat);
      hair.position.set(0, 1.36 + yOffset, -0.2);
      bodyPivot.add(hair);
      addOutline(bodyPivot, hair, 1.07);
      break;
    }
    case 'wizard': {
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.68, 0.09, 14), hatMat);
      brim.position.y = 1.48 + yOffset;
      bodyPivot.add(brim);
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.82, 10), hatMat);
      cone.position.y = 1.9 + yOffset;
      bodyPivot.add(cone);
      addOutline(bodyPivot, cone, 1.08);
      break;
    }
    case 'mohawk': {
      const crest = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.38, 0.56), hatMat);
      crest.position.set(0, 1.62 + yOffset, -0.02);
      bodyPivot.add(crest);
      break;
    }
    case 'wings': {
      const wingMat = toonMat('#fef9c3', '#fde047', 0.3);
      for (const side of [-1, 1]) {
        const wing = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.44, 0.09), wingMat);
        wing.position.set(side * 0.52, 0.85 + yOffset, -0.25);
        wing.rotation.y = side * -0.4;
        wing.rotation.z = side * 0.25;
        bodyPivot.add(wing);
      }
      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(0.32, 0.055, 8, 16),
        toonMat('#fde047', '#f59e0b', 0.5),
      );
      halo.rotation.x = Math.PI / 2;
      halo.position.y = 1.72 + yOffset;
      bodyPivot.add(halo);
      break;
    }
    case 'cap': {
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.26, 12), toonMat('#ffffff'));
      cap.position.y = 1.54 + yOffset;
      bodyPivot.add(cap);
      addOutline(bodyPivot, cap, 1.07);
      const cross = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.09), toonMat('#22c55e', '#22c55e', 0.35));
      cross.position.set(0, 1.54 + yOffset, 0.43);
      bodyPivot.add(cross);
      break;
    }
    case 'crown': {
      const crown = new THREE.Mesh(
        new THREE.CylinderGeometry(0.44, 0.36, 0.34, 7),
        toonMat('#fde047', '#f59e0b', 0.32),
      );
      crown.position.y = 1.62 + yOffset;
      bodyPivot.add(crown);
      addOutline(bodyPivot, crown, 1.09);
      break;
    }
    default:
      break;
  }

  // Oversized Chunky Toy Weapon Pivot
  const weaponPivot = new THREE.Group();
  weaponPivot.position.set(0.48, 0.62 + yOffset, 0.18);
  bodyPivot.add(weaponPivot);

  const wMat = toonMat(isFused && hero.id === 'bruto' ? '#facc15' : v.weaponColor);
  switch (v.weaponStyle) {
    case 'sword':
    case 'greatsword': {
      const len = v.weaponStyle === 'greatsword' ? 1.38 : 1.0;
      const w = v.weaponStyle === 'greatsword' ? 0.22 : 0.16;
      const blade = new THREE.Mesh(new THREE.BoxGeometry(w, len, 0.08), wMat);
      blade.position.set(0, len * 0.45, 0.16);
      blade.rotation.x = 0.45;
      blade.castShadow = true;
      weaponPivot.add(blade);
      addOutline(weaponPivot, blade, 1.12);
      const guard = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.11, 0.12), toonMat('#f59e0b'));
      guard.position.set(0, 0.06, 0.08);
      weaponPivot.add(guard);
      break;
    }
    case 'dagger': {
      const dagger = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.68, 5), wMat);
      dagger.rotation.x = Math.PI / 2;
      dagger.position.set(0, 0, 0.32);
      weaponPivot.add(dagger);
      addOutline(weaponPivot, dagger, 1.12);
      break;
    }
    case 'axe': {
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.05, 6), toonMat('#78350f'));
      handle.position.set(0, 0.35, 0.12);
      handle.rotation.x = 0.35;
      weaponPivot.add(handle);
      const headAxe = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.4, 0.46), wMat);
      headAxe.position.set(0, 0.72, 0.32);
      weaponPivot.add(headAxe);
      addOutline(weaponPivot, headAxe, 1.1);
      break;
    }
    case 'bow':
    case 'crossbow': {
      const bow = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.065, 6, 14, Math.PI), wMat);
      bow.rotation.y = Math.PI / 2;
      bow.position.set(0, 0.06, 0.28);
      weaponPivot.add(bow);
      if (v.weaponStyle === 'crossbow') {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.11, 0.72), toonMat('#a855f7'));
        rail.position.set(0, 0.06, 0.36);
        weaponPivot.add(rail);
      }
      break;
    }
    case 'shotgun': {
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.88, 8), wMat);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, 0.06, 0.42);
      weaponPivot.add(barrel);
      addOutline(weaponPivot, barrel, 1.12);
      break;
    }
    case 'staff': {
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 1.25, 8), toonMat('#7c2d12'));
      rod.position.set(0, 0.42, 0.12);
      weaponPivot.add(rod);
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), toonMat('#fb923c', '#f97316', 0.95));
      orb.position.set(0, 1.08, 0.14);
      weaponPivot.add(orb);
      break;
    }
    case 'hammer': {
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.0, 6), toonMat('#78350f'));
      shaft.position.set(0, 0.35, 0.12);
      weaponPivot.add(shaft);
      const mallet = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 0.52), wMat);
      mallet.position.set(0, 0.82, 0.16);
      weaponPivot.add(mallet);
      addOutline(weaponPivot, mallet, 1.1);
      break;
    }
    case 'spear': {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 1.35, 6), wMat);
      pole.position.set(0, 0.45, 0.12);
      pole.rotation.x = 0.25;
      weaponPivot.add(pole);
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.42, 6), toonMat('#fef08a', '#facc15', 0.45));
      tip.position.set(0, 1.12, 0.28);
      weaponPivot.add(tip);
      break;
    }
    case 'medkit': {
      const pack = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.3, 0.22), toonMat('#ffffff'));
      pack.position.set(0, 0.05, 0.22);
      weaponPivot.add(pack);
      const plus = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 0.25), wMat);
      plus.position.set(0, 0.05, 0.22);
      weaponPivot.add(plus);
      break;
    }
    default:
      break;
  }

  // Golden Fusion Ring + Floating Crown Star
  let fusionCrown: THREE.Group | undefined;
  if (isFused) {
    const aura = new THREE.Mesh(
      new THREE.RingGeometry(0.68, 0.9, 24),
      basicMat('#fde047', 0.92),
    );
    aura.rotation.x = -Math.PI / 2;
    aura.position.y = 0.06;
    group.add(aura);

    fusionCrown = new THREE.Group();
    fusionCrown.position.y = (2.15 + yOffset) * baseScale;
    const star = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.3, 0),
      toonMat('#fde047', '#f59e0b', 0.75),
    );
    fusionCrown.add(star);
    group.add(fusionCrown);
  }

  return {
    group,
    bodyPivot,
    weaponPivot,
    fusionCrown,
    animate,
    setTint: (color, intensity = 0) => {
      for (const mat of [bodyMat, skinMat]) {
        if (color) mat.emissive.set(color);
        mat.emissiveIntensity = color ? intensity : 0;
      }
    },
  };
}

export function createMonsterMesh(kind: MonsterKind, overrideAlias?: string, animatedBody?: THREE.Group): THREE.Group {
  const group = new THREE.Group();

  const aliasMap: Record<MonsterKind, { alias: string; h: number }> = {
    crate: { alias: 'crate', h: 1.65 },
    slime: { alias: 'monster_guard', h: 2.05 },
    skeleton: { alias: 'skeleton', h: 1.9 },
    bowler: { alias: 'monster_bowler', h: 2.35 },
    minipekka: { alias: 'monster_minipekka', h: 2.05 },
    hatchling: { alias: 'hatchling', h: 1.3 },
    golem: { alias: 'golem', h: 2.9 },
    boss: { alias: overrideAlias ?? 'boss', h: 4.5 },
    pinata: { alias: 'pinata', h: 2.6 },
    loot_goblin: { alias: 'monster_sneakygoblin', h: 1.85 },
  };
  const spec = aliasMap[kind];
  const glb = animatedBody ?? staticModel(spec.alias, spec.h) ?? (overrideAlias ? staticModel('boss', spec.h) : null);
  if (glb) {
    const shR = kind === 'boss' ? 2.8 : kind === 'golem' ? 2.0 : 1.35;
    const shadow = new THREE.Mesh(GEO_SHADOW, SOFT_SHADOW_MAT);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.05;
    shadow.scale.setScalar(shR);
    group.add(shadow);
    // Small enemies already have contact shadows. Reserve mobile shadow passes for
    // heroes, larger enemies and landmarks.
    if (spec.h <= 2.05 && matchMedia('(pointer: coarse)').matches) {
      for (const part of glb.children) part.castShadow = false;
    }
    group.add(glb);
    return group;
  }

  if (kind === 'crate') {
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(1.0, 14), basicMat('#0a1a0d', 0.36));
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.04;
    group.add(shadow);

    const box = new THREE.Mesh(new THREE.BoxGeometry(1.45, 1.35, 1.45), toonMat('#2563eb', '#1d4ed8', 0.15));
    box.position.y = 0.7;
    box.castShadow = true;
    group.add(box);
    addOutline(group, box, 1.07);

    const trim = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.26, 1.52), toonMat('#facc15'));
    trim.position.y = 0.72;
    group.add(trim);

    const lid = new THREE.Mesh(new THREE.BoxGeometry(1.54, 0.26, 1.54), toonMat('#38bdf8'));
    lid.position.y = 1.38;
    group.add(lid);
    return group;
  }

  if (kind === 'slime') {
    const body = new THREE.Mesh(
      new THREE.SphereGeometry(0.88, 14, 12),
      toonMat('#22d3ee', '#06b6d4', 0.25),
    );
    body.scale.set(1.12, 0.88, 1.12);
    body.position.y = 0.68;
    body.castShadow = true;
    group.add(body);
    addOutline(group, body, 1.08);
    for (const s of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), toonMat('#0f172a'));
      eye.position.set(s * 0.28, 0.82, 0.78);
      group.add(eye);
    }
    return group;
  }

  if (kind === 'skeleton') {
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.36, 0.45, 6, 10), toonMat('#f1f5f9'));
    body.position.y = 0.72;
    body.castShadow = true;
    group.add(body);
    addOutline(group, body, 1.08);
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.45, 12, 10), toonMat('#ffffff'));
    skull.position.y = 1.42;
    group.add(skull);
    addOutline(group, skull, 1.07);
    for (const s of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.1, 6, 6), toonMat('#ef4444', '#ef4444', 0.8));
      eye.position.set(s * 0.16, 1.44, 0.37);
      group.add(eye);
    }
    const sword = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.95, 0.08), toonMat('#94a3b8'));
    sword.position.set(0.52, 0.92, 0.26);
    sword.rotation.x = 0.5;
    group.add(sword);
    return group;
  }

  if (kind === 'golem') {
    const body = new THREE.Mesh(new THREE.DodecahedronGeometry(1.32, 0), toonMat('#64748b'));
    body.position.y = 1.38;
    body.castShadow = true;
    group.add(body);
    addOutline(group, body, 1.06);
    const core = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.55, 0),
      toonMat('#e879f9', '#c026d3', 0.95),
    );
    core.position.set(0, 1.42, 0.96);
    group.add(core);
    for (const s of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.65, 1.25, 0.65), toonMat('#475569'));
      arm.position.set(s * 1.42, 1.12, 0.18);
      arm.castShadow = true;
      group.add(arm);
      addOutline(group, arm, 1.08);
    }
    return group;
  }

  // Mega Boss Titan
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(2.4, 20), basicMat('#0a1a0d', 0.45));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.05;
  group.add(shadow);

  const hull = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.5, 2.0), toonMat('#475569'));
  hull.position.y = 1.75;
  hull.castShadow = true;
  group.add(hull);
  addOutline(group, hull, 1.06);

  const chestGem = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.76, 0),
    toonMat('#10b981', '#34d399', 1.1),
  );
  chestGem.position.set(0, 1.88, 1.08);
  group.add(chestGem);

  const head = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.1, 1.25), toonMat('#1e293b'));
  head.position.y = 3.45;
  head.castShadow = true;
  group.add(head);
  addOutline(group, head, 1.07);

  const visor = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.28, 0.22), toonMat('#ef4444', '#ef4444', 1.2));
  visor.position.set(0, 3.48, 0.62);
  group.add(visor);

  for (const s of [-1, 1]) {
    const cannon = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.42, 2.0, 10), toonMat('#334155'));
    cannon.rotation.x = Math.PI / 2;
    cannon.position.set(s * 1.72, 1.98, 0.5);
    cannon.castShadow = true;
    group.add(cannon);
  }
  return group;
}

export function createChestMesh(rarity: HeroRarity, world: import('./SceneMapLoader').WorldThemeId): {
  group: THREE.Group;
  glowRing: THREE.Mesh;
} {
  const colors: Record<HeroRarity, { body: string; lid: string; ring: string }> = {
    common: { body: '#2563eb', lid: '#38bdf8', ring: '#38bdf8' },
    rare: { body: '#ea580c', lid: '#fb923c', ring: '#fb923c' },
    epic: { body: '#9333ea', lid: '#c084fc', ring: '#d946ef' },
  };
  const pal = colors[rarity];
  const group = new THREE.Group();

  const platform = AssetLibrary.combatModel(`pedestal_${world}_${rarity}`)?.clone();
  if (platform) {
    // The pack uses Z up. Align the top face with the resting and opening rigs.
    platform.rotation.x = -Math.PI / 2;
    platform.scale.setScalar(3.9);
    platform.geometry.computeBoundingBox();
    platform.position.y = .28 - platform.geometry.boundingBox!.max.z * platform.scale.z;
    platform.receiveShadow = true;
    group.add(platform);
  } else {
    const pedBase = new THREE.Mesh(GEO_PED_BASE, CHEST_PEDESTAL_TRIM_MAT);
    pedBase.position.y = 0.11;
    pedBase.receiveShadow = true;
    pedBase.castShadow = true;
    group.add(pedBase);

    const pedTop = new THREE.Mesh(GEO_PED_TOP, CHEST_PEDESTAL_STONE_MAT);
    pedTop.position.y = 0.24;
    pedTop.receiveShadow = true;
    group.add(pedTop);

    const pedInlay = new THREE.Mesh(GEO_PED_INLAY, basicMat(pal.ring, 0.42));
    pedInlay.position.y = 0.285;
    group.add(pedInlay);
  }

  const glowRing = new THREE.Mesh(
    GEO_PED_RING,
    basicMat(pal.ring, 0.88),
  );
  glowRing.rotation.x = -Math.PI / 2;
  glowRing.position.y = 0.07;
  group.add(glowRing);

  const glb = staticModel(`chest_${rarity}`, 2.1);
  if (glb) {
    glb.name = 'chest-body';
    glb.position.y = 0.28;
    group.add(glb);
    return { group, glowRing };
  }

  const bodyMesh = new THREE.Mesh(new THREE.BoxGeometry(1.75, 1.05, 1.35), toonMat(pal.body));
  bodyMesh.position.y = 0.54;
  bodyMesh.castShadow = true;
  group.add(bodyMesh);
  addOutline(group, bodyMesh, 1.07);

  const trim = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.24, 1.42), toonMat('#facc15'));
  trim.position.y = 0.94;
  group.add(trim);

  const lid = new THREE.Mesh(
    new THREE.CylinderGeometry(0.68, 0.68, 1.8, 10, 1, false, 0, Math.PI),
    toonMat(pal.lid),
  );
  lid.rotation.z = Math.PI / 2;
  lid.rotation.x = -Math.PI / 2;
  lid.position.y = 1.04;
  lid.castShadow = true;
  group.add(lid);

  const lock = new THREE.Mesh(
    new THREE.BoxGeometry(0.34, 0.4, 0.2),
    toonMat('#fde047', '#f59e0b', 0.45),
  );
  lock.position.set(0, 0.95, 0.74);
  group.add(lock);

  return { group, glowRing };
}

export function createTreeMesh(
  scale = 1,
  leafColors: [string, string] = ['#2ea836', '#46c944'],
  alias = 'tree',
): THREE.Group {
  const group = new THREE.Group();
  const glb = staticModel(AssetLibrary.has(alias) ? alias : 'tree', 4.1 * scale);
  if (glb) {
    const shadow = new THREE.Mesh(GEO_SHADOW, SOFT_SHADOW_MAT);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.04;
    shadow.scale.setScalar(1.85 * scale);
    group.add(shadow);
    group.add(glb);
    return group;
  }
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(1.35 * scale, 14), basicMat('#0a190d', 0.34));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.04;
  group.add(shadow);

  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32 * scale, 0.46 * scale, 1.5 * scale, 8),
    toonMat('#8c4519'),
  );
  trunk.position.y = 0.75 * scale;
  trunk.castShadow = true;
  group.add(trunk);

  const foliage1 = new THREE.Mesh(
    new THREE.ConeGeometry(1.5 * scale, 2.0 * scale, 9),
    toonMat(leafColors[0]),
  );
  foliage1.position.y = 2.1 * scale;
  foliage1.castShadow = true;
  group.add(foliage1);
  addOutline(group, foliage1, 1.06);

  const foliage2 = new THREE.Mesh(
    new THREE.ConeGeometry(1.12 * scale, 1.7 * scale, 9),
    toonMat(leafColors[1]),
  );
  foliage2.position.y = 3.25 * scale;
  foliage2.castShadow = true;
  group.add(foliage2);
  addOutline(group, foliage2, 1.06);

  return group;
}

/** Geometry, material and resting transform of every piece of a pickup, ready for instancing. */
export function lootParts(
  kind: LootKind, color?: string, spellId?: string,
): { geometry: THREE.BufferGeometry; material: THREE.Material; base: THREE.Matrix4 }[] {
  const source = createLootMesh(kind, color, spellId);
  source.updateMatrixWorld(true);
  const parts: { geometry: THREE.BufferGeometry; material: THREE.Material; base: THREE.Matrix4 }[] = [];
  source.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh) parts.push({ geometry: mesh.geometry, material: mesh.material as THREE.Material, base: mesh.matrixWorld.clone() });
  });
  return parts;
}

export function createLootMesh(kind: LootKind, colorOverride?: string, spellId?: string): THREE.Object3D {
  if (kind === 'stick') {
    const stick = staticModel('rainbow_stick', 1.65);
    if (stick) {
      stick.rotation.z = -.55;
      return stick;
    }
  }
  const name = kind === 'spell' ? (spellId === 'fuego' ? 'wizard_fireball' : 'spell_' + spellId) : kind;
  const original = AssetLibrary.combatModel(name);
  if (original) {
    const model = original.clone();
    model.rotation.x = spellId === 'fuego' ? Math.PI : -Math.PI / 2;
    model.scale.setScalar(kind === 'spell' ? 1.55 : kind === 'fusionKey' ? 1.65 : kind === 'heart' ? 1.12 : 1.35);
    model.castShadow = true;
    return model;
  }
  if (kind === 'boot') {
    const glb = staticModel('golden_boot', 1.05);
    if (glb) {
      // The model comes standing on its heel: lay it down on the sole and centre it.
      const upright = new THREE.Group();
      glb.position.y = -0.5;
      const pivot = new THREE.Group();
      pivot.rotation.x = -Math.PI / 2;
      pivot.add(glb);
      upright.add(pivot);
      return upright;
    }
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.56, 0.72), toonMat('#38bdf8', '#0ea5e9', 0.6));
    mesh.castShadow = true;
    return mesh;
  }
  if (kind === 'coin') return coinMesh();
  if (kind === 'gem') return gemMesh();
  if (kind === 'key' || kind === 'fusionKey') return keyMesh();
  if (kind === 'heart') return heartMesh();
  const spellColor = colorOverride ?? '#c084fc';
  return potionMesh(spellColor);
}

/** Paints a whole geometry in one colour, so differently coloured pieces can share a mesh. */
function tint(geometry: THREE.BufferGeometry, color: string): THREE.BufferGeometry {
  const c = new THREE.Color(color);
  const data = new Float32Array(geometry.attributes.position.count * 3);
  for (let i = 0; i < data.length; i += 3) c.toArray(data, i);
  return geometry.setAttribute('color', new THREE.BufferAttribute(data, 3));
}

/** Joins painted pieces into one hard-edged geometry. */
function facets(...pieces: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(pieces.map((piece) => {
    const flat = piece.index ? piece.toNonIndexed() : piece;
    flat.deleteAttribute('uv');
    return flat;
  }));
  merged.computeVertexNormals();
  return merged;
}

const treasureMat = (emissive: string, intensity: number) =>
  new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: TOON_GRADIENT, emissive, emissiveIntensity: intensity });

let coinTemplate: THREE.Mesh | null = null;
let gemTemplate: THREE.Mesh | null = null;
let keyTemplate: THREE.Mesh | null = null;

/** Coin with a raised rim, a sunken face and an embossed star on both sides. */
function coinMesh(): THREE.Mesh {
  if (!coinTemplate) {
    const ring = (inner: number, outer: number, z0: number, z1: number) =>
      new THREE.CylinderGeometry(inner, outer, z1 - z0, 28, 1, true).rotateX(Math.PI / 2).translate(0, 0, (z0 + z1) / 2);
    const star = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const a = Math.PI / 2 + (i / 10) * Math.PI * 2;
      const r = i % 2 ? 0.1 : 0.215;
      if (i) star.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      else star.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    const side = () => [
      tint(ring(0.36, 0.42, 0.045, 0.085), '#ffe45c'),
      tint(new THREE.RingGeometry(0.29, 0.36, 28).translate(0, 0, 0.085), '#fff08a'),
      tint(new THREE.CircleGeometry(0.3, 28).translate(0, 0, 0.05), '#f2a516'),
      tint(new THREE.ExtrudeGeometry(star, { depth: 0.05, bevelEnabled: false }).translate(0, 0, 0.05), '#fff3a3'),
    ];
    coinTemplate = new THREE.Mesh(facets(
      tint(ring(0.42, 0.42, -0.045, 0.045), '#e08b0b'),
      ...side(),
      ...side().map((piece) => piece.rotateY(Math.PI)),
    ), treasureMat('#c97a06', 0.3));
    coinTemplate.castShadow = true;
  }
  return coinTemplate.clone();
}

/** Brilliant-cut emerald: flat table, crown and pavilion, each ring of facets in its own shade. */
function gemMesh(): THREE.Mesh {
  if (!gemTemplate) {
    gemTemplate = new THREE.Mesh(facets(
      tint(new THREE.CircleGeometry(0.24, 6).rotateX(-Math.PI / 2).rotateY(Math.PI / 6).translate(0, 0.28, 0), '#c6ffe4'),
      tint(new THREE.CylinderGeometry(0.24, 0.42, 0.18, 6, 1, true).rotateY(Math.PI / 6 + Math.PI / 6).translate(0, 0.19, 0), '#4df0ab'),
      tint(new THREE.CylinderGeometry(0.42, 0, 0.52, 6, 1, true).rotateY(Math.PI / 3).translate(0, -0.16, 0), '#12c47f'),
    ), treasureMat('#0f9f68', 0.55));
    gemTemplate.castShadow = true;
  }
  return gemTemplate.clone();
}

let heartTemplate: THREE.Mesh | null = null;

/** Plump heart: an extruded outline with a wide round bevel. */
function heartMesh(): THREE.Mesh {
  if (!heartTemplate) {
    const outline = new THREE.Shape();
    outline.moveTo(0, -0.34);
    outline.bezierCurveTo(-0.14, -0.2, -0.36, -0.04, -0.36, 0.14);
    outline.bezierCurveTo(-0.36, 0.36, -0.08, 0.38, 0, 0.2);
    outline.bezierCurveTo(0.08, 0.38, 0.36, 0.36, 0.36, 0.14);
    outline.bezierCurveTo(0.36, -0.04, 0.14, -0.2, 0, -0.34);
    const geometry = new THREE.ExtrudeGeometry(outline, {
      depth: 0.08, bevelThickness: 0.1, bevelSize: 0.09, bevelSegments: 4, curveSegments: 10,
    }).translate(0, 0, -0.04);
    heartTemplate = new THREE.Mesh(geometry, toonMat('#ff4d6d', '#e11d48', 0.22));
    heartTemplate.castShadow = true;
  }
  return heartTemplate.clone();
}

const potionTemplates = new Map<string, THREE.Mesh>();

/** Round flask filled with the colour of its spell, with a cork and a painted glint. */
function potionMesh(color: string): THREE.Mesh {
  let template = potionTemplates.get(color);
  if (!template) {
    const light = `#${new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.55).getHexString()}`;
    template = new THREE.Mesh(mergeGeometries([
      tint(new THREE.SphereGeometry(0.4, 22, 16).scale(1, 0.94, 1).translate(0, -0.08, 0), color),
      tint(new THREE.CylinderGeometry(0.13, 0.17, 0.2, 16).translate(0, 0.35, 0), light),
      tint(new THREE.TorusGeometry(0.145, 0.045, 8, 18).rotateX(Math.PI / 2).translate(0, 0.44, 0), '#f8fafc'),
      tint(new THREE.CylinderGeometry(0.13, 0.105, 0.17, 14).translate(0, 0.53, 0), '#a8703a'),
      ...[0, 1, 2].map((i) =>
        tint(new THREE.SphereGeometry(0.1, 10, 8).scale(0.75, 1.25, 0.3).translate(0, 0.08, 0.355)
          .rotateY((i / 3) * Math.PI * 2), '#ffffff')),
    ]), treasureMat(color, 0.3));
    template.castShadow = true;
    potionTemplates.set(color, template);
  }
  return template.clone();
}

function keyMesh(): THREE.Mesh {
  if (!keyTemplate) {
    const bit = (x: number, y: number, w: number, h: number) =>
      tint(new THREE.BoxGeometry(w, h, 0.16).translate(x, y, 0), '#f7b21b');
    const geometry = mergeGeometries([
      tint(new THREE.TorusGeometry(0.25, 0.095, 10, 22).translate(0, 0.32, 0), '#ffe45c'),
      tint(new THREE.CylinderGeometry(0.085, 0.085, 0.72, 10).translate(0, -0.27, 0), '#ffd83d'),
      bit(0.16, -0.5, 0.24, 0.13),
      bit(0.13, -0.28, 0.18, 0.11),
    ]);
    keyTemplate = new THREE.Mesh(geometry, treasureMat('#c97a06', 0.3));
    keyTemplate.castShadow = true;
  }
  return keyTemplate.clone();
}

let beeTemplate: THREE.Group | null = null;

/** Bea's orbiting bee: children[0] is the striped body, children[1] the pair of wings. Copies share everything. */
export function createBeeMesh(): THREE.Group {
  if (!beeTemplate) {
    const stripe = (z: number, r: number) =>
      tint(new THREE.CylinderGeometry(r, r, 0.09, 14).rotateX(Math.PI / 2).scale(1, 0.85, 1).translate(0, 0, z), '#1e1b4b');
    const body = new THREE.Mesh(
      mergeGeometries([
        tint(new THREE.SphereGeometry(0.28, 14, 12).scale(1, 0.85, 1.35), '#facc15'),
        stripe(0.1, 0.275),
        stripe(-0.12, 0.27),
      ]),
      new THREE.MeshStandardMaterial({ vertexColors: true, emissive: '#ca8a04', emissiveIntensity: 0.25, roughness: 0.4 }),
    );
    const wing = (side: number) =>
      new THREE.CircleGeometry(0.24, 12).rotateX(-Math.PI / 3).translate(side * 0.24, 0, 0);
    const wings = new THREE.Mesh(
      mergeGeometries([wing(-1), wing(1)]),
      new THREE.MeshBasicMaterial({ color: '#e0f2fe', transparent: true, opacity: 0.85, side: THREE.DoubleSide, forceSinglePass: true }),
    );
    wings.position.y = 0.24;
    beeTemplate = new THREE.Group();
    beeTemplate.add(body, wings);
  }
  return beeTemplate.clone();
}
