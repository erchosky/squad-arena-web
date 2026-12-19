import { test, expect } from '@playwright/test';
import catalog from '../src/data/outfits.json' with { type: 'json' };
import { readOutfits } from '../src/data/outfits';

test('wardrobe selection survives reload and fusion, and can be removed', async ({page},info) => {
  const errors: string[] = [];
  const loaded = new Set<string>();
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', req => {
    const file = new URL(req.url()).pathname.split('/models/skin_')[1];
    if (file) loaded.add(file);
  });
  await page.route('**/src/main.ts*', async route => {
    const res = await route.fetch();
    await route.fulfill({response:res,body:(await res.text()).replace('engine.start();','window.engine=engine;engine.start();')});
  });
  await page.goto('/');
  const open = async () => {
    await page.click('#btn-enter-plaza');
    await page.click('[data-tab=squad]');
    await page.click('#show-collection');
    await page.click('#hero-grid [data-card=barbarian]');
  };
  const state = () => page.evaluate(() => JSON.parse(window.render_game_to_text!()));
  await open();
  expect(loaded.size).toBe(0);
  const alias = 'skin_barbarian_robot';
  await page.click('[data-outfit=skin_barbarian_cyber]');
  await page.click('[data-outfit='+alias+']');
  await expect.poll(async () => (await state()).showcase).toBe(alias);
  const path = 'artifacts/wardrobe/'+info.project.name;
  await page.waitForTimeout(350);
  await page.screenshot({path:path+'-outfit.png',scale:'css'});
  await page.reload();
  await open();
  await expect.poll(async () => (await state()).showcase).toBe(alias);
  await page.click('#btn-squad-back');
  await page.click('#btn-squad-back');
  await page.evaluate(() => (window as any).engine.updateBalance({selectedModifier:'lluvia_gemas'}));
  await page.click('#btn-play');
  await page.click('#prematch-choices button:first-child');
  await page.evaluate(()=>{
    const e=(window as any).engine;
    e.loop.stop();
    window.advanceTime!(3600);
    e.recruitHeroForSquad(e.playerSquad,'barbarian',3);
    window.advanceTime!(500);
  });
  expect((await state()).player.units).toContainEqual(expect.objectContaining({model:alias,fused:true}));
  await page.screenshot({path:path+'-fusion.png',scale:'css'});
  expect(loaded.size).toBe(2);
  await page.reload();
  await open();
  await page.click('[data-outfit=""]');
  await expect.poll(async () => (await state()).showcase).toBe('evo_barbarian_3');
  expect(errors).toEqual([]);
});

test('each outfit supports three animated poses and rejects cross-hero saves', async ({page},info) => {
  test.skip(info.project.name.includes('mobile'), 'Shared GLB files');
  expect(readOutfits({barbarian:'skin_goblinninja',greg:'../bad'})).toEqual({});
  await page.goto('/');
  const broken = await page.evaluate(async rows => {
    const {AssetLibrary} = await import('/src/world/AssetLibrary.ts' as string);
    await AssetLibrary.preload(rows.map(r => r.alias));
    return rows.filter(({alias}) => {
      const clips = AssetLibrary.getHeroAnimations(alias);
      return !AssetLibrary.has(alias) || ['idle','run','attack'].some(k=>!clips?.[k]?.tracks.length);
    });
  },catalog);
  expect(broken).toEqual([]);
});
