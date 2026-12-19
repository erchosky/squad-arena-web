import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { config } from './config.mjs';
import { Matchmaker } from './matchmaker.mjs';
import { PROTOCOL_VERSION } from './protocol.mjs';

const log = (...args) => console.log(new Date().toISOString(), ...args);
const mm = new Matchmaker(config);
const connectionsByIp = new Map();
let connections = 0;

// ---------- optional static files (dist/) ----------

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg',
  '.otf': 'font/otf', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.map': 'application/json',
  '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8',
};
const staticRoot = config.staticDir ? path.resolve(config.staticDir) : '';

function serveStatic(req, res) {
  let rel;
  try {
    rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  } catch {
    res.writeHead(400).end();
    return;
  }
  let file = path.join(staticRoot, path.normalize(rel));
  if (!file.startsWith(staticRoot + path.sep) && file !== staticRoot) {
    res.writeHead(403).end();
    return;
  }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(staticRoot, 'index.html');
  const ext = path.extname(file).toLowerCase();
  const hashed = rel.startsWith('/assets/');
  res.writeHead(200, {
    'Content-Type': TYPES[ext] ?? 'application/octet-stream',
    'Cache-Control': ext === '.html' ? 'no-cache' : hashed ? 'public, max-age=31536000, immutable' : 'public, max-age=3600',
    'X-Content-Type-Options': 'nosniff',
  });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file).pipe(res);
}

// ---------- HTTP ----------

const server = http.createServer((req, res) => {
  if (req.url === '/api/health' || req.url === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ ok: true, protocol: PROTOCOL_VERSION, connections, ...mm.stats(), draining: mm.draining }));
    return;
  }
  if (staticRoot && (req.method === 'GET' || req.method === 'HEAD')) return serveStatic(req, res);
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Squad Arena online server');
});

// ---------- WebSocket ----------

const wss = new WebSocketServer({ noServer: true, maxPayload: 8 * 1024, perMessageDeflate: false });

function clientIp(req) {
  if (config.trustProxy) {
    const fwd = req.headers['x-forwarded-for'];
    if (typeof fwd === 'string' && fwd) return fwd.split(',')[0].trim();
  }
  return req.socket.remoteAddress ?? 'unknown';
}

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname !== '/ws') {
    socket.destroy();
    return;
  }
  const origin = req.headers.origin;
  if (config.allowedOrigins.length && !config.allowedOrigins.includes(origin)) {
    log('conexión rechazada por origen', origin);
    socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
    socket.destroy();
    return;
  }
  const ip = clientIp(req);
  if ((connectionsByIp.get(ip) ?? 0) >= config.maxConnectionsPerIp) {
    socket.write('HTTP/1.1 429 Too Many Requests\r\n\r\n');
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => onConnection(ws, ip));
});

const cleanName = (raw) => {
  const name = typeof raw === 'string' ? raw.replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 16) : '';
  return name || 'Jugador';
};
function cleanMap(raw, valueOk, maxKeys = 80) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  let n = 0;
  for (const [k, v] of Object.entries(raw)) {
    if (n >= maxKeys) break;
    if (typeof k !== 'string' || k.length > 40 || !/^[a-z0-9_]+$/i.test(k) || !valueOk(v)) continue;
    out[k] = v;
    n++;
  }
  return out;
}

