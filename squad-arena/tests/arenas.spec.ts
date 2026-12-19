import { expect, test, type Page } from '@playwright/test';

async function openGame(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', err => errors.push(err.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  await page.route('**/src/main.ts*', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace('engine.start();', 'window.engine=engine;engine.start();') });
  });
  await page.goto('/');
  await page.click('#btn-enter-plaza');
  return errors;
}

test('all 27 arenas use their own scene and connected spawns, chests and dig sites', async ({page}, info) => {
  test.skip(info.project.name !== 'desktop-chrome', 'Shared map geometry');
  test.setTimeout(110_000);
  const errors = await openGame(page);
  const audit = await page.evaluate(async () => {
    const e = (window as any).engine;
    e.loop.stop();
    const bad: string[] = [];
    const scenes = new Set<string>();
    const trapKinds = new Set<string>();
    for (const selectedWorld of ['grasslands','desert','beach','citadel','snowpeak','lava','spooky']) {
      for (const layout of ['1','2','3','showdown']) {
        if (selectedWorld === 'spooky' && layout === '3') continue;
        e.updateBalance({ selectedWorld, layout, selectedModifier: 'treasure', botCount: 9 });
        await e.startMatch();
        e.selectOfferChoice(0);
        const map = e.currentMap;
        const id = 'world_' + selectedWorld + '_' + (layout === 'showdown' ? 'showdown_1' : layout) + '.json';
        if (map.source !== id || map.chestSlots.length < 10 || e.squads.length !== 10 || e.routes.size !== 10) bad.push(id + ' setup');
        scenes.add(map.source);
        const {x, z} = map.minePos;
        for (const p of [...e.chests, ...e.squads, ...e.monsters, ...e.trees]) {
          if (!e.navigator.direction('test', p.x, p.z, x, z)) bad.push(id + ' unreachable ' + p.id);
        }
        if (!map.tallGrass.flat().some(Boolean)) bad.push(id + ' missing grass');
        if (map.traps) {
          const kind = map.traps.kind;
          trapKinds.add(kind);
          const p = e.playerSquad;
          const original = {x:p.x,z:p.z};
          Object.assign(p, map.traps.sites[0]);
          const u = p.units[0];
          const hp = u.hp;
          e.matchElapsed = 4.5;
          e.applyTrap(p,.5);
          if (hp !== u.hp) bad.push(id + ' trap warning damaged unit');
          e.matchElapsed = 6;
          e.applyTrap(p,.5);
          if (kind === 'sand' ? hp !== u.hp : hp <= u.hp) bad.push(id + ' trap contact');
          Object.assign(p, original);
        }
        for (const [squad, route] of e.routes) {
          for (const radius of [58, 25, 10]) {
            route.update(squad, radius, .01);
            if (!route.target || route.target.radius > radius || !e.navigator.route(squad.x, squad.z, route.target).length) {
              bad.push(id + ' dig ' + squad.id + ' ' + radius);
              break;
            }
            squad.x = route.target.x;
            squad.z = route.target.z;
            if (!route.update(squad, radius, 1.3)) bad.push(id + ' no reward');
          }
        }
        e.returnToPlaza();
      }
    }
    return { bad, scenes: scenes.size, traps: [...trapKinds].sort() };
  });
  expect(audit).toEqual({bad: [], scenes: 27, traps: ['fire','sand','spikes']});
  expect(errors).toEqual([]);
});

