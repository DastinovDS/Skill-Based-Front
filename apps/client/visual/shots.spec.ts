import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { DRAWN_MAP_VARIANCE, columnLuminance, mapVariance } from './mapPixels.ts';
import {
  DOCK_CLICKS,
  GATE_SHOTS,
  HINT_SHOTS,
  MENU_SCENES,
  SCENES,
  STATUS_SCENES,
} from './scenes.ts';

// `mise run shots [label]`: a PNG of every dev scene for the agent (or the owner) to look at, no
// comparison with a reference. Per scene: `<scene>.png` is the whole screen with the HUD,
// `<scene>-map.png` the map canvas alone (what scenes.spec.ts compares). The replay viewer is
// `replay.png`. The folder is `.shots/<label>/` of the repository (git ignores it) or
// `SHOTS_DIR/<label>`; the names never change, so "before" and "after" are two labels.
const OUT = join(
  process.env['SHOTS_DIR'] ?? join(import.meta.dirname, '..', '..', '..', '.shots'),
  process.env['SHOTS_LABEL'] ?? 'current',
);

test.beforeAll(() => {
  mkdirSync(OUT, { recursive: true });
});

for (const scene of SCENES) {
  test(`shot of scene ${scene.id}`, async ({ page }) => {
    // `menus` lets a frozen scene take the keys of the player (orders go nowhere).
    await page.goto(`/?scene=${scene.id}${scene.keys === undefined ? '' : '&menus'}`);
    await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', String(scene.tick));
    // The baked background loads on its own: the map is not ready before it.
    await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
    // The keys of the scene, then the pointer away from the map.
    for (const key of scene.keys ?? []) await page.keyboard.press(key);
    await page.mouse.move(5, 5);
    await page.waitForTimeout(scene.keys === undefined ? 0 : 300);
    await page.screenshot({ path: join(OUT, `${scene.id}.png`) });
    await page.addStyleTag({ content: '.hud { display: none !important; }' });
    await page.locator('canvas').screenshot({ path: join(OUT, `${scene.id}-map.png`) });
  });
}

// A tutorial beat's gate on a frozen scene (#806): only the pieces it shows, on the HUD and the map.
for (const shot of GATE_SHOTS) {
  test(`shot of the tutorial gate ${shot.name}`, async ({ page }) => {
    await page.goto(`/?scene=${shot.scene}&gate=${shot.gate}`);
    await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', String(shot.tick));
    await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
    await page.mouse.move(5, 5);
    await page.screenshot({ path: join(OUT, `gate-${shot.name}.png`) });
  });
}

// A hint of a match over a frozen scene (#806): the card, its leader and the mark.
for (const shot of HINT_SHOTS) {
  test(`shot of the hint ${shot.name}`, async ({ page }) => {
    await page.goto(`/?scene=${shot.scene}&hint=${shot.hint}`);
    await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', String(shot.tick));
    await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
    await expect(page.locator('.hints .plate.placed')).toBeVisible();
    await page.mouse.move(5, 5);
    // The burin and the leader finish their entrance.
    await page.waitForTimeout(900);
    await page.screenshot({ path: join(OUT, `hint-${shot.name}.png`) });
  });
}

test('shot of the replay viewer', async ({ page }) => {
  await page.goto('/?replay=dev');
  await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '0');
  await page.getByRole('button', { name: '×16' }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.getByRole('button', { name: 'Pause' }).click();
  await page.getByLabel('Position in the match').fill('300');
  await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '300');
  await page.screenshot({ path: join(OUT, 'replay.png') });
});

// The replay in the players' colours (DEC-49): `replay-colours.png` both sides, `-p2.png` through the
// eyes of player 2 (the shapes change sides, the colours stay with the players).
test('shot of the replay viewer in the players colours', async ({ page }) => {
  await page.goto('/?replay=dev-colours');
  const canvas = page.locator('.game-canvas');
  await expect(canvas).toHaveAttribute('data-tick', '0');
  await page.getByLabel('Position in the match').fill('300');
  await expect(canvas).toHaveAttribute('data-tick', '300');
  await page.screenshot({ path: join(OUT, 'replay-colours.png') });
  await page
    .getByRole('group', { name: 'View as' })
    .getByRole('button', { name: 'Player 2' })
    .click();
  await expect(canvas).toHaveAttribute('data-tick', '300');
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(OUT, 'replay-colours-p2.png') });
});

// The buildings in the replay (#905): `replay-buildings.png` the full view of both players,
// `replay-buildings-<side>.png` through the eyes of each side with the fog on (only what that side
// saw of the enemy's buildings), at tick 900 of the dev sample, and `-early` at tick 300.
test('shot of the replay viewer with buildings', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/?replay=dev-buildings');
  const canvas = page.locator('.game-canvas');
  await expect(canvas).toHaveAttribute('data-tick', '0');
  const seek = async (tick: number): Promise<void> => {
    await page.getByLabel('Position in the match').fill(String(tick));
    await expect(canvas).toHaveAttribute('data-tick', String(tick));
    await page.waitForTimeout(400);
  };
  const view = page.getByRole('group', { name: 'View as' });
  await seek(300);
  await page.screenshot({ path: join(OUT, 'replay-buildings-early.png') });
  await seek(900);
  await page.screenshot({ path: join(OUT, 'replay-buildings.png') });
  for (const [nick, file] of [
    ['Ember', 'ember'],
    ['Bot (normal)', 'bot'],
  ] as const) {
    await view.getByRole('button', { name: nick, exact: true }).click();
    const fog = view.getByRole('button', { name: 'Fog' });
    if ((await fog.getAttribute('aria-pressed')) !== 'true') await fog.click();
    await page.waitForTimeout(600);
    await page.screenshot({ path: join(OUT, `replay-buildings-${file}.png`) });
  }
});

// The finish of a build in the replay (#972, V12): both barracks of the dev sample are done at tick
// 169 (the replay shows the builds of both players). A seek from tick 160 to 170 is a build that ends
// between two frames: the flash and the four corner ticks round the new icons. `build-done.png` the
// moment after, `build-done-far.png` zoomed out, `build-done-late.png` 3.5 s on (the ticks are gone).
test('shot of a barracks just finished in the replay', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/?replay=dev-buildings');
  const canvas = page.locator('.game-canvas');
  await expect(canvas).toHaveAttribute('data-tick', '0');
  const seek = async (tick: number): Promise<void> => {
    await page.getByLabel('Position in the match').fill(String(tick));
    await expect(canvas).toHaveAttribute('data-tick', String(tick));
  };
  await seek(160);
  await page.waitForTimeout(600);
  await seek(170);
  await page.waitForTimeout(350);
  await page.screenshot({ path: join(OUT, 'build-done.png') });
  await page.mouse.move(640, 420);
  for (let i = 0; i < 4; i++) {
    await page.mouse.wheel(0, 250);
    await page.waitForTimeout(120);
  }
  await page.waitForTimeout(250);
  await page.screenshot({ path: join(OUT, 'build-done-far.png') });
  await page.waitForTimeout(3600);
  await page.screenshot({ path: join(OUT, 'build-done-late.png') });
});

// The states of the replay screen before a file is there (#593): `replay-preparing.png` (the server
// still builds the frames) and `replay-unavailable.png` (410).
// `replay-loading.png` and `replay-network.png` (with "Try again") came with #599.
for (const state of ['loading', 'preparing', 'unavailable', 'network']) {
  test(`shot of the replay screen (${state})`, async ({ page }) => {
    await page.goto(`/?replay=dev-${state}`);
    await expect(
      page.getByRole(state === 'loading' || state === 'preparing' ? 'status' : 'alert'),
    ).toBeVisible();
    await page.screenshot({ path: join(OUT, `replay-${state}.png`) });
  });
}

// The replay viewer seen as player 2 (the blue side follows the choice, #599), at the end of the
// match (the result chip), and at a phone width: `replay-as-player2.png`, `replay-end.png`,
// `replay-narrow.png`, each also in grey scale.
test('shot of the replay viewer as player 2, at the end and on a phone', async ({ page }) => {
  await page.goto('/?replay=dev-fights');
  await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '0');
  await page.getByLabel('Position in the match').fill('385');
  await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '385');
  await page
    .getByRole('group', { name: 'View as' })
    .getByRole('button', { name: 'Player 2' })
    .click();
  await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '385');
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(OUT, 'replay-as-player2.png') });
  await page.addStyleTag({ content: 'html { filter: grayscale(1); }' });
  await page.screenshot({ path: join(OUT, 'replay-as-player2-gray.png') });
  await page.reload();
  await page.getByLabel('Position in the match').fill('464');
  await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '464');
  await expect(page.getByRole('status')).toContainText('Player 2 won');
  await page.screenshot({ path: join(OUT, 'replay-end.png') });
  await page.setViewportSize({ width: 390, height: 800 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(OUT, 'replay-narrow.png') });
  await page.addStyleTag({ content: 'html { filter: grayscale(1); }' });
  await page.screenshot({ path: join(OUT, 'replay-narrow-gray.png') });
});

// The fog of one side (#600) on `src/replay/siege-fog.frames.json` (the file has what each player
// saw): `replay-fog-p1.png` (player 1 at tick 460: the veil, a memory ghost, an enemy figure on a
// road), `replay-fog-p1-off.png` (the same side without its fog, key F), `replay-fog-both.png`
// (Both: no fog, the toggle unavailable) and `replay-fog-p2.png` (player 2 at tick 520), the
// player shots also in grey scale.
test('shot of the replay viewer with the fog of a side', async ({ page }) => {
  await page.goto('/?replay=dev-fog');
  await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '0');
  const view = page.getByRole('group', { name: 'View as' });
  const shoot = async (name: string, tick: string, withGray: boolean): Promise<void> => {
    await page.getByLabel('Position in the match').fill(tick);
    await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', tick);
    await page.mouse.move(5, 5);
    await page.waitForTimeout(800);
    await page.screenshot({ path: join(OUT, `${name}.png`) });
    if (!withGray) return;
    // A string: the spec has no DOM types (as replay.spec.ts does it).
    const gray = async (on: boolean): Promise<void> => {
      await page.evaluate(`document.documentElement.style.filter = '${on ? 'grayscale(1)' : ''}'`);
    };
    await gray(true);
    await page.screenshot({ path: join(OUT, `${name}-gray.png`) });
    await gray(false);
  };
  await view.getByRole('button', { name: 'Rusher' }).click();
  await shoot('replay-fog-p1', '460', true);
  await view.getByRole('button', { name: /Fog/ }).click();
  await shoot('replay-fog-p1-off', '460', false);
  await view.getByRole('button', { name: 'Both' }).click();
  await shoot('replay-fog-both', '460', false);
  await view.getByRole('button', { name: 'Reactive' }).click();
  await expect(view.getByRole('button', { name: /Fog/ })).toHaveAttribute('aria-pressed', 'false');
  await view.getByRole('button', { name: /Fog/ }).click();
  await shoot('replay-fog-p2', '520', true);
});

// #617: the replay over a baked background (`&bg=crossroads` under the dev sample) after the view
// switched (each switch rebuilds the scene): `replay-switch-p2.png`, `replay-switch-both.png` and
// their grey twins. Fails when the map is blank (it turned black) or the page throws.
test('shot of the replay viewer over a background after the view switches', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/?replay=dev-fog&bg=crossroads');
  const canvas = page.locator('.game-canvas');
  await expect(canvas).toHaveAttribute('data-tick', '0');
  await expect(canvas).toHaveAttribute('data-background', 'loaded');
  const view = page.getByRole('group', { name: 'View as' });
  const shoot = async (name: string): Promise<void> => {
    await expect(canvas).not.toHaveAttribute('data-background', 'pending');
    await page.mouse.move(5, 5);
    await expect.poll(() => mapVariance(page)).toBeGreaterThan(DRAWN_MAP_VARIANCE);
    await page.screenshot({ path: join(OUT, `${name}.png`) });
    await page.evaluate(`document.documentElement.style.filter = 'grayscale(1)'`);
    await page.screenshot({ path: join(OUT, `${name}-gray.png`) });
    await page.evaluate(`document.documentElement.style.filter = ''`);
  };
  await page.getByLabel('Position in the match').fill('460');
  await expect(canvas).toHaveAttribute('data-tick', '460');
  await view.getByRole('button', { name: 'Reactive' }).click();
  await view.getByRole('button', { name: 'Rusher' }).click();
  await view.getByRole('button', { name: 'Reactive' }).click();
  await shoot('replay-switch-p2');
  await view.getByRole('button', { name: 'Both' }).click();
  await shoot('replay-switch-both');
  expect(errors).toEqual([]);
});

// The split menu (S) on the selected own group (#593): `split.png` and `split-gray.png`.
test('shot of the split menu', async ({ page }) => {
  await page.goto('/?scene=snapshot_fog&menus');
  await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '300');
  await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
  await page.mouse.click(335, 430);
  await page.waitForTimeout(300);
  await page.mouse.move(1000, 700);
  await page.keyboard.press('KeyS');
  await expect(page.getByRole('slider')).toBeVisible();
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(OUT, 'split.png') });
  await page.addStyleTag({ content: 'html { filter: grayscale(1); }' });
  await page.screenshot({ path: join(OUT, 'split-gray.png') });
});

// A replay with fights (#323, #1077): the line-ups of a fight in a node after a seek to ticks 385 (a round just fought) and 460 (a short fight).
// `replay-fights-<tick>.png`; the sample is `src/replay/siege-fights.frames.json`.
for (const tick of ['385', '460']) {
  test(`shot of the replay viewer with a fight at tick ${tick}`, async ({ page }) => {
    await page.goto('/?replay=dev-fights');
    await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '0');
    await page.getByLabel('Position in the match').fill(tick);
    await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', tick);
    await page.screenshot({ path: join(OUT, `replay-fights-${tick}.png`) });
  });
}

