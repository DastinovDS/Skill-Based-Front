import { expect, test, type Page } from '@playwright/test';

// Safari does not focus a button that is clicked (unless it has a `tabindex`), so a control that
// hears the keys itself must take the focus. Chromium focuses on a click and cannot see this:
// `mise run test:webkit` runs the file in WebKit.

const DIALOG = 'Keys of a match';

async function openKeys(page: Page) {
  await page.goto('/?menu=settings');
  await page.getByRole('button', { name: 'Change the keys' }).click();
  const dialog = page.getByRole('dialog', { name: DIALOG });
  return {
    dialog,
    recruit: dialog.getByRole('button', { name: /^Recruit: / }),
    merge: dialog.getByRole('button', { name: /^Merge the groups: / }),
  };
}

test('a clicked key takes the next key', async ({ page }) => {
  const { recruit } = await openKeys(page);
  await recruit.click();
  await expect(recruit).toHaveText('Press a key');
  await page.keyboard.press('y');
  await expect(recruit).toHaveText('Y');
});

test('Enter and Space start a capture; Space or Enter as the key do not start another', async ({
  page,
}) => {
  const { dialog, recruit } = await openKeys(page);
  for (const [start, key, label] of [
    ['Enter', 'Space', 'Space'],
    ['Space', 'u', 'U'],
  ] as const) {
    await recruit.focus();
    await page.keyboard.press(start);
    await expect(recruit).toHaveText('Press a key');
    await page.keyboard.press(key);
    await expect(recruit).toHaveText(label);
  }
  await recruit.click();
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('status')).toContainText('kept for the menus');
  await expect(recruit).toHaveText('Press a key');
});

test('Esc cancels the capture and keeps the dialog', async ({ page }) => {
  const { dialog, recruit } = await openKeys(page);
  await recruit.click();
  await page.keyboard.press('Escape');
  await expect(recruit).toHaveText('R');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('Tab and a click elsewhere cancel; a click on another key moves the capture', async ({
  page,
}) => {
  const { dialog, recruit, merge } = await openKeys(page);
  await recruit.click();
  await page.keyboard.press('Tab');
  await expect(recruit).toHaveText('R');

  await recruit.click();
  await dialog.getByRole('heading', { name: DIALOG }).click();
  await expect(recruit).toHaveText('R');
  await page.keyboard.press('y');
  await expect(recruit).toHaveText('R');

  await recruit.click();
  await merge.click();
  await expect(recruit).toHaveText('R');
  await expect(merge).toHaveText('Press a key');
  await page.keyboard.press('y');
  await expect(merge).toHaveText('Y');
});

test('the arrows go on from a clicked chapter seal', async ({ page }) => {
  await page.goto('/?menu=tutorial-charter-all');
  const seals = page.locator('[data-seat]');
  await expect(seals.first()).toBeVisible();
  const second = seals.nth(1);
  await second.click();
  await expect(second).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('ArrowRight');
  await expect(seals.nth(2)).toHaveAttribute('aria-checked', 'true');
});