test('treasure map, timed digs, pause, waypoint, prizes and restart', async ({page}) => {
  test.setTimeout(60_000);
  const errors = await openGame(page);
  await page.click('#btn-mode-card');
  await page.click('#arena-cards [data-card="3"]');
  await page.click('#world-cards [data-card="spooky"]');
  await expect(page.locator('#arena-cards button')).toHaveCount(3);
  await expect(page.locator('#arena-cards .active')).toHaveText('Mapa 1');
  await page.click('#seg-gamemode [data-mode="showdown"]');
  await expect(page.locator('#arena-cards .active')).toHaveText('Cerco');
  await page.click('#arena-cards [data-card="2"]');
  await page.click('#modifier-cards [data-card="treasure"]');
  await page.click('#arena-play');
  await page.click('#prematch-choices button:first-child');
  await page.evaluate(() => {
    const e = (window as any).engine;
    e.loop.stop();
    e.countdownSeconds = 0;
    e.emitSnapshot();
  });
  await page.click('#btn-hud-radar');
  await page.click('#hud-minimap-wrap');
  await expect(page.locator('#atlas-map')).toBeVisible();
  await page.click('#atlas-map', {position:{x:12,y:12}});
  await expect(page.locator('#atlas-clear')).toBeVisible();
  const frozen = await page.evaluate(() => {
    const e = (window as any).engine;
    const time = e.treasure.seconds;
    window.advanceTime!(2000);
    return e.screen === 'paused' && e.currentMap.source === 'world_spooky_2.json' && time === e.treasure.seconds
      && e.guidance.path.length > 0 && e.guidance.goal === e.waypoint;
  });
  expect(frozen).toBe(true);
  await page.click('#atlas-clear');
  await page.click('#btn-resume');
  const summary = await page.evaluate(() => {
    const e = (window as any).engine;
    const p = e.playerSquad, r = e.treasure;
    const toDig = () => { p.x = r.target.x; p.z = r.target.z; };
    const start = p.gems;
    const c = e.chests[0];
    e.isInView = () => true;
    e.openChest(c);
    e.updatePropAnimations(.3);
    const opening = !c.ready && e.openings.length === 1 && e.openings[0].action.time > .31;
    e.updatePropAnimations(1);
    const closed = e.openings.length === 0;

    toDig();
    p.units[0].hp = 1;
    e.updateRoutes(.6);
    const half = r.progress;
    p.isMoving = true;
    e.updateRoutes(.5);
    const reset = r.progress;
    p.isMoving = false;
    e.updateRoutes(1.3);
    const healed = p.units[0].hp === p.units[0].maxHp;
    toDig();
    p.boots = 0;
    r.seconds = 0;
    e.updateRoutes(1.3);
    const refilled = p.boots === p.maxBoots;
    toDig();
    e.updateRoutes(1.3);
    e.updateRoutes(2);
    e.finishMatch();
    return {opening, closed, half, reset, healed, refilled, keys:p.fusionKeys, gems:p.gems-start,
      found:r.found, fast:r.fast, target:r.target, waypoint:e.waypoint};
  });
  expect(summary).toEqual({opening:true,closed:true,half:.5,reset:0,healed:true,refilled:true,keys:1,gems:20,found:3,fast:2,target:null,waypoint:null});
  await expect(page.locator('#res-hunt')).toContainText('Tesoros 3/3');
  expect(await page.evaluate(() => (window as any).engine.lastResult.routeReward)).toBe(10);
  await page.evaluate(async () => {
    const e = (window as any).engine;
    e.returnToPlaza();
    await e.startMatch();
    e.selectOfferChoice(0);
  });
  await expect(page.locator('#hud-mod-pill')).toContainText('Tesoro 0/3');
  const repeat = await page.evaluate(() => {
    const e = (window as any).engine;
    for (let i=0; i<3; i++) {
      const target = e.treasure.target;
      e.playerSquad.x = target.x;
      e.playerSquad.z = target.z;
      e.updateRoutes(1.3);
    }
    e.finishMatch();
    return e.lastResult.routeReward;
  });
  expect(repeat).toBe(0);
  await page.reload();
  await page.click('#btn-enter-plaza');
  await page.click('#btn-mode-card');
  await page.click('#world-cards [data-card="spooky"]');
  await page.click('#modifier-cards [data-card="treasure"]');
  await expect(page.locator('#arena-cards [data-card="2"] .route-score')).toHaveText('3/3');
  await expect(page.locator('#route-summary')).toContainText('Rutas 1/27');
  expect(errors).toEqual([]);
});