// The radial menus (#350): `/?scene=snapshot_fog&menus` lets a frozen scene open them (orders go
// nowhere), each menu opened the way the player does. `menu-<name>.png` is the whole screen,
// `menu-<name>-gray.png` the same in grey scale (the icons must read without the hue).
const MENUS = [
  { name: 'stance', open: 'Q key' },
  { name: 'city', open: 'click on the ring of the city' },
  { name: 'group', open: 'two clicks on the group' },
] as const;

for (const menu of MENUS) {
  test(`shot of the ${menu.name} menu (${menu.open})`, async ({ page }) => {
    await page.goto('/?scene=snapshot_fog&menus');
    await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '300');
    await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
    switch (menu.name) {
      case 'stance':
        await page.keyboard.down('KeyQ');
        await page.waitForTimeout(80);
        await page.keyboard.up('KeyQ');
        break;
      case 'city':
        await page.mouse.click(335, 360);
        break;
      case 'group':
        await page.mouse.click(335, 430);
        await page.waitForTimeout(300);
        await page.mouse.click(335, 430);
        break;
    }
    // Away from the menu, so that no sector is lit by the pointer; the menu grows in 140 ms.
    await page.mouse.move(1000, 700);
    await expect(page.locator('[role="menu"]')).toBeVisible();
    await page.waitForTimeout(500);
    await page.screenshot({ path: join(OUT, `menu-${menu.name}.png`) });
    await page.addStyleTag({ content: 'html { filter: grayscale(1); }' });
    await page.screenshot({ path: join(OUT, `menu-${menu.name}-gray.png`) });
  });
}

// The group menu with rebound keys (#966): a key with a longer name widens its keycap.
test('shot of the group menu with rebound keys', async ({ page }) => {
  await page.addInitScript(
    `window.localStorage.setItem('sbf.keys', JSON.stringify({ split: 'Numpad5', cancel: 'Backspace', merge: 'Semicolon' }));`,
  );
  await page.goto('/?scene=snapshot_fog&menus');
  await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '300');
  await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
  await page.mouse.click(335, 430);
  await page.waitForTimeout(300);
  await page.mouse.click(335, 430);
  await page.mouse.move(1000, 700);
  await expect(page.locator('[role="menu"]')).toBeVisible();
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(OUT, 'menu-group-rebound.png') });
});

// The recruit rally point (DEC-48, item K7, #896): on the scene `group_order` the menu of Ford
// offers "Rally point" with the walk price, the pick shows the faint muster ring on Forkway; Stonegate,
// which has its point, offers "Clear rally point".
test('shot of the rally point menu, its pick and its clearing', async ({ page }) => {
  await page.goto('/?scene=group_order&menus');
  await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '2400');
  await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
  await page.mouse.click(557, 707);
  await page.mouse.move(1000, 700);
  await expect(page.locator('[role="menu"]')).toBeVisible();
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(OUT, 'menu-rally.png') });
  await page.keyboard.press('KeyP');
  await page.mouse.move(533, 519);
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(OUT, 'rally-pick.png') });
  await page.keyboard.press('Escape');
  await page.mouse.click(120, 519);
  await page.mouse.move(1000, 700);
  await expect(page.locator('[role="menu"]')).toBeVisible();
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(OUT, 'menu-rally-clear.png') });
});

// No retreat from a fight (DEC-40, #880): the group menu of an own group in a fight, under
// `combat.retreat = "none"` (the Cancel sector is off and says why) and under `"round"` (as before).
for (const retreat of ['none', 'round'] as const) {
  test(`shot of the group menu in a fight, retreat ${retreat}`, async ({ page }) => {
    await page.goto(`/?scene=fights&menus&retreat=${retreat}`);
    // A click before the first frame is lost: the renderer starts asynchronously.
    await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '400');
    await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
    // One of the own units in the line-up on the road stands for its group.
    await page.mouse.click(366, 481);
    await page.waitForTimeout(300);
    await page.mouse.click(366, 481);
    await page.mouse.move(1000, 700);
    await expect(page.locator('[role="menu"]')).toBeVisible();
    await page.waitForTimeout(500);
    await page.screenshot({ path: join(OUT, `menu-group-fight-${retreat}.png`) });
  });
}

// DEC-41, #649, the frozen scene `economy`: the menu of an own city with the factory priced in
// charges (Ford), the menu of a group whose plan gathers (Watchhouse: the release and the plan bar)
// and the plan bar with the requested bonus (a group in Watchpost). `v2-<name>.png` and grey.
const V2_SHOTS = ['city', 'group', 'plan'] as const;

for (const name of V2_SHOTS) {
  test(`shot of the economy controls (${name})`, async ({ page }) => {
    await page.goto('/?scene=economy&menus');
    await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '2400');
    await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
    switch (name) {
      case 'city':
        await page.mouse.click(557, 708);
        break;
      case 'group':
        await page.mouse.click(557, 328);
        await page.waitForTimeout(300);
        await page.mouse.click(557, 328);
        break;
      case 'plan':
        await page.mouse.click(332, 518);
        break;
    }
    await page.mouse.move(1000, 700);
    if (name === 'city' || name === 'group') {
      await expect(page.locator('[role="menu"]')).toBeVisible();
    }
    await page.waitForTimeout(500);
    await page.screenshot({ path: join(OUT, `v2-${name}.png`) });
    await page.addStyleTag({ content: 'html { filter: grayscale(1); }' });
    await page.screenshot({ path: join(OUT, `v2-${name}-gray.png`) });
  });
}

// The road fortifications (#858), the frozen scene `forts`, Ford: its city menu with "Fortify road"
// and the icon Wall on the road (`fort-menu.png`), then the pick: a ghost wall on every road it can
// fortify, the pointer on the road to Forkway lights that one with its price (`fort-pick.png`).
test('shot of the fortify menu and the pick', async ({ page }) => {
  await page.goto('/?scene=forts&menus');
  await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '2400');
  await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
  await page.mouse.click(557, 708);
  await expect(page.locator('[role="menu"]')).toBeVisible();
  await page.mouse.move(1000, 700);
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(OUT, 'fort-menu.png') });
  await page.locator('[data-icon="fortify"]').click();
  await page.mouse.move(553, 650);
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(OUT, 'fort-pick.png') });
});

// A group whose plan gathers its bonus (#811), the frozen scene `economy`, Watchhouse: selected (no
// banner at the foot of the screen any more) and under the pointer (the tooltip has the charges
// only). `plan-select.png` and `plan-hover.png`.
for (const name of ['select', 'hover'] as const) {
  test(`shot of the gathering plan (${name})`, async ({ page }) => {
    await page.goto('/?scene=economy&menus');
    await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '2400');
    await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
    if (name === 'select') {
      await page.mouse.click(557, 328);
      await page.mouse.move(1000, 700);
    } else {
      await page.mouse.move(557, 328);
    }
    await page.waitForTimeout(600);
    await page.screenshot({ path: join(OUT, `plan-${name}.png`) });
  });
}

// The tip over a group has its whole frame once the Burin reveal is over (#869: the mask of the cut
// ended a tenth of the tag short of its left edge, so the left rule was never drawn), at a device
// pixel ratio of 1 and 2: `tip-unit-1x.png`, `tip-unit-2x.png` (the tag and a 4 px margin). The left
// rule must be about as bright as the right one in the middle of the sides.
for (const dpr of [1, 2] as const) {
  test.describe(`the tip at ${String(dpr)}x`, () => {
    test.use({ deviceScaleFactor: dpr });
    test(`shot of the unit tip with its whole frame (${String(dpr)}x)`, async ({ page }) => {
      await page.goto('/?scene=economy&menus');
      await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '2400');
      await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
      await page.mouse.move(556, 327);
      await page.mouse.move(557, 328);
      const plate = page.locator('[role="tooltip"] > .plate');
      await expect(plate).toBeVisible();
      await page.waitForTimeout(800);
      const box = await plate.boundingBox();
      if (box === null) throw new Error('no tip');
      const m = 4;
      const clip = {
        x: box.x - m,
        y: box.y - m,
        width: box.width + 2 * m,
        height: box.height + 2 * m,
      };
      await page.screenshot({ path: join(OUT, `tip-unit-${String(dpr)}x.png`), clip });
      const columns = await columnLuminance(page, clip);
      // The brightest column within a css px or two of each side of the tag.
      const peak = (from: number, to: number): number =>
        Math.max(...columns.slice(Math.floor(from * dpr), Math.ceil(to * dpr)));
      const left = peak(m - 1, m + 2);
      const right = peak(m + box.width - 2, m + box.width + 1);
      expect(right).toBeGreaterThan(60);
      expect(left).toBeGreaterThan(right * 0.7);
    });
  });
}

// Stances of economy v2 (DEC-44, #772), the frozen scene `stances` under the rules of `mvp-4-stances`:
// `menu-stances.png` and its `-gray` twin, the `Q` menu with the rates and the note on the carried progress.
test('shot of the stance menu under economy v2 (Q key)', async ({ page }) => {
  await page.goto('/?scene=stances&menus');
  await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '2400');
  await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
  await page.keyboard.down('KeyQ');
  await page.waitForTimeout(80);
  await page.keyboard.up('KeyQ');
  await page.mouse.move(1000, 700);
  await expect(page.locator('[role="menu"]')).toBeVisible();
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(OUT, 'menu-stances.png') });
  await page.addStyleTag({ content: 'html { filter: grayscale(1); }' });
  await page.screenshot({ path: join(OUT, 'menu-stances-gray.png') });
});

// The list of the groups of a city (#350): the scene `snapshot_clash` has three own groups in one
// city; a click on their icon opens one sector per group. `stack.png` and `stack-gray.png`.
test('shot of the list of the groups of a city (click on the icon of the stack)', async ({
  page,
}) => {
  await page.goto('/?scene=snapshot_clash&menus');
  await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '400');
  await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
  // Three own groups stand in the city in the middle: one click on their icon.
  await page.mouse.click(535, 418);
  // Away from the menu, so that no sector is lit and no tooltip covers it.
  await page.mouse.move(1000, 700);
  await expect(page.locator('[role="menu"]')).toBeVisible();
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(OUT, 'stack.png') });
  await page.addStyleTag({ content: 'html { filter: grayscale(1); }' });
  await page.screenshot({ path: join(OUT, 'stack-gray.png') });
});

// The travel time of an order (#432, #448): `?eta=<from>,<to>,<ticks>[,<via>...]` pins the label and
// the route to a frozen scene (a fixture has no server to answer `reach`). `eta-<name>.png` is the
// map alone: a road between two cities, and routes of two roads through a city (the label in the
// middle of the route, the route lit up).
const ETAS = [
  { name: 'artery-near', scene: 'artery', tick: 2400, eta: '3,4,120' },
  { name: 'artery-far', scene: 'artery', tick: 2400, eta: '3,5,250,4' },
  { name: 'artery-bend', scene: 'artery', tick: 2400, eta: '6,8,310,7' },
  { name: 'snapshot', scene: 'snapshot', tick: 120, eta: '0,1,95' },
] as const;

for (const shot of ETAS) {
  test(`shot of the travel time of an order (${shot.name})`, async ({ page }) => {
    await page.goto(`/?scene=${shot.scene}&eta=${shot.eta}`);
    await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', String(shot.tick));
    await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
    await page.addStyleTag({ content: '.hud { display: none !important; }' });
    // The hourglass glyph is a texture loaded on its own (E4, #627): give it a moment.
    await page.waitForTimeout(300);
    await page.locator('canvas').screenshot({ path: join(OUT, `eta-${shot.name}.png`) });
  });
}

// The capture of a city, "Fitted" (#819, ui-style 49): `?flood=<ms>,<node>:<owner before>` holds a
// capture under way on a frozen scene at that age. `capture-<case>-<ms>.png` is the map alone: own
// (artery, Forkway taken from the enemy) frame by frame, the enemy's (calmer), two at once, one in
// the fog, one on a map with a geography (non-convex areas), "less motion", and grey scale. No references.
const CAPTURES = [
  ...[0, 150, 300, 500, 700, 900, 1200].map((ms) => ({
    name: 'own',
    scene: 'artery',
    tick: 2400,
    nodes: '4:1',
    ms,
  })),
  ...[300, 600].map((ms) => ({ name: 'enemy', scene: 'artery', tick: 2400, nodes: '5:0', ms })),
  { name: 'two', scene: 'artery', tick: 2400, nodes: '4:1,5:0', ms: 400 },
  { name: 'fog', scene: 'artery', tick: 2400, nodes: '20:0', ms: 400 },
  ...[250, 550].map((ms) => ({ name: 'geo', scene: 'forts_geo', tick: 1200, nodes: '7:1', ms })),
] as const;

for (const shot of CAPTURES) {
  test(`shot of a capture under way (${shot.name}, ${String(shot.ms)} ms)`, async ({ page }) => {
    await page.goto(`/?scene=${shot.scene}&flood=${String(shot.ms)},${shot.nodes}`);
    // The frame is as old as the flood: 10 ticks a second.
    const tick = String(shot.tick + shot.ms / 100);
    await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', tick);
    await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
    await page.addStyleTag({ content: '.hud { display: none !important; }' });
    await page.mouse.move(5, 5);
    // The city body flips over 120 ms of real time.
    await page.waitForTimeout(400);
    await page
      .locator('canvas')
      .screenshot({ path: join(OUT, `capture-${shot.name}-${String(shot.ms)}.png`) });
    if (shot.name === 'own' && shot.ms === 300) {
      await page.evaluate(`document.documentElement.style.filter = 'grayscale(1)'`);
      await page.locator('canvas').screenshot({ path: join(OUT, 'capture-own-300-gray.png') });
    }
  });
}

