import * as THREE from 'three';
import tiers from '../data/pinatas.json' with { type: 'json' };
import { AssetLibrary } from '../world/AssetLibrary';
import type { LootKind } from '../world/ProceduralModels';

export const partyAssets = [...tiers.map(t => t.alias), 'rainbow_stick'];
export const sticksPerKey = 5;
type Drop = (item: LootKind, count: number) => void;

export class Pinata {
  readonly spec: typeof tiers[number];
  readonly body?: THREE.Group;
  readonly height: number;
  private readonly mixer?: THREE.AnimationMixer;
  private readonly hit?: THREE.AnimationAction;
  private readonly shake?: THREE.AnimationAction;
  private cooldown = 0;
  private shaking = false;

  constructor(readonly tier: number) {
    this.spec = tiers[tier];
    this.height = tier ? 3.65 : 2.2;
    const rig = AssetLibrary.instantiate(this.spec.alias, this.height);
    if (!rig) return;
    this.body = rig.root;
    const mixer = this.mixer = new THREE.AnimationMixer(rig.clonedScene);
    const action = (name: string) => {
      const clip = AssetLibrary.propClip('party_0', name);
      if (!clip) return;
      // The giant rigs share the body bones but omit the small one's banner.
      const tracks = clip.tracks.filter(t => rig.clonedScene.getObjectByName(THREE.PropertyBinding.parseTrackName(t.name).nodeName));
      if (tracks.length) return mixer.clipAction(new THREE.AnimationClip(name, clip.duration, tracks));
    };
    action('idle')?.play();
    this.hit = action('hit')?.setLoop(THREE.LoopOnce, 1);
    this.shake = action('shake');
    mixer.update(0);
  }

  update(dt: number, ratio: number, animate: boolean) {
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (!animate) return;
    if (this.shaking !== (ratio < .3)) {
      this.shaking = ratio < .3;
      if (this.shaking) this.shake?.reset().play();
      else this.shake?.stop();
    }
    this.mixer?.update(dt);
  }

  strike(rng: () => number, drop: Drop) {
    if (this.cooldown > 1e-6) return;
    this.cooldown = this.spec.delay;
    this.hit?.reset().play();
    let roll = rng() * this.spec.hit.reduce((sum, item) => sum + item.weight, 0);
    for (const item of this.spec.hit) {
      roll -= item.weight;
      if (roll < 0) {
        drop(item.kind as LootKind, item.count);
        break;
      }
    }
  }

  burst(drop: Drop) {
    this.cooldown = 0;
    this.hit?.stop();
    this.shake?.stop();
    this.shaking = false;
    for (const [kind, count] of Object.entries(this.spec.loot)) {
      if (count) drop(kind as LootKind, count);
    }
    // A guaranteed stick makes a full key possible without a trip to the centre.
    if (!this.tier) drop('stick', 1);
  }
}
