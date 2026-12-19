import { expect, test } from '@playwright/test';

test('fire and ice: cast, pause, melt, attack, expiration and cleanup', async ({page},info) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.route('**/src/main.ts*', async route => {
    const res = await route.fetch();
    await route.fulfill({response:res,body:(await res.text()).replace('engine.start();','window.engine=engine;engine.start();')});
  });
  await page.goto('/');
  await page.click('#btn-enter-plaza');
  await page.click('#btn-mode-card');
  await page.click('#modifier-cards [data-card=deshielo]');
  await page.click('#arena-play');
  await page.click('#prematch-choices button:first-child');
  await page.evaluate(()=>{
    const e=(window as any).engine;
    e.loop.stop();
    window.advanceTime!(3600);
  });
  const state = () => page.evaluate(() => JSON.parse(window.render_game_to_text!()));
  expect((await state()).player.spells[0]).toBe('horno');
  await page.locator('.spell-btn-sprite[alt=Horno]').click();
  await page.evaluate(()=>window.advanceTime!(1100));
  const live = await state();
  expect(live.ovens.some((o:any)=>o.owner==='player')).toBe(true);
  expect(live.spirits.some((s:any)=>s.owner==='player')).toBe(true);
  await page.keyboard.press('Escape');
  await page.evaluate(()=>window.advanceTime!(900));
  expect((await state()).ovens).toEqual(live.ovens);
  await page.keyboard.press('Escape');
  const path = 'artifacts/furnace/'+info.project.name;
  await page.screenshot({path:path+'-cast.png',scale:'css'});
  const results = await page.evaluate(()=>{
    const e=(window as any).engine, p=e.playerSquad, b=e.bosses[0], a=e.elements;
    const o=a.ovens.find((v:any)=>v.owner===p);
    b.x=o.x; b.z=o.z; b.homeX=o.x; b.homeZ=o.z;
    b.mesh.position.set(o.x,0,o.z);
    const before=p.gems;
    b.special.cooldown=0;
    e.updateBossAttack(b,b.special,p,.01);
    e.updateBossAttack(b,b.special,p,2);
    const count=a.spirits.filter((s:any)=>!s.owner).length;
    a.update(.01,e.navigator,[p],[b],()=>{},()=>{});
    const gems=p.gems-before;
    const hp=b.hp; o.timer=0;
    for(let i=0;i<60;i++) a.update(1/60,e.navigator,[p],[b],()=>{},(sq:any,x:number,z:number)=>e.applyAreaDamage(sq,x,z,2.8,340,0,'#ff8326'));
    e.detonateSpell(p,'horno',o.x,o.z);
    e.render();
    return {count,gems,hurt:hp>b.hp,ovens:a.ovens.filter((v:any)=>v.owner===p).length};
  });
  expect(results).toEqual({count:3,gems:9,hurt:true,ovens:1});
  await page.screenshot({path:path+'-boss.png',scale:'css'});
  await page.evaluate(()=>{
    const e=(window as any).engine;
    for(let i=0;i<260;i++) e.elements.update(.1,e.navigator,[],[],()=>{},()=>{});
    e.finishMatch();
  });
  expect((await state()).ovens).toEqual([]);
  expect((await state()).spirits).toEqual([]);
  await expect(page.locator('#res-hunt')).toContainText('+9 gemas');
  await page.click('#btn-back-plaza');
  expect((await state()).melted).toBe(0);
  expect(errors).toEqual([]);
});
