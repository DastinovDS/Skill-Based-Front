import { expect, test, type Page } from '@playwright/test';
import { ChapterPlay, LARGE_WINDOWS, WINDOWS } from '../support/chapter.ts';
import { nick } from '../support/match.ts';
import { Player } from '../support/player.ts';
import type { ChapterId } from '../../apps/client/src/protocol.gen.ts';

// The cards of the chapters I to V never lie over the interface or over what they speak of (#1092,
// docs/design/tutorial.md, section 8): every chapter is played through by its cards, and at every
// step the rectangle of the card is compared with those of the interface, of everything the beat
// marks or is about, and of the fights, at three sizes of the window. Then the same with the interface
// scale 150 % at two sizes (#1173, ui-style 67). `CARD_SHOTS=<dir>` also writes a frame of every step
// there.
const SHOTS = process.env['CARD_SHOTS'];
const START = WINDOWS[Number(process.env['CARD_WINDOW'] ?? '1')] ?? WINDOWS[1];

const ROMAN = ['I', 'II', 'III', 'IV', 'V'];

/** Opens `chapter` as a match of this guest: the chapter select is another test's (`tutorial.spec.ts`). */
async function open(player: Player, chapter: ChapterId, large: boolean): Promise<ChapterPlay> {
  const { page } = player;
  await page.setViewportSize(large ? LARGE_WINDOWS[0] : START);
  if (large) {
    await page.addInitScript(() => {
      window.localStorage.setItem('sbf.settings', JSON.stringify({ scale: 150 }));
    });
  }
  await player.enter();
  await expect(page.getByRole('radio', { name: 'Invite a friend' })).toBeVisible();
  // The server does not check the lock of the chapter select, the page shows every chapter open.
  await page.route('**/api/me/tutorial', async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const real = await route.fetch();
    const body = (await real.json()) as Record<string, unknown>;
    const done = ['units', 'economy', 'building', 'attack', 'defence'];
    return route.fulfill({ response: real, json: { ...body, done, offer_off: true } });
  });
  await page.reload();
  await page.getByRole('button', { name: 'How to play' }).click();
  const play = new ChapterPlay(page, chapter, large ? LARGE_WINDOWS : WINDOWS);
  await page
    .getByRole('radio', { name: new RegExp(`Chapter ${ROMAN[play.file.number - 1] ?? ''}:`) })
    .click();
  await page.getByRole('button', { name: /^Play again: / }).click();
  // 1280 px wide, a match takes 140 % of the 150 % chosen: the bar is 52 px high at 100 %.
  const bar = page.locator('.hud header.bar');
  if (large) await expect.poll(async () => (await bar.boundingBox())?.height).toBeCloseTo(72.8, 0);
  return play;
}

async function shot(play: ChapterPlay, name = play.seen.at(-1) ?? ''): Promise<void> {
  if (SHOTS === undefined) return;
  // The card is cut in, and the picture of a stop has run to its end.
  await play.page.waitForTimeout(2000);
  await play.page.screenshot({
    path: `${SHOTS}/${play.windows === WINDOWS ? '' : 'large-'}${play.file.id}-${name}.png`,
  });
}

/** A stop: the card at every size of the window, then a click anywhere. */
async function stop(play: ChapterPlay, id: string): Promise<void> {
  await play.card(id);
  await shot(play);
  await play.clearAtAllSizes();
  await play.goOn();
}

/** A card that waits for an order, before its first click. */
async function order(play: ChapterPlay, id: string): Promise<void> {
  await play.card(id);
  await shot(play);
  await play.clearAtAllSizes();
}

/** A card beside the running game: looked at as long as it shows. */
async function beside(play: ChapterPlay, id: string): Promise<void> {
  await play.card(id);
  await play.clear(`${play.file.id} ${id}`);
  await shot(play);
}

/** The next click of an order: the card is still clear of everything. */
async function between(play: ChapterPlay, step: string): Promise<void> {
  await play.clear(`${play.file.id} ${play.seen.at(-1) ?? ''}, ${step}`);
  await shot(play, `${play.seen.at(-1) ?? ''}-${step}`);
}

