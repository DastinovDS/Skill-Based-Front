import { expect, test } from '@playwright/test';
import { SETTINGS_STORAGE_KEY } from '../src/app/settings.ts';

// What only Safari's engine shows in a layout: `mise run test:webkit` runs the file in WebKit.

test('the drawer of Play a bot stays under the bar at every interface scale', async ({ page }) => {
  for (const [width, height, scale] of [
    [1280, 720, 125],
    [1280, 720, 150],
    [960, 600, 125],
    [960, 600, 150],
  ] as const) {
    await page.setViewportSize({ width, height });
    // A string: the spec has no DOM types.
    await page.addInitScript(
      `localStorage.setItem('${SETTINGS_STORAGE_KEY}', '${JSON.stringify({ scale })}')`,
    );
    await page.goto('/?menu=menu-bot');
    const bar = await page.locator('.front .top').boundingBox();
    const drawer = await page.locator('.drw').boundingBox();
    expect(drawer?.y, `${String(width)} at ${String(scale)} %`).toBeGreaterThanOrEqual(
      (bar?.y ?? 0) + (bar?.height ?? Infinity),
    );
    await expect(page.getByRole('radio', { name: /Easy/ })).toBeInViewport();
  }
});

test('the keys dialog of a match draws Reset all as the menus do', async ({ page }) => {
  await page.goto('/?scene=economy');
  await page.getByRole('button', { name: /Settings/ }).click();
  await page.getByRole('button', { name: 'Change the keys' }).click();
  const all = page.getByRole('button', { name: 'Reset all' });
  await expect(all).toHaveCSS('text-decoration-line', 'underline');
  await expect(all).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(all).toHaveCSS('border-top-width', '0px');
});

// The volume is a slider of the game: the part up to the knob is a thick line, the rest a hairline.
test('the volume slider is filled up to its knob', async ({ page }) => {
  await page.goto('/?menu=settings');
  const png = (await page.getByRole('slider', { name: 'Volume' }).screenshot()).toString('base64');
  // A string: the spec has no DOM types. The lit pixels of a column of the middle, before and after
  // the knob (between two strokes of the scale).
  const [before, after] = await page.evaluate<[number, number]>(`(async () => {
    const image = new Image();
    image.src = 'data:image/png;base64,${png}';
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    return [0.34, 0.84].map((at) => {
      const x = Math.round(image.width * at);
      const data = context.getImageData(x, Math.floor(image.height / 2) - 3, 1, 6).data;
      let lit = 0;
      for (let i = 0; i < data.length; i += 4) {
        if ((data[i] + data[i + 1] + data[i + 2]) / 3 > 100) lit += 1;
      }
      return lit;
    });
  })()`);
  expect(before).toBeGreaterThanOrEqual(3);
  expect(after).toBeLessThanOrEqual(1);
});
