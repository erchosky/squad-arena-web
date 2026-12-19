import * as THREE from 'three';

type Job = () => void;

const MAP_SLOTS = ['map', 'normalMap', 'emissiveMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'alphaMap', 'gradientMap'] as const;

/**
 * The first time a model is drawn the browser uploads its textures and compiles its shaders, which froze
 * the game for up to 400 ms mid-play. This does that work early, a few milliseconds per lobby frame, by
 * drawing each model once into a tiny offscreen target with the real lights.
 */
export class Warmup {
  private readonly jobs: Job[] = [];
  private readonly done = new WeakSet<object>();
  private readonly target = new THREE.WebGLRenderTarget(8, 8, { type: THREE.HalfFloatType });
  private readonly camera = new THREE.PerspectiveCamera(60, 1, 1, 400);

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly scene: THREE.Scene) {
    this.camera.position.set(0, 150, 60);
    this.camera.lookAt(0, 0, 0);
  }

  get pending(): number {
    return this.jobs.length;
  }

  /** Queues a model that is built only when its turn comes. */
  later(build: () => THREE.Object3D | null | undefined): void {
    this.jobs.push(() => {
      const object = build();
      if (object) this.jobs.unshift(...this.jobsFor(object));
    });
  }

  /** Prepares this object ahead of everything else queued, a few milliseconds per frame, then calls `ready`. */
  first(object: THREE.Object3D, ready: () => void): void {
    const jobs = this.jobsFor(object);
    if (jobs.length === 0) ready();
    else this.jobs.unshift(...jobs, ready);
  }

  /** Spends at most `budget` ms (always at least one job). */
  step(budget: number): void {
    const limit = performance.now() + budget;
    do {
      const job = this.jobs.shift();
      if (!job) return;
      job();
    } while (performance.now() < limit);
  }

  /** Prepares one object without giving way to anything else. */
  now(object: THREE.Object3D): void {
    for (const job of this.jobsFor(object)) job();
  }

  /** Prepares these objects right now, yielding between jobs so the loading message keeps painting. */
  async finish(objects: THREE.Object3D[]): Promise<void> {
    const urgent = objects.flatMap((o) => this.jobsFor(o));
    let since = performance.now();
    for (const job of urgent) {
      job();
      if (performance.now() - since > 12) {
        await new Promise((resolve) => setTimeout(resolve));
        since = performance.now();
      }
    }
  }

  private jobsFor(root: THREE.Object3D): Job[] {
    const jobs: Job[] = [];
    let fresh = false;
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !mesh.geometry) return;
      if (!this.done.has(mesh.geometry)) {
        this.done.add(mesh.geometry);
        fresh = true;
      }
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        for (const slot of MAP_SLOTS) {
          const texture = (material as unknown as Record<string, THREE.Texture | null | undefined>)[slot];
          if (!texture?.isTexture || this.done.has(texture)) continue;
          this.done.add(texture);
          jobs.push(() => this.renderer.initTexture(texture));
        }
      }
    });
    if (fresh) jobs.push(() => this.draw(root));
    return jobs;
  }

  private draw(root: THREE.Object3D): void {
    const { renderer, scene } = this;
    const shown = new Map(scene.children.map((o) => [o, o.visible]));
    let top: THREE.Object3D | null = root;
    while (top.parent && top.parent !== scene) top = top.parent;
    const attached = top.parent === scene;
    for (const o of scene.children) if (!(o as THREE.Light).isLight) o.visible = false;
    if (!attached) scene.add(root);
    const path: [THREE.Object3D, boolean][] = [];
    for (let o: THREE.Object3D | null = root; o && o !== scene; o = o.parent) {
      path.push([o, o.visible]);
      o.visible = true;
    }
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    renderer.render(scene, this.camera);
    renderer.setRenderTarget(previous);
    for (const [o, v] of path) o.visible = v;
    if (!attached) scene.remove(root);
    for (const [o, v] of shown) o.visible = v;
  }

  dispose(): void {
    this.jobs.length = 0;
    this.target.dispose();
  }
}
