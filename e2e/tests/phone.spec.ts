import { expect, test } from '@playwright/test';
import { nick } from '../support/match.ts';
import { Player } from '../support/player.ts';

const LINE = 'Fines Imperii is played on a computer.';

test('a phone reads that the game is played on a computer, and keeps its invite', async ({
  browser,
  baseURL,
}) => {
  const host = await Player.create(browser, baseURL ?? '', nick('desk'));
  await host.enter();
  const link = await host.createInviteOn('ridge');
  // The computer of the host never saw the notice.
  await expect(host.page.getByText(LINE)).toHaveCount(0);

  // A phone by what it can do: touch, no hover, a small screen.
  const context = await browser.newContext({
    baseURL: baseURL ?? '',
    locale: 'en-US',
    viewport: { width: 390, height: 844 },
    screen: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  await page.goto(link);
  await expect(page.getByRole('dialog', { name: LINE })).toBeVisible();
  await expect(page.getByLabel('Your nick')).toHaveCount(0);

  // The legal pages open without it.
  await page.goto('/impressum');
  await expect(page.getByRole('heading', { name: 'Legal notice (Impressum)' })).toBeVisible();
  await expect(page.getByText(LINE)).toHaveCount(0);

  // A reload keeps it up and the invite in the address.
  await page.goto(link);
  await page.reload();
  expect(page.url()).toBe(link);
  await page.getByRole('button', { name: 'Continue anyway' }).tap();
  await expect(page.getByText('Invited to a match')).toBeVisible();

  // Passed once: the next page opens the game, and the invite still leads into its match.
  await page.goto(link);
  await expect(page.getByText('Invited to a match')).toBeVisible();
  await expect(page.getByText(LINE)).toHaveCount(0);
  await page.getByLabel('Your nick').fill(nick('phone'));
  await page.getByRole('button', { name: 'Join', exact: true }).tap();
  await expect(page.getByRole('button', { name: 'Ready' })).toBeVisible();

  await context.close();
  await host.close();
});
