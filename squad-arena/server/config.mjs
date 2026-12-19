import { DIFFICULTIES, WORLDS } from './protocol.mjs';

const num = (name, fallback, min, max) => {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error(`${name} debe ser un número (vale "${raw}")`);
  return Math.min(max, Math.max(min, value));
};
const list = (name) => (process.env[name] ?? '').split(',').map((s) => s.trim()).filter(Boolean);

const worlds = list('WORLDS').filter((w) => WORLDS.includes(w));
const difficulty = process.env.BOT_DIFFICULTY ?? 'competitivo';

export const config = {
  port: num('PORT', 8787, 1, 65535),
  host: process.env.BIND_HOST || '127.0.0.1',
  /** Behind Caddy/nginx: read the client IP from X-Forwarded-For. */
  trustProxy: process.env.TRUST_PROXY === 'true',
  /** Empty: any origin. Otherwise only these pages may open a socket (e.g. https://squad.tudominio.com). */
  allowedOrigins: list('ALLOWED_ORIGINS'),
  /** Optional: serve the built game (dist/) from Node too. Leave empty when Caddy/nginx serves it. */
  staticDir: process.env.STATIC_DIR || '',

  maxPlayers: num('MAX_PLAYERS', 6, 2, 10),
  minPlayers: num('MIN_PLAYERS', 2, 2, 10),
  /** With at least MIN_PLAYERS, the match starts this long after the first one queued. */
  fillWaitSeconds: num('FILL_WAIT_SECONDS', 20, 0, 600),
  /** A lone player gets a match against bots after this long. 0 = keep waiting for people. */
  soloWaitSeconds: num('SOLO_WAIT_SECONDS', 45, 0, 3600),
  /** Squads in the arena, humans included (the rest are bots). */
  squads: num('SQUADS', 10, 2, 10),
  botDifficulty: DIFFICULTIES.includes(difficulty) ? difficulty : 'competitivo',
  worlds: worlds.length ? worlds : WORLDS,
  /** Time to download the arena and pick the first hero. */
  loadTimeoutSeconds: num('LOAD_TIMEOUT_SECONDS', 90, 10, 600),
  /** Once everyone loaded, time left to pick the first hero. */
  pickTimeoutSeconds: num('PICK_TIMEOUT_SECONDS', 15, 3, 120),
  maxMatchMinutes: num('MAX_MATCH_MINUTES', 15, 2, 120),
  maxConnectionsPerIp: num('MAX_CONN_PER_IP', 8, 1, 1000),
  /** On SIGTERM, running matches may finish for up to this long. */
  drainSeconds: num('DRAIN_SECONDS', 300, 0, 3600),
};

if (config.minPlayers > config.maxPlayers) config.minPlayers = config.maxPlayers;
if (config.maxPlayers > config.squads) config.maxPlayers = config.squads;
