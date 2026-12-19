import { WORLD_BOSS_META } from '../data/bosses';
import * as THREE from 'three';
import { GLTFLoader, type GLTFLoaderPlugin, type GLTFParser } from 'three/addons/loaders/GLTFLoader.js';
import { cloneRigged, mergeSkinnedModel } from './SkinMerge';

interface CachedModel {
  scene: THREE.Object3D;
  normScale: number;
  offsetX: number;
  offsetY: number;
  offsetZ: number;
  zUp: boolean;
}

const BAKED_PORTRAITS = new Set<string>([
  'shelly', 'archer', 'mavis', 'trader', 'wizard', 'icewizard', 'bandit', 'bea', 'battlehealer', 'max', 'ruffs', 'leon', 'bo', 'heavy',
  'poco', 'nita', 'jessie', 'penny', 'tank', 'mortis', 'miner', 'pam', 'frank', 'royaleking', 'drt', 'optimus', 'elita',
]);

export type AnimKind = 'idle' | 'run' | 'attack';

const isVariant = (alias: string) => alias.startsWith('skin_') || alias.startsWith('evo_') || alias.startsWith('ally_');

const HERO_ANIM_IDS = [
  'barbarian',
  'goblin',
  'greg',
  'colt',
  'primo',
  'shelly',
  'chicken',
  'archer',
  'hogrider',
  'wizard',
  'medic',
  'dynamike',
  'battlehealer',
  'witch',
  'archerqueen',
  'barbarianking',
  'mavis',
  'trader',
  'icewizard',
  'max',
  'bandit',
  'ruffs',
  'leon',
  'bea',
  'bo',
  'heavy',
  'poco',
  'nita',
  'jessie',
  'penny',
  'tank',
  'mortis',
  'miner',
  'pam',
  'frank',
  'royaleking',
  'drt',
  'optimus',
  'elita',
] as const;

const bossRigs = new Set([...Object.values(WORLD_BOSS_META).map(b => b.alias), 'boss_frost', 'ember', 'frost']);
const ALL_MODEL_ALIASES = [
  ...HERO_ANIM_IDS,
  'combat', 'furnace', 'ember',
  'barbarian_fused',
  'nita_bear',
  'jessie_turret',
  'megacrab',
  'royalrecruit',
  'pinata',
  'hatchling',
  'monster_guard',
  'monster_sneakygoblin',
  'monster_bowler',
  'monster_minipekka',
  'boss_tree',
  'boss_dragon',
  'boss_kaiju',
  'boss_megaknight',
  'boss_yeti',
  'boss_pekka',
  'boss_kaiju_spooky',
  'chest_common',
  'chest_rare',
  'chest_epic',
  'gemmine',
  'golden_boot',
  'skeleton',
  'golem',
  'boss',
  'boss_robot',
  'crate',
  'tree',
  'world_pine2',
  'world_pine3',
  'world_house',
  'world_bridge',
  'world_bush',
  'world_highgrass',
  'world_flower1',
  'world_flower2',
  'world_mushroom',
  'world_rock',
  'world_bigrock',
  'world_barrel',
  'plaza_castle',
  'plaza_shop',
  'plaza_campfire',
  'plaza_balloon',
  'plaza_arcade',
  'plaza_hottub',
  'plaza_sauna',
  'plaza_tower',
  'plaza_manor',
  'plaza_bench',
  'plaza_tree',
] as const;

const WORLD_PROP_ALIASES: Record<string, readonly string[]> = {
  desert: ['desert_cactus', 'desert_bigcactus', 'desert_rock', 'desert_bigrock', 'desert_bridge', 'desert_wagoon', 'desert_bush'],
  beach: ['beach_palm', 'beach_bigpalm', 'beach_bungalow', 'beach_bridge', 'beach_rock', 'beach_bamboo', 'beach_statue'],
  citadel: ['citadel_pine', 'citadel_fountain', 'citadel_bridge', 'citadel_banner', 'citadel_bushpot'],
  snowpeak: ['snowpeak_pine', 'snowpeak_castle', 'snowpeak_bridge', 'snowpeak_icecube', 'snowpeak_bigrock'],
  lava: ['lava_cauldron', 'lava_bigrock', 'lava_bridge', 'lava_bones', 'lava_firepot'],
  spooky: ['spooky_tree', 'spooky_house', 'spooky_castle', 'spooky_bridge', 'spooky_firepot', 'spooky_fence'],
};