function onConnection(ws, ip) {
  ws.isAlive = true;
  ws.on('pong', () => {
    ws.isAlive = true;
  });
  connections++;
  connectionsByIp.set(ip, (connectionsByIp.get(ip) ?? 0) + 1);
  const player = {
    ws,
    ip,
    state: 'hello',
    build: '',
    name: 'Jugador',
    outfits: {},
    levels: {},
    lobby: null,
    match: null,
    slotState: null,
    sendRaw(text) {
      if (ws.readyState === ws.OPEN) ws.send(text);
    },
    send(msg) {
      this.sendRaw(JSON.stringify(msg));
    },
  };

  // Token bucket: a normal client sends ~35 messages per second at most.
  let tokens = 120;
  let lastRefill = Date.now();
  const helloTimer = setTimeout(() => {
    if (player.state === 'hello') ws.close(4000, 'hello timeout');
  }, 8000);

  ws.on('message', (data, isBinary) => {
    const now = Date.now();
    tokens = Math.min(120, tokens + ((now - lastRefill) / 1000) * 60);
    lastRefill = now;
    if (--tokens < -200) {
      ws.close(4008, 'too many messages');
      return;
    }
    if (tokens < 0 || isBinary) return;
    let msg;
    try {
      msg = JSON.parse(data.toString());
    } catch {
      return;
    }
    if (!msg || typeof msg.t !== 'string') return;
    handle(player, msg, helloTimer);
  });

  ws.on('close', () => {
    clearTimeout(helloTimer);
    connections--;
    const n = (connectionsByIp.get(ip) ?? 1) - 1;
    if (n <= 0) connectionsByIp.delete(ip);
    else connectionsByIp.set(ip, n);
    mm.disconnect(player);
  });
  ws.on('error', () => {});
}

function handle(player, msg, helloTimer) {
  if (player.state === 'hello') {
    if (msg.t !== 'hello') return;
    clearTimeout(helloTimer);
    if (msg.v !== PROTOCOL_VERSION) {
      player.send({ t: 'error', code: 'version', message: 'Tu versión del juego no coincide con el servidor. Recarga la página.' });
      player.ws.close(4001, 'version');
      return;
    }
    player.build = typeof msg.build === 'string' ? msg.build.slice(0, 64) : 'unknown';
    player.name = cleanName(msg.name);
    player.outfits = cleanMap(msg.outfits, (v) => typeof v === 'string' && v.length <= 48 && /^[a-z0-9_]+$/i.test(v));
    player.levels = cleanMap(msg.levels, (v) => Number.isInteger(v) && v >= 1 && v <= 4);
    player.state = 'idle';
    player.send({ t: 'welcome', online: connections });
    return;
  }
  const slot = player.slotState;
  switch (msg.t) {
    case 'queue':
      mm.queue(player);
      break;
    case 'cancel':
      mm.cancel(player);
      break;
    case 'ping':
      if (typeof msg.c === 'number') player.send({ t: 'pong', c: msg.c });
      break;
    case 'loaded':
      if (slot) player.match.onLoaded(slot);
      break;
    case 'starter':
      if (slot) player.match.onStarter(slot, msg.i);
      break;
    case 'in':
      if (slot) player.match.onInput(slot, msg);
      break;
    case 'act':
      if (slot) player.match.onAction(slot, msg.a);
      break;
    case 'hash':
      if (slot) player.match.onHash(slot, msg.k, msg.h);
      break;
    case 'leave':
      if (slot) player.match.markLeft(slot);
      else mm.cancel(player);
      break;
    default:
      break;
  }
}

// Drop sockets that stopped answering (closed laptop, lost signal).
const heartbeat = setInterval(() => {
  wss.clients.forEach((ws) => {
    if (ws.isAlive === false) {
      ws.terminate();
      return;
    }
    ws.isAlive = false;
    ws.ping();
  });
}, 15000);

server.listen(config.port, config.host, () => {
  log(`Squad Arena online escuchando en http://${config.host}:${config.port} (WebSocket en /ws)`);
  if (staticRoot) log(`Sirviendo el juego desde ${staticRoot}`);
  if (!config.allowedOrigins.length) log('Aviso: ALLOWED_ORIGINS vacío, se acepta cualquier origen.');
});

// ---------- graceful shutdown ----------

let stopping = false;
function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  log(`${signal}: no se aceptan nuevas colas; esperando a que terminen las partidas (máx. ${config.drainSeconds} s)`);
  mm.drain();
  const deadline = Date.now() + config.drainSeconds * 1000;
  const check = setInterval(() => {
    if (mm.matches.size === 0 || Date.now() >= deadline) {
      clearInterval(check);
      clearInterval(heartbeat);
      mm.close();
      for (const ws of wss.clients) ws.close(1001, 'server restart');
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 2000).unref();
    }
  }, 500);
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
