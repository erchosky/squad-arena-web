import { expect, test } from '@playwright/test';
import { PNG } from 'pngjs';

type CanvasSample = {
  ok: boolean;
  reason: string;
  variance?: number;
  colorBuckets?: number;
};

async function sampleCanvas(page: import('@playwright/test').Page): Promise<CanvasSample> {
  const canvas = page.locator('#game-canvas');
  const box = await canvas.boundingBox();
  if (!box || box.width < 32 || box.height < 32) {
    return { ok: false, reason: 'canvas-too-small' };
  }

  const buffer = await canvas.screenshot();
  const png = PNG.sync.read(buffer);
  let min = 255;
  let max = 0;
  let alphaPixels = 0;
  const buckets = new Set<string>();
  const stride = Math.max(1, Math.floor((png.width * png.height) / 4096));

  for (let pixel = 0; pixel < png.width * png.height; pixel += stride) {
    const offset = pixel * 4;
    const r = png.data[offset];
    const g = png.data[offset + 1];
    const b = png.data[offset + 2];
    const a = png.data[offset + 3];
    min = Math.min(min, r, g, b);
    max = Math.max(max, r, g, b);
    if (a > 0) alphaPixels += 1;
    buckets.add(`${r >> 4},${g >> 4},${b >> 4},${a >> 6}`);
  }

  const variance = max - min;
  return {
    ok: alphaPixels > 256 && (variance > 8 || buckets.size > 3),
    reason: 'sampled',
    variance,
    colorBuckets: buckets.size,
  };
}

test('renders a nonblank interactive game canvas', async ({ page }, testInfo) => {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => pageErrors.push(error.message));

  await page.goto('/');
  await expect(page.locator('#game-canvas')).toBeVisible();
  await page.locator('#btn-enter-plaza').click();
  await expect(page.locator('#btn-play')).toBeInViewport({ ratio: 1 });
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.seed(823));
  await page.locator('#btn-play').click();
  await expect(page.locator('#prematch-choices button')).toHaveCount(3);
  await page.locator('#prematch-choices button').first().click();
  await page.evaluate(() => window.advanceTime!(2250));
  await expect(page.locator('#screen-hud')).toBeVisible();
  const clock = await page.locator('#hud-timer').boundingBox();
  const controls = await page.locator('#btn-hud-radar').boundingBox();
  expect(clock!.x + clock!.width).toBeLessThan(controls!.x);
  const diagnostics = await page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__!);
  expect(diagnostics.renderer.triangles).toBeGreaterThan(1000);
  expect(diagnostics.renderer.calls).toBeGreaterThan(1);

  const sample = await sampleCanvas(page);
  expect(sample, JSON.stringify(sample)).toMatchObject({ ok: true });

  const before = await page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__?.player.position.z ?? 0);

  if (testInfo.project.name.includes('mobile')) {
    const stick = page.locator('#virtual-stick');
    await expect(stick).toBeVisible();
    const box = await stick.boundingBox();
    expect(box).not.toBeNull();
    if (box) {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.05, { steps: 6 });
      await page.waitForTimeout(450);
      await page.mouse.up();
    }
  } else {
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(450);
    await page.keyboard.up('KeyW');
  }

  await expect
    .poll(async () => page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__?.player.position.z ?? 0))
    .toBeLessThan(before - 0.3);

  const screenshot = await page.screenshot({ fullPage: true });
  await testInfo.attach(`${testInfo.project.name}-game`, {
    body: screenshot,
    contentType: 'image/png',
  });

  await page.keyboard.press('Escape');
  await expect(page.locator('#dialog-pause')).toBeVisible();
  const paused = await page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__!.elapsed);
  await page.evaluate(() => window.advanceTime!(1000));
  expect(await page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__!.elapsed)).toBe(paused);
  await page.keyboard.press('Escape');
  await expect(page.locator('#dialog-pause')).not.toBeVisible();
  await page.click('#btn-hud-radar');
  await expect(page.locator('#hud-minimap-wrap')).toBeVisible();
  await page.click('#btn-hud-pause');
  await page.click('#btn-pause-restart');
  await expect(page.locator('#screen-prematch')).toBeVisible();
  await page.keyboard.press('2');
  await page.click('#btn-hud-pause');
  await page.click('#btn-pause-quit');
  await expect(page.locator('#btn-play')).toBeVisible();
  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test('two equal finishes award two separate chests, once each', async ({ page }) => {
  await page.goto('/');
  const profile = () => page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('squad_arena_profile_v4')!);
    const babies = Object.values<{ babies: number }>(saved.heroProgress)
      .reduce((sum, h) => sum + h.babies, 0);
    return { matches: saved.matchesPlayed as number, babies };
  });
  await page.click('#btn-enter-plaza');
  await page.click('#btn-settings');
  await page.fill('#set-player-name', '<b>Prueba</b>');
  await page.click('#btn-settings-save');
  let initial = await profile();
  for (let i = 0; i < 2; i++) {
    await page.evaluate(async () => {
      const hooks = window.__THREE_GAME_TEST_HOOKS__!;
      await hooks.seed(823);
      await hooks.setState('active-play');
      await hooks.setState('complete');
    });
    await expect(page.locator('#res-leaderboard .me')).toContainText('<b>Prueba</b>');
    const chest = page.locator('#btn-tap-chest');
    await expect(chest).toBeEnabled();
    await chest.evaluate((element) => {
      const btn = element as HTMLButtonElement;
      for (let tap = 0; tap < 20; tap++) btn.click();
    });
    await expect(chest).toBeDisabled();
    const next = await profile();
    expect(next.matches).toBe(initial.matches + 1);
    expect(next.babies).toBeGreaterThan(initial.babies);
    initial = next;
    await page.click('#btn-back-plaza');
  }
  await page.reload();
  expect(await profile()).toEqual(initial);
});