test('shot of a capture under way with less motion (own, 100 ms)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?scene=artery&flood=100,4:1');
  await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '2401');
  await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
  await page.addStyleTag({ content: '.hud { display: none !important; }' });
  await page.mouse.move(5, 5);
  await page.waitForTimeout(400);
  await page.locator('canvas').screenshot({ path: join(OUT, 'capture-reduced-100.png') });
});

// The still frame of the comet under "less motion" (H10, #627), in colour and in grey scale.
test('shot of the travel time of an order, less motion (artery-bend)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?scene=artery&eta=6,8,310,7');
  await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '2400');
  await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
  await page.addStyleTag({ content: '.hud { display: none !important; }' });
  await page.waitForTimeout(300);
  await page.locator('canvas').screenshot({ path: join(OUT, 'eta-artery-bend-still.png') });
  await page.addStyleTag({ content: 'html { filter: grayscale(1); }' });
  await page.locator('canvas').screenshot({ path: join(OUT, 'eta-artery-bend-still-gray.png') });
});

// A click on an enemy city (#535): it is not selected and not lit. The frozen scene `snapshot`, the click on
// the enemy city n3, the pointer moved away. `enemy-click.png`, the map alone; compare it with an own city
// without a group (n2, `own-click.png`), which is selected and lit.
for (const [name, at] of [
  ['enemy-click', { x: 812, y: 425 }],
  ['own-click', { x: 640, y: 597 }],
] as const) {
  test(`shot of a click on a city (${name})`, async ({ page }) => {
    await page.goto('/?scene=snapshot');
    await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '120');
    await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
    await page.mouse.click(at.x, at.y);
    await page.mouse.move(5, 5);
    await page.waitForTimeout(500);
    await page.addStyleTag({ content: '.hud { display: none !important; }' });
    await page.locator('canvas').screenshot({ path: join(OUT, `${name}.png`) });
  });
}

// The screens before a match (#471, `/?menu=<id>`, src/dev/menuScenes.ts): `screen-<id>.png` and the
// same in grey scale `screen-<id>-gray.png` (a state must read without the hue). The account menu is
// the chip in the corner pressed; `-1024x640` is the smallest window we support, `-800x500` the
// window of a big UI scale (the rail flows over the picture there).
for (const id of MENU_SCENES) {
  test(`shot of the screen ${id}`, async ({ page }) => {
    await page.goto(`/?menu=${id}`);
    await expect(
      page
        .locator(
          '.front .backdrop[data-map="ready"], .card, [role="alertdialog"], main.failure, main.loading, .crash, .specimen',
        )
        .first(),
    ).toBeVisible();
    // The self-hosted fonts (#841) swap in when loaded: take the frame in them, not the fallback.
    await page.evaluate('document.fonts.ready.then(() => true)');
    // The opening scene draws its frozen frame once the fonts are in (#826).
    if (id === 'welcome-intro') await expect(page.locator('[data-intro="frozen"]')).toHaveCount(1);
    const press = DOCK_CLICKS[id];
    if (press !== undefined) {
      for (const name of press)
        await page
          .getByRole(name === 'Random map' ? 'radio' : 'button', { name, exact: true })
          .first()
          .click();
    }
    await page.mouse.move(1000, 700);
    // The chapter select presses its done seals in turn (#806): the frame once they are all in.
    if (id.startsWith('tutorial-')) await page.waitForTimeout(1800);
    await page.screenshot({ path: join(OUT, `screen-${id}.png`) });
    await page.addStyleTag({ content: 'html { filter: grayscale(1); }' });
    await page.screenshot({ path: join(OUT, `screen-${id}-gray.png`) });
  });
}

