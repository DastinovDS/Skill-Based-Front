// Makes the picture of docs/design/style-card.md: crops of the dev scenes at 1:1, each with a label.
// Run it again in the PR that changes a look, with the client's dev server running on a free port:
//
//   mise exec -- pnpm -C apps/client exec vite --port 5317 --strictPort
//   mise exec -- node docs/design/mockups/src/style-card/sheet.mjs http://localhost:5317 [out.jpg]
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(resolve(here, '../../../../../apps/client/package.json'))('@playwright/test');
const url = process.argv[2] ?? 'http://localhost:5317';
const out = resolve(process.argv[3] ?? resolve(here, '../../img/style-card/style-card.jpg'));

// A Mac draws with its own GPU; elsewhere the software WebGL of the browser does it, slowly.
const gpu = process.platform === 'darwin' ? ['--use-angle=metal', '--ignore-gpu-blocklist'] : [];
const browser = await chromium.launch({ args: ['--mute-audio', ...gpu] });
const shots = new Map();
/** A frame of the client at 1280 x 800; `act` brings a menu up. */
async function shoot(name, density, query, act) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: density });
  await page.goto(`${url}/?${query}`);
  if (query.startsWith('scene')) {
    await page.waitForSelector('.game-canvas[data-tick]');
    await page.waitForFunction(() => document.querySelector('.game-canvas')?.getAttribute('data-background') !== 'pending');
  }
  await page.mouse.move(5, 5);
  // A film (`fight_*`, `capital_*`) plays up to its tick first: wait until the tick stands still.
  for (let last = '', still = 0; still < 4; ) {
    const tick = await page.evaluate(() => document.querySelector('.game-canvas')?.getAttribute('data-tick') ?? '');
    still = tick === last ? still + 1 : 0;
    last = tick;
    await page.waitForTimeout(250);
  }
  await act?.(page);
  await page.waitForTimeout(act === undefined ? 0 : 900);
  shots.set(name, { density, src: (await page.screenshot()).toString('base64') });
  await page.close();
}
const near = ['fight_front', 'signs', 'forts', 'orders', 'group_select', 'economy', 'figures', 'group_order', 'bounce_near'];
for (const id of near) await shoot(id, 2, `scene=${id}`);
for (const id of ['fight_far', 'capital_coming', 'economy']) await shoot(`${id}@1`, 1, `scene=${id}`);
for (const id of ['menu-account', 'exit-dialog', 'settings']) await shoot(id, 1, `menu=${id}`);
await shoot('stance', 1, 'scene=economy&menus', (page) => page.keyboard.press('KeyQ'));
await shoot('terrain', 1, 'scene=economy&menus', (page) => page.keyboard.press('KeyT'));
await shoot('tip', 1, 'scene=economy&menus', (page) => page.mouse.move(331, 522));
await shoot('split', 1, 'scene=economy&menus', async (page) => {
  await page.mouse.click(331, 522);
  await page.waitForTimeout(400);
  await page.keyboard.press('KeyS');
});

/** `w` x `h` px of the frame `name` with its upper left corner at (`x`, `y`), css px of the frame. */
function crop(name, x, y, w, h, label) {
  const { density, src } = shots.get(name);
  const at = `${-x * density}px ${-y * density}px`;
  return `<figure style="width:${w}px"><figcaption>${label}</figcaption><div style="height:${h}px;background:url(data:image/png;base64,${src}) ${at} no-repeat"></div></figure>`;
}
const close = (name, x, y, label) => crop(name, x - 127.5, y - 67.5, 510, 270, label);

const page = await browser.newPage({ viewport: { width: 1590, height: 1000 } });
await page.setContent(`<style>
body{margin:0;background:#0c0b09;color:#ece4d1;font:16px/1.25 Arial,sans-serif;width:1590px;padding:14px;box-sizing:border-box}
.r{display:flex;flex-wrap:wrap;gap:10px 14px;margin-bottom:14px;align-items:flex-start}
figure{margin:0}figcaption{height:22px;white-space:nowrap}
h2{font-size:19px;margin:0 0 8px;color:#e6ab42}.old{border:2px dashed #ec6654;padding:10px}
</style>
<h2>THE MAP, close (zoom 1.1 to 1.3, density 2)</h2><div class="r">
${close('fight_front', 568, 326, 'own order: a line between two hairlines, barbed head')}
${close('fight_front', 345, 420, 'own planned order: hatch = still to come, fill = there')}
${close('fight_front', 815, 458, 'enemy plan: bright, leaning rules, second contour; its arc')}
${close('fight_front', 850, 280, 'a fight: filled = charged, ruled = spent; the arc of an attack')}
${close('signs', 175, 570, 'a place: edge, figure, store, shield, star; amber = too many')}
${close('forts', 640, 520, 'borders: own level rules, enemy leaning rules and beads; forts')}
${close('orders', 880, 520, 'fog: grey ground under rules, dotted road, a memory in beads')}
${close('group_select', 440, 515, 'selection: corner ticks, box, the hollow path of an order')}
${close('economy', 540, 540, 'own road (Inlay), charges on the way, a building by the name')}
${close('bounce_near', 480, 425, 'a bounce: the arrow round who was thrown back, fading until home')}
${close('figures', 610, 500, 'an enemy on a road: barbed pointer, the charges only when in part')}
${close('group_order', 722, 480, 'a time: the ruled disc and its hourglass; names in EB Garamond')}</div>
<h2>THE MAP, density 1</h2><div class="r">
${crop('fight_far@1', 90, 84, 740, 440, 'all of the map in view (zoom 0.55): a fight and the orders lead, land stays behind')}
${crop('capital_coming@1', 260, 210, 808, 440, 'zoom 1: the alarm of the own capital, thin amber rays, is the loudest sign')}</div>
<h2>THE INTERFACE, density 1</h2><div class="r">
${crop('economy@1', 0, 0, 1280, 52, 'the bar: figures in EB Garamond, own filled, enemy hatched')}
${crop('tip', 380, 415, 268, 52, 'a tip on its leader')}</div>
<div class="r" style="flex-wrap:nowrap"><div style="width:1200px"><div class="r" style="margin-bottom:10px">
${crop('menu-account', 40, 594, 1200, 160, 'the panel of the menu: double rule, stepped corners; an ivory tablet = the main action')}
${crop('exit-dialog', 340, 295, 600, 212, 'a dialog: ivory tablet, two-rule button in the enemy red')}
${crop('settings', 110, 85, 586, 212, 'labels and titles in Cinzel, text in EB Garamond')}</div></div>
${crop('stance', 465, 230, 348, 404, 'a radial menu')}</div>
<div class="old"><h2>AN OLDER HAND, still in the client: do not copy</h2><div class="r" style="margin:0">
${crop('split', 175, 420, 320, 240, 'round corners, flat blue button')}
${crop('terrain', 8, 572, 345, 226, 'rounded panel with a white rim')}</div></div>`);
await page.waitForTimeout(500);
await page.screenshot({ path: out, type: 'jpeg', quality: 86, fullPage: true });
await browser.close();
