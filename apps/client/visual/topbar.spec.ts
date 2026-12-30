import { expect, test, type Page } from '@playwright/test';
import { SETTINGS_STORAGE_KEY } from '../src/app/settings.ts';
import { KEYS_STORAGE_KEY } from '../src/app/keyBindings.ts';

// The pieces of the top bar never touch each other in a desktop window (900 to 1920 px wide, the
// interface at 100, 125 and 150 %), with the widest values the bar can show: the boxes are measured,
// no picture is taken. A match, a tutorial chapter (the same bar with fewer pieces) and a replay.

const WIDTHS = [
  900, 920, 940, 960, 961, 980, 1000, 1040, 1100, 1150, 1199, 1200, 1280, 1366, 1440, 1600, 1920,
];
const SCALES = [100, 125, 150];
/** The least room between two pieces, px of the window. */
const GAP = 4;

interface Box {
  readonly name: string;
  readonly left: number;
  readonly right: number;
}

// The code the page runs is written as text: `visual/` is checked without the DOM types.
const BOXES = `(selectors) => {
  const found = [];
  for (const selector of selectors) {
    for (const [i, piece] of [...document.querySelectorAll(selector)].entries()) {
      let left = Infinity;
      let right = -Infinity;
      for (const el of [piece, ...piece.querySelectorAll('*')]) {
        const box = el.getBoundingClientRect();
        if (box.width === 0 || el.closest('[visibility="hidden"]') !== null) continue;
        if (getComputedStyle(el).display === 'none') continue;
        left = Math.min(left, box.left);
        right = Math.max(right, box.right);
      }
      if (left <= right) found.push({ name: selector + ' ' + String(i), left, right });
    }
  }
  return found.sort((a, b) => a.left - b.left);
}`;

/** The boxes of the pieces the bar shows, each with everything it draws, from left to right. */
function boxes(page: Page, pieces: readonly string[]): Promise<Box[]> {
  return page.evaluate<Box[]>(`(${BOXES})(${JSON.stringify(pieces)})`);
}

/** Every pair of neighbours that touches and every piece outside the window, in words. */
function faults(found: readonly Box[], width: number): string[] {
  const out: string[] = [];
  found.forEach((box, i) => {
    const next = found[i + 1];
    if (box.left < 0 || box.right > width) out.push(`${box.name} leaves the window`);
    if (next !== undefined && next.left - box.right < GAP) {
      out.push(`${box.name} and ${next.name}: ${(next.left - box.right).toFixed(1)} px`);
    }
  });
  return out;
}

/** Gives the window `width` and lets the page lay itself out for it. */
async function resize(page: Page, width: number): Promise<void> {
  await page.setViewportSize({ width, height: 800 });
  await page.evaluate(
    'new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))',
  );
}

/** Writes `text` into every element of `selector`: a frozen scene gets no new snapshot. */
async function write(page: Page, selector: string, text: string): Promise<void> {
  await page.evaluate(
    `for (const el of document.querySelectorAll(${JSON.stringify(selector)})) el.textContent = ${JSON.stringify(text)};`,
  );
}

/** Stores the settings (and the keys) of the player before the page reads them. */
async function remember(page: Page, values: Record<string, unknown>): Promise<void> {
  const writes = Object.entries(values).map(
    ([key, value]) =>
      `window.localStorage.setItem(${JSON.stringify(key)}, ${JSON.stringify(JSON.stringify(value))});`,
  );
  await page.addInitScript({ content: writes.join('\n') });
}

const BAR = '.hud header.bar';
const MATCH_PIECES = ['.cp', '.factories', '.stance', '.score', '.timer', '.right > button'].map(
  (piece) => `${BAR} ${piece}`,
);

const MATCHES = [
  // The CP at 4.5 of 5, the stance on the key with a long name, a private match with its pause.
  { name: 'a match', url: '/?scene=stances&cp=450&pause' },
  { name: 'a match in the last minute', url: '/?scene=stances&cp=450&pause&clock=30' },
  // A tutorial chapter: the same bar, the pieces its beat shows.
  { name: 'a chapter', url: '/?scene=stances&cp=450&gate=cp,factories,stance,vp' },
];

for (const scale of SCALES) {
  for (const match of MATCHES) {
    test(`${match.name} at ${String(scale)} %: no piece of the top bar touches another`, async ({
      page,
    }) => {
      test.setTimeout(180_000);
      await remember(page, {
        [SETTINGS_STORAGE_KEY]: { scale },
        [KEYS_STORAGE_KEY]: { stance: 'NumpadSubtract' },
      });
      const found: string[] = [];
      await page.goto(match.url);
      await expect(page.locator(`${BAR} .stance`)).toBeVisible();
      // The widest values: every factory of the max, a VP total of three digits and its gain.
      await write(page, `${BAR} .factories .num`, '3/3');
      await write(page, `${BAR} .score .vp`, '999');
      await write(page, `${BAR} .score .gain`, '+36');
      for (const width of WIDTHS) {
        await resize(page, width);
        const bar = await boxes(page, MATCH_PIECES);
        found.push(...faults(bar, width).map((fault) => `${String(width)} px: ${fault}`));
        // The score stays in the middle, unless a neighbour has pushed it to the least room.
        const at = bar.findIndex((box) => box.name.startsWith(`${BAR} .score`));
        const score = bar[at];
        if (score === undefined) continue;
        const off = (score.left + score.right) / 2 - width / 2;
        const side = off > 0 ? bar[at - 1] : bar[at + 1];
        const room =
          side === undefined
            ? Infinity
            : off > 0
              ? score.left - side.right
              : side.left - score.right;
        if (Math.abs(off) > 20 && room > 24) {
          found.push(`${String(width)} px: the score is ${off.toFixed(0)} px off the middle`);
        }
      }
      expect(found).toEqual([]);
    });
  }

  test(`a replay at ${String(scale)} %: no piece of the top bar touches another`, async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await remember(page, { [SETTINGS_STORAGE_KEY]: { scale } });
    await page.goto('/?replay=dev');
    const bar = page.locator('.viewer header.bar');
    await expect(bar).toBeVisible();
    // The longest nicks (16 of the widest letter) and VP of three digits.
    await write(page, '.viewer header.bar .nick', 'W'.repeat(16));
    await write(page, '.viewer header.bar .seg button:not(.fog)', 'W'.repeat(16));
    await write(page, '.viewer header.bar .vp', '999');
    const found: string[] = [];
    for (const width of WIDTHS) {
      await resize(page, width);
      const pieces = await boxes(
        page,
        ['.back', '.score', '.view'].map((piece) => `.viewer header.bar ${piece}`),
      );
      found.push(...faults(pieces, width).map((fault) => `${String(width)} px: ${fault}`));
    }
    expect(found).toEqual([]);
  });
}
