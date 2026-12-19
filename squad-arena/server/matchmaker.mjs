import { randomInt, randomUUID } from 'node:crypto';
import { HASH_EVERY_TICKS, TICK_HZ } from './protocol.mjs';

const log = (...args) => console.log(new Date().toISOString(), ...args);

/** Squad stick values travel as integers in -100..100. */
const clampInt = (v, lo, hi) => (Number.isInteger(v) ? Math.min(hi, Math.max(lo, v)) : 0);
const shortString = (v, max) => typeof v === 'string' && v.length > 0 && v.length <= max;

/**
 * Only the shapes the client engine understands get forwarded. Anything else is dropped,
 * so a modified client cannot inject garbage into everybody's simulation.
 */
function sanitizeAction(raw) {
  if (!Array.isArray(raw) || raw.length < 1) return null;
  const [kind, a, b] = raw;
  switch (kind) {
    case 'spell':
      return Number.isInteger(a) && a >= 0 && a < 4 && shortString(b, 24) ? ['spell', a, b] : null;
    case 'pick':
      return shortString(a, 48) && Number.isInteger(b) && b >= 0 && b < 3 ? ['pick', a, b] : null;
    case 'reroll':
      return shortString(a, 48) ? ['reroll', a] : null;
    case 'emote':
      return Number.isInteger(a) && a >= 0 && a < 16 ? ['emote', a] : null;
    default:
      return null;
  }
}

/**
 * One battle. The server never simulates it: it relays everybody's controls as numbered
 * frames, 30 per second, and every client runs the same deterministic simulation.
 */
class Match {
  constructor(matchmaker, players, config) {
    this.mm = matchmaker;
    this.config = config;
    this.id = randomUUID().slice(0, 8);
    this.seed = randomInt(1, 2 ** 31 - 1);
    this.createdAt = Date.now();
    this.state = 'loading';
    this.tick = 0;
    this.timer = null;
    this.hashes = new Map();
    this.desyncReported = false;
    this.cfg = {
      world: config.worlds[randomInt(0, config.worlds.length)],
      layout: '1',
      mode: 'gem_hunt',
      difficulty: config.botDifficulty,
      squads: config.squads,
    };
    this.slots = players.map((player, slot) => ({
      player,
      slot,
      loaded: false,
      starter: -1,
      connected: true,
      left: false,
      input: [0, 0, 0],
      actions: [],
    }));
    this.pendingLeft = [];
    this.loadDeadline = this.createdAt + config.loadTimeoutSeconds * 1000;
    this.pickDeadline = Infinity;

    const info = this.slots.map(({ player, slot }) => ({
      slot,
      name: player.name,
      outfits: player.outfits,
      levels: player.levels,
    }));
    for (const s of this.slots) {
      s.player.match = this;
      s.player.slotState = s;
      s.player.state = 'match';
      s.player.send({ t: 'match', matchId: this.id, seed: this.seed, slot: s.slot, players: info, cfg: this.cfg });
    }
    log(`[match ${this.id}] ${players.length} jugador(es), mundo ${this.cfg.world}, semilla ${this.seed}`);
    this.lobbyTimer = setInterval(() => this.checkLobby(), 250);
  }

  get active() {
    return this.slots.filter((s) => !s.left);
  }

  // ---- loading and first pick ----

  onLoaded(slotState) {
    if (this.state !== 'loading' || slotState.loaded) return;
    slotState.loaded = true;
    if (this.slots.every((s) => s.loaded || s.left)) {
      this.pickDeadline = Math.min(this.pickDeadline, Date.now() + this.config.pickTimeoutSeconds * 1000);
    }
    this.broadcastPicks();
  }

  onStarter(slotState, index) {
    if (this.state !== 'loading' || !Number.isInteger(index) || index < 0 || index > 2) return;
    slotState.loaded = true;
    slotState.starter = index;
    this.broadcastPicks();
    this.checkLobby();
  }

  broadcastPicks() {
    const live = this.active;
    const deadline = Math.min(this.loadDeadline, this.pickDeadline);
    this.broadcast({
      t: 'picks',
      ready: live.filter((s) => s.starter >= 0).length,
      total: live.length,
      timeout: Math.max(0, Math.round((deadline - Date.now()) / 1000)),
    });
  }

