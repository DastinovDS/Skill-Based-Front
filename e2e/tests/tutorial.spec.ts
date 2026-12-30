import { expect, test, type Page } from '@playwright/test';
import type { MapFile } from '../../apps/client/src/protocol.gen.ts';
import { nick } from '../support/match.ts';
import { Player } from '../support/player.ts';

// The tutorial (#806, docs/design/tutorial.md): the entry popup of a new guest, chapter I played by
// its cards to the result (Seal), a reload in the middle returning to the chapter, the way on to the
// next chapter, and the chapter select (#1104). `TUTORIAL_SHOTS=<dir>` also writes the key screens there.
const SHOTS = process.env['TUTORIAL_SHOTS'];

async function shot(page: Page, name: string, settle = 900): Promise<void> {
  if (SHOTS === undefined) return;
  // Let the cards and marks finish their entrance (the burin, the leader).
  await page.waitForTimeout(settle);
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

/** The card on screen says `text`; it has its place, so it is to be seen. */
async function card(page: Page, text: string | RegExp, timeout = 30_000): Promise<void> {
  await expect(page.locator('.coach .plate.placed')).toContainText(text, { timeout });
}

/** The card on screen is a stop: the game goes on with a click (its line is the button). */
async function goOn(page: Page): Promise<void> {
  const line = page.getByRole('button', { name: 'Click anywhere to continue' });
  await expect(line).toBeVisible();
  // A click right after the card came is taken for one meant for something else.
  await page.waitForTimeout(400);
  await line.click();
}

/** The group standing in `from` to `to`: select it, then click the place. */
async function march(player: Player, map: MapFile, from: string, to: string): Promise<void> {
  const id = (name: string): number => {
    const node = map.nodes.find((n) => n.name === name);
    if (node === undefined) throw new Error(name);
    return node.id;
  };
  await player.clickNode(map, id(from));
  await expect(player.page.locator('.hud')).toHaveAttribute('data-selection', /^group:/);
  await player.clickNode(map, id(to));
}

test('a new guest: the popup, chapter I to its result, a reload in the middle', async ({
  browser,
  baseURL,
}) => {
  const player = await Player.create(browser, baseURL ?? '', nick('tut'), { tutorialOffer: true });
  const { page } = player;
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await player.enter();

  // The entry popup offers the tutorial; nothing is forced.
  const popup = page.getByRole('dialog', { name: 'New to the game?' });
  await expect(popup).toBeVisible();
  await shot(page, '01-popup');
  // The match cannot be made: the popup says so and stays, and the next try works.
  await page.route('**/api/tutorial-matches', (route) =>
    route.fulfill({ status: 503, json: { detail: 'server is full' } }),
  );
  await popup.getByRole('button', { name: 'Start the tutorial' }).click();
  await expect(popup.getByRole('alert')).toContainText('The server is full');
  await shot(page, '02-popup-full');
  await page.unroute('**/api/tutorial-matches');
  await popup.getByRole('button', { name: 'Start the tutorial' }).click();

  // The chapter at once (#1104): no start banner, the first card waits for the army to be selected.
  await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', /^\d+$/, {
    timeout: 60_000,
  });
  const response = await page.request.get('/api/maps/tut-move');
  const map = (await response.json()) as MapFile;
  await card(page, 'This is your group');
  // No "Paused" plate: the card holds the player (review 5).
  await expect(page.getByRole('status').filter({ hasText: 'Paused' })).toHaveCount(0);
  await expect(page.getByText('Your capital is here')).toHaveCount(0);
  // Chapter I shows no CP, no VP and no clock (section 4.9).
  await expect(page.locator('[data-coach="cp"]')).toHaveCount(0);
  await expect(page.locator('[data-coach="vp"]')).toHaveCount(0);
  await expect(page.locator('[data-coach="clock"]')).toHaveCount(0);
  await shot(page, '03-card-compass');

  // I.1 -> I.2 (a selection) -> the march to Ashford, no card on the way -> I.3, a stop.
  await player.clickNode(map, 0);
  await card(page, 'Send it to Ashford');
  await shot(page, '04-card-selected');
  // A click on a place the beat does not allow does nothing: the group stays selected.
  const reedwick = map.nodes.find((n) => n.name === 'Reedwick');
  if (reedwick === undefined) throw new Error('Reedwick');
  await player.clickNode(map, reedwick.id);
  await expect(page.locator('.hud')).toHaveAttribute('data-selection', /^group:/);
  const ashford = map.nodes.find((n) => n.name === 'Ashford');
  if (ashford === undefined) throw new Error('Ashford');
  await player.clickNode(map, ashford.id);
  await card(page, 'Taking a place costs one charge');
  await shot(page, '05-card-continue');
  // A click on the own group goes on and selects nothing (#1092): a stop takes the click whole.
  await page.waitForTimeout(400);
  await player.clickNode(map, ashford.id);
  await card(page, 'Now take the city of Elmstead');
  await expect(page.locator('.hud')).not.toHaveAttribute('data-selection', /^group:/);
  // The order is taken back on the way, and the card comes back with it.
  await march(player, map, 'Ashford', 'Elmstead');
  await expect(page.locator('.coach .plate')).toHaveCount(0);
  await page.keyboard.press('x');
  await card(page, 'Now take the city of Elmstead');
  await expect(async () => {
    await march(player, map, 'Ashford', 'Elmstead');
    await expect(page.locator('.coach .plate')).toHaveCount(0, { timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await card(page, 'You see only the places next to your group');
  // The keyboard goes on too.
  await page.waitForTimeout(400);
  await page.keyboard.press('Enter');
  await card(page, 'From a forest, you see only a range');
  await goOn(page);
  await card(page, 'Plains are fast to cross');
  await expect(page.locator('.coach .plate')).toContainText('Click on your group, then on Fordham');
  await shot(page, '06-card-areas');

  // A reload in the middle of the chapter returns to it, at its card.
  await page.reload();
  await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', /^\d+$/, {
    timeout: 60_000,
  });
  await card(page, 'Plains are fast to cross');
  await march(player, map, 'Elmstead', 'Fordham');
  await card(page, 'From the plains, you see exactly', 60_000);
  await goOn(page);

  // The goal: the result (Seal) over the last frame, the result and the ways on, no lessons (#1075).
  const seal = page.getByRole('dialog').filter({ hasText: 'Complete' });
  await expect(seal).toBeVisible({ timeout: 60_000 });
  await expect(seal).toContainText('Units and movement');
  await expect(seal.getByRole('listitem')).toHaveCount(0);
  await expect(seal.getByRole('button')).toHaveText(['Next chapter', 'All chapters', 'Play again']);
  await expect(seal.getByRole('button', { name: 'Next chapter' })).toBeFocused();
  await shot(page, '07-seal');
  await seal.getByRole('button', { name: 'All chapters' }).click();

  // The chapter select: chapter I done, II next.
  await expect(
    page.getByRole('radio', { name: /Chapter I: Units and movement, Done/ }),
  ).toBeVisible();
  await expect(
    page.getByRole('radio', { name: /Chapter II: Map and economy, Next/ }),
  ).toHaveAttribute('aria-checked', 'true');
  await shot(page, '08-charter-after-I', 2_500);
  // The server recorded the chapter itself, and a reload shows it from the account.
  await expect.poll(async () => (await progress(page))['done']).toEqual(['units']);
  expect(errors).toEqual([]);
  await player.close();
});

test('chapter III.1: a click exactly on the helmet opens the city menu (#1145)', async ({
  browser,
  baseURL,
}) => {
  const player = await Player.create(browser, baseURL ?? '', nick('tut3'));
  const { page } = player;
  await player.enter();
  await expect(page.getByRole('radio', { name: 'Invite a friend' })).toBeVisible();
  await showDone(page, ['units', 'economy']);
  await page.reload();
  await page.getByRole('button', { name: 'How to play' }).click();
  await page.getByRole('radio', { name: /Chapter III/ }).click();
  await page.getByRole('button', { name: 'Start Building' }).click();
  await card(page, 'choose Barracks');
  const map = (await (await page.request.get('/api/maps/tut-build')).json()) as MapFile;
  const fernhill = map.nodes.find((n) => n.name === 'Fernhill');
  if (fernhill === undefined) throw new Error('Fernhill');
  // `clickNode` is the middle of the city: the helmet of the own group there.
  await player.clickNode(map, fernhill.id);
  const barracks = page.locator('.radial [data-coach-menu="barracks"]');
  await expect(barracks).toBeVisible();
  await expect(page.locator('.hud')).toHaveAttribute(
    'data-selection',
    `node:${String(fernhill.id)}`,
  );
  await barracks.click();
  // The order is taken: the next stop of the chapter comes.
  await card(page, 'your units paid with theirs', 60_000);
  await player.close();
});

test('the chapter select in progress, the first card of chapter IV and leaving a chapter', async ({
  browser,
  baseURL,
}) => {
  const player = await Player.create(browser, baseURL ?? '', nick('tut4'));
  const { page } = player;
  await player.enter();
  await expect(page.getByRole('radio', { name: 'Invite a friend' })).toBeVisible();
  await showDone(page, ['units', 'economy', 'building']);
  await page.reload();
  await page.getByRole('button', { name: 'How to play' }).click();
  await expect(
    page.getByRole('radio', { name: /Chapter IV: Attack and fight, Next/ }),
  ).toHaveAttribute('aria-checked', 'true');
  await expect(
    page.getByRole('radio', { name: 'Chapter V: Defence, Locked. Opens after Attack and fight.' }),
  ).toBeVisible();
  await shot(page, '09-charter-progress');
  await page.getByRole('radio', { name: /Chapter V: Defence/ }).click();
  await expect(page.getByText('Opens after Attack and fight.')).toBeVisible();
  await shot(page, '10-charter-locked');
  const locked = page.getByRole('button', {
    name: 'Start Defence, locked. Opens after Attack and fight.',
  });
  await expect(locked).toHaveAttribute('aria-disabled', 'true');
  await page.getByRole('radio', { name: /Chapter IV/ }).click();
  await page.getByRole('button', { name: 'Start Attack and fight' }).click();

  // Show, do not tell (#1054): the head-on attack first, the shots are told in the fight (#1092).
  await card(page, 'Attack Ashwood with your group');
  await expect(page.locator('.coach .plate')).toContainText('Click on your group, then on Ashwood');
  await shot(page, '12-head-on');

  // Leaving a chapter loses nothing: the chapter select.
  await page.getByRole('button', { name: 'Exit', exact: true }).click();
  const leave = page.getByRole('alertdialog', { name: 'Leave the chapter?' });
  await expect(leave).toContainText('the chapter will start over.');
  await shot(page, '13-leave');
  await leave.getByRole('button', { name: 'Leave the chapter' }).click();
  await expect(page.getByRole('radio', { name: /Chapter IV: Attack and fight, Next/ })).toBeVisible(
    {
      timeout: 30_000,
    },
  );
  await player.close();
});

/**
 * Shows the account with `done` chapters finished. Chapters are the server's to record and a test
 * cannot reach one without playing it, so the `GET /api/me/tutorial` answer is patched in the
 * browser (the server does not check the lock of the chapter select); the next reload applies it.
 */
async function showDone(page: Page, done: string[]): Promise<void> {
  await page.route('**/api/me/tutorial', async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const real = await route.fetch();
    const body = (await real.json()) as Record<string, unknown>;
    return route.fulfill({ response: real, json: { ...body, done } });
  });
}

