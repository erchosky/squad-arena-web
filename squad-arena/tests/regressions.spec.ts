import { expect, test, type Page } from '@playwright/test';

// The engine keeps its parts private; these checks read them through the running game.
/* eslint-disable @typescript-eslint/no-explicit-any */

async function openGame(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/src/main.ts*', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace('engine.start();', 'window.engine=engine;engine.start();') });
  });
  await page.goto('/');
  await page.locator('#btn-enter-plaza').click();
  await expect(page.locator('#btn-play')).toBeInViewport({ ratio: 1 });
  return errors;
}

test('bots find their way around water and loot always lands within reach', async ({ page }) => {
  test.setTimeout(60_000);
  const errors = await openGame(page);
  const result = await page.evaluate(async () => {
    const e = (window as any).engine;
    const { isWalkableWorldPos } = await import('/src/world/SceneMapLoader.ts' as string);
    window.__THREE_GAME_TEST_HOOKS__!.seed(103);
    e.updateBalance({ selectedWorld: 'citadel', selectedModifier: 'doble_problema' });
    await e.startMatch();
    e.selectOfferChoice(0);
    e.loop.stop();
    let idle = 0, samples = 0, unreachable = 0, items = 0;
    const last = new Map<string, { x: number; z: number }>();
    for (let step = 0; step < 60 * 60 && e.screen === 'playing'; step++) {
      for (const u of e.playerSquad.units) u.hp = u.maxHp;
      e.loop.update(1 / 60, step / 60);
      if (step % 60) continue;
      for (const s of e.squads) {
        if (s.isPlayer || !s.alive) continue;
        const before = last.get(s.id);
        if (before && s.isMoving) {
          samples++;
          if (Math.hypot(s.x - before.x, s.z - before.z) < 0.8) idle++;
        }
        last.set(s.id, { x: s.x, z: s.z });
      }
      for (const l of e.loot) {
        items++;
        if (!isWalkableWorldPos(e.currentMap, l.x, l.z)) unreachable++;
      }
    }
    return { idle: idle / samples, unreachable: unreachable / items };
  });
  // Both used to be far higher: a third to two thirds of the time against a wall, 13–18 % of the loot in the water.
  expect(result.idle).toBeLessThan(0.2);
  expect(result.unreachable).toBe(0);
  expect(errors).toEqual([]);
});

test('a match that starts during preloading keeps its projectiles, and the lobby comes back clean', async ({ page }) => {
  const errors = await openGame(page);
  const result = await page.evaluate(async () => {
    const e = (window as any).engine;
    await e.startMatch();
    e.selectOfferChoice(0);
    window.advanceTime!(4200);
    e.loop.stop();
    const { x, z, id } = e.playerSquad;
    e.vfx.projectiles.length = 0;
    e.vfx.spawnProjectile({ ownerSquadId: id, x, y: 1, z, targetX: x + 8, targetZ: z, speed: 1, damage: 0, color: '#ffffff' });
    while (e.warmup.pending > 0) e.warmup.step(50);
    const projectiles = e.vfx.projectiles.length;
    e.returnToPlaza();
    e.loop.start();
    await new Promise((resolve) => setTimeout(resolve, 200));
    const overlay = document.querySelector<HTMLCanvasElement>('#world-overlay')!;
    const pixels = overlay.getContext('2d')!.getImageData(0, 0, overlay.width, overlay.height).data;
    return { projectiles, labels: pixels.some((v) => v > 0) };
  });
  expect(result).toEqual({ projectiles: 1, labels: false });
  expect(errors).toEqual([]);
});

test('area attacks push a squad once and lone bots stop to attack', async ({ page }) => {
  const errors = await openGame(page);
  const result = await page.evaluate(async () => {
    const e = (window as any).engine;
    await e.startMatch();
    e.selectOfferChoice(0);
    window.advanceTime!(4200);
    e.loop.stop();
    const [player, rival] = e.squads;
    const shove = (units: number) => {
      while (rival.units.length < units) e.recruitHeroForSquad(rival, ['primo', 'shelly', 'greg'][rival.units.length % 3], 1);
      for (const u of rival.units) { u.hp = u.maxHp = 1e9; u.x = player.x + 2; u.z = player.z; }
      rival.x = player.x + 2;
      rival.z = player.z;
      const from = rival.x;
      e.applyAreaDamage(player, player.x, player.z, 6, 1, 4, '#ffffff');
      return rival.x - from;
    };
    const one = shove(1), three = shove(3);

    const { computeBotIntent } = await import('/src/game/BotAI.ts' as string);
    const bot = { ...rival, units: rival.units.slice(0, 1), x: 0, z: 0, aiStateTimer: 1 };
    const prey = { ...player, units: [{ ...player.units[0], hp: 1, maxHp: 1, damage: 1 }], x: 3.25, z: 0, alive: true };
    const intent = computeBotIntent(bot, {
      squads: [bot, prey], chests: [], monsters: [], trees: [], loot: [], vineRadius: 60, center: { x: 0, z: 0 },
      remainingSeconds: 100, balance: e.balance, modifier: 'doble_problema',
    }, 1 / 60, () => 0.5);
    return { one, three, moving: Math.hypot(intent.moveX, intent.moveZ) };
  });
  expect(result.one).toBeGreaterThan(0.5);
  expect(result.three).toBeCloseTo(result.one, 3);
  expect(result.moving).toBe(0);
  expect(errors).toEqual([]);
});

