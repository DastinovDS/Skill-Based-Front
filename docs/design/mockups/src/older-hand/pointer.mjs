// Measures on how many roads of the pool maps the pointer of an enemy shows at all on the half of the city it goes to
// (both ways of every road: two for one road), and how long it shows there: the figure view of the built page is walked over every road.
//
//   mise exec -- node docs/design/mockups/src/older-hand/pointer.mjs
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../../../..');
const { chromium } = createRequire(resolve(root, 'apps/client/package.json'))('@playwright/test');
const maps = readdirSync(resolve(root, 'maps')).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(resolve(root, 'maps', f), 'utf8')));
const browser = await chromium.launch({ args: ['--mute-audio', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
for (const look of ['now', 'A', 'B']) {
  await page.goto('about:blank');
  await page.goto(`${pathToFileURL(resolve(here, '../../older-hand.html')).href}#moment=whole&pointer=${look}`);
  await page.waitForFunction(() => document.getElementById('frame').contentWindow?.game?.()?.ready() === true, null, { timeout: 60000 });
  for (const zoom of [0.5, 0.7, 1]) {
    const got = await page.evaluate(({ maps, zoom, look }) => {
      const view = document.getElementById('frame').contentWindow.game().scene().entities.figures;
      const kept = { map: view.map, radiusOf: view.radiusOf, figures: view.figures };
      let [roads, none, faint, share] = [0, 0, 0, 0];
      let id = 0;
      for (const map of maps) {
        view.map = map;
        view.radiusOf = (n) => (map.nodes[n].kind === 'capital' ? 17 : 14);
        map.edges.forEach((edge, index) => {
          for (const toward of [true, false]) {
            const border = edge.border_permille ?? 500;
            const [from, to] = toward ? [border, 1000] : [border, 0];
            let [best, seen, all] = [0, 0, 0];
            view.figures = new Map();
            id += 1;
            for (let i = 0; i <= 60; i += 1) {
              const pos = Math.round(from + ((to - from) * i) / 60);
              const figure = { id: `m${String(id)}`, toward_b: toward, mode: 'attack', detail: 'exact', units: 3, charged: 2, units_range: null };
              // Many steps at one place, so that every easing by time has come to rest.
              view.update([{ edge: index, figure, pos }], 1e6 + i, 10, zoom, 1e6 + id * 100 + i);
              const f = view.figures.get(figure.id);
              // Version B has the rules behind the helmet too: one of the two is enough to read the way.
              const alpha = look === 'B' ? Math.max(f.head.alpha, f.wake.alpha) : f.head.alpha;
              best = Math.max(best, alpha);
              all += 1;
              if (alpha >= 0.5) seen += 1;
            }
            for (const f of view.figures.values()) f.view.destroy({ children: true });
            roads += 1;
            if (best < 0.02) none += 1;
            if (best < 0.9) faint += 1;
            share += seen / all;
          }
        });
      }
      Object.assign(view, kept);
      return { roads, none, faint, share: Math.round((100 * share) / roads) };
    }, { maps, zoom, look });
    console.log(look.padEnd(4), 'zoom', zoom, `roads ${got.roads}: never shown ${got.none}, never full ${got.faint}, shown on ${got.share} % of the way`);
  }
}
await browser.close();