const Z_UP_ALIASES = new Set<string>([
  'tree',
  'world_pine2',
  'world_pine3',
  'world_house',
  'world_bridge',
  'world_bush',
  'world_highgrass',
  'world_flower1',
  'world_flower2',
  'world_mushroom',
  'world_rock',
  'world_bigrock',
  'world_barrel',
  'plaza_castle',
  'plaza_campfire',
  'plaza_balloon',
  'plaza_arcade',
  'plaza_hottub',
  'plaza_sauna',
  'plaza_tower',
  'plaza_manor',
  'plaza_bench',
  'plaza_tree',
  ...Object.values(WORLD_PROP_ALIASES).flat(),
]);

const RIM_LIT_ALIASES = new Set<string>([
  ...HERO_ANIM_IDS,
  'barbarian_fused',
  'chest_common',
  'chest_rare',
  'chest_epic',
  'gemmine',
  'golden_boot',
  'skeleton',
  'golem',
  'boss',
  'boss_robot',
  'boss_tree',
  'boss_dragon',
  'boss_kaiju',
  'boss_megaknight',
  'boss_yeti',
  'boss_pekka',
  'boss_kaiju_spooky',
  'monster_guard',
  'monster_sneakygoblin',
  'monster_bowler',
  'monster_minipekka',
  'hatchling',
  'crate',
]);

function applySupercellRimShader(mat: THREE.MeshStandardMaterial): void {
  mat.customProgramCacheKey = () => 'sb_supercell_rim_v1';
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      /* glsl */ `
      // Subtle Supercell toybox Fresnel rim so silhouettes separate cleanly without washing out colors
      vec3 sbViewDir = normalize(vViewPosition);
      vec3 sbN = normalize(normal);
      float sbFresnel = pow(1.0 - clamp(abs(dot(sbN, sbViewDir)), 0.0, 1.0), 3.0);
      float sbSky = smoothstep(-0.5, 0.8, sbN.y);
      outgoingLight += vec3(0.18, 0.26, 0.38) * sbFresnel * (0.25 + 0.75 * sbSky);
      #include <opaque_fragment>
      `,
    );
  };
}

export type ModelAlias = (typeof ALL_MODEL_ALIASES)[number];

// Decode embedded PNGs from their GLB bytes. Fetching a second time via
// temporary blob URLs was unreliable when several models loaded together.
function embeddedPngs(parser: GLTFParser): GLTFLoaderPlugin {
  return {
    name: 'EmbeddedPNG',
    loadTexture(index) {
      const def = parser.json.textures[index];
      const source = parser.json.images?.[def.source];
      if (typeof createImageBitmap !== 'function' || source?.mimeType !== 'image/png'
          || source.bufferView === undefined || def.extensions) return null;
      const sampler = parser.json.samplers?.[def.sampler];
      // Other samplers and compressed formats stay on Three's standard path.
      if ((sampler?.magFilter ?? 9729) !== 9729 || (sampler?.minFilter ?? 9987) !== 9987
          || (sampler?.wrapS ?? 10497) !== 10497 || (sampler?.wrapT ?? 10497) !== 10497) return null;
      return parser.getDependency('bufferView', source.bufferView).then(async (bytes: ArrayBuffer) => {
        const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }), {
          premultiplyAlpha: 'none',
          colorSpaceConversion: 'none',
        });
        const texture = new THREE.Texture(bitmap);
        texture.name = def.name ?? source.name ?? '';
        texture.flipY = false;
        texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
        texture.needsUpdate = true;
        parser.associations.set(texture, { textures: index });
        return texture;
      }).catch(() => parser.loadTexture(index));
    },
  };
}

