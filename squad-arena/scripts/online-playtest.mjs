// Online playtest: starts the server, opens several browsers, queues them, plays a real
// battle with random controls and checks that every client simulated the same match.
//
//   npx vite build --outDir /tmp/dist-online
//   node scripts/online-playtest.mjs --dist /tmp/dist-online [--players 3] [--seconds 80] [--out artifacts/online]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, fallback) => {
  const i = process.argv.indexOf('--' + name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const dist = path.resolve(arg('dist', path.join(root, 'dist')));
const players = Number(arg('players', 3));
const seconds = Number(arg('seconds', 80));
const out = path.resolve(arg('out', path.join(root, 'artifacts/online')));
const leaveAt = Number(arg('leave-at', 35));
const port = Number(arg('port', 8791));
fs.mkdirSync(out, { recursive: true });

const server = spawn(process.execPath, [path.join(root, 'server/index.mjs')], {
  env: { ...process.env, PORT: String(port), STATIC_DIR: dist, FILL_WAIT_SECONDS: '8', SOLO_WAIT_SECONDS: '0', PICK_TIMEOUT_SECONDS: '20', DRAIN_SECONDS: '0' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
server.stdout.on('data', (d) => { serverLog += d; });
server.stderr.on('data', (d) => { serverLog += d; });
await new Promise((r) => setTimeout(r, 800));
const health = async () => (await fetch(`http://127.0.0.1:${port}/api/health`)).json();

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const clients = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const state = async (page) => JSON.parse(await page.evaluate(() => window.render_game_to_text()));

try {
  for (let i = 0; i < players; i++) {
    const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    await page.goto(`http://127.0.0.1:${port}/`);
    await page.locator('#btn-enter-plaza').click();
    await page.locator('#btn-play-online').waitFor({ state: 'visible', timeout: 60_000 });
    clients.push({ page, errors, name: `P${i + 1}` });
  }
  await clients[0].page.screenshot({ path: path.join(out, 'plaza-online-button.png') });

  // Everybody presses ONLINE within a second.
  for (const c of clients) {
    await c.page.locator('#btn-play-online').click();
    await sleep(250);
  }
  await sleep(1500);
  await clients[0].page.screenshot({ path: path.join(out, 'searching.png') });
  console.log('cola:', await health());

  // Wait for the first-hero pick and choose different cards.
  for (const [i, c] of clients.entries()) {
    const deadline = Date.now() + 120_000;
    while ((await state(c.page)).screen !== 'prematch') {
      if (Date.now() > deadline) throw new Error(c.name + ' never reached prematch');
      await sleep(500);
    }
    if (i === 0) await c.page.screenshot({ path: path.join(out, 'prematch.png') });
    await c.page.keyboard.press(`Digit${(i % 3) + 1}`);
  }
  await sleep(600);
  await clients[clients.length - 1].page.screenshot({ path: path.join(out, 'waiting-others.png') });

  for (const c of clients) {
    const deadline = Date.now() + 40_000;
    while ((await state(c.page)).screen !== 'playing') {
      if (Date.now() > deadline) throw new Error(c.name + ' never started playing');
      await sleep(300);
    }
  }
  console.log('batalla empezada', await health());

  // Random controls for a while. One player quits halfway: a bot takes their squad.
  const keys = ['KeyW', 'KeyA', 'KeyS', 'KeyD'];
  const start = Date.now();
  let left = false;
  let shot = 0;
  while (Date.now() - start < seconds * 1000) {
    const t = (Date.now() - start) / 1000;
    for (const [i, c] of clients.entries()) {
      if (c.closed) continue;
      const page = c.page;
      for (const k of keys) await page.keyboard.up(k);
      // Short taps in random directions: the squad wanders around its corner of the map
      // (holding a key for seconds just walks it into the vines at the edge).
      const dir = keys[Math.floor(Math.random() * 4)];
      await page.keyboard.down(dir);
      setTimeout(() => page.keyboard.up(dir).catch(() => {}), 120 + Math.random() * 200);
      if (Math.random() < 0.15) await page.keyboard.press('Space');
      if (Math.random() < 0.15) await page.keyboard.press('KeyE');
      if (Math.random() < 0.25) await page.keyboard.press(`Digit${1 + Math.floor(Math.random() * 3)}`);
      if (Math.random() < 0.05) await page.keyboard.press('KeyR');
      if (Math.random() < 0.05) await page.keyboard.press('KeyG');
      if (i === 0 && t > 20 && shot === 0) {
        shot++;
        await page.screenshot({ path: path.join(out, 'battle-p1.png') });
        await clients[1].page.screenshot({ path: path.join(out, 'battle-p2.png') });
      }
    }
    if (!left && players > 2 && t > leaveAt) {
      left = true;
      const quitter = clients[players - 1];
      quitter.closed = true;
      await quitter.page.close();
      console.log('un jugador abandona en el segundo', Math.round(t));
    }
    await sleep(700);
  }
  for (const c of clients) {
    if (c.closed) continue;
    for (const k of keys) await c.page.keyboard.up(k);
    const s = await state(c.page);
    console.log(c.name, 'pantalla', s.screen, 'segundos', Math.round(s.seconds), 'escuadrón', s.player && { units: s.player.units.length, gems: s.player.gems, coins: s.player.coins });
  }
  await clients[0].page.screenshot({ path: path.join(out, 'end-p1.png') });
  const h = await health();
  console.log('salud final', h);
  const report = {
    players, seconds, health: h,
    errors: Object.fromEntries(clients.map((c) => [c.name, c.errors])),
    desyncLogged: /DESINCRONIZACI/.test(serverLog),
  };
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  fs.writeFileSync(path.join(out, 'server.log'), serverLog);
  console.log('errores:', report.errors);
  console.log(report.desyncLogged || h.desyncs ? 'RESULTADO: DESINCRONIZACIÓN' : `RESULTADO: ${h.hashMatches} comprobaciones de estado idénticas, sin desincronización`);
} finally {
  await browser.close().catch(() => {});
  server.kill('SIGTERM');
}