// The forms of the chapter screens (#1104, ui-style 95): a phone upright and sideways, the smallest
// window and a large one.
for (const id of ['tutorial-charter-progress', 'tutorial-charter-match', 'tutorial-seal-match']) {
  for (const [width, height] of [
    [390, 844],
    [844, 390],
    [960, 600],
    [1920, 1080],
  ] as const) {
    test(`shot of the screen ${id} at ${String(width)}x${String(height)}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto(`/?menu=${id}`);
      await expect(page.locator('.backdrop[data-map="ready"]')).toBeAttached();
      await page.evaluate('document.fonts.ready.then(() => true)');
      await page.waitForTimeout(1800);
      await page.screenshot({
        path: join(OUT, `screen-${id}-${String(width)}x${String(height)}.png`),
      });
    });
  }
}

// The in-match status bars (#602, `/?scene=overflow&status=<state>`, src/dev/statusScenes.ts):
// `status-<id>.png` and the same in grey scale. `overflow` has two alerts at the top, so the shot
// shows that the bar does not stand on the alert stack.
for (const id of STATUS_SCENES) {
  test(`shot of the status bar ${id}`, async ({ page }) => {
    await page.goto(`/?scene=overflow&status=${id}`);
    await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '120');
    await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
    await page.mouse.move(5, 5);
    await page.screenshot({ path: join(OUT, `status-${id}.png`) });
    await page.addStyleTag({ content: 'html { filter: grayscale(1); }' });
    await page.screenshot({ path: join(OUT, `status-${id}-gray.png`) });
  });
}

// The same bar on a phone (390 px): the buttons wrap under the words (`status-failed-390x700.png`).
test('shot of the status bar failed at phone width', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await page.goto('/?scene=overflow&status=failed');
  await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '120');
  await page.mouse.move(5, 5);
  await page.screenshot({ path: join(OUT, 'status-failed-390x700.png') });
});

// The password screen after a submit (#601): `screen-password-saved.png` (the confirmation) and
// `screen-password-mismatch.png` (the amber line), each with the grey-scale twin.
for (const outcome of ['saved', 'mismatch'] as const) {
  test(`shot of the password screen (${outcome})`, async ({ page }) => {
    await page.goto('/?menu=password-change');
    await expect(page.locator('.front .pw')).toBeVisible();
    await page.getByLabel('Current password').fill('old-password-123');
    await page.getByLabel('New password').fill('new-password-456');
    await page
      .getByLabel('Repeat the password')
      .fill(outcome === 'saved' ? 'new-password-456' : 'x');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole(outcome === 'saved' ? 'status' : 'alert').last()).toBeVisible();
    await page.mouse.move(1000, 700);
    await page.screenshot({ path: join(OUT, `screen-password-${outcome}.png`) });
    await page.addStyleTag({ content: 'html { filter: grayscale(1); }' });
    await page.screenshot({ path: join(OUT, `screen-password-${outcome}-gray.png`) });
  });
}

// The legal pages (#601): `legal-impressum.png` and `legal-privacy.png`, the same in grey scale.
for (const page of ['impressum', 'privacy'] as const) {
  test(`shot of the legal page ${page}`, async ({ page: tab }) => {
    await tab.goto(`/${page}`);
    await expect(tab.getByRole('heading', { level: 1 })).toBeVisible();
    await tab.mouse.move(1000, 700);
    await tab.screenshot({ path: join(OUT, `legal-${page}.png`) });
    await tab.addStyleTag({ content: 'html { filter: grayscale(1); }' });
    await tab.screenshot({ path: join(OUT, `legal-${page}-gray.png`) });
  });
}

// The menu picture by season (#474: the terrain takes the tint of the season of the date; the dev
// scenes pin one with `&season=`) and the still frame of "less motion" (one frame per state, no loop).
for (const season of ['spring', 'summer', 'autumn', 'winter'] as const) {
  test(`shot of the menu picture in ${season}`, async ({ page }) => {
    await page.goto(`/?menu=menu-guest&season=${season}`);
    await expect(page.locator('.front .backdrop[data-map="ready"]')).toBeVisible();
    await page.mouse.move(1000, 700);
    await page.screenshot({ path: join(OUT, `screen-season-${season}.png`) });
  });
}

for (const id of ['queue-search', 'queue-found', 'queue-confirmed'] as const) {
  test(`shot of the screen ${id} with reduced motion`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`/?menu=${id}`);
    await expect(page.locator('.front .backdrop[data-map="ready"]')).toBeVisible();
    await page.mouse.move(1000, 700);
    await page.screenshot({ path: join(OUT, `screen-${id}-reduced.png`) });
  });
}

// The loop of captures behind the menus (#866), the picture frozen at seconds of its clock
// (`/?menu=<id>&bt=<s>`): `screen-capture-<id>-<s>.png`. The main menu's first capture (Summermoor
// taken by the opponent) sets out at 0.5 s: the two lines (3.6), a round (5.0), the last shot (9.1), the
// walk in (10.4), the flood (11.2, 11.6), the winner gone and the fallen left (13.6); its loop turns at
// 90 s (89.6 to 90.4: no jump at the seam). The entry's first capture (Long Meadow from Millbrook)
// floods from 8.9 s.
for (const [id, at] of [
  ...[
    ...['3.6', '5.0', '9.1', '10.4', '11.2', '11.6', '13.6'],
    ...['89.6', '89.8', '90.0', '90.2', '90.4'],
  ].map((s) => ['menu-guest', s] as const),
  ...['3.6', '9.2', '9.6'].map((s) => ['welcome', s] as const),
]) {
  test(`shot of the capture loop of ${id} at ${at} s`, async ({ page }) => {
    await page.goto(`/?menu=${id}&bt=${at}`);
    await expect(page.locator('.front .backdrop[data-map="ready"]')).toBeVisible();
    await page.mouse.move(1000, 700);
    await page.screenshot({ path: join(OUT, `screen-capture-${id}-${at}.png`) });
  });
}

// The opening scene of the entry screen (#826, intro B Grain), frozen at moments of its timeline
// (`/?menu=welcome-intro&t=<s>`): `screen-intro-<s>.png`, the fights at the edges (#839), letters
// forming, the rule, the rise.
for (const at of ['0.9', '1.6', '2.4', '3.2', '4.2', '5.4', '6.6', '7.2']) {
  test(`shot of the opening scene at ${at} s`, async ({ page }) => {
    await page.goto(`/?menu=welcome-intro&t=${at}`);
    await expect(page.locator('[data-intro="frozen"]')).toHaveCount(1);
    await page.mouse.move(1000, 700);
    await page.screenshot({ path: join(OUT, `screen-intro-${at}.png`) });
  });
}

// The scene played live (`/?menu=welcome&intro`): it runs, a key skips it to the still screen with
// the nick field focused, a reload in the same session does not play it again, reduced motion never.
test('the opening scene plays, skips by a key and plays once a session', async ({ page }) => {
  await page.goto('/?menu=welcome&intro');
  await expect(page.locator('[data-intro="playing"]')).toHaveCount(1);
  await page.waitForTimeout(2600);
  await page.screenshot({ path: join(OUT, 'screen-intro-live.png') });
  await page.keyboard.press('Shift');
  await expect(page.locator('.welcome.intro')).toHaveCount(0);
  await expect(page.getByLabel('Your nick')).toBeFocused();
  await expect(page.locator('h1')).toHaveText('Fines Imperii');
  await page.reload();
  await expect(page.locator('.front .backdrop[data-map="ready"]')).toBeVisible();
  await expect(page.locator('.welcome.intro')).toHaveCount(0);
});

test('the opening scene plays to its end, and never under reduced motion', async ({ page }) => {
  await page.goto('/?menu=welcome&intro');
  await expect(page.locator('[data-intro="playing"]')).toHaveCount(1);
  await expect(page.locator('.welcome.intro')).toHaveCount(0, { timeout: 12000 });
  await page.mouse.move(1000, 700);
  await page.screenshot({ path: join(OUT, 'screen-intro-end.png') });
  const other = await page.context().browser()?.newPage({ reducedMotion: 'reduce' });
  if (other === undefined) return;
  await other.goto(page.url());
  await expect(other.locator('.front .backdrop[data-map="ready"]')).toBeVisible();
  await expect(other.locator('.welcome.intro')).toHaveCount(0);
  await other.close();
});

// The log-in and the new-account sheets of the entry screen (#845): `screen-welcome-login.png`,
// `screen-welcome-register.png`, each with the grey-scale twin.
for (const [name, link] of [
  ['login', 'Log in'],
  ['register', 'Create account'],
] as const) {
  test(`shot of the entry sheet ${name}`, async ({ page }) => {
    await page.goto('/?menu=welcome');
    await page.evaluate('document.fonts.ready.then(() => true)');
    await page.getByRole('button', { name: link, exact: true }).click();
    await expect(page.locator('form.sheet')).toBeVisible();
    await page.mouse.move(1000, 700);
    await page.screenshot({ path: join(OUT, `screen-welcome-${name}.png`) });
    await page.addStyleTag({ content: 'html { filter: grayscale(1); }' });
    await page.screenshot({ path: join(OUT, `screen-welcome-${name}-gray.png`) });
  });
}

// The log-out dialog of a guest without a password on the blurred stone, from the Settings
// (#919, #1003; `screen-account-logout.png` and grey), with the danger button hovered.
test('shot of the log-out dialog', async ({ page }) => {
  await page.goto('/?menu=settings-guest');
  await page.evaluate('document.fonts.ready.then(() => true)');
  await page.getByRole('button', { name: 'Log out', exact: true }).click();
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await page.mouse.move(1000, 700);
  await page.screenshot({ path: join(OUT, 'screen-account-logout.png') });
  await page.addStyleTag({ content: 'html { filter: grayscale(1); }' });
  await page.screenshot({ path: join(OUT, 'screen-account-logout-gray.png') });
});

// The keys of a match in Settings (#966): the dialog after Recruit took X (Cancel swapped to R,
// `screen-settings-keys.png` and grey), a key waiting for its new key (`-capture`), and the
// dialog in the smallest window of the screens (`-1280x720`).
test('shot of the keys dialog of the settings', async ({ page }) => {
  await page.goto('/?menu=settings');
  await page.evaluate('document.fonts.ready.then(() => true)');
  await page.getByRole('button', { name: 'Change the keys' }).click();
  await expect(page.getByRole('dialog', { name: 'Keys of a match' })).toBeVisible();
  await page.getByRole('button', { name: 'Recruit: R. Change it' }).click();
  await page.keyboard.press('x');
  await expect(page.getByRole('status')).toHaveText(
    'Recruit is on X now; Cancel, undo moved to R.',
  );
  await page.mouse.move(1000, 700);
  await page.screenshot({ path: join(OUT, 'screen-settings-keys.png') });
  await page.addStyleTag({ content: 'html { filter: grayscale(1); }' });
  await page.screenshot({ path: join(OUT, 'screen-settings-keys-gray.png') });
  await page.addStyleTag({ content: 'html { filter: none; }' });
  await page.getByRole('button', { name: 'Merge the groups: G. Change it' }).click();
  await expect(page.getByRole('button', { name: 'Merge the groups: G. Change it' })).toHaveText(
    'Press a key',
  );
  await page.screenshot({ path: join(OUT, 'screen-settings-keys-capture.png') });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Keys of a match' })).toBeVisible();
  // The keyboard alone: Enter on a key starts the capture, a captured Space binds and does not
  // click the button again (no new capture).
  const fit = page.getByRole('button', { name: 'Fit the map: H. Change it' });
  await fit.focus();
  await page.keyboard.press('Enter');
  await expect(fit).toHaveText('Press a key');
  await page.keyboard.press('Space');
  await expect(page.getByRole('status')).toHaveText(
    'Fit the map is on Space now; Go to the alert moved to H.',
  );
  await expect(page.getByRole('button', { name: 'Fit the map: Space. Change it' })).toHaveText(
    'Space',
  );
  await page.getByRole('button', { name: 'Reset Fit the map to H' }).click();
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.waitForTimeout(200);
  await page.screenshot({ path: join(OUT, 'screen-settings-keys-1280x720.png') });
  // Done, then the short list of the screen shows the new keys; the next shots start from the defaults.
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('dialog', { name: 'Keys of a match' })).toHaveCount(0);
  await page.evaluate("window.localStorage.removeItem('sbf.keys')");
});

// The settings at the 125 % interface scale (`screen-settings-125.png`, chosen on the page).
test('shot of the interface scale', async ({ page }) => {
  await page.goto('/?menu=settings');
  await page.evaluate('document.fonts.ready.then(() => true)');
  await page.getByRole('radio', { name: '125%' }).click();
  await expect(page.getByRole('radio', { name: '125%' })).toHaveAttribute('aria-checked', 'true');
  await page.mouse.move(1000, 700);
  await page.screenshot({ path: join(OUT, 'screen-settings-125.png') });
  // Back to 100 % for the next shots of this browser context.
  await page.getByRole('radio', { name: '100%' }).click();
});

// The interface scale over the map (ui-style 67): `match-scale-<w>-<percent>.png`, the warning of the
// capital, the notice of a pause and the settings of a match.
for (const size of [
  { width: 1280, height: 720 },
  { width: 1920, height: 1080 },
]) {
  for (const scale of [100, 150]) {
    test(`shot of a match at the interface scale ${String(scale)} at ${String(size.width)}`, async ({
      page,
    }) => {
      const name = (part: string): string =>
        join(OUT, `match-scale-${part}${String(size.width)}-${String(scale)}.png`);
      await page.setViewportSize(size);
      await page.addInitScript(
        `window.localStorage.setItem('sbf.settings', JSON.stringify({ scale: ${String(scale)} }));`,
      );
      await page.goto('/?scene=capital_far&status=paused-you');
      await expect(page.locator('.hud .strip')).toBeVisible();
      await page.waitForTimeout(500);
      await page.screenshot({ path: name('') });
      await page.keyboard.press('?');
      await page.waitForTimeout(300);
      await page.screenshot({ path: name('settings-') });
    });
  }
}

// The main screen at the three sizes of the mockup (#919): nothing may leave the plinth or its
// frame, `screen-<id>-<w>x<h>.png`.
for (const size of [
  { width: 1280, height: 720 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
]) {
  for (const id of [
    'menu-friend',
    'menu-bot',
    'bot-starting',
    'queue-search',
    'invite-link',
    'invite-you-ready',
    'profile',
  ] as const) {
    test(`shot of the plinth ${id} at ${String(size.width)}x${String(size.height)}`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      await page.goto(`/?menu=${id}`);
      await expect(page.locator('.front .backdrop[data-map="ready"]')).toBeVisible();
      await page.evaluate('document.fonts.ready.then(() => true)');
      for (const name of DOCK_CLICKS[id] ?? []) {
        await page.getByRole('button', { name, exact: true }).first().click();
      }
      await page.mouse.move(5, 5);
      await page.screenshot({
        path: join(OUT, `screen-${id}-${String(size.width)}x${String(size.height)}.png`),
      });
    });
  }
}

// Checked by geometry, not by eye (#919, round 2 item 2): at the three sizes of the mockup and two
// laptops' full screens (#928) every piece of the plinth and the drawer stays 8 px or more inside
// its frame, no box shows a scroll bar (`NO_SCROLL`), and every place of the drawing sketch
// sits on its node (round 1 had them 13 px off). Run in the page (plain JS: no DOM types here); the
// answer is the list of the pieces out of place. An invisible piece (the hollow marker away from a
// hover) is not on the plinth.
const PLINTH_GEOMETRY = `(() => {
  const bad = [];
  for (const frame of document.querySelectorAll('.plinth, .drw')) {
    const box = frame.getBoundingClientRect();
    for (const el of frame.querySelectorAll('button, input, p, span, svg, label')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || getComputedStyle(el).opacity === '0') continue;
      if (r.left < box.left + 8 || r.right > box.right - 8 || r.top < box.top + 8 || r.bottom > box.bottom - 8) {
        bad.push(el.tagName + '.' + (el.getAttribute('class') || '') + ' ' + el.textContent.trim());
      }
    }
  }
  for (const place of document.querySelectorAll('svg.draw [data-n]')) {
    const circle = place.matches('circle') ? place : place.querySelector('circle');
    const svg = place.ownerSVGElement;
    if (circle === null || svg === null) continue;
    const r = circle.getBoundingClientRect();
    const s = svg.getBoundingClientRect();
    const k = s.width / 220;
    const cx = s.left + Number(circle.getAttribute('cx')) * k;
    const cy = s.top + Number(circle.getAttribute('cy')) * k;
    const off = Math.hypot(r.left + r.width / 2 - cx, r.top + r.height / 2 - cy);
    if (off > 0.5) bad.push('node ' + place.dataset.n + ' off by ' + off.toFixed(1) + ' px');
  }
  return bad;
})()`;

// No scroll bar where nothing needs scrolling (#928): the page itself and every box that would
// scroll (`overflow` auto or scroll) holds its content. The answer is the list of the boxes that
// overflow (a frame drawn 4 px outside a scrolling box made the bot drawer scroll by 4 px).
const NO_SCROLL = `(() => {
  const bad = [];
  const page = document.scrollingElement;
  if (page.scrollWidth > page.clientWidth || page.scrollHeight > page.clientHeight) bad.push('page');
  for (const el of document.querySelectorAll('*')) {
    const style = getComputedStyle(el);
    const scrolls = (v) => v === 'auto' || v === 'scroll';
    const x = scrolls(style.overflowX) && el.scrollWidth > el.clientWidth;
    const y = scrolls(style.overflowY) && el.scrollHeight > el.clientHeight;
    if (x || y) bad.push(el.tagName + '.' + (el.getAttribute('class') || '') + (x ? ' x' : '') + (y ? ' y' : ''));
  }
  return bad;
})()`;

/** The window sizes the out-of-game screens are checked at: the mockup's three and two laptops' full screens. */
const SCREEN_SIZES = [
  { width: 1280, height: 720 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
  { width: 1512, height: 982 },
  { width: 1728, height: 1117 },
] as const;

for (const size of SCREEN_SIZES) {
  for (const id of [
    'menu-guest',
    'menu-bot',
    'bot-starting',
    'queue-long',
    'queue-found',
    'invite-link',
    'invite-joined',
    'invite-drawing-start',
  ] as const) {
    test(`the plinth of ${id} holds its pieces at ${String(size.width)}x${String(size.height)}`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      await page.goto(`/?menu=${id}`);
      await page.evaluate('document.fonts.ready.then(() => true)');
      for (const name of DOCK_CLICKS[id] ?? []) {
        await page.getByRole('button', { name, exact: true }).first().click();
      }
      await expect(page.locator('.plinth')).toBeVisible();
      expect(await page.evaluate<string[]>(PLINTH_GEOMETRY)).toEqual([]);
      expect(await page.evaluate<string[]>(NO_SCROLL)).toEqual([]);
    });
  }
}

// The other screens before and after a match fit the same windows without a scroll bar (#928). Not
// here: Profile (its match list grows with the matches: at 1280x720 it may scroll, a thin bar) and
// the rules reference (two columns of text: a short window scrolls it).
for (const size of SCREEN_SIZES) {
  for (const id of [
    'welcome',
    'settings',
    'settings-guest',
    'result-defeat',
    'result-rated',
    'password-set',
  ] as const) {
    test(`the screen ${id} needs no scroll bar at ${String(size.width)}x${String(size.height)}`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      await page.goto(`/?menu=${id}`);
      await page.evaluate('document.fonts.ready.then(() => true)');
      await page.waitForTimeout(300);
      expect(await page.evaluate<string[]>(NO_SCROLL)).toEqual([]);
    });
  }
}

// Profile (#940, owner 2026-11-11): the page itself never scrolls at the five sizes, with the long
// history too; where the sheet is a fixed frame (not a short or narrow window) the match list scrolls
// in its own box under its header, the sheet does not. `PAGE_SCROLL` answers the boxes that scroll
// when they should not.
const PAGE_SCROLL = `(() => {
  const bad = [];
  const page = document.scrollingElement;
  if (page.scrollWidth > page.clientWidth || page.scrollHeight > page.clientHeight) bad.push('page');
  const body = document.querySelector('.front.sheet .body');
  if (body !== null && body.scrollHeight > body.clientHeight) bad.push('sheet body');
  return bad;
})()`;
for (const size of SCREEN_SIZES) {
  for (const id of ['profile', 'profile-long'] as const) {
    test(`the profile page ${id} does not scroll at ${String(size.width)}x${String(size.height)}`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      await page.goto(`/?menu=${id}`);
      await page.evaluate('document.fonts.ready.then(() => true)');
      await expect(page.locator('table.hist')).toBeVisible();
      expect(await page.evaluate<string[]>(PAGE_SCROLL)).toEqual([]);
      if (id === 'profile-long') {
        // The list is the box that scrolls, and its last row is reachable.
        expect(
          await page.evaluate<boolean>(
            `(() => { const el = document.querySelector('.histbox'); return el.scrollHeight > el.clientHeight; })()`,
          ),
        ).toBe(true);
        await page.evaluate(
          `(() => { const el = document.querySelector('.histbox'); el.scrollTop = el.scrollHeight; })()`,
        );
        await page.screenshot({
          path: join(
            OUT,
            `screen-profile-long-${String(size.width)}x${String(size.height)}-scrolled.png`,
          ),
        });
      }
    });
  }
}

// The gilt lozenge at the end of the VP rail never touches the opponent's total (#940, owner
// 2026-11-11), nor the own side's total or its gain: measured at the sizes the bar supports, with
// one, two and three digits and a wide gain, on both sides. The lozenge is turned 45 degrees, so
// its bounding box is the cautious one.
const VP_GEOMETRY = `((digits, gain) => {
  const rail = document.querySelector('.rail-loz');
  if (rail === null) return ['no rail'];
  const bad = [];
  for (const sel of ['.mine-vp', '.enemy-vp']) {
    const el = document.querySelector(sel);
    el.textContent = digits;
  }
  for (const el of document.querySelectorAll('.gain:not(.slide)')) el.textContent = gain;
  const loz = rail.getBoundingClientRect();
  const apart = (a, b) =>
    a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
  for (const sel of ['.mine-vp', '.enemy-vp', '.gain.enemy', '.gain.mine']) {
    for (const el of document.querySelectorAll(sel)) {
      const box = el.getBoundingClientRect();
      if (box.width > 0 && !apart(loz, box)) bad.push(sel + ' ' + digits + ' ' + gain);
    }
  }
  // The enemy total itself must also stay clear of the tug (the rail's right end).
  const enemy = document.querySelector('.enemy-vp').getBoundingClientRect();
  const tug = document.querySelector('.tugbox').getBoundingClientRect();
  if (enemy.left < tug.right) bad.push('enemy total inside the tug box');
  return bad;
})`;
for (const size of [
  { width: 960, height: 600 },
  { width: 1280, height: 720 },
  { width: 1920, height: 1080 },
]) {
  for (const [digits, gain] of [
    ['9', '+1'],
    ['23', '+14'],
    ['188', '+288'],
  ] as const) {
    test(`the VP lozenge clears the totals at ${String(size.width)}x${String(size.height)} with ${digits} and ${gain}`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      await page.goto('/?scene=rally_due');
      await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '2580');
      await expect(page.locator('.rail-loz')).toBeVisible();
      const bad = await page.evaluate<string[]>(
        `${VP_GEOMETRY}(${JSON.stringify(digits)}, ${JSON.stringify(gain)})`,
      );
      if (digits === '188') {
        await page.mouse.move(5, 300);
        await page
          .locator('header.bar')
          .screenshot({ path: join(OUT, `vp-rail-wide-${String(size.width)}.png`) });
      }
      expect(bad).toEqual([]);
    });
  }
}

// The forfeit dialog with the danger button hovered: the hatch has inked in (#919, danger A).
test('shot of the forfeit dialog with the danger button hovered', async ({ page }) => {
  await page.goto('/?menu=exit-dialog');
  await page.evaluate('document.fonts.ready.then(() => true)');
  await page.getByRole('button', { name: 'Forfeit and leave' }).hover();
  await page.waitForTimeout(700);
  await page.screenshot({ path: join(OUT, 'screen-exit-hover.png') });
});

for (const size of [
  { width: 1024, height: 640 },
  { width: 800, height: 500 },
  { width: 1920, height: 1080 },
]) {
  for (const id of [
    'menu-guest',
    'queue-found',
    'queue-drawing',
    'menu-bot',
    'invite-joined',
  ] as const) {
    test(`shot of the screen ${id} at ${String(size.width)}x${String(size.height)}`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      await page.goto(`/?menu=${id}`);
      await expect(page.locator('.front .backdrop[data-map="ready"]')).toBeVisible();
      await page.screenshot({
        path: join(OUT, `screen-${id}-${String(size.width)}x${String(size.height)}.png`),
      });
    });
  }
}

// The progress cells of an own city (#439): `?scene=progress` has queues and builds in every state; a click on
// the capital selects it (a frozen scene only selects), and its queue shows the free slot as a dashed cell.
// `progress-selected.png`, the map alone.
test('shot of the progress cells with a selected city', async ({ page }) => {
  await page.goto('/?scene=progress');
  await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '2400');
  await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
  await page.mouse.click(118, 520);
  await page.mouse.move(5, 5);
  await page.waitForTimeout(500);
  await page.addStyleTag({ content: '.hud { display: none !important; }' });
  await page.locator('canvas').screenshot({ path: join(OUT, 'progress-selected.png') });
});

// The own capital in danger (#1089, ui-style 92): `capital-<scene>-gray.png`, `capital-<scene>-2x.png` at the
// top of a beat, `capital-phone.png`; the strips of its movements are below.
async function openCapital(page: Page, scene: string, tick: number, query = ''): Promise<void> {
  await page.goto(`/?scene=capital_${scene}${query}`);
  const canvas = page.locator('.game-canvas');
  await expect(canvas).toHaveAttribute('data-tick', String(tick));
  await expect(canvas).not.toHaveAttribute('data-background', 'pending');
  await page.mouse.move(5, 5);
}
const CAPITAL_SHOTS = [
  ['coming', 2470],
  ['fight', 2590],
  ['edge', 2590],
  ['far', 2590],
] as const;
for (const [scene, tick] of CAPITAL_SHOTS) {
  test(`shot of the capital in danger in grey: ${scene}`, async ({ page }) => {
    await openCapital(page, scene, tick);
    await page.addStyleTag({ content: 'html { filter: grayscale(1); }' });
    await page.screenshot({ path: join(OUT, `capital-${scene}-gray.png`) });
  });
}
test('shot of the capital in danger on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await openCapital(page, 'edge', 2590);
  await page.screenshot({ path: join(OUT, 'capital-phone.png') });
});
test.describe('the capital in danger at ratio 2', () => {
  test.use({ deviceScaleFactor: 2 });
  for (const [scene, tick] of CAPITAL_SHOTS) {
    test(`shot of the capital in danger at ratio 2: ${scene}`, async ({ page }) => {
      await openCapital(page, scene, tick, '&beat=1');
      await page.screenshot({ path: join(OUT, `capital-${scene}-2x.png`) });
    });
  }
});

// The recruit stack (#1084, ui-style 87) in the recorded matches of the scenes `recruit_*`, the map alone:
// `recruit-<scene>-gray.png`; `recruit-colour-<id>.png` the part under way in every colour of a player; at
// ratio 2 `recruit-<scene>-2x.png`; `recruit-<scene>-signs.png` without the names and with the capacity of
// every city; `recruit-phone.png`.
const RECRUIT_TICKS = {
  three: 2455,
  full: 2560,
  capital: 2615,
  fight: 2478,
  many: 2716,
  far: 2716,
};
const openRecruit = async (
  page: Page,
  scene: keyof typeof RECRUIT_TICKS,
  { query = '', style = '' } = {},
): Promise<void> => {
  const tick = String(RECRUIT_TICKS[scene]);
  await page.goto(`/?scene=recruit_${scene}&at=${tick}${query}`);
  await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', tick);
  await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
  await page.addStyleTag({ content: `.hud { display: none !important; } ${style}` });
  await page.mouse.move(5, 5);
  await page.waitForTimeout(400);
};
for (const scene of ['three', 'full', 'fight', 'far'] as const) {
  test(`shot of the recruit stack in grey: ${scene}`, async ({ page }) => {
    await openRecruit(page, scene, { style: 'html { filter: grayscale(1); }' });
    await page.screenshot({ path: join(OUT, `recruit-${scene}-gray.png`) });
  });
}
for (const colour of ['lapis', 'minium', 'glacier', 'shell', 'violet', 'madder']) {
  test(`shot of the recruit stack in ${colour}`, async ({ page }) => {
    await openRecruit(page, 'three', { query: `&colour=${colour}` });
    await page.screenshot({ path: join(OUT, `recruit-colour-${colour}.png`) });
  });
}
for (const scene of ['three', 'full', 'capital'] as const) {
  test(`shot of the recruit stack with the other signs: ${scene}`, async ({ page }) => {
    await page.addInitScript(
      `window.localStorage.setItem('sbf.settings', JSON.stringify({ cityNames: false, cityCapacity: true }));`,
    );
    await openRecruit(page, scene);
    await page.screenshot({ path: join(OUT, `recruit-${scene}-signs.png`) });
  });
}
test('shot of the recruit stack on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await openRecruit(page, 'many');
  await page.screenshot({ path: join(OUT, 'recruit-phone.png') });
});
test.describe('the recruit stack at ratio 2', () => {
  test.use({ deviceScaleFactor: 2 });
  for (const scene of ['three', 'full', 'fight', 'many', 'far'] as const) {
    test(`shot of the recruit stack at ratio 2: ${scene}`, async ({ page }) => {
      await openRecruit(page, scene);
      await page.screenshot({ path: join(OUT, `recruit-${scene}-2x.png`) });
    });
  }
});

// The same scene in grey scale at 60% of the map scale (#439): every state of the cells must read without the hue and
// by its pattern at a small size. `progress-gray-60.png`, the map alone.
test('shot of the progress cells in grey scale at 60% scale', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 480 });
  await page.goto('/?scene=progress');
  await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '2400');
  await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
  await page.waitForTimeout(500);
  await page.addStyleTag({
    content: '.hud { display: none !important; } canvas { filter: grayscale(1); }',
  });
  await page.locator('canvas').screenshot({ path: join(OUT, 'progress-gray-60.png') });
});

// The enemy figures of the roads (EF2 "Pointer", #354) in grey scale at 60% of the map scale: the direction (the head),
// the level (the plate, the dashes) and the half memory with its dashed tick must read without the hue.
// `figures-gray-60.png`, the map alone.
test('shot of the enemy figures in grey scale at 60% scale', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 480 });
  await page.goto('/?scene=figures');
  await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '2400');
  await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
  await page.waitForTimeout(500);
  await page.addStyleTag({
    content: '.hud { display: none !important; } canvas { filter: grayscale(1); }',
  });
  await page.locator('canvas').screenshot({ path: join(OUT, 'figures-gray-60.png') });
});

// The planned orders (ODb "Low relief", #519) in grey scale at 60% of the map scale: the double outline and the ring in a ring at the
// tail of the opponent's ribbons, the open dashed ring on their targets, the dot at the tail and the dashed pill of the own ones must
// read without the hue. `intents-gray-60.png`, the map alone (the scene `orders`).
test('shot of the planned orders in grey scale at 60% scale', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 480 });
  await page.goto('/?scene=orders');
  await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '2400');
  await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
  await page.waitForTimeout(500);
  await page.addStyleTag({
    content: '.hud { display: none !important; } canvas { filter: grayscale(1); }',
  });
  await page.locator('canvas').screenshot({ path: join(OUT, 'intents-gray-60.png') });
});

// A planned order (`E` held) to a target the group is too big for (#468, #940): no line, no bonus
// counter, no split offer and no ring (#1100): the short tip alone, `split-plan.png`.
// `?split=2,1&menus` makes the frozen scene answer the `reach` of the selected group with the node 2
// under `split` (the server's answer, DEC-20).
test('shot of a planned order to a target the group is too big for', async ({ page }) => {
  // Node 2 is reached by a part of 1 unit (`?split=<node>,<units>`).
  await page.goto('/?scene=snapshot&split=2,1&menus');
  await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '120');
  await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
  await page.mouse.click(465, 415);
  await page.waitForTimeout(400);
  await page.mouse.move(640, 598);
  await page.mouse.move(641, 599);
  await page.keyboard.down('KeyE');
  await page.mouse.wheel(0, -100);
  await page.waitForTimeout(250);
  await page.mouse.wheel(0, -100);
  await page.waitForTimeout(700);
  await page.screenshot({ path: join(OUT, 'split-plan.png') });
  await page.keyboard.up('KeyE');
});

// A far target only a part of the group gets to (#1004, the owner's screenshot of 2026-11-12: a
// straight line across the map): `?split=7,3,140,0,6` answers the `reach` with Bluff under `split`,
// 3 units fit and their route goes by Stonegate and Wood Hollow in 14 s; the preview follows it with its
// time, `split-route.png` and grey.
test('shot of the route of the part that fits', async ({ page }) => {
  await page.goto('/?scene=economy&menus&split=7,3,140,0,6');
  await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '2400');
  await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
  await page.mouse.click(332, 518);
  await page.waitForTimeout(300);
  await page.mouse.move(485, 160);
  await page.mouse.move(486, 161);
  await page.waitForTimeout(900);
  await page.screenshot({ path: join(OUT, 'split-route.png') });
  await page.addStyleTag({ content: 'html { filter: grayscale(1); }' });
  await page.screenshot({ path: join(OUT, 'split-route-gray.png') });
});

// The cue of `X` with nothing selected (#764), pinned by `?undo` to a frozen scene (it has no server
// to accept an undo), `undo-<name>.png` and grey: `move` (the ring round a group whose order was
// undone), `recruit` (a city).
const UNDO_SHOTS = [
  { name: 'move', param: 'group,9f2c4a7e1b3d5f60' },
  { name: 'recruit', param: 'node,0' },
] as const;

for (const shot of UNDO_SHOTS) {
  test(`shot of the undo cue: ${shot.name}`, async ({ page }) => {
    await page.goto(`/?scene=snapshot&undo=${shot.param}`);
    await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '120');
    await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
    await page.mouse.move(640, 400);
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(OUT, `undo-${shot.name}.png`) });
    await page.addStyleTag({ content: 'html { filter: grayscale(1); }' });
    await page.screenshot({ path: join(OUT, `undo-${shot.name}-gray.png`) });
  });
}

// The UX batch of the 2026-11-05 playtest (#762), `ux-<name>.png` and grey:
// - `hover-city`, `hover-group`: the pointer on the area of an own city, on an own group (scene `snapshot`);
// - `hover-target`: a group selected, the pointer on the area of an enemy city (the target is lit);
// - `split-menu`: `?split=2,1` answers the `reach` with node 2 and the size 1 that fits; a click there
//   opens the split menu at that size ("Split and send");
// - `plan-shift`: scene `economy` (economy v2), a group selected, `E` held over a target (Shift until DEC-48;
//   the name stays): the plan bar stands out;
//   `?reach=7,140,6` answers the `reach` with Bluff by Wood Hollow, so the ghost of the planned order and
//   the bonus counter over Bluff show (#793), and one wheel notch raises the bonus;
// - `cp-hover`, `cp-cut`: `?cp=50` (less than a move) and `?reject=NOT_ENOUGH_CP`: the CP badge is marked
//   over a target, the click leaves the cut-off arrow.
const UX_SHOTS = [
  'hover-city',
  'hover-group',
  'hover-target',
  'split-menu',
  'plan-shift',
  'cp-hover',
  'cp-cut',
] as const;

for (const name of UX_SHOTS) {
  test(`shot of the playtest batch (${name})`, async ({ page }) => {
    const economy = name === 'plan-shift' || name.startsWith('cp-');
    const query = economy
      ? `scene=economy&menus${name.startsWith('cp-') ? '&cp=50&reject=NOT_ENOUGH_CP' : '&reach=7,140,6'}`
      : `scene=snapshot&menus${name.startsWith('split-') ? '&split=2,1' : ''}`;
    await page.goto(`/?${query}`);
    await expect(page.locator('.game-canvas')).toHaveAttribute(
      'data-tick',
      economy ? '2400' : '120',
    );
    await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
    switch (name) {
      case 'hover-city':
        await page.mouse.move(380, 430);
        await page.mouse.move(381, 431);
        break;
      case 'hover-group':
        await page.mouse.move(640, 245);
        await page.mouse.move(641, 246);
        break;
      case 'hover-target':
        await page.mouse.click(640, 245);
        await page.waitForTimeout(300);
        await page.mouse.move(880, 430);
        await page.mouse.move(881, 431);
        break;
      case 'split-menu':
        await page.mouse.click(640, 245);
        await page.waitForTimeout(400);
        await page.mouse.move(640, 598);
        await page.mouse.move(641, 599);
        // The server's answer is in before the click.
        await page.waitForTimeout(700);
        await page.mouse.click(641, 599);
        await page.mouse.move(1000, 700);
        break;
      case 'plan-shift':
        await page.mouse.click(332, 518);
        await page.waitForTimeout(300);
        await page.keyboard.down('KeyE');
        await page.mouse.move(485, 160);
        await page.mouse.move(486, 161);
        await page.mouse.wheel(0, -100);
        break;
      case 'cp-hover':
      case 'cp-cut':
        await page.mouse.click(332, 518);
        await page.waitForTimeout(300);
        await page.mouse.move(485, 160);
        await page.mouse.move(486, 161);
        if (name === 'cp-cut') {
          await page.mouse.click(486, 161);
          await page.mouse.move(1000, 700);
        }
        break;
    }
    await page.waitForTimeout(name === 'cp-cut' ? 600 : 400);
    await page.screenshot({ path: join(OUT, `ux-${name}.png`) });
    await page.addStyleTag({ content: 'html { filter: grayscale(1); }' });
    await page.screenshot({ path: join(OUT, `ux-${name}-gray.png`) });
    if (name === 'plan-shift') await page.keyboard.up('KeyE');
  });
}

// The frozen scene `snapshot` with `menus`, the own city n1. `?full=1` marks it full (#1106): the
// recruit sector says `City full` (`city-full-menu.png`); `?cp=50` beside it, too few CP
// (`city-poor-menu.png`); a room city with `?reject=NOT_ENOUGH_CP` and R: the CP gauge marked with
// the price of a recruit (#765, B8, `refused-cp.png`). Each menu also in grey scale.
const RECRUIT_SHOTS = [
  ['city-full-menu', 'full=1'],
  ['city-poor-menu', 'cp=50'],
  ['refused-cp', 'reject=NOT_ENOUGH_CP'],
] as const;

for (const [name, query] of RECRUIT_SHOTS) {
  test(`shot of the recruit sector (${name})`, async ({ page }) => {
    await page.goto(`/?scene=snapshot&menus&${query}`);
    await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '120');
    await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
    await page.mouse.click(616, 277);
    await page.mouse.move(5, 5);
    await page.waitForTimeout(400);
    if (name === 'refused-cp') await page.keyboard.press('KeyR');
    await page.waitForTimeout(200);
    await page.screenshot({ path: join(OUT, `${name}.png`) });
    await page.addStyleTag({ content: 'html { filter: grayscale(1); }' });
    await page.screenshot({ path: join(OUT, `${name}-gray.png`) });
  });
}

// The price of a capture (DEC-38, #580): `?capture=2` turns on `capture.charge_cost = 1` and adds a `capture_failed`
// event at node 2 (its toast at the top right). `capture-toast.png` is the whole screen, `capture-toast-gray.png` the same
// in grey scale.
test('shot of the capture_failed toast', async ({ page }) => {
  await page.goto('/?scene=snapshot&capture=2&menus');
  await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '120');
  await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
  await page.waitForTimeout(700);
  await page.screenshot({ path: join(OUT, 'capture-toast.png') });
  await page.addStyleTag({ content: 'html { filter: grayscale(1); }' });
  await page.screenshot({ path: join(OUT, 'capture-toast-gray.png') });
});

// A message about a place takes the camera there (#1004, item 14): the same toast under the
// pointer (`place-toast-hover.png`: the pointer, the lit rules, the underline, and the hint), then
// clicked (`place-toast-click.png`: the camera on node 2); an alert strip of the `overflow` scene
// under the pointer (`place-alert-hover.png`).
test('shot of a toast and an alert that show their place', async ({ page }) => {
  await page.goto('/?scene=snapshot&capture=2&menus');
  await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '120');
  await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
  const toast = page.locator('.toast .go').first();
  await expect(toast).toBeVisible();
  await toast.hover();
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(OUT, 'place-toast-hover.png') });
  await toast.click();
  await page.mouse.move(5, 5);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: join(OUT, 'place-toast-click.png') });
  await page.goto('/?scene=overflow&menus');
  await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '120');
  const strip = page.locator('.strip.go button').first();
  await expect(strip).toBeVisible();
  await strip.hover();
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(OUT, 'place-alert-hover.png') });
});

// The match dialogs (#597). `match-settings.png` (key ?) and `exit.png` (the Exit button), each with a `-gray` twin.
async function openScene(page: import('@playwright/test').Page, scene: string): Promise<void> {
  await page.goto(`/?scene=${scene}&menus`);
  await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
  await page.waitForTimeout(300);
}

async function shootBoth(page: import('@playwright/test').Page, name: string): Promise<void> {
  await page.mouse.move(1000, 700);
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(OUT, `${name}.png`) });
  await page.addStyleTag({ content: 'html { filter: grayscale(1); }' });
  await page.screenshot({ path: join(OUT, `${name}-gray.png`) });
}

test('shot of the settings of a match', async ({ page }) => {
  await openScene(page, 'snapshot_fog');
  await page.keyboard.press('?');
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
  await shootBoth(page, 'match-settings');
});

// The settings with rebound keys (#966): recruit on Y, the planned order on V, terrain on K.
test('shot of the settings of a match with rebound keys', async ({ page }) => {
  await page.addInitScript(
    `window.localStorage.setItem('sbf.keys', JSON.stringify({ recruit: 'KeyY', planned: 'KeyV', terrain: 'KeyK' }));`,
  );
  await openScene(page, 'snapshot_fog');
  await page.keyboard.press('?');
  await expect(page.getByRole('dialog')).toBeVisible();
  await shootBoth(page, 'match-settings-rebound');
});

// A tall window: the whole sheet without scrolling.
test('shot of the whole settings of a match', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await openScene(page, 'snapshot_fog');
  await page.keyboard.press('?');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.screenshot({ path: join(OUT, 'match-settings-tall.png') });
});

test('shot of the forfeit dialog in the match', async ({ page }) => {
  await openScene(page, 'snapshot_fog');
  await page.getByRole('button', { name: 'Exit' }).click();
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await shootBoth(page, 'exit');
});

// The selection and the hover outline beside a badge (#797): Watchpost's group (plains, chevrons
// down) selected, the pointer on Stonegate's group (mountains, chevrons up); the badges are drawn
// over both outlines. `badge-outline-zoom.png` is the strip of both, magnified by the device scale.
test('shot of the outlines over a group with a badge', async ({ page }) => {
  await page.goto('/?scene=badges&menus');
  await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '2400');
  await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
  await page.mouse.click(330, 520);
  await page.waitForTimeout(300);
  await page.mouse.move(116, 516);
  await page.mouse.move(117, 517);
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(OUT, 'badge-outline.png') });
  await page.screenshot({
    path: join(OUT, 'badge-outline-zoom.png'),
    clip: { x: 60, y: 460, width: 340, height: 120 },
  });
});

// The map treatment under zoom (#842, #829 round 2): the Border band and the Ruled veil keep their
// screen pitch in zoom buckets of a power of two, the lines in between fading in towards the next
// bucket, and no stroke thinner than one device pixel. `zoom-<n>.png`: the scene `forts_geo`, the
// map alone, zoomed by the wheel in even steps (about 1.25x a step, from far out to close in), so
// neighbouring frames can be compared for a jump.
test('shot of the map treatment at a run of zooms', async ({ page }) => {
  await page.goto('/?scene=forts_geo');
  await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '1200');
  await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
  await page.addStyleTag({ content: '.hud { display: none !important; }' });
  const box = await page.locator('canvas').boundingBox();
  if (box === null) throw new Error('no canvas');
  await page.mouse.move(box.x + box.width * 0.62, box.y + box.height * 0.55);
  // Far out first (the camera's minimum), then in by about 1.25x a step.
  for (let i = 0; i < 6; i++) {
    await page.mouse.wheel(0, 250);
    await page.waitForTimeout(120);
  }
  await page.waitForTimeout(600);
  for (let step = 0; step < 12; step++) {
    const name = `zoom-${String(step).padStart(2, '0')}.png`;
    await page.locator('canvas').screenshot({ path: join(OUT, name) });
    await page.mouse.wheel(0, -112);
    await page.waitForTimeout(700);
  }
});

// The Engraved pieces close up (#847): the scene `economy` (economy v2) zoomed in on Watchpost and
// Forkway: the helmets, the city bodies and rings, the warehouse lozenges, the towers on the ring and
// the Crown arc of the factory Forkway is paying for (`pieces-close.png`; `pieces-gray.png` in grey
// scale; `pieces-far.png` zoomed out: the towers keep their screen size).
test('shot of the Engraved pieces close up', async ({ page }) => {
  await page.goto('/?scene=economy');
  await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '2400');
  await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
  await page.addStyleTag({ content: '.hud { display: none !important; }' });
  await page.mouse.move(430, 520);
  for (let i = 0; i < 4; i++) {
    await page.mouse.wheel(0, -112);
    await page.waitForTimeout(150);
  }
  await page.waitForTimeout(800);
  await page.locator('canvas').screenshot({ path: join(OUT, 'pieces-close.png') });
  await page.addStyleTag({ content: 'html { filter: grayscale(1); }' });
  await page.locator('canvas').screenshot({ path: join(OUT, 'pieces-gray.png') });
  await page.addStyleTag({ content: 'html { filter: none; }' });
  for (let i = 0; i < 8; i++) {
    await page.mouse.wheel(0, 250);
    await page.waitForTimeout(120);
  }
  await page.waitForTimeout(800);
  await page.locator('canvas').screenshot({ path: join(OUT, 'pieces-far.png') });
});

// The motion of a fight (#1077, motion.md section 7): the films of the scenes `fight_*` go on from a tick
// under a clock the test holds, so everything that moves stands where it is that long after it:
// `strip-<name>-<ticks>.png`, the map round the fight alone. The contact, one exchange (a cancelled pair, then
// a shot that kills), each ending; `-still`: with less motion.
interface Strip {
  readonly name: string;
  readonly scene: string;
  readonly from: number;
  readonly ticks: readonly number[];
  readonly still?: boolean;
  /** The part of the screen; the middle of it when not said. */
  readonly clip?: { x: number; y: number; width: number; height: number };
}
const STRIPS: readonly Strip[] = [
  { name: 'contact', scene: 'fight_plains', from: 2433, ticks: [0, 1, 2, 4, 7, 10, 14] },
  { name: 'exchange', scene: 'fight_plains', from: 2448, ticks: [0, 4, 6, 8, 10, 13, 18] },
  { name: 'taken', scene: 'fight_won', from: 2493, ticks: [4, 7, 10, 13, 15, 19, 21, 24, 32] },
  { name: 'held', scene: 'fight_held', from: 2499, ticks: [2, 5, 8, 11, 14, 17, 22] },
  { name: 'bounce', scene: 'fight_bounce', from: 2499, ticks: [2, 5, 8, 11, 14, 17, 22] },
  { name: 'unpaid', scene: 'fight_unpaid', from: 2478, ticks: [6, 11, 15, 18, 22, 25, 30] },
  { name: 'taken-still', scene: 'fight_won', from: 2493, ticks: [4, 10, 15, 24], still: true },
  // The fallen (#1110): the last hit (5), they come (10 to 13.5) and go (55 to 58); a new fight in the
  // province takes its own away at once (34) while those on the road have gone by themselves.
  {
    name: 'fallen',
    scene: 'fallen_city',
    from: 2600,
    ticks: [5, 10, 11, 12, 13, 14, 30, 55, 56, 57, 58],
  },
  { name: 'fallen-again', scene: 'fallen_road', from: 2492, ticks: [9, 14, 30, 33, 34, 35] },
  { name: 'fallen-still', scene: 'fallen_city', from: 2600, ticks: [9, 10, 54, 55], still: true },
  // Who comes to a fight (#1136): it waits at the line (own at 0, the enemy's at 20) and opens (31 and 37).
  {
    name: 'relief',
    scene: 'relief_city',
    from: 2438,
    ticks: [0, 12, 20, 30, 32, 34, 37, 39, 42, 48],
  },
  {
    name: 'relief-round',
    scene: 'fight_two',
    from: 2520,
    ticks: [0, 6, 12, 21, 23, 25, 27, 29, 32],
  },
  { name: 'relief-road', scene: 'relief_road', from: 2424, ticks: [0, 6, 12, 16, 19, 24, 27, 32] },
  { name: 'relief-still', scene: 'relief_city', from: 2438, ticks: [0, 20, 32, 42], still: true },
  // A bounce (#1160): the arrow grows and fades until home, on a short road (40 ticks; own), a usual one (59;
  // the enemy's) and the longest of the pool maps (163; both sides).
  {
    name: 'bounce-short',
    scene: 'bounce_short',
    from: 2424,
    ticks: [0, 4, 6, 8, 10, 12, 16, 20, 24, 28],
    clip: { x: 500, y: 300, width: 280, height: 200 },
  },
  {
    name: 'bounce-usual',
    scene: 'bounce_near',
    from: 2424,
    ticks: [0, 4, 6, 8, 10, 16, 24, 32, 40, 48],
  },
  // The thrown back enemy goes over from its helmet to its figure near the border point, 3.9 to 5.5 s after
  // the fight: it goes on as it was, without the sign of one that came out of the fog.
  {
    name: 'bounce-handover',
    scene: 'bounce_near',
    from: 2424,
    ticks: [31, 34, 37, 39, 41, 43, 45, 47],
  },
  {
    name: 'bounce-long',
    scene: 'bounce_longest',
    from: 2424,
    ticks: [0, 4, 6, 8, 10, 40, 75, 110, 145, 156],
  },
  {
    name: 'bounce-still',
    scene: 'bounce_near',
    from: 2424,
    ticks: [0, 4, 6, 24, 40, 48],
    still: true,
  },
  // Recruiting (#1084): a unit part by part and into the city, the next one comes forward; one taken off; a
  // fight comes and goes; the city is lost; the walk to the rally point; with less motion.
  {
    name: 'recruit',
    scene: 'recruit_three',
    from: 2441,
    ticks: [
      1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 21, 23, 25, 27, 28.5, 29, 30, 31, 32, 33, 34, 35, 36,
    ],
  },
  {
    name: 'recruit-cancel',
    scene: 'recruit_lost',
    from: 2415,
    ticks: [2, 3, 4, 5, 6, 30, 31, 32, 34],
  },
  {
    name: 'recruit-held',
    scene: 'recruit_fight',
    from: 2511,
    ticks: [3, 4, 5, 6, 7, 8, 20, 22, 24, 27],
  },
  {
    name: 'recruit-lost',
    scene: 'recruit_lost',
    from: 2522,
    ticks: [2, 4, 8, 12, 16, 18, 20, 22, 24, 30],
  },
  {
    name: 'recruit-walk',
    scene: 'recruit_rally',
    from: 2577,
    ticks: [3, 4, 5, 6, 7, 8, 9, 11, 13, 14, 15],
  },
  {
    name: 'recruit-room',
    scene: 'recruit_full',
    from: 2535,
    ticks: [2, 3, 5, 8, 12, 35, 36, 37, 38, 42],
  },
  {
    name: 'recruit-still',
    scene: 'recruit_three',
    from: 2441,
    ticks: [5, 9, 15, 19, 25, 29, 31],
    still: true,
  },
  // The own capital in danger (#1089): the sign comes (0, 10, 25, 50, 75, 100 % of 320 ms, then the top and the
  // end of a beat), the gaps close when the fight begins, it goes in 160 ms; with less motion; at the edge.
  ...(['capital_coming', 'capital_edge'] as const).flatMap((scene) => {
    const name = scene === 'capital_edge' ? 'capital-edge' : 'capital';
    const clip = { x: 0, y: 60, width: scene === 'capital_edge' ? 200 : 660, height: 660 };
    return [
      { name: `${name}-in`, from: 2439, ticks: [2, 2.3, 2.8, 3.6, 4.4, 5.2, 11, 20], scene, clip },
      {
        name: `${name}-fight`,
        from: 2564,
        ticks: [1.9, 2.3, 2.8, 3.6, 4.4, 5.2, 8, 13],
        scene,
        clip,
      },
      { name: `${name}-out`, from: 2684, ticks: [1.9, 2.4, 2.8, 3.2, 3.6], scene, clip },
      { name: `${name}-still`, from: 2439, ticks: [2, 5, 11, 20], scene, clip, still: true },
    ];
  }),
];
for (const strip of STRIPS) {
  test(`strip of a film: ${strip.name}`, async ({ page }) => {
    test.setTimeout(180_000);
    if (strip.still === true) await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.clock.install();
    await page.goto(`/?scene=${strip.scene}&at=${String(strip.from)}`);
    const canvas = page.locator('.game-canvas');
    await expect(canvas).toHaveAttribute('data-tick', String(strip.from));
    await expect(canvas).not.toHaveAttribute('data-background', 'pending');
    await page.addStyleTag({ content: '.hud { display: none !important; }' });
    await page.mouse.move(5, 5);
    await page.waitForTimeout(400);
    await page.clock.pauseAt(new Date((await page.evaluate(() => Date.now())) + 100));
    await page.locator('body').dispatchEvent('dev-play');
    await page.clock.runFor(20);
    let at = 0;
    for (const tick of strip.ticks) {
      if (tick > at) await page.clock.runFor((tick - at) * 100);
      at = tick;
      const clip = strip.clip ?? { x: 340, y: 200, width: 600, height: 400 };
      await page.screenshot({
        path: join(OUT, `strip-${strip.name}-${String(tick).padStart(2, '0')}.png`),
        clip,
      });
    }
  });
}

// The signs at the screen edge (#1100, ui-style 94): the scenes `edge_*` have their frame above. In grey, in every
// colour of a player, at ratio 2, on a phone, with a city menu open and without the names: `edge-<name>.png`.
const EDGE = async (page: Page, query: string): Promise<void> => {
  await page.goto(`/?scene=${query}`);
  await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', /./);
  await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
  await expect(page.locator('.edge-sign').first()).toBeVisible();
  await page.mouse.move(5, 5);
  await page.waitForTimeout(600);
};
test('shots of the signs at the screen edge', async ({ page }) => {
  test.setTimeout(180_000);
  const shoot = (name: string) => page.screenshot({ path: join(OUT, `edge-${name}.png`) });
  for (const scene of ['edge_war', 'edge_many']) {
    await EDGE(page, scene);
    await page.addStyleTag({ content: 'html { filter: grayscale(1); }' });
    await shoot(`${scene.slice(5)}-gray`);
  }
  for (const colour of ['lapis', 'minium', 'glacier', 'shell', 'violet', 'madder']) {
    await EDGE(page, `edge_war&colour=${colour}`);
    await shoot(`colour-${colour}`);
  }
  await EDGE(page, 'edge_war&menus');
  await page.mouse.click(1129, 425);
  await page.waitForTimeout(500);
  await shoot('menu');
  await page.setViewportSize({ width: 390, height: 780 });
  await EDGE(page, 'edge_war');
  await shoot('phone');
  await EDGE(page, 'edge_many');
  await shoot('phone-many');
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript(
    `window.localStorage.setItem('sbf.settings', JSON.stringify({ cityNames: false, cityCapacity: true }));`,
  );
  await EDGE(page, 'edge_war');
  await shoot('nameless');
});
test.describe('the signs at the screen edge at ratio 2', () => {
  test.use({ deviceScaleFactor: 2 });
  test('shots', async ({ page }) => {
    for (const scene of ['edge_war', 'edge_near']) {
      await EDGE(page, scene);
      await page.screenshot({ path: join(OUT, `edge-${scene.slice(5)}-2x.png`) });
    }
  });
});

// Their movements (motion.md, section 7) under a held clock: `strip-edge-<name>-<ms>.png`, the ms after the snapshot
// `at`. A sign comes, a fight joins it, a plan becomes a fight, a city is taken, a sign goes; `-still`: less motion.
const EDGE_STRIPS = [
  { name: 'comes', scene: 'edge_war', at: 2411, clip: [1130, 300] },
  { name: 'joins', scene: 'edge_beside', at: 2652, clip: [1130, 400] },
  { name: 'fight', scene: 'edge_war', at: 2549, clip: [1130, 300] },
  { name: 'taken', scene: 'edge_war', at: 2598, clip: [1130, 560] },
  { name: 'goes', scene: 'edge_war', at: 2689, clip: [1130, 300] },
  { name: 'top-goes', scene: 'edge_many', at: 2680, clip: [1130, 560] },
  { name: 'fight-still', scene: 'edge_war', at: 2549, clip: [1130, 300], still: true },
] as const;
for (const strip of EDGE_STRIPS) {
  test(`strip of the signs at the screen edge: ${strip.name}`, async ({ page }) => {
    test.setTimeout(180_000);
    if ('still' in strip) await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.clock.install();
    await page.goto(`/?scene=${strip.scene}&at=${String(strip.at - 1)}`);
    const canvas = page.locator('.game-canvas');
    await expect(canvas).toHaveAttribute('data-tick', String(strip.at - 1));
    await expect(canvas).not.toHaveAttribute('data-background', 'pending');
    await page.mouse.move(5, 5);
    await page.waitForTimeout(400);
    await page.clock.pauseAt(new Date((await page.evaluate(() => Date.now())) + 100));
    await page.locator('body').dispatchEvent('dev-play');
    await page.clock.runFor(100);
    let at = 0;
    for (const ms of [16, 64, 112, 160, 224, 320, 448, 900]) {
      await page.clock.runFor(ms - at);
      at = ms;
      const [x, y] = strip.clip;
      await page.screenshot({
        path: join(OUT, `strip-edge-${strip.name}-${String(ms).padStart(4, '0')}.png`),
        clip: { x, y, width: 150, height: 240 },
      });
    }
  });
}

// The node pieces with a group close up (#949: A6 larger provinces, B6 corner ticks): the scene
// `provinces` zoomed in on Freehold (a city) and Flank (a province), the map alone, in grey scale
// too (`-gray`): `corner-idle.png`, `corner-hover.png` (the pointer on Flank's group),
// `corner-select.png` (Freehold's group selected), `corner-close-hover.png`, `corner-close-select.png`
// three notches of zoom more on Flank; and `corner-multi.png`: the scene `group_select` zoomed in, three
// groups selected together with their numbered seals.
test('shot of the node pieces close up with the selection cues', async ({ page }) => {
  await page.goto('/?scene=provinces&menus');
  await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '1200');
  await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
  await page.addStyleTag({ content: '.hud { display: none !important; }' });
  const zoom = async (x: number, y: number, notches: number): Promise<void> => {
    await page.mouse.move(x, y);
    for (let i = 0; i < notches; i++) {
      await page.mouse.wheel(0, -112);
      await page.waitForTimeout(150);
    }
  };
  const shoot = async (name: string) => {
    await page.waitForTimeout(500);
    await page.locator('canvas').screenshot({ path: join(OUT, `corner-${name}.png`) });
    await page.addStyleTag({ content: 'html { filter: grayscale(1); }' });
    await page.locator('canvas').screenshot({ path: join(OUT, `corner-${name}-gray.png`) });
    await page.addStyleTag({ content: 'html { filter: none; }' });
  };
  await zoom(350, 400, 4);
  await page.mouse.move(5, 5);
  await shoot('idle');
  await page.mouse.move(145, 362);
  await page.mouse.move(146, 363);
  await shoot('hover');
  await page.mouse.click(533, 108);
  await page.mouse.move(5, 5);
  await shoot('select');
  await page.keyboard.press('Escape');
  await zoom(145, 362, 3);
  await page.mouse.move(5, 5);
  await page.mouse.move(146, 363);
  await shoot('close-hover');
  await page.mouse.click(146, 363);
  await page.mouse.move(5, 5);
  await shoot('close-select');
});

test('shot of the groups selected together close up', async ({ page }) => {
  await page.goto('/?scene=group_select&menus');
  await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '2400');
  await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
  await page.addStyleTag({ content: '.hud { display: none !important; }' });
  await page.mouse.move(420, 300);
  for (let i = 0; i < 4; i++) {
    await page.mouse.wheel(0, -112);
    await page.waitForTimeout(150);
  }
  await page.mouse.move(5, 5);
  await page.waitForTimeout(900);
  await page.locator('canvas').screenshot({ path: join(OUT, 'corner-multi.png') });
  await page.addStyleTag({ content: 'html { filter: grayscale(1); }' });
  await page.locator('canvas').screenshot({ path: join(OUT, 'corner-multi-gray.png') });
});

// A unit standing in a province on the menu picture (#949: it keeps the share of its width the match
// gives a small group there), three times magnified: `screen-province-<s>.png`, a crop of the capture
// loop of the main menu at seconds of its clock (a unit stands in the province Summermoor's neighbour,
// first alone, then with the next capture's group on the way).
test.describe('the menu picture close up', () => {
  test.use({ deviceScaleFactor: 3 });
  for (const at of ['19.6', '21.4']) {
    test(`shot of a unit in a province on the menu picture at ${at} s`, async ({ page }) => {
      await page.goto(`/?menu=menu-guest&bt=${at}`);
      await expect(page.locator('.front .backdrop[data-map="ready"]')).toBeVisible();
      await page.mouse.move(1000, 700);
      await page.screenshot({
        path: join(OUT, `screen-province-${at}.png`),
        clip: { x: 800, y: 500, width: 160, height: 110 },
      });
    });
  }
});

// The plain signs of the three ways (#968, ui-style 74, D): the way picker with each way chosen in
// turn and the pointer over a way that is not chosen (the hollow marker), cropped to the picker:
// `ways-<chosen>.png`, `ways-<chosen>-hover-<hovered>.png` and its grey scale `-gray.png`.
for (const [chosen, hovered] of [
  ['match', 'friend'],
  ['bot', 'match'],
  ['friend', 'bot'],
] as const) {
  test(`shot of the way picker (${chosen} chosen, ${hovered} hovered)`, async ({ page }) => {
    await page.goto('/?menu=menu-guest');
    await expect(page.locator('.front .backdrop[data-map="ready"]').first()).toBeVisible();
    await page.evaluate('document.fonts.ready.then(() => true)');
    const names = { match: 'Find a match', bot: 'Play a bot', friend: 'Invite a friend' };
    const seat = (way: keyof typeof names) =>
      page.getByRole('radio', { name: names[way], exact: true });
    await seat(chosen).click();
    await page.mouse.move(5, 5);
    await page.waitForTimeout(700);
    const picker = page.locator('.front.play .mode');
    await picker.screenshot({ path: join(OUT, `ways-${chosen}.png`) });
    await seat(hovered).hover();
    await page.waitForTimeout(700);
    await picker.screenshot({ path: join(OUT, `ways-${chosen}-hover-${hovered}.png`) });
    await page.addStyleTag({ content: 'html { filter: grayscale(1); }' });
    await picker.screenshot({ path: join(OUT, `ways-${chosen}-hover-${hovered}-gray.png`) });
  });
}

// The intro banner of a match with the Star rule (#968, ui-style 74, D): the frozen scene
// `snapshot` with `?banner` keeps it up (in a match it is gone after three seconds): `banner.png`
// is the whole screen, `banner-crop.png` the banner alone, `banner-gray.png` the grey scale.
test('shot of the intro banner of a match', async ({ page }) => {
  await page.goto('/?scene=snapshot&banner');
  await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '120');
  await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
  await page.evaluate('document.fonts.ready.then(() => true)');
  await page.mouse.move(5, 5);
  await page.waitForTimeout(600);
  await expect(page.locator('.banner')).toBeVisible();
  await page.screenshot({ path: join(OUT, 'banner.png') });
  await page.locator('.banner').screenshot({ path: join(OUT, 'banner-crop.png') });
  await page.addStyleTag({ content: 'html { filter: grayscale(1); }' });
  await page.screenshot({ path: join(OUT, 'banner-gray.png') });
});

// The match clock in the top bar (#1005, T3 "Cartouche"): `clock-<state>-<dpr>x.png` is the right
// part of the bar (the clock and the buttons) at device pixel ratios 1 and 2 on the frozen scene
// `rally_due` with the time left pinned (`?clock=<seconds>`); a pause is the status scene
// `paused-you`. `clock-bar-<state>.png` is the whole bar at ratio 1, `-gray` the grey scale. The
// beat of the last minute is held near its peak (`clock-last-beat-<dpr>x.png`).
const CLOCK_STATES = [
  { id: 'normal', query: 'clock=664' },
  { id: 'ten', query: 'clock=600' },
  { id: 'nine', query: 'clock=599' },
  { id: 'minute', query: 'clock=60' },
  { id: 'last', query: 'clock=59' },
  { id: 'end', query: 'clock=0' },
  { id: 'paused', query: 'clock=463&status=paused-you' },
  // The CP at the cap: the gauge's own framed cap beside the clock's cartouche (two signs).
  { id: 'cap', query: 'clock=664&cp=500' },
] as const;
for (const dpr of [1, 2]) {
  test.describe(`the match clock at ratio ${String(dpr)}`, () => {
    test.use({ deviceScaleFactor: dpr, viewport: { width: 1280, height: 720 } });
    for (const state of CLOCK_STATES) {
      test(`shot of the match clock ${state.id} at ratio ${String(dpr)}`, async ({ page }) => {
        await page.goto(`/?scene=rally_due&${state.query}`);
        await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '2580');
        await page.evaluate('document.fonts.ready.then(() => true)');
        await page.mouse.move(5, 300);
        // Every animation of the bar held at its end (the beat below at its peak).
        await page.evaluate(
          'document.getAnimations().forEach((a) => { a.pause(); a.currentTime = 10000; })',
        );
        const bar = page.locator('header.bar');
        const box = await bar.boundingBox();
        if (box === null) throw new Error('no top bar');
        const clip = { x: box.x + box.width - 330, y: box.y, width: 330, height: 60 };
        await page.screenshot({ path: join(OUT, `clock-${state.id}-${String(dpr)}x.png`), clip });
        if (state.id === 'last') {
          await page.evaluate(
            'document.getAnimations().forEach((a) => { a.pause(); a.currentTime = 130; })',
          );
          await page.screenshot({ path: join(OUT, `clock-last-beat-${String(dpr)}x.png`), clip });
        }
        if (dpr === 1) {
          await bar.screenshot({ path: join(OUT, `clock-bar-${state.id}.png`) });
          // The narrowest bar the client lays out without hiding the clock.
          await page.setViewportSize({ width: 960, height: 600 });
          await bar.screenshot({ path: join(OUT, `clock-bar-${state.id}-960.png`) });
          await page.setViewportSize({ width: 1280, height: 720 });
          await page.addStyleTag({ content: 'header.bar { filter: grayscale(1); }' });
          await page.screenshot({ path: join(OUT, `clock-${state.id}-gray.png`), clip });
        }
      });
    }
  });
}

// The supply rail under the stance chip (#1067, variant D moved under the chip): the top bar of the
// scene `stances` (War, a quarter of the capital's period) at the widths of #1069 (`supply-rail-<w>`,
// the left of the bar twice as large in `supply-rail-<w>-2x`), as a reconnect leaves it
// (`supply-rail-stale-<w>`), and played (`?play=supply`): 3 s before the charge, the charge made
// (every animation of the bar held at a moment), another factory's charge, and the change to Economy.
const RAIL_SIZES = [
  { width: 1920, height: 1080 },
  { width: 1280, height: 800 },
  { width: 960, height: 720 },
  { width: 820, height: 700 },
  { width: 560, height: 700 },
] as const;
const railClip = async (page: import('@playwright/test').Page, width = 420) => {
  const box = await page.locator('header.bar').boundingBox();
  if (box === null) throw new Error('no top bar');
  return { x: box.x, y: box.y, width: Math.min(width, box.width), height: 62 };
};
test.describe('the supply rail', () => {
  test.use({ deviceScaleFactor: 2 });
  for (const size of RAIL_SIZES) {
    test(`shot of the supply rail at ${String(size.width)}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/?scene=stances');
      await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '2400');
      await page.evaluate('document.fonts.ready.then(() => true)');
      await page.mouse.move(5, 300);
      await page
        .locator('header.bar')
        .screenshot({ path: join(OUT, `supply-rail-${String(size.width)}.png`) });
      await page.screenshot({
        path: join(OUT, `supply-rail-${String(size.width)}-2x.png`),
        clip: await railClip(page),
      });
      if (size.width === 1280) {
        await page.screenshot({ path: join(OUT, 'supply-rail-1280-screen.png') });
        await page.addStyleTag({ content: 'header.bar { filter: grayscale(1); }' });
        await page.screenshot({
          path: join(OUT, 'supply-rail-1280-gray.png'),
          clip: await railClip(page),
        });
      }
    });
  }
  for (const width of [1280, 820]) {
    test(`shot of the supply rail after a reconnect at ${String(width)}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 720 });
      await page.goto('/?scene=stances&stale');
      await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '2400');
      await page.evaluate('document.fonts.ready.then(() => true)');
      await page.mouse.move(5, 300);
      await page.screenshot({
        path: join(OUT, `supply-rail-stale-${String(width)}.png`),
        clip: await railClip(page),
      });
    });
  }
  test('shot of the supply rail marked by a hint', async ({ page }) => {
    // The hint of full warehouses marks the stance piece: its ring takes the chip, the rail and
    // the lozenge in (`supply-rail-hint.png`).
    await page.goto('/?scene=stances&hint=H3');
    await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '2400');
    await page.evaluate('document.fonts.ready.then(() => true)');
    await page.mouse.move(5, 300);
    await page.waitForTimeout(600);
    await page.screenshot({
      path: join(OUT, 'supply-rail-hint.png'),
      clip: { x: 0, y: 0, width: 520, height: 140 },
    });
  });
  for (const less of [false, true]) {
    test(`shot of the supply rail played${less ? ' with less motion' : ''}`, async ({ page }) => {
      if (less) await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto('/?scene=stances&play=supply');
      await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '2400');
      await page.evaluate('document.fonts.ready.then(() => true)');
      await page.mouse.move(5, 300);
      const tag = less ? '-less' : '';
      // One step of `supplyPlay` at a time (`dev-step`); the animations of `selector` held at `ms`,
      // every other one at its end.
      const step = async (n: number): Promise<void> => {
        await page.evaluate(
          `window.dispatchEvent(new CustomEvent('dev-step', { detail: ${String(n)} }))`,
        );
        await page.waitForTimeout(150);
      };
      const hold = async (name: string, selector: string, ms: number): Promise<void> => {
        await page.evaluate(`document.getAnimations().forEach((a) => {
          a.pause();
          const el = a.effect && a.effect.target;
          a.currentTime = el && el.closest(${JSON.stringify(selector)}) ? ${String(ms)} : 100000;
        })`);
        await page.screenshot({
          path: join(OUT, `supply-rail${tag}-${name}.png`),
          clip: await railClip(page),
        });
      };
      await step(0);
      await hold('ready', 'none', 0);
      await step(1);
      for (const ms of less ? [500] : [60, 200, 450, 900]) {
        await hold(`made-${String(ms)}`, '.sloz', ms);
      }
      await step(2);
      for (const ms of less ? [500] : [150, 450]) {
        await hold(`factory-${String(ms)}`, '.factories', ms);
      }
      await step(3);
      await hold('economy', 'none', 0);
    });
  }
});

// The menus and tips at the pointer at the interface scale over the map (ui-style 67):
// `scale-<name>-<percent>.png`. The scale is set with the menu open, as the player's setting would
// change it, and the hits are checked against the drawn sectors, just inside and outside each edge.
const SCALED = [
  { name: 'city', scene: 'snapshot_fog', tick: 300, clicks: [[335, 360]] },
  { name: 'city-edge', scene: 'group_order', tick: 2400, clicks: [[120, 519]] },
  {
    name: 'group',
    scene: 'snapshot_fog',
    tick: 300,
    clicks: [
      [335, 430],
      [335, 430],
    ],
  },
  { name: 'stack', scene: 'snapshot_clash', tick: 400, clicks: [[535, 418]] },
  { name: 'stance', scene: 'stances', tick: 2400, key: 'KeyQ' },
  { name: 'split', scene: 'snapshot_fog', tick: 300, clicks: [[335, 430]], key: 'KeyS' },
] as const;

// Run in the page (no DOM types here): the sectors whose picture lies at a point of the ring, and the
// one the menu lights there, for points just inside each edge of every sector and past the ring.
const HIT_PROBE = `(() => {
  const svg = document.querySelector('.radial svg[role="menu"]');
  const frame = svg.querySelector('circle.frame:not(.hole)').getBoundingClientRect();
  const hole = svg.querySelector('circle.frame.hole').getBoundingClientRect();
  const scale = Number(document.querySelector('.radial').style.zoom);
  const cx = frame.x + frame.width / 2;
  const cy = frame.y + frame.height / 2;
  const outer = frame.width / 2 - 4 * scale;
  const inner = hole.width / 2 + 3 * scale;
  const points = [];
  for (const r of [inner - 2, inner + 2, outer - 2, outer + 2]) {
    // Never exactly on an edge between two sectors (those are whole degrees).
    for (let a = 2.5; a < 360; a += 4) {
      const t = (a * Math.PI) / 180;
      points.push([cx + r * Math.cos(t), cy + r * Math.sin(t)]);
    }
  }
  return points;
})()`;

const UNDER = (x: number, y: number): string => `(() => {
  const svg = document.querySelector('.radial svg[role="menu"]');
  const at = new DOMPoint(${String(x)}, ${String(y)});
  const drawn = [...svg.querySelectorAll('.sector')].find((g) => {
    const plate = g.querySelector('.plate');
    return plate.isPointInFill(at.matrixTransform(plate.getScreenCTM().inverse()));
  });
  return drawn && !drawn.matches('.disabled, .locked') ? drawn.dataset.coachMenu : null;
})()`;

// The places of the clicks are those of the default window (1280x800): a menu is opened there,
// and the window shrinks under it.
async function openMenu(page: Page, menu: (typeof SCALED)[number]): Promise<void> {
  // No opening animation: a frame of a slow machine would catch the menu half grown.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/?scene=${menu.scene}&menus`);
  await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', String(menu.tick));
  await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
  for (const [x, y] of 'clicks' in menu ? menu.clicks : []) {
    await page.mouse.click(x, y);
    await page.waitForTimeout(300);
  }
  if ('key' in menu) {
    // A tap keeps the menu open (a hold chooses on release).
    await page.keyboard.press(menu.key);
  }
  await page.mouse.move(1200, 750);
  await expect(page.locator('.radial')).toBeVisible();
}