  checkLobby() {
    if (this.state !== 'loading') return;
    const live = this.active;
    if (live.length === 0) return this.end('todos se fueron antes de empezar');
    const now = Date.now();
    const everyonePicked = live.every((s) => s.starter >= 0);
    if (!everyonePicked && now < this.loadDeadline && now < this.pickDeadline) return;
    this.begin();
  }

  begin() {
    clearInterval(this.lobbyTimer);
    this.state = 'playing';
    const left = [];
    const starters = this.slots.map((s) => {
      if (!s.left && !s.loaded) {
        // Still downloading when the battle starts: a bot takes the squad.
        s.player.send({ t: 'dropped', reason: 'La partida empezó antes de que terminara de cargar tu arena.' });
        this.markLeft(s, false);
      }
      if (s.left) left.push(s.slot);
      return s.starter >= 0 ? s.starter : randomInt(0, 3);
    });
    this.pendingLeft = [];
    this.broadcast({ t: 'start', starters, left });
    log(`[match ${this.id}] empieza con ${this.active.length} humano(s)`);
    this.startedAt = Date.now();
    this.nextTickAt = performance.now();
    this.runTicks();
  }

  // ---- lockstep ----

  runTicks = () => {
    if (this.state !== 'playing') return;
    const now = performance.now();
    // Catch up after a stalled event loop, but never send a burst bigger than one second.
    let budget = TICK_HZ;
    while (now >= this.nextTickAt && budget-- > 0) {
      this.sendFrame();
      this.nextTickAt += 1000 / TICK_HZ;
    }
    if (now - this.nextTickAt > 1000) this.nextTickAt = now;
    if (this.state !== 'playing') return;
    if (Date.now() - this.startedAt > this.config.maxMatchMinutes * 60_000) return this.end('tiempo máximo');
    this.timer = setTimeout(this.runTicks, Math.max(1, this.nextTickAt - performance.now()));
  };

  sendFrame() {
    const frame = { t: 'f', k: this.tick++, i: [] };
    const actions = [];
    for (const s of this.slots) {
      if (s.left) continue;
      frame.i.push([s.slot, s.input[0], s.input[1], s.input[2]]);
      for (const a of s.actions) actions.push([s.slot, ...a]);
      s.actions.length = 0;
    }
    if (actions.length) frame.a = actions;
    if (this.pendingLeft.length) {
      frame.l = this.pendingLeft;
      this.pendingLeft = [];
    }
    this.broadcast(frame);
    if (this.active.length === 0) this.end('ya no quedan jugadores');
  }

  onInput(slotState, msg) {
    slotState.input = [clampInt(msg.x, -100, 100), clampInt(msg.z, -100, 100), msg.b ? 1 : 0];
  }

  onAction(slotState, raw) {
    if (this.state !== 'playing' || slotState.actions.length >= 4) return;
    const action = sanitizeAction(raw);
    if (action) slotState.actions.push(action);
  }

  onHash(slotState, k, h) {
    if (this.state !== 'playing' || !Number.isInteger(k) || k % HASH_EVERY_TICKS !== HASH_EVERY_TICKS - 1) return;
    if (typeof h !== 'string' || h.length > 16 || k >= this.tick) return;
    let byTick = this.hashes.get(k);
    if (!byTick) {
      byTick = new Map();
      this.hashes.set(k, byTick);
      for (const old of this.hashes.keys()) if (old < k - HASH_EVERY_TICKS * 20) this.hashes.delete(old);
    }
    byTick.set(slotState.slot, h);
    const agree = new Set(byTick.values()).size === 1;
    if (agree && byTick.size === this.active.length && byTick.size > 1) this.mm.hashMatches++;
    if (!agree && !this.desyncReported) {
      this.desyncReported = true;
      this.mm.desyncs++;
      log(`[match ${this.id}] DESINCRONIZACIÓN en el tick ${k}:`, JSON.stringify(Object.fromEntries(byTick)));
      this.broadcast({ t: 'desync', tick: k });
    }
  }

  // ---- leaving ----

  markLeft(slotState, announce = true) {
    if (slotState.left) return;
    slotState.left = true;
    slotState.input = [0, 0, 0];
    slotState.actions.length = 0;
    const p = slotState.player;
    p.match = null;
    p.slotState = null;
    if (p.state === 'match') p.state = 'idle';
    if (this.state === 'playing' && announce) this.pendingLeft.push(slotState.slot);
    if (this.state === 'loading') {
      this.broadcastPicks();
      this.checkLobby();
    }
  }

