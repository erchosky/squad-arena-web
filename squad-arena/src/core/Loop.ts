export class Loop {
  private frameId = 0;
  private lastTime = 0;
  private running = false;
  private elapsed = 0;

  constructor(
    private readonly update: (deltaSeconds: number, elapsedSeconds: number) => void,
    private readonly render: () => void,
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastTime = performance.now();
    this.frameId = requestAnimationFrame(this.tick);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.frameId);
  }

  advance(ms: number): void {
    if (!Number.isFinite(ms) || ms < 0) throw new RangeError('Invalid time step');
    const steps = Math.ceil(ms * 60 / 1000);
    const dt = steps ? ms / (1000 * steps) : 0;
    for (let i = 0; i < steps; i++) this.update(dt, this.elapsed += dt);
    this.render();
    this.lastTime = performance.now();
  }

  private readonly tick = (time: number) => {
    if (!this.running) return;
    const deltaSeconds = Math.max(0, Math.min((time - this.lastTime) / 1000, 0.05));
    this.lastTime = time;
    this.update(deltaSeconds, this.elapsed += deltaSeconds);
    this.render();
    this.frameId = requestAnimationFrame(this.tick);
  };
}
