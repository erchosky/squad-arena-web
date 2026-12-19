import {test, expect} from '@playwright/test';
import {readdirSync} from 'node:fs';

test.beforeEach(async ({page}) => {
  await page.routeWebSocket(/.*/, () => {});
});

test('animated partners and timed flock', async ({page},info) => {
  test.setTimeout(60000);
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/src/main.ts*', async route => {
    const res = await route.fetch();
    await route.fulfill({response:res,body:(await res.text()).replace('engine.start();','window.engine=engine;engine.start();')});
  });
  await page.goto('/');
  const state = () => page.evaluate(() => JSON.parse(window.render_game_to_text!()));
  await page.click('#btn-enter-plaza');
  const shot = async (id:string) => {
    await page.waitForTimeout(380);
    await page.screenshot({path:'artifacts/brood/'+info.project.name+id+'.png',scale:'css'});
  };
  await page.click('[data-tab=squad]');
  await page.click('#show-collection');
  for (const [hero, model] of Object.entries({nita:'bear_4',jessie:'turret_4',chicken:'chick',drt:'megacrab_4',witch:'skeleton_elite',royaleking:'recruit_elite'})) {
    await page.click('#hero-grid [data-card='+hero+']');
    await page.click('[data-evo="4"]');
    await expect.poll(async () => (await state()).companion).toBe('ally_'+model);
    await shot(hero);
    await page.click('#btn-squad-back');
  }
  await page.click('#btn-squad-back');
  await page.evaluate(() => {
    const e=(window as any).engine;
    e.profile.activeLineup=['chicken','barbarian','greg','colt','primo','jessie','nita'];
    e.profile.heroLevels.chicken=2;
    e.updateBalance({selectedModifier:'lluvia_gemas'});
  });
  await page.click('#btn-play');
  await page.click('#prematch-choices button:first-child');
  const result = await page.evaluate(()=>{
    const e=(window as any).engine;
    e.loop.stop();
    window.advanceTime!(3600);
    const s=e.playerSquad;
    if (!s.units.some((u:any)=>u.heroId==='chicken')) e.recruitHeroForSquad(s,'chicken',1);
    s.chickTimer=9.95;
    const count=()=>e.minions.filter((m:any)=>m.kind==='chick' && m.ownerSquadId===s.id).length;
    const before=count();
    window.advanceTime!(200);
    const first=count();
    e.recruitHeroForSquad(s,'chicken',2);
    s.chickTimer=9.95;
    window.advanceTime!(200);
    const fused=count();
    e.recruitHeroForSquad(s,'nita',1);
    e.recruitHeroForSquad(s,'jessie',1);
    window.advanceTime!(450);
    return [before,first,fused];
  });
  expect(result).toEqual([0,1,3]);
  const models=(await state()).allies.map((m:any)=>m.model);
  expect(models).toEqual(expect.arrayContaining(['ally_chick','ally_bear_2','ally_turret_2']));
  await shot('match');
  const attack = await page.evaluate(()=>{
    const e=(window as any).engine;
    const owner=e.playerSquad;
    const chick=e.minions.find((m:any)=>m.kind==='chick' && m.ownerSquadId===owner.id);
    const target=e.monsters.find((m:any)=>m.alive && m.hp>100);
    e.squads=[owner];
    e.monsters=[target];
    e.minions=[chick];
    chick.x=target.x+1;
    chick.z=target.z;
    chick.attackTimer=0;
    const hp=target.hp;
    e.updateAlliedMinions(.05);
    chick.life=.01;
    e.updateAlliedMinions(.05);
    return [hp-target.hp,e.minions.length,chick.mesh.parent===null];
  });
  expect(attack).toEqual([34,0,true]);
  expect(errors).toEqual([]);
});

test('all local companion models bind their animation tracks',async ({page})=>{
  const aliases = readdirSync('../local_converted/models').filter(x=>x.startsWith('ally_')).map(x=>x.slice(0,-4));
  expect(aliases).toHaveLength(19);
  await page.goto('/');
  const broken=await page.evaluate(async ids=>{
    const {AssetLibrary:a}=await import('/src/world/AssetLibrary.ts' as string);
    await a.preload(ids);
    return ids.filter(id=>{
      const c=a.getHeroAnimations(id);
      return !a.has(id)||!c?.attack?.tracks.length||(!id.includes('turret')&&(!c?.idle?.tracks.length||!c?.run?.tracks.length));
    });
  },aliases);
  expect(broken).toEqual([]);
});
