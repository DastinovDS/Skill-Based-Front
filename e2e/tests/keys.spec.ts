import { expect, test } from '@playwright/test';
import { nick } from '../support/match.ts';
import { Player } from '../support/player.ts';

// The keys dialog opened from a match stands inside the HUD, which lets the pointer through to the
// map: the dialog must take the mouse and the touch itself (#1163). Real clicks: Playwright fails a
// click that another element would receive.
test('the keys dialog of a match answers the mouse and the touch', async ({ browser, baseURL }) => {
  const player = await Player.create(browser, baseURL ?? '', nick('keys'));
  const { page } = player;
  await player.enter();
  await page.getByRole('radio', { name: 'Play a bot' }).click();
  await page.getByRole('radio', { name: /Easy/ }).click();
  await page.getByRole('radio', { name: 'Random map' }).click();
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await player.expectPlaying();

  await page.keyboard.press('?');
  await page.getByRole('button', { name: 'Change the keys' }).click();
  const keys = page.getByRole('dialog', { name: 'Keys of a match' });
  const recruit = keys.getByRole('button', { name: /^Recruit: / });

  await recruit.click({ timeout: 5_000 });
  await expect(recruit).toHaveText('Press a key');
  await page.keyboard.press('z');
  await expect(recruit).toHaveText('Z');

  await keys.getByRole('button', { name: 'Reset Recruit to R' }).click({ timeout: 5_000 });
  await expect(recruit).toHaveText('R');

  await recruit.click({ timeout: 5_000 });
  await page.keyboard.press('z');
  await keys.getByRole('button', { name: 'Reset all' }).click({ timeout: 5_000 });
  await expect(recruit).toHaveText('R');

  // The touch: a tap is a pointer of its own, hit tested like the mouse.
  const box = await recruit.boundingBox();
  if (box === null) throw new Error('no cap');
  const touch = await page.context().newCDPSession(page);
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(recruit).toHaveText('Press a key');
  await page.keyboard.press('Escape');

  // "Done" closes the keys dialog alone: the settings of the match stay under it.
  await keys.getByRole('button', { name: 'Done', exact: true }).click({ timeout: 5_000 });
  await expect(keys).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Change the keys' })).toBeVisible();
  await player.close();
});