/** Lets the browser draw a frame before going on. */
function breathe(): Promise<void> {
  return new Promise((resolve) => {
    if ('requestIdleCallback' in window) requestIdleCallback(() => resolve(), { timeout: 60 });
    else setTimeout(resolve, 8);
  });
}

class AssetLibraryImpl {
  private readonly loader = new GLTFLoader().register(embeddedPngs);
  private readonly cache = new Map<string, CachedModel>();
  private readonly animClips = new Map<string, Partial<Record<AnimKind, THREE.AnimationClip>>>();
  private preloadPromise: Promise<void> | null = null;
  private readonly loads = new Map<string, Promise<void>>();

  private async runQueued<T>(items: readonly T[], concurrency: number, worker: (item: T) => Promise<void>): Promise<void> {
    let idx = 0;
    const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
      while (idx < items.length) {
        const current = items[idx++];
        await worker(current);
      }
    });
    await Promise.all(runners);
  }

  /** Everything, in the background: yields between models so the lobby stays smooth meanwhile. */
  preloadAll(): Promise<void> {
    this.preloadPromise ??= this.runQueued(ALL_MODEL_ALIASES, 5, async (alias) => {
      if (this.settled(alias)) return;
      await this.load(alias);
      await breathe();
    });
    return this.preloadPromise;
  }

  /** Just these models, as fast as possible. */
  async preload(aliases: readonly string[]): Promise<void> {
    await this.runQueued([...new Set(aliases)], 8, (alias) => this.load(alias));
  }

  /** One model, with its three clips when it is a hero. Asking again returns the same promise. */
  load(alias: string): Promise<void> {
    let pending = this.loads.get(alias);
    if (!pending) {
      pending = this.loadWithClips(alias);
      this.loads.set(alias, pending);
      void pending.then(() => this.done.add(alias));
    }
    return pending;
  }

  private readonly done = new Set<string>();

  /** Share of the models already here, from 0 to 1. */
  get progress(): number {
    return ALL_MODEL_ALIASES.filter((alias) => this.done.has(alias)).length / ALL_MODEL_ALIASES.length;
  }

  /** Loaded, or known to be unavailable. */
  settled(alias: string): boolean {
    return this.done.has(alias);
  }

  private readonly clipLoads = new Map<string, Promise<unknown>>();

  private readonly props = new Map<string, THREE.AnimationClip>();

  propClip(alias: string, action: string): THREE.AnimationClip | undefined {
    return this.props.get(alias + '_' + action);
  }

  private async loadPropClip(alias: string, action: string): Promise<void> {
    const key = alias + '_' + action;
    try {
      const file = alias === 'party_0' ? 'party_' + action : key;
      const gltf = await this.loadGlb(`/local-converted/anims/${file}.glb`);
      const model = this.cache.get(alias);
      const clip = gltf.animations[0];
      if (!model || !clip) return;
      const tracks = clip.tracks.filter(t => model.scene.getObjectByName(THREE.PropertyBinding.parseTrackName(t.name).nodeName));
      if (tracks.length) this.props.set(key, new THREE.AnimationClip(key, clip.duration, tracks));
    } catch (error) {
      console.warn('Prop animation unavailable', key, error);
    }
  }

  private async loadWithClips(alias: string): Promise<void> {
    const rig = alias === 'barbarian_fused' ? 'barbarian' : alias;
    if (isVariant(rig) || bossRigs.has(rig) || HERO_ANIM_IDS.some((id) => id === rig)) {
      let clips = this.clipLoads.get(rig);
      if (!clips) {
        // The stationary turret's idle file has no channels. Rest in its bind pose.
        const kinds: AnimKind[] = rig.startsWith('ally_turret_') ? ['attack'] : ['idle', 'run', 'attack'];
        clips = Promise.all(kinds.map(kind => this.loadAnimClip(rig, kind)));
        this.clipLoads.set(rig, clips);
      }
      // The model becomes available only once it can move.
      await Promise.all([clips, this.loadOne(alias, clips)]);
      this.getHeroAnimations(alias);
      return;
    }
    await this.loadOne(alias);
    const actions = alias === 'party_0' ? ['idle', 'shake', 'hit'] : alias === 'furnace' ? ['active'] : alias === 'gemmine' ? ['active', 'active_bounce'] : alias.startsWith('chest_') ? ['open'] : [];
    await Promise.all(actions.map(action => this.loadPropClip(alias, action)));
  }

  async preloadWorldProps(worldId: string): Promise<void> {
    const list = WORLD_PROP_ALIASES[worldId];
    if (!list || list.length === 0) return;
    await this.preload(list);
  }

  private async loadGlb(url: string) {
    try {
      return await this.loader.loadAsync(url);
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
      // A transient fetch failure must not permanently remove a unit or clip.
      await new Promise(resolve => setTimeout(resolve, 120));
      return this.loader.loadAsync(url);
    }
  }

  private async loadAnimClip(heroAlias: string, kind: AnimKind): Promise<void> {
    try {
      const gltf = await this.loadGlb(`/local-converted/anims/${heroAlias}_${kind}.glb?v=4`);
      const clip = gltf.animations[0];
      if (!clip) return;
      clip.name = `${heroAlias}_${kind}`;
      let entry = this.animClips.get(heroAlias);
      if (!entry) {
        entry = {};
        this.animClips.set(heroAlias, entry);
      }
      entry[kind] = clip;
      this.boundClips.delete(heroAlias);
      if (heroAlias === 'barbarian') this.boundClips.delete('barbarian_fused');
    } catch (error) {
      console.warn('Animation unavailable', heroAlias, kind, error);
    }
  }

  private readonly boundClips = new Map<string, Partial<Record<AnimKind, THREE.AnimationClip>>>();

  /**
   * Clips trimmed to the tracks whose target node exists in this model (cached per model).
   * The raw clips carry tracks for nodes some models lack (hair, straps…): three.js warned 3x per
   * missing track on every unit spawn and still interpolated those dead tracks every frame.
   */
  getHeroAnimations(modelAlias: string): Partial<Record<AnimKind, THREE.AnimationClip>> | undefined {
    const cachedBound = this.boundClips.get(modelAlias);
    if (cachedBound) return cachedBound;
    const base = modelAlias === 'barbarian_fused' ? 'barbarian' : modelAlias;
    const raw = this.animClips.get(base);
    const model = this.cache.get(modelAlias);
    if (!raw || !model) return raw;

    const nodeNames = new Set<string>();
    model.scene.traverse((o) => {
      if (o.name) {
        nodeNames.add(o.name);
        nodeNames.add(THREE.PropertyBinding.sanitizeNodeName(o.name));
      }
    });
    // PERF: almost half of the tracks never change. A property that holds the same value in the three
    // clips moves into the resting pose; one that is only still inside a clip keeps a single key.
    const still = (t: THREE.KeyframeTrack) => {
      const size = t.getValueSize();
      for (let i = size; i < t.values.length; i++) if (Math.abs(t.values[i] - t.values[i % size]) > 1e-6) return false;
      return true;
    };
    const baked = new Set<string>();
    const clips = [raw.idle, raw.run, raw.attack];
    if (clips.every((c) => c)) {
      const uses = new Map<string, THREE.KeyframeTrack[]>();
      for (const clip of clips) for (const t of clip!.tracks) uses.set(t.name, [...(uses.get(t.name) ?? []), t]);
      for (const [name, tracks] of uses) {
        const first = tracks[0].values;
        const { nodeName, propertyName } = THREE.PropertyBinding.parseTrackName(name);
        if (tracks.length !== 3 || !tracks.every(still)) continue;
        if (!tracks.every((t) => t.values.slice(0, t.getValueSize()).every((v, i) => Math.abs(v - first[i]) < 1e-6))) continue;
        const node = THREE.PropertyBinding.findNode(model.scene, nodeName) as THREE.Object3D | undefined;
        const target = node?.[propertyName as 'position' | 'quaternion' | 'scale'];
        if (!target || !['position', 'quaternion', 'scale'].includes(propertyName)) continue;
        target.fromArray(first as unknown as number[]);
        baked.add(name);
      }
    }
    const bound: Partial<Record<AnimKind, THREE.AnimationClip>> = {};
    for (const [kind, clip] of Object.entries(raw) as [AnimKind, THREE.AnimationClip][]) {
      const tracks = clip.tracks.filter((t) => {
        const { nodeName } = THREE.PropertyBinding.parseTrackName(t.name);
        return !baked.has(t.name) && (!nodeName || nodeNames.has(nodeName));
      }).map((t) => {
        if (t.times.length < 2 || !still(t)) return t;
        const Track = t.constructor as new (name: string, times: number[], values: number[]) => THREE.KeyframeTrack;
        return new Track(t.name, [t.times[0]], Array.from(t.values.slice(0, t.getValueSize())));
      });
      bound[kind] = new THREE.AnimationClip(clip.name, clip.duration, tracks);
    }
    if (clips.every((c) => c)) {
      // Bones without keyframes keep a constant local matrix, so clones do not rebuild it every frame.
      const moving = new Set(Object.values(bound).flatMap((c) => c!.tracks.map((t) => THREE.PropertyBinding.parseTrackName(t.name).nodeName)));
      const armatures = model.scene.children.filter((o) => !o.visible);
      for (const armature of armatures) {
        armature.traverse((o) => { o.matrixAutoUpdate = true; });
        armature.updateMatrixWorld(true);
        armature.traverse((o) => { o.matrixAutoUpdate = moving.has(o.name); });
      }
    }
    this.boundClips.set(modelAlias, bound);
    return bound;
  }

  private readonly accessories = new Map<string, THREE.Mesh>();

  /** Unit-sized, centred meshes. Share the geometry and material across all shots and pickups. */
  combatModel(name: string): THREE.Mesh | undefined {
    return this.accessories.get(name);
  }

  private async loadOne(alias: string, after?: Promise<unknown>): Promise<void> {
    try {
      const gltf = await this.loadGlb(`/local-converted/models/${alias}.glb?v=${alias === 'combat' ? 12 : 4}`);
      await after;
      const rawRoot = gltf.scene || gltf.scenes[0];
      if (!rawRoot) return;

      if (alias === 'combat') {
        for (const part of rawRoot.children) {
          if (!(part instanceof THREE.Mesh)) continue;
          part.userData.assetLibraryClone = true;
          this.accessories.set(part.name, part);
        }
        return;
      }

      const zUp = Z_UP_ALIASES.has(alias);
      const container = new THREE.Group();
      if (zUp) {
        rawRoot.rotation.x = -Math.PI / 2;
      }
      if (alias === 'colt') {
        // The animation stores both grips as static wrist offsets (no keyframes).
        for (const side of ['L', 'R']) {
          const grip = rawRoot.getObjectByName(side + '_weapon_01_s');
          if (!grip) continue;
          grip.position.set(1.219567, 0.923155, -0.567951).multiplyScalar(side === 'L' ? -1 : 1);
          grip.quaternion.set(-0.648211, -0.082085, 0.756995, 0.00665).normalize();
        }
      } else if (alias === 'medic') {
        // The animation has an extra scale compensation node between strap and bag.
        const bag = rawRoot.getObjectByName('bag_s');
        if (bag?.parent) {
          const pivot = new THREE.Group();
          pivot.name = THREE.PropertyBinding.sanitizeNodeName('bag_s:SSC');
          bag.parent.add(pivot);
          pivot.add(bag);
        }
      }
      container.add(rawRoot);
      container.updateMatrixWorld(true);

      // Compute crash-proof static bounding box from mesh.geometry.boundingBox (NEVER triggers SkinnedMesh.applyBoneTransform!)
      const box = new THREE.Box3();
      const tmpBox = new THREE.Box3();

      container.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          const lname = (mesh.name || mesh.parent?.name || '').toLowerCase();
          if (lname.includes('bulletgeo') || lname.includes('projectilegeo') || lname.includes('vehicle')) {
            mesh.visible = false;
            return;
          }
          mesh.castShadow = true;
          mesh.receiveShadow = true;

          // Clamp any out-of-range bone indices on SkinnedMesh so WebGL skinning never reads undefined bones
          if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) {
            const sm = mesh as THREE.SkinnedMesh;
            const boneCount = sm.skeleton?.bones?.length ?? 0;
            const skinIdx = sm.geometry.attributes.skinIndex;
            if (skinIdx && boneCount > 0) {
              // Several GLB primitives share JOINTS_0 but have different skeletons.
              // Never clamp the body to the weapon's single bone. Validate only
              // vertices drawn by this primitive and copy on the first repair.
              const indices = sm.geometry.index;
              const count = indices?.count ?? skinIdx.count;
              let repaired: typeof skinIdx | undefined;
              for (let i = 0; i < count; i++) {
                const vertex = indices ? indices.getX(i) : i;
                for (let k = 0; k < skinIdx.itemSize; k++) {
                  if (skinIdx.getComponent(vertex, k) < boneCount) continue;
                  repaired ??= skinIdx.clone();
                  repaired.setComponent(vertex, k, 0);
                }
              }
              if (repaired) sm.geometry.setAttribute('skinIndex', repaired);
            }
          }

          const posAttr = mesh.geometry.attributes.position;
          const idxAttr = mesh.geometry.index;
          if (posAttr && idxAttr && idxAttr.count > 0) {
            tmpBox.makeEmpty();
            const v = new THREE.Vector3();
            for (let i = 0; i < idxAttr.count; i++) {
              const vi = idxAttr.getX(i);
              v.fromBufferAttribute(posAttr, vi).applyMatrix4(mesh.matrixWorld);
              tmpBox.expandByPoint(v);
            }
            box.union(tmpBox);
          } else {
            mesh.geometry.computeBoundingBox();
            if (mesh.geometry.boundingBox) {
              tmpBox.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
              box.union(tmpBox);
            }
          }

          const hasVCol = Boolean(mesh.geometry.attributes.color);
          const isRimLit = bossRigs.has(alias) || isVariant(alias) || RIM_LIT_ALIASES.has(alias);
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const m of mats) {
            if (m && (m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
              const sm = m as THREE.MeshStandardMaterial;
              sm.roughness = isRimLit ? 0.64 : 0.82;
              sm.metalness = isRimLit ? 0.06 : 0.02;
              sm.envMapIntensity = isRimLit ? 0.48 : 0.28;
              sm.vertexColors = hasVCol;
              if (sm.map) {
                sm.map.colorSpace = THREE.SRGBColorSpace;
                sm.map.needsUpdate = true;
              }
              if (isRimLit) applySupercellRimShader(sm);
              sm.needsUpdate = true;
            }
          }
        }
      });

      if (box.isEmpty()) {
        box.setFromCenterAndSize(new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 2, 1));
      }

      // PERF: give every SkinnedMesh a padded static bounding sphere (from the bind-pose box, never
      // applyBoneTransform) so it can be frustum-culled like any other mesh. Clones copy it.
      const modelSphere = box.getBoundingSphere(new THREE.Sphere());
      modelSphere.radius *= 1.5;
      const invMesh = new THREE.Matrix4();
      container.traverse((obj) => {
        const sm = obj as THREE.SkinnedMesh;
        if (!sm.isSkinnedMesh) return;
        invMesh.copy(sm.matrixWorld).invert();
        sm.boundingSphere = modelSphere.clone().applyMatrix4(invMesh);
        sm.frustumCulled = true;
      });
      const animated = alias.startsWith('party_') || alias === 'furnace' || isVariant(alias) || bossRigs.has(alias) || HERO_ANIM_IDS.some(id => id === alias) || alias === 'barbarian_fused';
      if (animated) mergeSkinnedModel(container, modelSphere);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);

      const refDim = alias.endsWith('_bridge') ? Math.max(0.01, size.x, size.z) : Math.max(0.01, size.y);
      // Animated heroes are authored around a ground pivot. Bind-pose
      // bounds also include unequipped props, sometimes below the feet.
      const usePivot = animated;
      this.cache.set(alias, {
        scene: container,
        normScale: 1 / refDim,
        offsetX: usePivot ? 0 : -center.x,
        offsetY: usePivot ? 0 : -box.min.y,
        offsetZ: usePivot ? 0 : -center.z,
        zUp,
      });
    } catch (err) {
      console.error(`[AssetLibrary] Failed to load ${alias}.glb:`, err);
    }
  }

  has(alias: string): boolean {
    return this.cache.has(alias);
  }

  /** Posed pictures of the heroes without official art, made by `npm run bake-portraits`. */
  getRenderedPortrait(heroId: string): string | undefined {
    return BAKED_PORTRAITS.has(heroId) ? `/portraits/${heroId}.webp` : undefined;
  }

  private readonly tinted = new WeakMap<THREE.Material, Map<string, THREE.Material>>();

  private tintedMaterial(base: THREE.Material, color: string, intensity: number): THREE.Material {
    let variants = this.tinted.get(base);
    if (!variants) this.tinted.set(base, variants = new Map());
    const key = color + intensity;
    let material = variants.get(key);
    if (!material) {
      material = base.clone();
      // Material.clone() drops the shader patch, and with it the program already compiled.
      material.onBeforeCompile = base.onBeforeCompile;
      material.customProgramCacheKey = base.customProgramCacheKey;
      (material as THREE.MeshStandardMaterial).emissive?.set(color);
      (material as THREE.MeshStandardMaterial).emissiveIntensity = intensity;
      variants.set(key, material);
    }
    return material;
  }

  /**
   * Geometry, textures and materials are shared with the cache, so copies of one model draw without
   * switching GPU state. `setTint` swaps in a shared glowing variant (hit flash, Leon's stealth…).
   */
  instantiate(alias: string, targetSize: number): {
    root: THREE.Group;
    clonedScene: THREE.Object3D;
    setTint: (color: string | null, intensity?: number) => void;
  } | null {
    const entry = this.cache.get(alias);
    if (!entry) return null;

    const cloned = cloneRigged(entry.scene);
    const scale = entry.normScale * targetSize;
    cloned.scale.setScalar(scale);
    cloned.position.set(
      entry.offsetX * scale,
      entry.offsetY * scale,
      entry.offsetZ * scale,
    );

    const parts: { mesh: THREE.Mesh; base: THREE.Material }[] = [];
    cloned.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      if (!Array.isArray(mesh.material)) parts.push({ mesh, base: mesh.material });
    });
    let current = '';
    const setTint = (color: string | null, intensity = 0) => {
      const next = color && intensity > 0 ? color + intensity : '';
      if (next === current) return;
      current = next;
      for (const { mesh, base } of parts) {
        mesh.material = next ? this.tintedMaterial(base, color!, intensity) : base;
      }
    };

    const wrapper = new THREE.Group();
    wrapper.userData.assetLibraryClone = true; // geometry and materials belong to the cache
    wrapper.add(cloned);
    return { root: wrapper, clonedScene: cloned, setTint };
  }
}

export const AssetLibrary = new AssetLibraryImpl();
