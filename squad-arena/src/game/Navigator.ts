import { isWalkableWorldPos, tileToWorld, worldToTile, type ParsedWorldMap } from '../world/SceneMapLoader';

const UNREACHED = -1;
const STEPS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const HEADINGS = Array.from({ length: 16 }, (_, i) => (i * Math.PI) / 8);

/**
 * Takes squads around rivers and cliffs. A straight line is used while nothing is in the way; otherwise the
 * tile distances to the goal are flooded once and reused until the goal moves to another tile.
 */
export class Navigator {
  private readonly fields = new Map<string, { goal: number; steps: Int16Array }>();
  private readonly headings = new Map<string, { x: number; z: number }>();
  private readonly queue: Int32Array;
  private readonly open: Uint8Array;

  constructor(private readonly map: ParsedWorldMap) {
    const { width, height } = map;
    this.queue = new Int32Array(width * height);
    this.open = new Uint8Array(width * height);
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) this.open[y * width + x] = map.walkable[y][x] ? 1 : 0;
    }
  }

  private field(id: string, goal: number) {
    const { width, height } = this.map;
    let field = this.fields.get(id);
    if (!field) this.fields.set(id, field = { goal: -1, steps: new Int16Array(width * height) });
    if (field.goal !== goal) {
      field.goal = goal;
      this.flood(goal, field.steps);
    }

    return field;
  }

  /** Reuse one flood for all candidate dig sites. Distances are in orthogonal tiles. */
  distancesFrom(x: number, z: number): Int16Array {
    const { width, height } = this.map;
    const { tx, ty } = worldToTile(x, z, width, height);
    return this.field('dig', ty * width + tx).steps;
  }

  /** North-up path for the map. Only generated when the player's tile or destination changes. */
  route(x: number, z: number, target: { x: number; z: number }): { x: number; z: number }[] {
    const { width, height } = this.map;
    const from = worldToTile(x, z, width, height);
    const to = worldToTile(target.x, target.z, width, height);
    if (!this.inside(from.tx, from.ty) || !this.inside(to.tx, to.ty)) return [];
    const goal = to.ty * width + to.tx;
    const steps = this.field('guide', goal).steps;
    let cell = from.ty * width + from.tx;
    if (steps[cell] === UNREACHED) return [];
    const points = [];
    while (cell !== goal) {
      const next = this.downhill(cell, steps);
      if (next === cell) return [];
      cell = next;
      points.push(tileToWorld(cell % width, Math.floor(cell / width), width, height));
    }
    points.push(target);
    return points;
  }

  /** Direction (unit length) that leads from a point towards a goal, or null when no way exists. */
  direction(id: string, x: number, z: number, goalX: number, goalZ: number): { x: number; z: number } | null {
    const dx = goalX - x;
    const dz = goalZ - z;
    const len = Math.hypot(dx, dz);
    if (len < 0.01) return { x: 0, z: 0 };
    if (this.clear(x, z, goalX, goalZ)) return { x: dx / len, z: dz / len };

    const { width, height } = this.map;
    const from = worldToTile(x, z, width, height);
    const to = worldToTile(goalX, goalZ, width, height);
    if (!this.inside(from.tx, from.ty) || !this.inside(to.tx, to.ty)) return null;
    const goal = to.ty * width + to.tx;
    const field = this.field(id, goal);

    let cell = from.ty * width + from.tx;
    if (field.steps[cell] === UNREACHED) return null;
    let target: { x: number; z: number } | null = null;
    // Follow the route for a few tiles and aim for the farthest one in plain sight: no zigzags.
    for (let i = 0; i < 7; i++) {
      const next = this.downhill(cell, field.steps);
      if (next === cell) break;
      cell = next;
      const p = tileToWorld(cell % width, Math.floor(cell / width), width, height);
      if (target && !this.clear(x, z, p.x, p.z)) break;
      target = p;
    }
    if (!target) return null;
    const tx = target.x - x;
    const tz = target.z - z;
    const d = Math.max(0.01, Math.hypot(tx, tz));
    return { x: tx / d, z: tz / d };
  }

  /**
   * Bends a free direction (fleeing, for example) around walls: the closest heading with open ground ahead,
   * preferring the one already taken, so a cornered squad slides out instead of pushing against the edge.
   */
  steer(id: string, x: number, z: number, dx: number, dz: number): { x: number; z: number } {
    const before = this.headings.get(id);
    let best = { x: dx, z: dz };
    let bestScore = -Infinity;
    for (const angle of HEADINGS) {
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const nx = dx * cos - dz * sin;
      const nz = dx * sin + dz * cos;
      let room = 0;
      while (room < 4 && isWalkableWorldPos(this.map, x + nx * (room + 0.8), z + nz * (room + 0.8))) room += 0.8;
      const score = cos + room * 0.75 + (before ? (nx * before.x + nz * before.z) * 0.6 : 0);
      if (score > bestScore) {
        bestScore = score;
        best = { x: nx, z: nz };
      }
    }
    this.headings.set(id, best);
    return best;
  }

  /** The point itself, or the closest walkable tile centre around it. */
  nearestWalkable(x: number, z: number): { x: number; z: number } {
    if (isWalkableWorldPos(this.map, x, z)) return { x, z };
    const { width, height } = this.map;
    const { tx, ty } = worldToTile(x, z, width, height);
    let best = { x, z };
    let bestDist = Infinity;
    for (let y = ty - 4; y <= ty + 4; y++) {
      for (let cx = tx - 4; cx <= tx + 4; cx++) {
        if (!this.inside(cx, y) || !this.open[y * width + cx]) continue;
        const p = tileToWorld(cx, y, width, height);
        const d = Math.hypot(p.x - x, p.z - z);
        if (d < bestDist) {
          bestDist = d;
          best = p;
        }
      }
    }
    if (!Number.isFinite(bestDist)) {
      // An off-map knockback or a large decorative island can exceed the local search.
      for (let i = 0; i < this.open.length; i++) {
        if (!this.open[i]) continue;
        const p = tileToWorld(i % width, Math.floor(i / width), width, height);
        const d = Math.hypot(p.x - x, p.z - z);
        if (d < bestDist) { bestDist = d; best = p; }
      }
    }
    return best;
  }

  private inside(tx: number, ty: number): boolean {
    return tx >= 0 && ty >= 0 && tx < this.map.width && ty < this.map.height;
  }

  private clear(x0: number, z0: number, x1: number, z1: number): boolean {
    const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.5);
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      if (!isWalkableWorldPos(this.map, x0 + (x1 - x0) * t, z0 + (z1 - z0) * t)) return false;
    }
    return true;
  }

  private flood(goal: number, steps: Int16Array): void {
    const { queue, open } = this;
    const { width } = this.map;
    steps.fill(UNREACHED);
    steps[goal] = 0;
    queue[0] = goal;
    for (let head = 0, tail = 1; head < tail; head++) {
      const cell = queue[head];
      for (const next of [cell + 1, cell - 1, cell + width, cell - width]) {
        if (next < 0 || next >= steps.length || !open[next] || steps[next] !== UNREACHED) continue;
        steps[next] = steps[cell] + 1;
        queue[tail++] = next;
      }
    }
  }

  private downhill(cell: number, steps: Int16Array): number {
    const { width } = this.map;
    let best = cell;
    for (const [dx, dy] of STEPS) {
      const next = cell + dx + dy * width;
      if (next < 0 || next >= steps.length || steps[next] === UNREACHED) continue;
      // Diagonals only when both corners are free, so nobody scrapes along a cliff.
      if (dx && dy && !(this.open[cell + dx] && this.open[cell + dy * width])) continue;
      if (steps[next] < steps[best]) best = next;
    }
    return best;
  }
}