/** The tutorial progress of the account (`GET /api/me/tutorial`, snake_case). */
async function progress(page: Page): Promise<Record<string, unknown>> {
  return page.evaluate(async () => {
    const guest = JSON.parse(window.localStorage.getItem('sbf.guest') ?? '{}') as { token: string };
    const response = await fetch('/api/me/tutorial', {
      headers: { Authorization: `Bearer ${guest.token}` },
    });
    return (await response.json()) as Record<string, unknown>;
  });
}

/** Writes the flags of the account's progress, the others as they are (`PUT /api/me/tutorial`). */
async function putProgress(page: Page, patch: Record<string, unknown>): Promise<void> {
  const current = await progress(page);
  await page.evaluate(
    async ({ current, patch }) => {
      const guest = JSON.parse(window.localStorage.getItem('sbf.guest') ?? '{}') as {
        token: string;
      };
      const { done: _done, ...flags } = current;
      const response = await fetch('/api/me/tutorial', {
        method: 'PUT',
        headers: { Authorization: `Bearer ${guest.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...flags, ...patch }),
      });
      if (!response.ok) throw new Error(`PUT /api/me/tutorial ${String(response.status)}`);
    },
    { current, patch },
  );
}

test('the rules from the chapter select, and the first match with its hints across a reload', async ({
  browser,
  baseURL,
}) => {
  const player = await Player.create(browser, baseURL ?? '', nick('tutfm'));
  const { page } = player;
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await player.enter();
  await expect(page.getByRole('radio', { name: 'Invite a friend' })).toBeVisible();
  await showDone(page, ['units', 'economy', 'building', 'attack', 'defence']);
  await page.reload();
  await page.getByRole('button', { name: 'How to play' }).click();

  // The rules reference: short sections, the numbers of the main ruleset from the server.
  await page.getByRole('button', { name: 'Rules', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Rules', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Numbers' })).toBeVisible();
  await expect(
    page.getByText(/In Balance on a middle-sized map, you get [\d.]+\sCP every [\d.]+\ss/),
  ).toBeVisible();
  await shot(page, '14-rules');
  await page.getByRole('button', { name: 'Back to chapters' }).click();

  // The first match from the chapter select: an easy bot, the hints on.
  await expect(page.getByRole('radio', { name: 'First match, Next' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await page.getByRole('button', { name: 'Play: First match' }).click();
  await player.expectPlaying();
  const hint = page.locator('.hints .plate');
  await expect(hint).toContainText('The bigger the map', { timeout: 30_000 });
  await expect(hint).toContainText('Turn off hints');
  // The card is placed and cut in (the burin) before it is shot.
  await expect(page.locator('.hints .plate.placed')).toBeVisible();
  await hint.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  await shot(page, '15-hint-H1');
  await hint.getByRole('button', { name: 'Close the hint' }).click();
  await expect(hint).toHaveCount(0);
  await expect.poll(async () => (await progress(page))['hints']).toContain('H1');
  expect(typeof (await progress(page))['first_match_id']).toBe('string');

  // A reload returns to the first match with its hints: with H1 forgotten, it shows again.
  await putProgress(page, { hints: [] });
  await page.reload();
  await player.expectPlaying();
  await expect(hint).toContainText('The bigger the map', { timeout: 30_000 });
  await hint.getByRole('button', { name: 'Turn off hints' }).click();
  await expect(hint).toHaveCount(0);
  await expect.poll(async () => (await progress(page))['hints_off']).toBe(true);

  // Its end marks the tutorial finished.
  await player.forfeit();
  await expect(page.getByRole('heading', { name: 'Defeat' })).toBeVisible();
  await expect.poll(async () => (await progress(page))['first_match']).toBe(true);
  expect((await progress(page))['first_match_id']).toBeNull();
  expect(errors).toEqual([]);
  await player.close();
});

test('chapter V waits for a page that freezes while it loads', async ({ browser, baseURL }) => {
  const player = await Player.create(browser, baseURL ?? '', nick('tutslow'));
  const { page } = player;
  // The page stands still for longer than the first card of chapter V lasts (it does not stop the
  // game), just as the match answers: nothing of the match is drawn meanwhile.
  await page.addInitScript(() => {
    const Native = window.WebSocket;
    window.WebSocket = class extends Native {
      constructor(url: string | URL, protocols?: string | string[]) {
        super(url, protocols);
        this.addEventListener(
          'message',
          () => {
            const until = Date.now() + 20_000;
            while (Date.now() < until);
          },
          { once: true },
        );
      }
    };
  });
  await player.enter();
  await expect(page.getByRole('radio', { name: 'Invite a friend' })).toBeVisible();
  await showDone(page, ['units', 'economy', 'building', 'attack']);
  await page.reload();
  await page.getByRole('button', { name: 'How to play' }).click();
  await page.getByRole('button', { name: 'Start Defence' }).click();
  await card(page, 'A bigger enemy group is coming for Highcrag.', 60_000);
  await player.close();
});

test('no card stands while the army walks (P2: A1.3, and IV between its orders)', async ({
  browser,
  baseURL,
}) => {
  const player = await Player.create(browser, baseURL ?? '', nick('tutp2'));
  const { page } = player;
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await player.enter();
  await expect(page.getByRole('radio', { name: 'Invite a friend' })).toBeVisible();
  await showDone(page, ['units', 'economy', 'building', 'attack', 'defence']);
  await page.reload();

  const mapOf = async (name: string): Promise<MapFile> =>
    (await (await page.request.get(`/api/maps/${name}`)).json()) as MapFile;
  const node = (map: MapFile, name: string): number => {
    const found = map.nodes.find((n) => n.name === name);
    if (found === undefined) throw new Error(name);
    return found.id;
  };
  const plate = page.locator('.coach .plate');

  // A1.3: the group order is given, the card "Fernhold waits" is not shown while they walk.
  await page.getByRole('button', { name: 'How to play' }).click();
  await page.getByRole('radio', { name: /Group orders/ }).click();
  await page.getByRole('button', { name: 'Start Group orders' }).click();
  const group = await mapOf('tut-group');
  await card(page, 'Sent one at a time');
  await player.clickNode(group, node(group, 'Fernhold'));
  await card(page, 'One group order');
  await player.clickNode(group, node(group, 'Lowfield'), ['Shift']);
  await player.clickNode(group, node(group, 'Ashwood'));
  await page.waitForTimeout(1500);
  await expect(plate.filter({ hasText: 'Fernhold waits' })).toHaveCount(0);
  await shot(page, '14-a1-walking', 0);
  // No card comments on the fight (#1075, A1.4 cut): the next one is A1.5, after the capture. It
  // fires with the goal, so the chapter ends through its Continue and the result.
  await card(page, 'gathers', 60_000);
  await goOn(page);
  const seal = page.getByRole('dialog').filter({ hasText: 'Complete' });
  await expect(seal).toBeVisible({ timeout: 30_000 });
  // "Next chapter" goes straight into it (#1104); left, it is the one chosen on the chapter select.
  await seal.getByRole('button', { name: 'Next chapter' }).click();
  await expect(plate.and(page.locator('[data-card="tutorial.supply-distribution.1"]'))).toBeVisible(
    {
      timeout: 60_000,
    },
  );
  await expect(seal).toHaveCount(0);
  await page.getByRole('button', { name: 'Exit', exact: true }).click();
  await page.getByRole('button', { name: 'Leave the chapter' }).click();
  await expect(page.getByRole('radio', { name: /^Advanced II: / })).toHaveAttribute(
    'aria-checked',
    'true',
  );

  // IV: the head-on attack, its stops in the fight, the way back; no card on the way there.
  await page.getByRole('radio', { name: /Chapter IV/ }).click();
  await page.getByRole('button', { name: 'Play again: Attack and fight' }).click();
  const attack = await mapOf('tut-attack');
  await card(page, 'Attack Ashwood with your group');
  await march(player, attack, 'Fernhold', 'Ashwood');
  await page.waitForTimeout(1500);
  await expect(plate).toHaveCount(0);
  await shot(page, '15-iv-walking', 0);
  await card(page, 'Each charge is one shot', 60_000);
  await goOn(page);
  await card(page, 'Two shots cancel each other out');
  await goOn(page);
  await card(page, 'A shot that meets none kills a unit');
  await goOn(page);
  await card(page, 'so it cannot take Ashwood and turns back');
  await shot(page, '16-iv-bounce');
  await goOn(page);
  // The one text beside the own army on its way: it says to wait.
  await card(page, 'Wait until your group is fully charged again');
  await card(page, 'give a planned order', 60_000);
  expect(errors).toEqual([]);
  await player.close();
});