for (const menu of SCALED) {
  for (const scale of [100, 125, 150]) {
    test(`shot of the ${menu.name} menu at the interface scale ${String(scale)}`, async ({
      page,
    }) => {
      // Hundreds of hit probes, each a round trip to a page drawing without a GPU.
      test.slow();
      await openMenu(page, menu);
      await page.setViewportSize({ width: 1280, height: 720 });
      await page.evaluate(
        `import('/src/app/settingsState.svelte.ts').then((m) => m.settings.set({ scale: ${String(scale)} }))`,
      );
      await page.waitForTimeout(700);
      await expect(page.locator('.radial')).toBeVisible();
      await page.screenshot({ path: join(OUT, `scale-${menu.name}-${String(scale)}.png`) });
      // Nothing of the menu is cut by the window.
      const box = await page.locator('.radial svg').first().boundingBox();
      if (box === null) throw new Error('no menu');
      expect(box.x).toBeGreaterThanOrEqual(-1);
      expect(box.y).toBeGreaterThanOrEqual(-1);
      expect(box.x + box.width).toBeLessThanOrEqual(1281);
      expect(box.y + box.height).toBeLessThanOrEqual(721);
      if (menu.name === 'split') return;
      const points = await page.evaluate<[number, number][]>(HIT_PROBE);
      for (const [x, y] of points) {
        await page.mouse.move(x, y);
        const lit = await page.evaluate(
          `document.querySelector('.radial .sector.hover')?.dataset.coachMenu ?? null`,
        );
        expect(lit, `at ${x.toFixed(1)}, ${y.toFixed(1)}`).toBe(await page.evaluate(UNDER(x, y)));
      }
    });
  }
  test(`shot of the ${menu.name} menu in a small window`, async ({ page }) => {
    await page.addInitScript(
      `window.localStorage.setItem('sbf.settings', JSON.stringify({ scale: 150 }));`,
    );
    await openMenu(page, menu);
    await page.setViewportSize({ width: 960, height: 600 });
    await page.waitForTimeout(800);
    await page.screenshot({ path: join(OUT, `scale-${menu.name}-960.png`) });
  });
}

for (const scale of [100, 150]) {
  test(`shot of the tips at the interface scale ${String(scale)}`, async ({ page }) => {
    await page.goto('/?scene=economy&menus');
    await expect(page.locator('.game-canvas')).toHaveAttribute('data-tick', '2400');
    await expect(page.locator('.game-canvas')).not.toHaveAttribute('data-background', 'pending');
    // The group of Watchhouse; the scale changes under the resting pointer.
    await page.mouse.move(556, 327);
    await page.mouse.move(557, 328);
    await expect(page.locator('[role="tooltip"]')).toBeVisible();
    await page.evaluate(
      `import('/src/app/settingsState.svelte.ts').then((m) => m.settings.set({ scale: ${String(scale)} }))`,
    );
    await page.waitForTimeout(900);
    await page.screenshot({ path: join(OUT, `scale-tip-${String(scale)}.png`) });
  });
}
