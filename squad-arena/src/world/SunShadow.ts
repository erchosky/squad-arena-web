import * as THREE from 'three';

/** The sun sits at target + OFFSET, looking at the target. */
const OFFSET = new THREE.Vector3(20, 44, 24);
const HALF = 28;
const FIT_HEIGHTS = [0, 5];
// Light-view basis for that sun (same math as Matrix4.lookAt).
const RIGHT = new THREE.Vector3(0, 1, 0).cross(OFFSET.clone().normalize()).normalize();
const UP = OFFSET.clone().normalize().cross(RIGHT).normalize();

/** Keeps the battle sun over the player and its shadow map no bigger than the ground the camera sees. */
export class SunShadow {
  private readonly ray = new THREE.Vector3();
  private readonly hit = new THREE.Vector3();

  constructor(private readonly light: THREE.DirectionalLight) {}

  /**
   * Centres the sun on `target`, in steps of one shadow texel along the map's own axes: any other grid
   * makes every shadow edge shimmer while moving. Then fits the frustum to the view.
   */
  follow(camera: THREE.PerspectiveCamera, target: THREE.Vector3): void {
    const { light } = this;
    const shadowCam = light.shadow.camera;
    const stepX = (shadowCam.right - shadowCam.left) / light.shadow.mapSize.x;
    const stepY = (shadowCam.top - shadowCam.bottom) / light.shadow.mapSize.y;
    const along = Math.round(target.dot(RIGHT) / stepX) * stepX;
    const across = Math.round(target.dot(UP) / stepY) * stepY;
    // Solve for the ground point (y = 0) with those two light-space coordinates.
    const det = RIGHT.x * UP.z - RIGHT.z * UP.x;
    const sx = (along * UP.z - across * RIGHT.z) / det;
    const sz = (across * RIGHT.x - along * UP.x) / det;
    light.position.set(sx + OFFSET.x, OFFSET.y, sz + OFFSET.z);
    light.target.position.set(sx, 0, sz);
    light.target.updateMatrixWorld();
    this.fitToView(camera, sx, sz);
  }

  /** Plaza and menus: a fixed sun over the centre with the full-size frustum. */
  reset(): void {
    this.light.position.set(22, 46, 26);
    this.light.target.position.set(0, 0, 0);
    this.light.target.updateMatrixWorld();
    this.setBounds(-HALF, HALF, HALF, -HALF);
  }

  /**
   * PERF: shrink the sun's shadow frustum from a fixed 56x56 m square to the ground area the camera can
   * actually see (in light space, plus a margin). The shadow pass was ~80% of all draw calls; fewer
   * casters in the frustum = fewer draws, and the same 2048 map now covers ~3x less area (sharper).
   */
  private fitToView(cam: THREE.PerspectiveCamera, targetX: number, targetZ: number): void {
    cam.updateMatrixWorld();
    const { ray, hit } = this;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < 4; i++) {
      ray.set(i === 0 || i === 3 ? -1 : 1, i < 2 ? -1 : 1, 0.5).unproject(cam).sub(cam.position).normalize();
      if (ray.y > -0.05) ray.y = -0.05; // never let a corner ray run off to the horizon
      for (const h of FIT_HEIGHTS) {
        const t = (h - cam.position.y) / ray.y;
        hit.copy(ray).multiplyScalar(t).add(cam.position);
        hit.x -= targetX;
        hit.y = h;
        hit.z -= targetZ;
        const lx = hit.dot(RIGHT);
        const ly = hit.dot(UP);
        if (lx < minX) minX = lx;
        if (lx > maxX) maxX = lx;
        if (ly < minY) minY = ly;
        if (ly > maxY) maxY = ly;
      }
    }
    // Margin covers camera lag/shake; 2 m quantisation keeps the texel size stable between frames.
    const m = 3;
    const q = 2;
    this.setBounds(
      Math.max(-HALF, Math.floor((minX - m) / q) * q),
      Math.min(HALF, Math.ceil((maxX + m) / q) * q),
      Math.min(HALF, Math.ceil((maxY + m) / q) * q),
      Math.max(-HALF, Math.floor((minY - m) / q) * q),
    );
  }

  private setBounds(left: number, right: number, top: number, bottom: number): void {
    const sc = this.light.shadow.camera;
    if (sc.left === left && sc.right === right && sc.top === top && sc.bottom === bottom) return;
    sc.left = left;
    sc.right = right;
    sc.top = top;
    sc.bottom = bottom;
    sc.updateProjectionMatrix();
  }
}
