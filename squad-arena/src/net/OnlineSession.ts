import type { MatchEngine } from '../game/MatchEngine';
import {
  HASH_EVERY_TICKS,
  PROTOCOL_VERSION,
  SIM_STEP,
  STEPS_PER_TICK,
  type ClientMessage,
  type NetFrame,
  type OnlineBridge,
  type OnlineSetup,
  type ServerMessage,
} from './protocol';

declare const __BUILD_ID__: string | undefined;
const BUILD_ID = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'dev';

export type OnlinePhase = 'idle' | 'connecting' | 'queued' | 'loading' | 'picking' | 'playing' | 'error';

export interface OnlineStatus {
  phase: OnlinePhase;
  /** Lobby: humans found so far and room size. */
  players?: number;
  max?: number;
  /** Seconds until the lobby launches (null: waiting for more people). */
  startsIn?: number | null;
  picksReady?: number;
  picksTotal?: number;
  pickTimeout?: number;
  humans?: number;
  message?: string;
  ping?: number;
}

export type OnlineNotice = { kind: 'desync' | 'offline' | 'dropped' | 'left'; text: string };

/** Where the game server lives: ?server=wss://…, VITE_ONLINE_URL, or the same host at /ws. */
function serverUrl(): string {
  const fromQuery = new URLSearchParams(location.search).get('server');
  if (fromQuery && /^wss?:\/\//.test(fromQuery)) return fromQuery;
  const fromEnv = import.meta.env.VITE_ONLINE_URL as string | undefined;
  if (fromEnv) return fromEnv;
  return `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/ws`;
}

/**
 * Connection to the matchmaking server and lockstep playback of an online battle.
 *
 * Frames from the server carry every human's controls. They are played back at a fixed
 * 60 Hz step, a little faster when a backlog builds up and a little slower when the buffer
 * runs dry, so the battle stays smooth over a jittery connection.
 */
export class OnlineSession {
  status: OnlineStatus = { phase: 'idle' };
  /** The last battle was online: "play again" goes back to the queue. */
  lastBattleOnline = false;
  private ws: WebSocket | null = null;
  private readonly listeners = new Set<(s: OnlineStatus) => void>();
  private readonly noticeListeners = new Set<(n: OnlineNotice) => void>();
  private frames: NetFrame[] = [];
  private expectTick = 0;
  private stepInFrame = 0;
  private acc = 0;
  private lastInputKey = '';
  private lastInputAt = 0;
  private pingTimer = 0;
  private pendingStart: { starters: number[]; left: number[] } | null = null;
  private prepared = false;
  private slot = -1;
  private generation = 0;

  private readonly bridge: OnlineBridge = {
    sendStarter: (i) => this.send({ t: 'starter', i }),
    sendAction: (a) => this.send({ t: 'act', a }),
    leave: () => this.leave(),
  };

  constructor(private readonly engine: MatchEngine) {
    document.addEventListener('visibilitychange', () => {
      // A hidden tab stops drawing: let go of the stick so the squad does not run off alone.
      if (document.hidden && this.status.phase === 'playing') this.sendInput(true);
    });
  }

  onChange(fn: (s: OnlineStatus) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  onNotice(fn: (n: OnlineNotice) => void): () => void {
    this.noticeListeners.add(fn);
    return () => this.noticeListeners.delete(fn);
  }

  get busy(): boolean {
    return this.status.phase !== 'idle' && this.status.phase !== 'error';
  }

  /** "Buscar partida": connect if needed and join the public queue. */
  async findMatch(): Promise<void> {
    if (this.busy && this.status.phase !== 'connecting') return;
    this.setStatus({ phase: 'connecting' });
    try {
      await this.connect();
    } catch (err) {
      this.fail(err instanceof Error ? err.message : 'No se pudo conectar con el servidor online.');
      return;
    }
    this.send({ t: 'queue' });
    this.setStatus({ phase: 'queued', players: 1, max: this.status.max, startsIn: null });
  }

  cancel(): void {
    if (this.status.phase === 'queued' || this.status.phase === 'connecting') {
      this.send({ t: 'cancel' });
      this.close();
      this.setStatus({ phase: 'idle' });
    }
  }

  /** Leave the current match or queue (the engine calls it when the player quits or the battle ends). */
  leave(): void {
    if (!this.ws && this.status.phase === 'idle') return;
    this.send({ t: 'leave' });
    this.close();
    if (this.status.phase !== 'error') this.setStatus({ phase: 'idle' });
  }

  // ---------- connection ----------

  private connect(): Promise<void> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) return Promise.resolve();
    this.close();
    const gen = ++this.generation;
    return new Promise((resolve, reject) => {
      let ws: WebSocket;
      try {
        ws = new WebSocket(serverUrl());
      } catch {
        reject(new Error('La dirección del servidor online no es válida.'));
        return;
      }
      this.ws = ws;
      let welcomed = false;
      const timeout = setTimeout(() => {
        if (!welcomed) {
          ws.close();
          reject(new Error('El servidor online no responde.'));
        }
      }, 8000);
      ws.onopen = () => {
        const p = this.engine.profile;
        this.send({
          t: 'hello',
          v: PROTOCOL_VERSION,
          build: BUILD_ID,
          name: p.playerName,
          outfits: { ...p.outfits },
          levels: { ...p.heroLevels },
        });
      };
      ws.onmessage = (event) => {
        if (gen !== this.generation) return;
        let msg: ServerMessage;
        try {
          msg = JSON.parse(String(event.data)) as ServerMessage;
        } catch {
          return;
        }
        if (msg.t === 'welcome' && !welcomed) {
          welcomed = true;
          clearTimeout(timeout);
          this.startPing();
          resolve();
          return;
        }
        if (msg.t === 'error' && !welcomed) {
          clearTimeout(timeout);
          reject(new Error(msg.message));
          return;
        }
        this.handle(msg);
      };
      ws.onclose = () => {
        clearTimeout(timeout);
        if (!welcomed) reject(new Error('No se pudo conectar con el servidor online.'));
        if (gen === this.generation) this.onSocketLost();
      };
      ws.onerror = () => {};
    });
  }

  private close(): void {
    this.generation++;
    clearInterval(this.pingTimer);
    this.pingTimer = 0;
    const ws = this.ws;
    this.ws = null;
    if (ws && ws.readyState <= WebSocket.OPEN) ws.close(1000);
    this.engine.setStepper(null);
    this.frames = [];
    this.pendingStart = null;
    this.prepared = false;
  }

  private send(msg: ClientMessage): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  private startPing(): void {
    clearInterval(this.pingTimer);
    this.pingTimer = window.setInterval(() => this.send({ t: 'ping', c: performance.now() }), 2000);
  }

  private onSocketLost(): void {
    const phase = this.status.phase;
    this.ws = null;
    clearInterval(this.pingTimer);
    this.engine.setStepper(null);
    if (phase === 'playing') {
      // The whole battle runs here: keep playing, everybody else becomes a bot.
      this.engine.dropToOffline();
      this.notice({ kind: 'offline', text: 'Se perdió la conexión. Sigues la partida contra bots.' });
      this.setStatus({ phase: 'idle' });
    } else if (phase === 'loading' || phase === 'picking') {
      this.engine.abortOnline();
      this.fail('Se perdió la conexión con el servidor antes de empezar.');
    } else if (phase === 'queued' || phase === 'connecting') {
      this.fail('Se perdió la conexión con el servidor online.');
    }
  }

  private fail(message: string): void {
    this.close();
    this.setStatus({ phase: 'error', message });
  }

  // ---------- messages ----------

  private handle(msg: ServerMessage): void {
    switch (msg.t) {
      case 'queue':
        if (this.status.phase === 'queued') {
          this.setStatus({ phase: 'queued', players: msg.players, max: msg.max, startsIn: msg.startsIn });
        }
        break;
      case 'match':
        void this.beginLoading(msg);
        break;
      case 'picks':
        if (this.status.phase === 'loading' || this.status.phase === 'picking') {
          this.setStatus({ ...this.status, picksReady: msg.ready, picksTotal: msg.total, pickTimeout: msg.timeout });
        }
        break;
      case 'start':
        if (this.prepared) this.beginBattle(msg.starters, msg.left);
        else this.pendingStart = { starters: msg.starters, left: msg.left };
        break;
      case 'f':
        if (msg.k !== this.expectTick) {
          console.error('[online] fotograma fuera de orden', msg.k, 'esperado', this.expectTick);
          this.engine.dropToOffline();
          this.notice({ kind: 'offline', text: 'Error de red. Sigues la partida contra bots.' });
          this.leave();
          return;
        }
        this.expectTick++;
        this.frames.push(msg);
        break;
      case 'desync':
        this.notice({ kind: 'desync', text: 'Aviso: tu partida se ha desincronizado de la de los demás.' });
        break;
      case 'dropped':
        if (this.status.phase === 'playing') this.engine.dropToOffline();
        else this.engine.abortOnline();
        this.notice({ kind: 'dropped', text: msg.reason });
        this.fail(msg.reason);
        break;
      case 'pong':
        this.status.ping = Math.round(performance.now() - msg.c);
        this.emit();
        break;
      case 'error':
        if (this.status.phase === 'playing') this.engine.dropToOffline();
        else if (this.status.phase === 'loading' || this.status.phase === 'picking') this.engine.abortOnline();
        this.fail(msg.message);
        break;
      default:
        break;
    }
  }

  private async beginLoading(setup: Extract<ServerMessage, { t: 'match' }>): Promise<void> {
    this.frames = [];
    this.expectTick = 0;
    this.stepInFrame = 0;
    this.acc = 0;
    this.prepared = false;
    this.pendingStart = null;
    this.slot = setup.slot;
    this.setStatus({ phase: 'loading', humans: setup.players.length });
    const gen = this.generation;
    const info: OnlineSetup = {
      matchId: setup.matchId,
      seed: setup.seed,
      slot: setup.slot,
      players: setup.players,
      cfg: setup.cfg,
    };
    try {
      await this.engine.prepareOnlineMatch(info, this.bridge);
    } catch (err) {
      console.error('[online] no se pudo preparar la arena', err);
      if (gen === this.generation) {
        this.engine.abortOnline();
        this.send({ t: 'leave' });
        this.fail('No se pudo cargar la arena de la partida online.');
      }
      return;
    }
    if (gen !== this.generation) return;
    this.prepared = true;
    this.send({ t: 'loaded' });
    this.setStatus({ ...this.status, phase: 'picking' });
    if (this.pendingStart) {
      const { starters, left } = this.pendingStart;
      this.pendingStart = null;
      this.beginBattle(starters, left);
    }
  }

  private beginBattle(starters: number[], left: number[]): void {
    if (left.includes(this.slot)) return;
    this.engine.beginOnlineBattle(starters, left);
    this.lastBattleOnline = true;
    this.acc = 0;
    this.engine.setStepper(this.advance);
    this.setStatus({ phase: 'playing', humans: this.status.humans, ping: this.status.ping });
  }

  // ---------- lockstep playback ----------

  private bufferedSteps(): number {
    return this.frames.length * STEPS_PER_TICK - this.stepInFrame;
  }

  private readonly advance = (realDt: number): void => {
    this.sendInput(false);
    const buffered = this.bufferedSteps();
    // Hold ~3 steps (50 ms) in reserve to absorb jitter; drain any backlog quickly.
    let rate = 1;
    if (buffered > 300) rate = 12;
    else if (buffered > 60) rate = 3;
    else if (buffered > 12) rate = 1.3;
    else if (buffered > 6) rate = 1.08;
    else if (buffered < 3) rate = 0.92;
    this.acc += realDt * rate;
    let ran = 0;
    while (this.acc >= SIM_STEP && this.frames.length > 0 && ran < 90) {
      this.stepOnce();
      this.acc -= SIM_STEP;
      ran++;
      if (this.engine.currentScreen === 'results') break;
    }
    if (this.frames.length === 0) this.acc = Math.min(this.acc, SIM_STEP);
    const screen = this.engine.currentScreen;
    if (screen === 'results' || screen === 'plaza') {
      // Our squad is out or the battle is over: everyone else carries on without us.
      this.engine.endOnline(true);
    }
  };

  private stepOnce(): void {
    const frame = this.frames[0];
    if (this.stepInFrame === 0) this.engine.applyNetFrame(frame, this.slot);
    this.engine.netStep(SIM_STEP);
    if (++this.stepInFrame >= STEPS_PER_TICK) {
      this.frames.shift();
      this.stepInFrame = 0;
      if (frame.k % HASH_EVERY_TICKS === HASH_EVERY_TICKS - 1) {
        this.send({ t: 'hash', k: frame.k, h: this.engine.netHash() });
      }
    }
  }

  private sendInput(force: boolean): void {
    const now = performance.now();
    const intent = document.hidden ? { x: 0, z: 0, turbo: false } : this.engine.getLocalIntent();
    const x = Math.round(Math.max(-1, Math.min(1, intent.x)) * 100);
    const z = Math.round(Math.max(-1, Math.min(1, intent.z)) * 100);
    const b = intent.turbo ? 1 : 0;
    const key = `${x},${z},${b}`;
    const changed = key !== this.lastInputKey;
    // At most 30 messages per second, plus a keep-alive.
    if (!force && (!changed || now - this.lastInputAt < 33) && now - this.lastInputAt < 1000) return;
    this.lastInputKey = key;
    this.lastInputAt = now;
    this.send({ t: 'in', x, z, b });
  }

  // ---------- listeners ----------

  private setStatus(status: OnlineStatus): void {
    this.status = { ...status, ping: status.ping ?? this.status.ping };
    this.emit();
  }

  private emit(): void {
    for (const fn of this.listeners) fn(this.status);
  }

  private notice(n: OnlineNotice): void {
    for (const fn of this.noticeListeners) fn(n);
  }
}
