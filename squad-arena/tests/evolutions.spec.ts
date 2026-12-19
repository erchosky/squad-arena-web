import { test, expect } from '@playwright/test';
import catalog from '../src/data/evolutions.json' with { type: 'json' };
import { evolutionModel } from '../src/data/evolutions';

test('3D preview leaves progress intact and real evolution reaches battle and fusion', async ({page},info) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/src/main.ts*', async route => {
    const res = await route.fetch();
    await route.fulfill({response:res,body:(await res.text()).replace('engine.start();','window.engine=engine;engine.start();')});
  });
  await page.goto('/');
  const state = () => page.evaluate(() => JSON.parse(window.render_game_to_text!()));
  const show = async (alias: string) => expect.poll(async () => (await state()).showcase).toBe(alias);
  const shot = async (name:string) => {
    await page.waitForTimeout(360);
    await page.screenshot({path:'artifacts/evolution/'+info.project.name+name+'.png',scale:'css'});
  };
  await page.click('#btn-enter-plaza');
  await page.evaluate(() => {
    const e = (window as any).engine;
    Object.assign(e.profile.heroProgress.barbarian, {babies:0, classics:0, supers:10});
    e.updateBalance({selectedModifier:'lluvia_gemas'});
  });
  await page.click('[data-tab=squad]');
  await page.click('#show-collection');
  await page.click('#hero-grid [data-card=barbarian]');
  await show('evo_barbarian_3');
  await page.click('[data-evo="1"]');
  await show('evo_barbarian_1');
  await shot('baby');
  await page.click('[data-evo="4"]');
  await page.click('[data-evo="5"]');
  await show('evo_barbarian_5');
  await shot('ultimate');
  await page.click('[data-evo="0"]');
  await show('evo_barbarian_3');
  await page.click('#btn-evolve-hero');
  await show('evo_barbarian_4');
  await page.click('#btn-squad-back');
  await page.click('#btn-squad-back');
  await page.click('#btn-play');
  await page.click('#prematch-choices button:first-child');
  await page.evaluate(() => {
    const e=(window as any).engine;
    e.loop.stop();
    window.advanceTime!(3600);
    e.recruitHeroForSquad(e.playerSquad,'barbarian',1);
    window.advanceTime!(150);
  });
  expect((await state()).player.units.some((u:any)=>u.model==='evo_barbarian_4')).toBe(true);
  await page.evaluate(() => {
    const e=(window as any).engine;
    e.recruitHeroForSquad(e.playerSquad,'barbarian',2);
    window.advanceTime!(600);
  });
  expect((await state()).player.units).toContainEqual(expect.objectContaining({model:'evo_elitebarbarian_4',fused:true}));
  await shot('battle');
  expect(errors).toEqual([]);
});

test('all evolution rigs have idle, run and attack clips', async ({page},info) => {
  test.skip(info.project.name.includes('mobile'), 'Shared GLB files');
  test.setTimeout(80000);
  expect(evolutionModel('archer',5)).toBe('evo_archer_4');
  expect(evolutionModel('archer',2)).toBeUndefined();
  const ids = Object.entries(catalog).flatMap(([hero, levels])=>levels.map(level=>'evo_'+hero+'_'+level));
  await page.goto('/');
  const broken = await page.evaluate(async rows => {
    const {AssetLibrary} = await import('/src/world/AssetLibrary.ts' as string);
    await AssetLibrary.preload(rows);
    return rows.filter(alias => {
      const clips = AssetLibrary.getHeroAnimations(alias);
      return !AssetLibrary.has(alias) || ['idle','run','attack'].some(k=>!clips?.[k]?.tracks.length);
    });
  },ids);
  expect(broken).toEqual([]);
});