test('two squads after the same chest do not push each other forever', async ({ page }) => {
  const errors = await openGame(page);
  const gap = await page.evaluate(async () => {
    const e = (window as any).engine;
    await e.startMatch();
    e.selectOfferChoice(0);
    window.advanceTime!(4200);
    e.loop.stop();
    const { computeBotIntent } = await import('/src/game/BotAI.ts' as string);
    const [, a, b] = e.squads;
    const make = (from: any, id: string, x: number) => ({
      ...from, id, x, z: 0, coins: 50, spells: [], aiStateTimer: 0, aiFleeTimer: 0, aiRetreatTimer: 0, aiChaseTimer: 0,
      units: [{ ...a.units[0] }],
    });
    const left = make(a, 'bot-a', -1.7), right = make(b, 'bot-b', 1.7);
    const world = {
      squads: [left, right], chests: [{ id: 'near', x: 0, z: 0, ready: true }, { id: 'far', x: 30, z: 0, ready: true }],
      monsters: [], trees: [], loot: [], vineRadius: 60, center: { x: 0, z: 0 }, remainingSeconds: 100,
      balance: e.balance, modifier: 'doble_problema',
    };
    computeBotIntent(left, world, 1 / 60, () => 0.5);
    computeBotIntent(right, world, 1 / 60, () => 0.5);
    return Math.abs(left.aiTargetX - right.aiTargetX);
  });
  expect(gap).toBe(30);
  expect(errors).toEqual([]);
});

test('survival uses elimination order and only draws a frozen result again after invalidation', async ({ page }) => {
  const errors = await openGame(page);
  const state = await page.evaluate(async () => {
    const e = (window as any).engine;
    e.updateBalance({ selectedWorld: 'grasslands', selectedModifier: 'super_gem_mine', gameMode: 'showdown' });
    await e.startMatch();
    e.selectOfferChoice(0);
    e.loop.stop();
    e.countdownSeconds = 0;
    const bursts: number[] = [];
    const spawn = e.spawnLootBurst.bind(e);
    e.spawnLootBurst = (x: number, z: number, type: string, count: number, spread: number) => {
      if (type === 'gem' && x === e.currentMap.minePos.x && z === e.currentMap.minePos.z) bursts.push(count);
      spawn(x, z, type, count, spread);
    };
    e.loop.advance(100);
    const before = [e.simTime, e.matchElapsed, e.animationTime];
    e.setPaused(true);
    e.loop.advance(2000);
    const after = [e.simTime, e.matchElapsed, e.animationTime];
    e.setPaused(false);
    Object.assign(e.squads[1], { alive: false, gems: 60, bustedAt: 100 });
    Object.assign(e.playerSquad, { alive: false, gems: 1, bustedAt: 105 });
    e.balance.gameMode = 'gem_hunt';
    const gems = e.getSnapshot().playerRank;
    e.balance.gameMode = 'showdown';
    e.finishMatch();
    let renders = 0;
    const render = e.grading.render.bind(e.grading);
    e.grading.render = () => { renders++; render(); };
    for (let i = 0; i < 12; i++) e.loop.advance(16);
    const first = renders;
    e.handleContextRestored();
    e.render();
    return { first, renders, rank: e.lastResult.rank, gems, before, after, bursts };
  });
  expect(state.after).toEqual(state.before);
  expect(state.bursts).toContain(6);
  expect(state.gems).toBe(10);
  expect(state.rank).toBe(9);
  expect(state.first).toBe(1);
  expect(state.renders).toBe(2);
  expect(errors).toEqual([]);
});

test('bots and HUD price real chests, including the opening lane and free keys', async ({ page }) => {
  const errors = await openGame(page);
  const prices = await page.evaluate(async () => {
    const e = (window as any).engine;
    const { computeBotIntent } = await import('/src/game/BotAI.ts' as string);
    e.updateBalance({ gameMode: 'showdown', selectedModifier: 'epic_overload', selectedWorld: 'grasslands' });
    await e.startMatch();
    e.selectOfferChoice(0);
    e.loop.stop();
    const epic = e.chests.every((c: any) => c.rarity === 'epic');
    const starter = e.chests.find((c: any) => c.id === 'chest-starter-near');
    Object.assign(e.playerSquad, { coins: 3, x: starter.x, z: starter.z, freeChestKeys: 0 });
    const paid = e.getSnapshot().nextChestCost;
    e.playerSquad.freeChestKeys = 1;
    const free = e.getSnapshot().nextChestCost;
    const target = (keys: number, common: boolean) => {
      const bot = { ...e.squads[1], x: 0, z: 0, coins: 3, freeChestKeys: keys, aiStateTimer: 0,
        aiFleeTimer: 0, aiRetreatTimer: 0, aiChaseTimer: 0, units: e.squads[1].units.slice(0, 1) };
      computeBotIntent(bot, {
        squads: [bot], monsters: [], trees: [], loot: [{ x: -7, z: 0, kind: 'coin', collected: false }],
        chests: [{ x: 5, z: 0, ready: true, rarity: 'epic' }, { x: 9, z: 0, ready: common, rarity: 'common' }],
        center: { x: 0, z: 0 }, vineRadius: 60, remainingSeconds: 100, balance: e.balance, modifier: 'doble_problema',
      }, 1 / 60, () => .5);
      return bot.aiTargetX;
    };
    return { epic, paid, free, common: target(0, true), key: target(1, true), loot: target(0, false) };
  });
  expect(prices).toEqual({ epic: true, paid: 20, free: 0, common: 9, key: 5, loot: -7 });
  expect(errors).toEqual([]);
});
