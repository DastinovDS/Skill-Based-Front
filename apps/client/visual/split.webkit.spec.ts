import { expect, test, type Page } from '@playwright/test';
import { SETTINGS_STORAGE_KEY } from '../src/app/settings.ts';

// The split dialog (#1209) in Safari's engine: a clicked control gets no focus there, and the row
// is under the CSS `zoom` of the interface scale. `?own=6,4` is a group of 6, 4 of them charged.

/** The window that takes 150 %, and where the own group stands on the map in it. */
const WINDOW = { width: 1366, height: 768 };
const GROUP = { 100: [356, 410], 150: [368, 422] } as const;
const UNITS = 6;

async function openSplit(page: Page, scale: 100 | 150) {
  await page.setViewportSize(WINDOW);
  // A string: the spec has no DOM types.
  await page.addInitScript(
    `localStorage.setItem('${SETTINGS_STORAGE_KEY}', '${JSON.stringify({ scale })}')`,
  );
  await page.goto(`/?scene=snapshot_fog&menus&own=${String(UNITS)},4`);
  await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '300');
  await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
  // The map takes clicks a few frames after it is drawn.
  await page.waitForTimeout(500);
  const [x, y] = GROUP[scale];
  await page.mouse.click(x, y);
  await page.waitForTimeout(300);
  await page.keyboard.press('s');
  // The ring is the dialog (an SVG); its content stands beside it in the same box.
  const dialog = page.locator('.radial', {
    has: page.getByRole('dialog', { name: 'Split the group' }),
  });
  const range = dialog.getByRole('slider');
  await expect(range).toBeFocused();
  // The menu has grown to its size.
  await page.waitForTimeout(400);
  const box = await dialog.locator('.units').boundingBox();
  if (box === null) throw new Error('no row');
  /** The place on the row between unit `n - 1` and unit `n`. */
  const at = (n: number) => [box.x + (box.width * n) / UNITS, box.y + box.height / 2] as const;
  /** The line and the number of the new group say `n`. */
  const cutIs = async (n: number) => {
    await expect(dialog.locator('.goes .count')).toHaveText(String(n));
    await expect(dialog.locator('.stays .count')).toHaveText(String(UNITS - n));
    const line = await dialog.locator('.cut').boundingBox();
    expect(Math.abs((line?.x ?? 0) + (line?.width ?? 0) / 2 - at(n)[0])).toBeLessThan(1.5);
    for (const [i, unit] of (await dialog.locator('.unit').all()).entries()) {
      const place = await unit.boundingBox();
      const middle = (place?.x ?? 0) + (place?.width ?? 0) / 2;
      if (i < n) expect(middle).toBeLessThan(at(n)[0]);
      else expect(middle).toBeGreaterThan(at(n)[0]);
    }
  };
  return { dialog, range, at, cutIs };
}

for (const scale of [100, 150] as const) {
  test(`the line of the split is clicked, dragged and keyed at ${String(scale)} %`, async ({
    page,
  }) => {
    const { dialog, range, at, cutIs } = await openSplit(page, scale);
    await cutIs(3);

    // A click between two units, and a little off the place.
    await page.mouse.click(...at(1));
    await cutIs(1);
    await page.mouse.click(at(4)[0] + 3, at(4)[1]);
    await cutIs(4);
    await expect(range).toBeFocused();

    // The arrows go on from the click; Home and End.
    await page.keyboard.press('ArrowRight');
    await cutIs(5);
    await page.keyboard.press('ArrowLeft');
    await cutIs(4);
    await page.keyboard.press('Home');
    await cutIs(1);
    await page.keyboard.press('End');
    await cutIs(5);

    // A drag, past both ends of the row too; released outside, the dialog stays.
    await page.mouse.move(...at(5));
    await page.mouse.down();
    await page.mouse.move(...at(2), { steps: 4 });
    await cutIs(2);
    await page.mouse.move(at(0)[0] - 300, at(0)[1], { steps: 4 });
    await cutIs(1);
    await page.mouse.move(at(UNITS)[0] + 300, at(0)[1] + 200, { steps: 4 });
    await cutIs(5);
    await page.mouse.up();
    await expect(dialog).toBeVisible();

    await page.keyboard.press('Enter');
    await expect(dialog).toHaveCount(0);
  });
}

test('S and Esc close the split after a click on the row', async ({ page }) => {
  const { dialog, at } = await openSplit(page, 100);
  await page.mouse.click(...at(2));
  await page.keyboard.press('s');
  await expect(dialog).toHaveCount(0);
  await page.keyboard.press('s');
  await expect(dialog).toBeVisible();
  await page.waitForTimeout(400);
  await page.mouse.click(...at(2));
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});
