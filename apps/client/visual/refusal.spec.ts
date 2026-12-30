import { expect, test, type Page } from '@playwright/test';

// "Not enough CP" is a warning, amber (`--warn`), never `--enemy`: in a match that is the colour
// the opponent chose (DEC-49). Own Minium makes the opponent Lapis (`?colour=`).

/** The computed `property` of the first element of `selector`. */
function styleOf(page: Page, selector: string, property: 'color' | 'stroke' | 'fill') {
  return page.evaluate<string>(
    `getComputedStyle(document.querySelector(${JSON.stringify(selector)})).${property}`,
  );
}

const WARN = 'rgb(230, 171, 66)';

test('the refusal of a move for CP is amber against a Lapis opponent', async ({ page }) => {
  await page.goto('/?scene=group_select&menus&cp=0&colour=minium');
  const short = page.locator('.hud header.bar .cp.short');
  await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '2400');
  // Over the map until the pointer is on a target the CP do not pay for.
  await expect(async () => {
    for (let y = 100; y < 760; y += 40) {
      for (let x = 100; x < 1200; x += 40) {
        await page.mouse.move(x, y);
        if ((await short.count()) > 0) return;
      }
    }
    expect(await short.count()).toBe(1);
  }).toPass({ timeout: 30_000 });
  expect(await styleOf(page, '.cp.short .gauge .num', 'color')).toBe(WARN);
  expect(await styleOf(page, '.cp.short .gauge .chevron', 'stroke')).toBe(WARN);
});

test('the walks the CP do not pay are amber against a Lapis opponent', async ({ page }) => {
  await page.goto('/?scene=rally_due&colour=minium');
  await expect(page.locator('.hud .earmark.short').first()).toBeVisible();
  expect(await styleOf(page, '.earmark.short .ear-lack', 'stroke')).toBe(WARN);
  expect(await styleOf(page, '.due-chevron', 'stroke')).toBe(WARN);
});
