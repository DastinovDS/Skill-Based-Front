import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { Chapter, ChapterId, Mark } from '../../apps/client/src/protocol.gen.ts';

// The page's hook `window.cardRects` (its type).
import type {} from '../../apps/client/src/tutorial/cardRects.ts';

/** The sizes of the window every card is checked at (#1092), CSS px. */
export const WINDOWS = [
  { width: 960, height: 600 },
  { width: 1280, height: 720 },
  { width: 1920, height: 1080 },
] as const;

/** The sizes the cards are checked at with the interface scale 150 % (#1173): it fits the second, the first takes 140 %. */
export const LARGE_WINDOWS = [WINDOWS[1], WINDOWS[2]] as const;

/** A card that has found its place is watched for so long, ms (and for three frames at least). */
const WATCH_MS = 300;

/** Every step of a chapter is looked at, also after one that failed. */
const soft = expect.configure({ soft: true });

/** What a card must never cover, by the names of the interface. Not the list the client uses. */
const INTERFACE = [
  '.hud .bar',
  '.hud .strip',
  '.hud .toast',
  '.hud .edge-sign',
  '.hud .card',
  '.hud .legend',
  '.hud .banner',
  '.hud .split',
  '.radial svg[role="menu"]',
  '.tip .plate',
  '.dock > *',
  'footer',
];

/** A chapter played by its cards: the clicks a player makes, and what the card may not cover. */
export class ChapterPlay {
  readonly file: Chapter;
  readonly page: Page;
  readonly windows: readonly { width: number; height: number }[];
  /** `chapter.beat` of every card seen, in order. */
  readonly seen: string[] = [];

  constructor(
    page: Page,
    chapter: ChapterId,
    windows: readonly { width: number; height: number }[] = WINDOWS,
  ) {
    this.page = page;
    this.windows = windows;
    const path = new URL(`../../tutorial/chapters/${chapter}.json`, import.meta.url);
    this.file = JSON.parse(readFileSync(path, 'utf8')) as Chapter;
  }

  /** The card of beat `id` is on screen and stands. */
  async card(id: string, timeout = 60_000): Promise<void> {
    const key = `tutorial.${this.file.id}.${id}`;
    await expect(this.page.locator('.coach .plate.placed')).toHaveAttribute('data-card', key, {
      timeout,
    });
    this.seen.push(id);
  }

  /** The middle of a place on the page. */
  async at(name: string): Promise<{ x: number; y: number }> {
    const found = await this.page.evaluate(
      async ({ map, name }) => {
        const file = (await (await fetch(`/api/maps/${map}`)).json()) as {
          nodes: { id: number; name: string }[];
        };
        const node = file.nodes.find((n) => n.name === name);
        return node === undefined ? null : (window.cardRects?.middle(node.id) ?? null);
      },
      { map: this.file.map, name },
    );
    if (found === null) throw new Error(`${name} is not on the map`);
    return found;
  }

  async click(name: string): Promise<void> {
    const { x, y } = await this.at(name);
    await this.page.mouse.click(x, y);
  }

  /** The group standing in `from` is selected (its click of the card is done). */
  async select(from: string): Promise<void> {
    await this.click(from);
    await expect(this.page.locator('.hud')).toHaveAttribute('data-selection', /^group:/);
  }

  async march(from: string, to: string): Promise<void> {
    await this.select(from);
    await this.click(to);
  }

  /** Opens the menu of `city`: a click in its land, beside the helmet of a group standing there. */
  async menu(city: string): Promise<void> {
    const { x, y } = await this.at(city);
    await this.page.mouse.click(x - 30, y - 20);
    await expect(this.page.locator('.radial svg[role="menu"]')).toBeVisible();
  }

  async item(item: string): Promise<void> {
    await this.page.locator(`.radial [data-coach-menu="${item}"]`).click();
  }

  /** A click on an empty part of the map: the stop goes on, and nothing else happens. */
  async goOn(): Promise<void> {
    const { width, height } = this.page.viewportSize() ?? { width: 0, height: 0 };
    // Longer than the time a click is taken for one meant for something else.
    await this.page.waitForTimeout(400);
    await this.page.mouse.click(width - 40, height - 60);
  }

