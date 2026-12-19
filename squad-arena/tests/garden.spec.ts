import { test, expect } from '@playwright/test';

test('Huerto de miel, harvest, bees and station lifecycle', async ({page},info) => {
  const errors:string[] = [];
  page.on('pageerror', err => errors.push(err.message));
  await page.route('**/src/main.ts*',async route=>{
    const response=await route.fetch();
    await route.fulfill({response,body:(await response.text()).replace('engine.start();','window.engine=engine;engine.start();')});
  });
  await page.goto('/');
  await page.click('#btn-enter-plaza');
  await page.click('#btn-mode-card');
  await page.click('#modifier-cards [data-card=garden]');
  await page.click('#arena-play');
  await page.waitForSelector('#prematch-choices button');
  const shot = async (label:string) => {
    await page.waitForTimeout(450);
    await page.screenshot({path:'artifacts/support/'+info.project.name+'-'+label+'.png',scale:'css'});
  };
  await shot('start');
  await page.click('#prematch-choices button:first-child');
  const state = await page.evaluate(()=>{
    const e=(window as any).engine,p=e.playerSquad;
    e.loop.stop();
    e.countdownSeconds=0;
    const c=e.gardens.find((s:any)=>s.kind==='carrot');
    const hive=e.gardens.find((s:any)=>s.kind==='hive');
    e.squads=e.squads.slice(0,2);
    p.x=c.x;p.z=c.z;
    e.cameraTarget.set(p.x,0,p.z);
    p.isMoving=true;
    e.updateGardens(.55);
    p.isMoving=false;
    const blocked=p.carrots;
    window.advanceTime!(290);
    return [blocked,c.produce.length,hive.mesh.children.length,p.units[0].heroId];
  });
  expect(state).toEqual([0,3,1,'mavis']);
  await shot('garden');
  const result = await page.evaluate(()=>{
    const e=(window as any).engine,p=e.playerSquad;
    for(let i=0;i<5;i++)e.updateGardens(.45);
    e.recruitHeroForSquad(p,'bea',1);
    const hive=e.gardens.find((s:any)=>s.kind==='hive');
    p.x=hive.x;p.z=hive.z;
    e.updateGardens(.1);
    e.updateSquadActiveAbilities(p,.1,false);
    e.recruitHeroForSquad(p,'pam',1);
    const chest=e.chests[0];
    e.chests=[chest];p.x=chest.x;p.z=chest.z;p.coins=100;
    e.updateChests(.02);
    e.selectOfferChoice(0);
    const zone=e.vfx.spellZones.find((s:any)=>s.spellId==='station');
    p.units[0].hp=1;
    e.updateSpellZones(.1);
    const healed=p.units[0].hp>1;
    e.updateSpellZones(10);
    return [p.carrots,p.beeMeshes.length>0,zone.mesh.children.length,healed,!zone.mesh.parent];
  });
  expect(result).toEqual([3,true,1,true,true]);
  expect(errors).toEqual([]);
});
