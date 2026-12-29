// Measures the ring and the store on every ground of the pool maps, in a headless browser:
//
//   mise exec -- uv run python docs/design/mockups/src/city-signs/record.py <rec dir> grounds
//   mise exec -- node docs/design/mockups/src/city-signs/build.mjs <rec dir> <grounds.html>
//   mise exec -- node docs/design/mockups/src/city-signs/measure.mjs <grounds.html> <out.json> [looks]
//
// One row per cell or charge: its size on the screen and the relative luminance (WCAG) of its middle, of
// the ground beside it and of what is between two cells. A colour does not enter: the same numbers hold in grey.
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(fileURLToPath(import.meta.url), '../../../../../..');
const { chromium } = await import(pathToFileURL(resolve(root, 'apps/client/node_modules/@playwright/test/index.mjs')).href);
const [, , file, out, looks = 'now,A,B,C,D,E'] = process.argv;
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1320, height: 1000 }, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.log('page error', e.message));
const rows = [];
for (const map of ['ridge', 'narrows', 'highway', 'crossroads'])
  for (const look of looks.split(',')) {
    await page.goto('about:blank');
    await page.goto(`${pathToFileURL(resolve(file)).href}#set=all&look=${look}&t=0`);
    const got = await page.evaluate(
      async ({ map, look }) => {
        const { st, idle, hold, frame, here, state, update, signs, marksNow, MOMENTS, reels, data, turn } = window.mockup;
        await idle();
        hold(true);
        const PHASES = ['empty', 'half', 'full', 'foe', 'nobody'];
        MOMENTS.push({ id: 'g', name: 'g', film: `${map}.grounds`, x: 0, y: 0, from: 0, to: 4, still: 0 });
        Object.assign(state, { m: 'g', set: 'all', look, t: 0 });
        update();
        await idle();
        const file = data.maps[map].map;
        // What stands in the ring or on the store would be measured for them.
        for (const s of ['vp', 'terrain', 'names', 'provinces', 'buildings', 'empty', 'alarms', 'memory']) signs.levels[s] = 'hover';
        const { width: W, height: H } = st.app.screen;
        const g = Object.assign(document.createElement('canvas'), { width: W, height: H }).getContext('2d', { willReadFrequently: true });
        const lin = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
        const mid = (list) => list.sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? null;
        const mean = (list) => (list.length === 0 ? null : list.reduce((a, b) => a + b, 0) / list.length);
        const rows = [];
        for (const [phase, name] of PHASES.entries()) {
          await st.jump(phase);
          const view = reels[`${map}.grounds`].raw.snaps[phase].view;
          for (const [zoomName, z] of [['near', 1.7], ['normal', 1], ['fit', 0.6]]) {
            const [w, h] = [(W - 140) / z, (H - 140) / z];
            for (let ty = 0; ty < Math.ceil(file.meta.height / h); ty++)
              for (let tx = 0; tx < Math.ceil(file.meta.width / w); tx++) {
                st.look((tx + 0.5) * w, (ty + 0.5) * h, z);
                for (let i = 0; i < 6; i++) frame(100);
                g.drawImage(st.app.canvas, 0, 0, W, H);
                const px = g.getImageData(0, 0, W, H).data;
                const lum = (x, y) => {
                  const i = (Math.round(y) * W + Math.round(x)) * 4;
                  return 0.2126 * lin(px[i]) + 0.7152 * lin(px[i + 1]) + 0.0722 * lin(px[i + 2]);
                };
                for (const node of file.nodes) {
                  if (node.x < tx * w || node.x >= (tx + 1) * w || node.y < ty * h || node.y >= (ty + 1) * h) continue;
                  const at = st.place(node.x, node.y);
                  const [cx, cy] = [at.x, at.y];
                  if (cx < 60 || cy < 60 || cx > W - 60 || cy > H - 60) continue;
                  const p = here.places.get(node.id);
                  if (p === undefined) continue;
                  const drawn = look === 'now' ? marksNow(p) : here.drawn.get(node.id);
                  const seen = view.nodes[node.id];
                  const base = { map, look, phase: name, zoom: zoomName, node: node.id, terrain: node.terrain, whose: seen.owner === 0 ? 'own' : seen.owner === 1 ? 'enemy' : 'nobody', fog: seen.detail === 'fog' };
                  for (const [what, marks] of [['ring', drawn.ring], ['store', drawn.store]]) {
                    if (marks.length === 0) continue;
                    // The ground: a band past the last cell, its middle value (a road or a name is the exception).
                    const reach = what === 'ring' ? Math.max(...marks.map((m) => m.band?.r1 ?? 0)) : 0;
                    const ground = [];
                    if (reach > 0) {
                      for (let a = 0; a < 6.28; a += 0.05) for (let r = reach + 4 + 2 * z; r < reach + 9 + 2 * z; r++) ground.push(lum(cx + r * Math.cos(a), cy + r * Math.sin(a)));
                    } else {
                      const y0 = Math.min(...marks.map((m) => m.box.y0));
                      const y1 = Math.max(...marks.map((m) => m.box.y1));
                      const x0 = Math.min(...marks.map((m) => m.box.x0));
                      const x1 = Math.max(...marks.map((m) => m.box.x1));
                      for (let y = y0; y <= y1; y++) for (let d = 7; d < 13; d++) ground.push(lum(cx + x0 - d, cy + y), lum(cx + x1 + d, cy + y));
                    }
                    for (const [i, m] of marks.entries()) {
                      const body = [];
                      if (m.band !== undefined) {
                        const { r0, r1, from, to } = m.band;
                        for (let r = r0; r <= r1; r += 0.5) for (let a = from; a <= to; a += 0.5 / r1) body.push(lum(cx + r * Math.cos(a), cy + r * Math.sin(a)));
                      } else {
                        const { x0, x1, y0, y1 } = m.box;
                        const [mx, my, hx, hy] = [(x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2];
                        const straight = look === 'B' || (look === 'C' && what === 'ring');
                        for (let y = y0; y <= y1; y += 0.5) for (let x = x0; x <= x1; x += 0.5) if (straight || Math.abs(x - mx) / hx + Math.abs(y - my) / hy <= 1) body.push(lum(cx + x, cy + y));
                      }
                      const size = m.band !== undefined ? [m.band.r1 - m.band.r0, ((m.band.to - m.band.from) * (m.band.r0 + m.band.r1)) / 2] : [m.box.y1 - m.box.y0, m.box.x1 - m.box.x0];
                      body.sort((a, b) => a - b);
                      rows.push({ ...base, what, i, full: m.full, size, mean: mean(body), top: body[Math.floor(body.length * 0.85)], ground: mid([...ground]) });
                    }
                  }
                }
              }
          }
        }
        return rows;
      },
      { map, look },
    );
    rows.push(...got);
    console.log(map, look, got.length);
  }
await browser.close();
writeFileSync(out, JSON.stringify(rows));
