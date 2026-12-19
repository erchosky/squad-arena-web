import { test, expect } from '@playwright/test';

test('feast needs three distinct pickups and pays once per set', async ({page}) => {
  await page.route('**/src/main.ts*', async route => {
    const response = await route.fetch();
    await route.fulfill({response,body:(await response.text()).replace('engine.start();','window.engine=engine;engine.start();')});
  });
  await page.goto('/');
  await page.click('#btn-enter-plaza');
  await page.click('#btn-mode-card');
  await page.click('#modifier-cards [data-card="feast"]');
  await page.click('#arena-play');
  await page.click('#prematch-choices button:first-child');
  const result = await page.evaluate(() => {
    const e = (window as any).engine;
    e.loop.stop();
    const p = e.playerSquad;
    const start = p.gems;
    p.units[0].hp = 1;
    p.boots = 0;
    const take = (kind: string) => {
      e.loot = [];
      e.spawnLootItem(p.x,p.z,kind);
      e.updateLoot(.22);
    };
    take('pancakes');
    take('pancakes');
    take('candy');
    const before = [p.menu.size, p.gems-start, p.units[0].hp > 1, p.boots === p.maxBoots];
    take('pumpkin');
    take('candy');
    e.emitSnapshot();
    return {before,after:[p.menu.size,p.gems-start,p.feasts,p.rageTimer]};
  });
  expect(result).toEqual({before:[2,0,true,true],after:[1,12,1,5]});
  await expect(page.locator('#feast-menu .served')).toHaveCount(1);
});