  /** What the card on screen covers of what it must not; empty: nothing, and it is whole. */
  async covered(): Promise<string[]> {
    const beat = this.file.beats.find((b) => b.id === this.seen.at(-1));
    const marks: Mark[] = [...(beat?.mark ?? []), ...(beat?.subject ?? [])];
    for (const area of beat?.areas ?? []) marks.push(...area.nodes.map((node) => ({ node })));
    return this.page.evaluate(
      async ({ map, marks, selectors }) => {
        const card = document.querySelector('.coach .plate.placed');
        const rects = window.cardRects;
        if (card === null || rects === undefined) return ['no card'];
        const c = card.getBoundingClientRect();
        const out: string[] = [];
        if (c.left < 0 || c.top < 0 || c.right > innerWidth || c.bottom > innerHeight)
          out.push('the edge of the window');
        const check = (what: string, x0: number, y0: number, x1: number, y1: number): void => {
          if (x1 > x0 && y1 > y0 && x0 < c.right && x1 > c.left && y0 < c.bottom && y1 > c.top)
            out.push(what);
        };
        for (const selector of selectors)
          for (const el of document.querySelectorAll(selector)) {
            if (card.contains(el) || getComputedStyle(el).visibility === 'hidden') continue;
            const r = el.getBoundingClientRect();
            check(selector, r.left, r.top, r.right, r.bottom);
          }
        const file = (await (await fetch(`/api/maps/${map}`)).json()) as {
          nodes: { id: number; name: string }[];
        };
        const id = (name: string | null | undefined): number | undefined =>
          file.nodes.find((n) => n.name === name)?.id;
        const all = (
          what: string,
          boxes: readonly (readonly [number, number, number, number])[],
        ): void => {
          for (const box of boxes) check(what, ...box);
        };
        for (const mark of marks) {
          const { ring: _ring, click: _click, ...rest } = mark;
          for (const [kind, name] of Object.entries(rest)) {
            if (name === null) continue;
            if (Array.isArray(name)) {
              const [a, b] = [id(name[0]), id(name[1])];
              if (a !== undefined && b !== undefined)
                all(`road ${name.join('-')}`, rects.road(a, b));
              if (kind === 'order' && b !== undefined)
                all(`the arrow at ${String(name[1])}`, rects.arrows(b));
              continue;
            }
            if (kind === 'hud') {
              const r = document.querySelector(`[data-coach="${name}"]`)?.getBoundingClientRect();
              if (r !== undefined) check(`hud ${name}`, r.left, r.top, r.right, r.bottom);
              continue;
            }
            const node = id(name);
            if (node === undefined) continue;
            all(`${kind} ${name}`, rects.place(node, 0));
            all(`the arrow at ${name}`, rects.arrows(node));
            if (kind === 'enemy') all(`the figure at ${name}`, rects.enemies(node));
          }
        }
        all('a fight', rects.fights());
        all('the bonus counter', rects.bonus());
        all('the band of the capital', rects.band());
        return [...new Set(out)];
      },
      { map: this.file.map, marks, selectors: INTERFACE },
    );
  }

  private async placed(): Promise<boolean> {
    const box = await this.page.locator('.coach .plate.placed').boundingBox();
    return box !== null && box.x >= 0;
  }

  /**
   * The places the card on screen takes while it is watched, whole px, every frame. The watch ends
   * early when another card (or none) takes its place: that is not a move.
   */
  private async places(): Promise<string[]> {
    return this.page.locator('.coach .plate.placed').evaluate(async (card, ms) => {
      const seen = new Set<string>();
      const from = performance.now();
      for (let frame = 0; frame < 3 || performance.now() - from < ms; frame++) {
        if (!card.isConnected) break;
        const { x, y, width } = card.getBoundingClientRect();
        seen.add([x, y, width].map(Math.round).join(','));
        await new Promise(requestAnimationFrame);
      }
      return [...seen];
    }, WATCH_MS);
  }

  /** The card covers nothing it must not, and it has come to rest. A miss is noted, the chapter goes on. */
  async clear(where: string): Promise<void> {
    await soft
      .poll(() => this.covered(), { message: `${where}: the card covers`, timeout: 4_000 })
      .toEqual([]);
    // A card that has just found its place keeps it.
    await expect.poll(() => this.placed()).toBe(true);
    soft(await this.places(), `${where}: the card moves about`).toHaveLength(1);
  }

  /**
   * Another size of the window, and the card placed for it. On a slow machine the card of the old
   * size stays on screen until the next frame: the page hides it in the first frame that sees the
   * new size, so two frames later a placed card is one placed anew.
   */
  private async resize(size: { width: number; height: number }): Promise<void> {
    await this.page.setViewportSize(size);
    await this.page.waitForFunction(
      ({ width, height }) => innerWidth === width && innerHeight === height,
      size,
    );
    await this.page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    );
    await expect(this.page.locator('.coach .plate.placed')).toBeVisible();
  }

  /** The same at every other size of the window, then back at the first one. */
  async clearAtAllSizes(): Promise<void> {
    const beat = `${this.file.id} ${this.seen.at(-1) ?? ''}`;
    const before = this.page.viewportSize();
    for (const size of this.windows) {
      if (size.width === before?.width) continue;
      await this.resize(size);
      await this.clear(`${beat} at ${String(size.width)}x${String(size.height)}`);
    }
    if (before !== null) await this.resize(before);
    await this.clear(beat);
  }
}