async function sealed(page: Page): Promise<void> {
  const seal = page.getByRole('dialog').filter({ hasText: 'Complete' });
  await expect(seal).toBeVisible({ timeout: 60_000 });
}

const CHAPTERS: Partial<Record<ChapterId, (play: ChapterPlay) => Promise<void>>> = {
  units: async (play) => {
    await order(play, '1');
    await play.select('Highhold');
    await order(play, '2');
    await play.click('Ashford');
    await stop(play, '3');
    await order(play, '4');
    await play.select('Ashford');
    await between(play, 'selected');
    await play.click('Elmstead');
    await stop(play, '5');
    await stop(play, '6');
    await order(play, '7');
    await play.march('Elmstead', 'Fordham');
    await stop(play, '8');
  },
  economy: async (play) => {
    await stop(play, '1');
    await beside(play, '2');
    await stop(play, '3');
    await beside(play, '4');
    await beside(play, '5');
    await order(play, '6');
    await play.select('Millbrook');
    await between(play, 'selected');
    await play.click('Coldwell');
  },
  building: async (play) => {
    await order(play, '1');
    await play.menu('Fernhill');
    await between(play, 'menu');
    await play.item('barracks');
    await stop(play, '2');
    await order(play, '3');
    await play.menu('Fernhill');
    await between(play, 'menu');
    await play.item('recruit');
    await beside(play, '4');
    await order(play, '5');
    await play.menu('Millbrook');
    await between(play, 'menu');
    await play.item('factory');
    await stop(play, '6');
    await order(play, '7');
    await play.page.locator('[data-coach="stance"]').click();
    await between(play, 'menu');
    await play.item('economy');
  },
  attack: async (play) => {
    await order(play, '1');
    await play.select('Fernhold');
    await between(play, 'selected');
    await play.click('Ashwood');
    await stop(play, '2');
    await stop(play, '3');
    await stop(play, '4');
    await stop(play, '5');
    await beside(play, '6');
    await order(play, '7');
    await play.select('Fernhold');
    const { x, y } = await play.at('Ashwood');
    await play.page.mouse.move(x, y);
    await play.page.keyboard.down('KeyE');
    await play.page.mouse.wheel(0, -100);
    await play.page.waitForTimeout(80);
    await play.page.mouse.wheel(0, -100);
    await between(play, 'planned');
    await play.page.mouse.click(x, y);
    await play.page.keyboard.up('KeyE');
    await beside(play, '8');
    await stop(play, '9');
    await stop(play, '10');
    await order(play, '11');
    await play.march('Ashwood', 'Stormcrown');
  },
  defence: async (play) => {
    await beside(play, '1');
    await stop(play, '2');
    await stop(play, '3');
    await order(play, '4');
    await play.menu('Flatford');
    await between(play, 'menu');
    await play.item('fortify');
    await between(play, 'road');
    const [a, b] = [await play.at('Flatford'), await play.at('Eastfield')];
    await play.page.mouse.click((a.x + b.x) / 2, (a.y + b.y) / 2);
    await order(play, '5');
    await play.march('Millbrook', 'Flatford');
    await stop(play, '6');
  },
};

for (const large of [false, true])
  for (const [id, walk] of Object.entries(CHAPTERS)) {
    test(`${large ? 'at 150 % ' : ''}the cards of the chapter ${id} cover nothing they must not`, async ({
      browser,
      baseURL,
    }) => {
      // A chapter plays in real time and stops at three sizes of the window: up to 3 min on a laptop.
      test.slow();
      const player = await Player.create(browser, baseURL ?? '', nick('cards'));
      const errors: string[] = [];
      player.page.on('pageerror', (error) => errors.push(error.message));
      const play = await open(player, id as ChapterId, large);
      await walk(play);
      // Every beat of the file was seen: no step is left out of the check.
      expect(play.seen).toEqual(play.file.beats.map((beat) => beat.id));
      await sealed(player.page);
      expect(errors).toEqual([]);
      await player.close();
    });
  }
