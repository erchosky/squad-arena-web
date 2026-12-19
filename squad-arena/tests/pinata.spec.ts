import {test, expect} from '@playwright/test';

test('Fiesta de Piñatas, loot cooldown, key reward and respawn', async ({page},info) => {
  test.setTimeout(45000);
  const errors: string[]=[];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type()==='error' || /PropertyBinding|animation unavailable/i.test(m.text())) errors.push(m.text().slice(0,120));
  });
  await page.routeWebSocket(/.*/,()=>{});
  await page.route('**/src/main.ts*', async route=>{
    const response=await route.fetch();
    await route.fulfill({response,body:(await response.text()).replace('engine.start();','window.engine=engine;engine.start();')});
  });
  await page.goto('/');
  await page.click('#btn-enter-plaza');
  await page.click('#btn-mode-card');
  await page.click('#modifier-cards [data-card="pinata_party"]');
  await page.click('#arena-play');
  await page.click('#prematch-choices button:first-child');
  const shot = async (label:string) => {
    await page.waitForTimeout(140);
    await page.screenshot({path:'artifacts/pinata/'+info.project.name+label+'.png',scale:'css'});
  };
  const party = () => page.evaluate(()=>JSON.parse(window.render_game_to_text!()).party);
  const rigs = await page.evaluate(()=>{
    const e=(window as any).engine;
    e.loop.stop();
    window.advanceTime!(3600);
    const p=e.playerSquad;
    const m=e.giants[2];
    const bot=e.squads.find((s:any)=>s.alive && !s.isPlayer && Math.hypot(s.x-m.x,s.z-m.z)>25);
    e.squads=[p,bot];
    p.x=m.x-6;
    p.z=m.z+1;
    p.units[0].x=p.x;
    p.units[0].z=p.z;
    for(const a of e.monsters) if(!a.pinata) {
      a.alive=false;
      a.respawnTimer=30;
      a.mesh.visible=false;
    }
    e.updateBattleCamera(1);
    window.advanceTime!(150);
    return e.monsters.filter((a:any)=>a.pinata).map((a:any)=>!!(a.pinata.body && a.pinata.hit && a.pinata.shake));
  });
  expect(rigs.length).toBeGreaterThan(4);
  expect(rigs.every(Boolean)).toBe(true);
  expect((await party()).targets.filter((m:any)=>m.tier).map((m:any)=>m.tier)).toEqual([1,2,3,4]);
  await shot('giant');
  const drops=await page.evaluate(()=>{
    const e=(window as any).engine, p=e.playerSquad, m=e.giants[2];
    e.loot=[];
    m.pinata.update(.31,1,true);
    const hit=(amount:number)=>e.damageMonster(p,m,amount,'#fff');
    hit(1);
    const once=e.loot.length;
    hit(1);
    m.pinata.update(.29,1,true);
    hit(1);
    const early=e.loot.length;
    m.pinata.update(.01,1,true);
    hit(1);
    const after=e.loot.length;
    e.loot=[];
    hit(m.hp);
    hit(1);
    const kinds=(k:string)=>e.loot.filter((l:any)=>l.kind===k);
    const tally=[kinds('coin').length,kinds('gem').length,kinds('stick').length,kinds('spell').filter((l:any)=>l.spellId).length,kinds('key').length];
    window.advanceTime!(170);
    return {once,early,after,tally};
  });
  expect(drops).toEqual({once:1,early:1,after:2,tally:[40,40,15,5,1]});
  await shot('burst');
  const reward=await page.evaluate(()=>{
    const e=(window as any).engine, p=e.playerSquad, m=e.giants[2];
    const sticks=e.loot.filter((l:any)=>l.kind==='stick').slice(0,6);
    e.loot=[];
    const keys=p.freeChestKeys;
    const gained=sticks.map((l:any)=>{
      Object.assign(l,{x:p.x,z:p.z,vx:0,vz:0,vy:0,age:.3});
      e.loot.push(l);
      e.updateLoot(.02);
      return p.freeChestKeys-keys;
    });
    const timer=m.respawnTimer;
    m.respawnTimer=.01;
    e.updateMonsters(.02,5);
    e.emitSnapshot();
    return {gained,timer,hp:m.hp,alive:m.alive};
  });
  expect(reward.gained).toEqual([0,0,0,0,1,1]);
  expect(reward.timer).toBeGreaterThan(39);
  expect(reward.alive).toBe(true);
  expect(reward.hp).toBe(9000);
  expect((await party()).keysEarned).toBe(1);
  await expect(page.locator('#hud-mod-pill')).toContainText('Palos 1/5');
  const spent=await page.evaluate(()=>{
    const e=(window as any).engine, p=e.playerSquad;
    const c=e.chests.find((v:any)=>v.ready);
    p.x=c.x;
    p.z=c.z;
    p.coins=0;
    const opened=p.chestsOpened;
    e.pendingOffer={chestId:c.id,rarity:c.rarity,cost:0,choices:[{heroId:'greg',willFuse:false}]};
    e.selectOfferChoice(0);
    return [p.freeChestKeys,p.chestsOpened-opened,p.coins];
  });
  expect(spent).toEqual([0,1,0]);
  await page.evaluate(()=>(window as any).engine.finishMatch());
  await expect(page.locator('#res-hunt')).toContainText('Llaves ganadas 1');
  await shot('results');
  expect(errors).toEqual([]);
});