  end(reason) {
    if (this.state === 'ended') return;
    this.state = 'ended';
    clearInterval(this.lobbyTimer);
    clearTimeout(this.timer);
    for (const s of this.slots) {
      if (s.player.match === this) {
        s.player.match = null;
        s.player.slotState = null;
        s.player.state = 'idle';
      }
    }
    const minutes = this.startedAt ? ((Date.now() - this.startedAt) / 60000).toFixed(1) : '0';
    log(`[match ${this.id}] terminada (${reason}), ${minutes} min, ${this.tick} ticks`);
    this.mm.matches.delete(this);
  }

  broadcast(msg) {
    const text = JSON.stringify(msg);
    for (const s of this.slots) if (!s.left) s.player.sendRaw(text);
  }
}

/**
 * Public queue: nobody can choose who they play with. Players that press "Buscar partida"
 * at about the same time land in the same lobby; that is the only way to play together.
 */
export class Matchmaker {
  constructor(config) {
    this.config = config;
    /** Lobbies being filled, one per client build: different builds would not stay in sync. */
    this.lobbies = new Map();
    this.matches = new Set();
    this.draining = false;
    /** Checksums that every client of a match agreed on, and matches that drifted apart. */
    this.hashMatches = 0;
    this.desyncs = 0;
    this.interval = setInterval(() => this.update(), 500);
  }

  queue(player) {
    if (this.draining) {
      player.send({ t: 'error', code: 'maintenance', message: 'El servidor se está reiniciando. Prueba en un minuto.' });
      return;
    }
    if (player.state !== 'idle') return;
    let lobby = this.lobbies.get(player.build);
    if (!lobby) {
      lobby = { build: player.build, players: [], createdAt: Date.now() };
      this.lobbies.set(player.build, lobby);
    }
    lobby.players.push(player);
    player.state = 'queued';
    player.lobby = lobby;
    if (lobby.players.length >= this.config.maxPlayers) this.launch(lobby);
    else this.announce(lobby);
  }

  cancel(player) {
    const lobby = player.lobby;
    if (player.state !== 'queued' || !lobby) return;
    lobby.players = lobby.players.filter((p) => p !== player);
    player.lobby = null;
    player.state = 'idle';
    if (lobby.players.length === 0) this.lobbies.delete(lobby.build);
    else this.announce(lobby);
  }

  disconnect(player) {
    if (player.state === 'queued') this.cancel(player);
    if (player.slotState && player.match) player.match.markLeft(player.slotState);
  }

  startsIn(lobby) {
    const age = (Date.now() - lobby.createdAt) / 1000;
    const n = lobby.players.length;
    if (n >= this.config.minPlayers) return Math.max(0, this.config.fillWaitSeconds - age);
    if (this.config.soloWaitSeconds > 0) return Math.max(0, this.config.soloWaitSeconds - age);
    return null;
  }

  announce(lobby) {
    const left = this.startsIn(lobby);
    const msg = JSON.stringify({
      t: 'queue',
      players: lobby.players.length,
      max: this.config.maxPlayers,
      startsIn: left === null ? null : Math.ceil(left),
    });
    for (const p of lobby.players) p.sendRaw(msg);
  }

  update() {
    for (const lobby of [...this.lobbies.values()]) {
      const left = this.startsIn(lobby);
      if (left !== null && left <= 0) this.launch(lobby);
      else this.announce(lobby);
    }
  }

  launch(lobby) {
    this.lobbies.delete(lobby.build);
    const players = lobby.players.filter((p) => p.state === 'queued');
    for (const p of players) p.lobby = null;
    if (players.length === 0) return;
    this.matches.add(new Match(this, players, this.config));
  }

  stats() {
    let queued = 0;
    for (const lobby of this.lobbies.values()) queued += lobby.players.length;
    let playing = 0;
    for (const m of this.matches) playing += m.active.length;
    return { queued, matches: this.matches.size, playing, hashMatches: this.hashMatches, desyncs: this.desyncs };
  }

  drain() {
    this.draining = true;
    for (const lobby of this.lobbies.values()) {
      for (const p of lobby.players) {
        p.state = 'idle';
        p.lobby = null;
        p.send({ t: 'error', code: 'maintenance', message: 'El servidor se está reiniciando. Prueba en un minuto.' });
      }
    }
    this.lobbies.clear();
  }

  close() {
    clearInterval(this.interval);
    for (const m of [...this.matches]) m.end('apagado del servidor');
  }
}
