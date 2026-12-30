import { expect, test } from '@playwright/test';
import { SCENES } from './scenes.ts';

// The dev scenes (visual/scenes.ts, built in src/dev/scenarios.ts), each on its map, frozen at the
// tick of its snapshot. Reference PNGs: visual/scenes.spec.ts-snapshots/, one per scene, with the
// helmet units (the only unit look since #801).

for (const scene of SCENES.filter((s) => s.hud !== true)) {
  test(`scene ${scene.id} matches the reference`, async ({ page }) => {
    test.setTimeout(120_000);
    // The old unit look setting (#784, removed by #801) may still sit in a viewer's browser: it
    // must change nothing, so the frame still matches the helmet reference.
    await page.addInitScript(`window.localStorage.setItem('sbf.units', 'triangle');`);
    // `menus` lets a frozen scene take the keys of the player (orders go nowhere).
    await page.goto(`/?scene=${scene.id}${scene.keys === undefined ? '' : '&menus'}`);
    // The renderer marks the canvas host once a frame of the snapshot is drawn. A film (`fight_*`,
    // `fallen_*`) draws up to 80 frames on its way there, half a second each on a busy runner.
    await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', String(scene.tick), {
      timeout: 60_000,
    });
    // The baked background loads on its own: the map is not ready before it.
    await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
    // The keys of the scene then the pointer away from the map.
    for (const key of scene.keys ?? []) await page.keyboard.press(key);
    await page.mouse.move(5, 5);
    await page.waitForTimeout(scene.keys === undefined ? 0 : 300);
    // The HUD is not part of the map: hide it (it shows the changing FPS).
    await page.addStyleTag({ content: '.hud { display: none !important; }' });
    await expect(page.locator('canvas')).toHaveScreenshot(`${scene.id}.png`, {
      maxDiffPixelRatio: 0.01,
    });
  });
}
