// How large and how loud the sign is against the round two Sweep, an own order and a fight: the pixels each of them
// changes on the same frame. `node measure.mjs <page.html>` with the Playwright of apps/client.
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../..');
const { chromium } = createRequire(resolve(root, 'apps/client/package.json'))('@playwright/test');
const url = pathToFileURL(resolve(process.argv[2] ?? resolve(root, 'docs/design/mockups/bounce-sweep.html'))).href;
const browser = await chromium.launch({ args: ['--mute-audio'] });
for (const deviceScaleFactor of [1, 2]) {
  const page = await browser.newPage({ viewport: { width: 1320, height: 900 }, deviceScaleFactor });
  await page.goto(`${url}#t=4968`);
  await page.waitForFunction(() => globalThis.mockup !== undefined);
  for (const [what, hash] of [
    ['sign, normal zoom', 'at=one&zoom=normal&t=5005'],
    ['sign, whole map', 'at=one&zoom=fit&t=5005'],
    ['own order', 'at=orders&zoom=normal&t=5024'],
    ['fight', 'at=one&zoom=normal&t=4972'],
  ]) {
    const kinds = what.startsWith('sign') ? ['old', 'burin', 'line', 'walked', 'spent'] : ['today'];
    for (const kind of kinds) {
      await page.evaluate((h) => {
        globalThis.mockup.hold(true);
        location.hash = h;
      }, `sign=${kind}&rest=home&${hash}`);
      await page.waitForTimeout(80);
      const r = await page.evaluate(async (part) => {
        const { mockup } = globalThis;
        await mockup.idle();
        mockup.hold(true);
        const { stage } = mockup;
        for (let i = 0; i < 12; i++) stage.draw(50);
        const { app, scene } = stage;
        const find = (c, label) => (c.label === label ? c : c.children.map((x) => find(x, label)).find(Boolean));
        const target = part === 'fight' ? scene.lines.layer : find(app.stage, part === 'own order' ? 'order-arrows' : 'bounce-under');
        const read = () => {
          app.renderer.render(app.stage);
          const { canvas } = app;
          const c = new OffscreenCanvas(canvas.width, canvas.height).getContext('2d');
          c.drawImage(canvas, 0, 0);
          return c.getImageData(0, 0, canvas.width, canvas.height);
        };
        const on = read();
        target.visible = false;
        const off = read();
        target.visible = true;
        const light = (d, i) => {
          const f = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
          const y = 0.2126 * f(d[i]) + 0.7152 * f(d[i + 1]) + 0.0722 * f(d[i + 2]);
          return y > 0.008856 ? 116 * Math.cbrt(y) - 16 : 903.3 * y;
        };
        let [area, bright, x0, y0, x1, y1] = [0, 0, 1e9, 1e9, 0, 0];
        for (let i = 0; i < on.data.length; i += 4) {
          const d = light(on.data, i) - light(off.data, i);
          if (Math.abs(d) < 4) continue;
          area++;
          if (d > 12) bright++;
          const [x, y] = [(i / 4) % on.width, Math.floor(i / 4 / on.width)];
          [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
        }
        const s = devicePixelRatio;
        return { area: Math.round(area / s / s), bright: Math.round(bright / s / s), w: Math.round((x1 - x0 + 1) / s), h: Math.round((y1 - y0 + 1) / s) };
      }, what);
      console.log(`${deviceScaleFactor}x ${what} ${kind}: ${JSON.stringify(r)}`);
    }
  }
  await page.close();
}
await browser.close();
