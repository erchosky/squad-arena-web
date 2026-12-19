// Protocol test with fake clients: node --test server/test/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import WebSocket from 'ws';

const here = path.dirname(fileURLToPath(import.meta.url));
let PORT = 18000 + Math.floor(Math.random() * 1000);

function startServer(env = {}) {
  PORT += 7;
  const proc = spawn(process.execPath, [path.join(here, '..', 'index.mjs')], {
    env: { ...process.env, PORT: String(PORT), FILL_WAIT_SECONDS: '1', SOLO_WAIT_SECONDS: '2', PICK_TIMEOUT_SECONDS: '3', DRAIN_SECONDS: '0', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  proc.stdout.on('data', (d) => { out += d; });
  proc.stderr.on('data', (d) => { out += d; });
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('server did not start: ' + out)), 5000);
    proc.stdout.on('data', () => {
      if (out.includes('escuchando')) {
        clearTimeout(t);
        resolve({ proc, log: () => out });
      }
    });
  });
}

class Client {
  constructor(name) {
    this.name = name;
    this.msgs = [];
    this.waiters = [];
  }
  open() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
      this.ws.on('message', (d) => {
        const m = JSON.parse(d.toString());
        this.msgs.push(m);
        this.waiters = this.waiters.filter((w) => !w(m));
      });
      this.ws.on('open', () => {
        this.send({ t: 'hello', v: 1, build: 'test', name: this.name, outfits: { colt: 'skin_x', bad: 5 }, levels: { colt: 3, x: 9 } });
        this.next('welcome').then(resolve, reject);
      });
      this.ws.on('error', reject);
    });
  }
  send(m) { this.ws.send(JSON.stringify(m)); }
  next(type, pred = () => true, ms = 8000) {
    const found = this.msgs.find((m) => m.t === type && pred(m) && !m._used);
    if (found) { found._used = true; return Promise.resolve(found); }
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`${this.name}: no ${type}`)), ms);
      this.waiters.push((m) => {
        if (m.t === type && pred(m)) { m._used = true; clearTimeout(t); resolve(m); return true; }
        return false;
      });
    });
  }
  close() { this.ws.close(); }
}

test('two players queue, match, pick, play frames and leave', async () => {
  const { proc, log } = await startServer();
  try {
    const a = new Client('Ana'); const b = new Client('Beto<script>');
    await a.open(); await b.open();
    a.send({ t: 'queue' }); b.send({ t: 'queue' });
    const ma = await a.next('match'); const mb = await b.next('match');
    assert.equal(ma.seed, mb.seed);
    assert.deepEqual(ma.players, mb.players);
    assert.equal(ma.players.length, 2);
    assert.notEqual(ma.slot, mb.slot);
    assert.equal(ma.players.find((p) => p.name.includes('<')), undefined, 'names are cleaned');
    assert.deepEqual(ma.players[0].levels, { colt: 3 }, 'invalid levels dropped');
    assert.deepEqual(ma.players[0].outfits, { colt: 'skin_x' }, 'invalid outfits dropped');

    a.send({ t: 'loaded' }); a.send({ t: 'starter', i: 2 });
    b.send({ t: 'starter', i: 1 });
    const sa = await a.next('start'); const sb = await b.next('start');
    assert.deepEqual(sa, sb);
    assert.equal(sa.starters[ma.slot], 2);
    assert.equal(sa.starters[mb.slot], 1);

    a.send({ t: 'in', x: 50, z: -100, b: 1 });
    a.send({ t: 'act', a: ['spell', 0, 'rayo'] });
    a.send({ t: 'act', a: ['hack', 1] });
    b.send({ t: 'in', x: 999, z: 0.5, b: 0 });
    const withAction = await b.next('f', (f) => f.a?.length > 0);
    assert.deepEqual(withAction.a, [[ma.slot, 'spell', 0, 'rayo']]);
    const later = await a.next('f', (f) => f.k > withAction.k + 3);
    const ia = later.i.find((r) => r[0] === ma.slot); const ib = later.i.find((r) => r[0] === mb.slot);
    assert.deepEqual(ia, [ma.slot, 50, -100, 1]);
    assert.deepEqual(ib, [mb.slot, 100, 0, 0], 'inputs clamped to integers');

    // frames are numbered without gaps and identical for both
    const ka = a.msgs.filter((m) => m.t === 'f').map((m) => m.k);
    ka.forEach((k, i) => assert.equal(k, i));

    // desync detection (a checksum for a tick that has not happened yet is ignored)
    await a.next('f', (f) => f.k >= 90, 6000);
    a.send({ t: 'hash', k: 89, h: 'aaa' });
    b.send({ t: 'hash', k: 89, h: 'bbb' });
    await a.next('desync', () => true, 6000);

    // B leaves: A sees it in a frame, B's squad becomes a bot
    b.send({ t: 'leave' });
    const leftFrame = await a.next('f', (f) => f.l?.includes(mb.slot));
    assert.ok(leftFrame);
    a.close();
    await new Promise((r) => setTimeout(r, 300));
    assert.match(log(), /terminada/);
  } finally {
    proc.kill('SIGTERM');
  }
});

test('a lone player gets a bot match after SOLO_WAIT, and cancel works', async () => {
  const { proc } = await startServer();
  try {
    const c = new Client('Solo');
    await c.open();
    c.send({ t: 'queue' });
    const q = await c.next('queue');
    assert.equal(q.players, 1);
    c.send({ t: 'cancel' });
    await new Promise((r) => setTimeout(r, 2600));
    assert.equal(c.msgs.some((m) => m.t === 'match'), false, 'cancelled player is not matched');
    c.send({ t: 'queue' });
    const m = await c.next('match', () => true, 5000);
    assert.equal(m.players.length, 1);
    // never picks: the server starts anyway after the pick timeout
    c.send({ t: 'loaded' });
    const s = await c.next('start', () => true, 6000);
    assert.ok(s.starters[0] >= 0 && s.starters[0] <= 2);
    c.close();
  } finally {
    proc.kill('SIGTERM');
  }
});

test('different builds never share a lobby; wrong protocol is refused', async () => {
  const { proc } = await startServer({ FILL_WAIT_SECONDS: '1', SOLO_WAIT_SECONDS: '1' });
  try {
    const a = new Client('A'); await a.open();
    const b = new Client('B');
    await new Promise((resolve) => {
      b.ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
      b.ws.on('message', (d) => b.msgs.push(JSON.parse(d.toString())));
      b.ws.on('open', () => { b.send({ t: 'hello', v: 1, build: 'other', name: 'B' }); setTimeout(resolve, 200); });
    });
    a.send({ t: 'queue' }); b.send({ t: 'queue' });
    await new Promise((r) => setTimeout(r, 1800));
    const ma = a.msgs.find((m) => m.t === 'match');
    const mb = b.msgs.find((m) => m.t === 'match');
    assert.equal(ma.players.length, 1);
    assert.equal(mb.players.length, 1);
    a.close(); b.close();

    const old = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
    const err = await new Promise((resolve) => {
      old.on('open', () => old.send(JSON.stringify({ t: 'hello', v: 999, build: 'x', name: 'x' })));
      old.on('message', (d) => resolve(JSON.parse(d.toString())));
    });
    assert.equal(err.code, 'version');
  } finally {
    proc.kill('SIGTERM');
  }
});
