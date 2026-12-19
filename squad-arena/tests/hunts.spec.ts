import { expect, test, type Page } from '@playwright/test';

async function openHunt(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', err => errors.push(err.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  await page.route('**/src/main.ts*', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace('engine.start();', 'window.engine=engine;engine.start();') });
  });
  await page.goto('/');
  await page.locator('#btn-enter-plaza').click();
  await page.locator('[data-tab=quests]').click();
  await page.locator('#book-hunts').click();
  return errors;
}

test('book, barrel, boss dodge, fusion draft and one-time rewards survive reload', async ({page}) => {
  test.setTimeout(60_000);
  const errors = await openHunt(page);
  await expect(page.locator('.hunt-pick')).toHaveCount(7);
  await page.locator('[data-card="desert"].hunt-pick').click();
  await expect(page.locator('.hunt-copy h3')).toHaveText('BEBÉ DRAGÓN');
  await page.locator('[data-card="grasslands"].hunt-pick').click();
  await page.locator('#hunt-play').click();
  await page.locator('#prematch-choices button').first().click();
  const before = await page.evaluate(() => {
    const e = (window as any).engine;
    e.loop.stop();
    e.countdownSeconds = 0;
    e.emitSnapshot();
    return e.profile.starTokens;
  });
  await page.locator('.spell-btn').first().click();
  const combat = await page.evaluate(() => {
    const e = (window as any).engine;
    const player = e.playerSquad;
    const boss = e.bosses[0];
    const a = boss.special;
    const barrel = e.lobbedSpells[0].mesh.name;
    e.updateLobbedSpells(0.5);
    const skeletons = e.minions.filter((m: any) => m.kind === 'skeleton' && m.ownerSquadId === player.id).length;
    // Isolate the duel so other squads cannot steal the key or the chest.
    for (const other of e.squads.slice(1)) other.alive = false;
    player.x = boss.x;
    player.z = boss.z + 4;
    e.updateBossAttack(boss, a, player, 1.7);
    e.setPaused(true);
    const time = a.remaining;
    window.advanceTime!(1000);
    const frozen = time === a.remaining;
    e.setPaused(false);
    const hp = player.units[0].hp;
    player.x += 6;
    e.updateBossAttack(boss, a, null, 2);
    const dodged = hp === player.units[0].hp;
    const start = boss.hp;
    e.damageMonster(player, boss, 100, 'white');
    const delta = start - boss.hp;
    e.damageMonster(player, boss, 20000, 'white');
    player.x = boss.x;
    player.z = boss.z;
    e.updateLoot(.22);
    const chest = e.chests[0];
    player.x = chest.x;
    player.z = chest.z;
    player.coins = 0;
    player.freeChestKeys = 1;
    e.updateChests(.02);
    e.emitSnapshot();
    e.render();
    return {frozen, dodged, delta, skeletons, barrel, motion: !!a.motion, keys:player.fusionKeys};
  });
  expect(combat).toEqual({frozen:true,dodged:true,delta:150,skeletons:3,barrel:'barrel',motion:true,keys:1});
  await expect(page.locator('#hud-chest-choices .fusion-ribbon')).toHaveCount(3);
  await page.locator('#btn-reroll-chest').click();
  await expect(page.locator('#hud-chest-choices .fusion-ribbon')).toHaveCount(3);
  await page.locator('#hud-chest-choices button').first().click();
  const result = await page.evaluate(() => {
    const e = (window as any).engine;
    const p = e.playerSquad;
    e.selectOfferChoice(0);
    e.finishMatch();
    e.finishMatch();
    return [p.fusionKeys, p.freeChestKeys, p.coins, p.units.filter((u:any)=>u.fused).length, e.profile.starTokens];
  });
  expect(result).toEqual([0,1,0,1,before+75]);
  await page.reload();
  await page.locator('#btn-enter-plaza').click();
  await page.locator('[data-tab=quests]').click();
  await page.locator('#book-hunts').click();
  await expect(page.locator('#hunt-total')).toHaveText('3/21');
  await expect(page.locator('.hunt-copy .earned')).toHaveCount(3);
  const again = await page.evaluate(async () => {
    const e = (window as any).engine;
    await e.startMatch();
    e.selectOfferChoice(0);
    e.huntGoals.add('dodge');
    e.finishMatch();
    return e.profile.starTokens;
  });
  expect(again).toBe(before+75);
  expect(errors).toEqual([]);
});

test('each world has a rigged boss and the marked zone hits once, with a safe inner ring where shown', async ({page}) => {
  test.setTimeout(75_000);
  const errors = await openHunt(page);
  const checked = await page.evaluate(async () => {
    const e = (window as any).engine;
    e.loop.stop();
    const results = [];
    for (const id of ['grasslands','desert','beach','citadel','snowpeak','lava','spooky']) {
      e.updateBalance({selectedWorld:id, selectedModifier:'gigantes_centro'});
      await e.startMatch();
      e.selectOfferChoice(0);
      e.countdownSeconds = 0;
      const p = e.playerSquad, boss = e.bosses[0], a = boss.special;
      p.x = boss.x + 5;
      p.z = boss.z;
      e.updateBossAttack(boss,a,p,1.7);
      const marked = a.marker.visible && a.contains(p) && a.contains(a) === (a.spec.hole === 0);
      const health = p.units[0].hp;
      e.updateBossAttack(boss,a,p,2);
      e.updateBossAttack(boss,a,p,.016);
      const hit = health - p.units[0].hp;
      a.reset();
      e.updateBossAttack(boss,a,p,2);
      e.damageMonster(p,boss,1e6,'white');
      results.push(!!a.motion && marked && hit === a.spec.damage && !a.marker.visible && !a.remaining);
      e.returnToPlaza();
    }
    return results;
  });
  expect(checked).toEqual(Array(7).fill(true));
  expect(errors).toEqual([]);
});
