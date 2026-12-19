import { expect, test } from '@playwright/test';
import { book, milestone, settleBook, type Tallies } from '../src/data/monsterBook';

test('independent levels award energy once', () => {
  const saved: Tallies = {};
  expect(settleBook(saved, {Skeleton:4, Golem:2}).energy).toBe(60);
  expect(settleBook(saved, {Skeleton:1}).energy).toBe(0);
  for (const q of book) expect(milestone(q.id, 100000).level).toBe(20);
});

test('track a guard, finish the round and retain the discovery', async ({page},info) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  const shot = async (label:string) => page.screenshot({path:'artifacts/bestiary/'+info.project.name+'-'+label+'.png',scale:'css'});
  await page.route('**/src/main.ts*', async route => {
    const response = await route.fetch();
    await route.fulfill({response,body:(await response.text()).replace('engine.start();','window.engine=engine;engine.start();')});
  });
  await page.goto('/');
  await page.click('#btn-enter-plaza');
  await page.click('[data-tab=quests]');
  await page.click('#book-monsters');
  await expect(page.locator('.monster-entry')).toHaveCount(14);
  await page.waitForTimeout(300);
  await shot('book');
  await page.click('.monster-entry[data-card=Guard]');
  await page.click('#prematch-choices button:first-child');
  await page.evaluate(() => {
    const e=(window as any).engine;
    e.loop.stop();
    e.countdownSeconds=0;
    e.emitSnapshot();
    window.advanceTime!(100);
  });
  await shot('play');
  const result=await page.evaluate(() => {
    const e=(window as any).engine;
    const target=e.nearestQuarry();
    e.damageMonster(e.squads[1],e.monsters.find((m:any)=>m.kind==='skeleton'),10000,'#fff');
    e.damageMonster(e.playerSquad,target,10000,'#fff');
    e.damageMonster(e.playerSquad,target,10000,'#fff');
    const before=e.profile.monsters.Guard;
    e.finishMatch();
    e.finishMatch();
    e.emitSnapshot();
    return {before,collection:e.lastResult.collection};
  });
  expect(result.before).toBeUndefined();
  expect(result.collection).toEqual({energy:10,levels:1,kills:1});
  await expect(page.locator('#res-collection')).toContainText('+10');
  await shot('result');
  await page.reload();
  await page.click('#btn-enter-plaza');
  await page.click('[data-tab=quests]');
  await page.click('#book-monsters');
  await expect(page.locator('#collection-count')).toContainText('1/14');
  await expect(page.locator('.monster-entry[data-card=Guard]')).toContainText('1 / 3');
  expect(errors).toEqual([]);
});
