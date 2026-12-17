import { expect, test } from '@playwright/test';

test('all hero textures and animated vertices survive a transient load failure', async ({ page }) => {
  const requests = new Map<string, number>();
  await page.route(/\/(optimus|optimus_attack)\.glb\?/, async route => {
    const url = route.request().url();
    const count = (requests.get(url) ?? 0) + 1;
    requests.set(url, count);
    if (count === 1) await route.abort('failed');
    else await route.continue();
  });
  // Load the same modules through Vite without a second copy of the running game.
  await page.route('**/hero-test', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
  await page.goto('/hero-test');
  const result = await page.evaluate(async path => {
    const suite: typeof import('./checkHeroAssets') = await import(path);
    return suite.checkHeroAssets();
  }, '/tests/checkHeroAssets.ts');
  expect([...requests.values()]).toEqual([2, 2]);
  expect(result.issues).toEqual([]);
  expect(result.animations).toBe(result.heroes * 3);
  expect(result.textures).toBeGreaterThanOrEqual(result.heroes);
});
