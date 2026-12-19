import { test, expect } from '@playwright/test';

test('profile portraits persist, cancel and follow the player into battle', async ({page}, info) => {
  const panel = page.locator('#dialog-profile');
  const open = () => page.click('#btn-open-profile');
  await page.goto('/');
  await page.click('#btn-enter-plaza');
  await open();
  const portraits = panel.locator('[data-avatar] img');
  await expect(portraits).toHaveCount(26);
  await expect.poll(() => portraits.evaluateAll(list => list.every(i => (i as HTMLImageElement).naturalWidth > 0))).toBe(true);
  await panel.locator('[data-avatar=baby_witch]').click();
  await panel.locator('input').fill('Arena');
  await page.screenshot({path:'artifacts/uipass/'+info.project.name+'.png',scale:'css'});
  await panel.locator('[type=submit]').click();
  await page.reload();
  await page.click('#btn-enter-plaza');
  await expect(page.locator('#plaza-player-name')).toHaveText('Arena');
  await open();
  await expect(panel.locator('[aria-pressed=true]')).toHaveAttribute('data-avatar','baby_witch');
  await panel.locator('[data-avatar=kaiju]').click();
  await panel.locator('.profile-close').click();
  await expect(page.locator('.sb-avatar-box img')).toHaveAttribute('src',/baby_witch.png/);
  await page.click('#btn-play');
  await page.click('#prematch-choices button:first-child');
  await expect(page.locator('#hud-leaderboard .rank-avatar')).toHaveAttribute('src',/baby_witch.png/);
});
