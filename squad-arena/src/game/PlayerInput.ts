/** What the local player steers with: the on-screen stick, the keyboard and the turbo button. */
export class PlayerInput {
  private readonly keys = new Set<string>();
  private stickX = 0;
  private stickZ = 0;
  private turboHeld = false;

  setStick(x: number, z: number): void {
    this.stickX = x;
    this.stickZ = z;
  }

  setTurboHeld(held: boolean): void {
    this.turboHeld = held;
  }

  press(code: string): void {
    this.keys.add(code);
  }

  release(code: string): void {
    this.keys.delete(code);
  }

  /** Everything let go, for example when the window loses focus. */
  clear(): void {
    this.keys.clear();
    this.turboHeld = false;
    this.stickX = 0;
    this.stickZ = 0;
  }

  /** Direction of travel (the stick wins over the keys once it is pushed) and whether turbo is held. */
  intent(): { x: number; z: number; turbo: boolean } {
    const k = this.keys;
    let x = 0;
    let z = 0;
    if (k.has('KeyA') || k.has('ArrowLeft')) x -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) x += 1;
    if (k.has('KeyW') || k.has('ArrowUp')) z -= 1;
    if (k.has('KeyS') || k.has('ArrowDown')) z += 1;
    const len = Math.hypot(x, z);
    if (len > 1) {
      x /= len;
      z /= len;
    }
    return {
      x: Math.abs(this.stickX) > 0.08 ? this.stickX : x,
      z: Math.abs(this.stickZ) > 0.08 ? this.stickZ : z,
      turbo: this.turboHeld || k.has('Space') || k.has('ShiftLeft') || k.has('ShiftRight'),
    };
  }
}
