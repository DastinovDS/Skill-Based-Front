import { expect, test } from '@playwright/test';
const OUT = '/private/tmp/claude-501/s/044847474348/scratchpad/1092-hints';
const shots = [
  { name: 'warehouse', scene: 'signs', tick: 1200, x: 128, y: 597 },
  { name: 'down', scene: 'signs', tick: 1200, x: 408, y: 264 },
  { name: 'up', scene: 'signs', tick: 1200, x: 107, y: 527 },
];
for (const s of shots) {
  test(`hover ${s.name}`, async ({ page }) => {
    await page.goto(`/?scene=${s.scene}`);
    await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', String(s.tick));
    await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
    await page.waitForTimeout(1200);
    await page.mouse.move(s.x - 2, s.y);
    await page.mouse.move(s.x, s.y);
    await expect(page.locator('.tip')).toHaveCount(1);
    await page.waitForTimeout(900);
    await page.screenshot({ path: `${OUT}/hover-${s.name}.png` });
  });
}
test('hover warning', async ({ page }) => {
  await page.goto('/?scene=artery');
  await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '2400');
  await page.waitForTimeout(1200);
  await page.locator('.alerts .strip.incoming').hover();
  await expect(page.locator('.alerts .strip.incoming .line')).toBeVisible();
  await page.screenshot({ path: `${OUT}/hover-warning.png` });
  await page.locator('body').click({ position: { x: 5, y: 700 } });
  await page.locator('.alerts .strip.incoming .cover').focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(page.locator('.alerts .strip.incoming .line')).toBeVisible();
});
