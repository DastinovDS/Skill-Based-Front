// Measures what stands round every place of the pool maps, in a headless browser:
//
//   mise exec -- uv run python docs/design/mockups/src/city-signs/record.py <rec dir> grounds
//   mise exec -- node docs/design/mockups/src/city-signs/build.mjs <rec dir> <grounds.html>
//   mise exec -- node docs/design/mockups/src/city-signs/measure.mjs <grounds.html> <out.json> [looks]
//
// Per place, zoom and look: the contrast (WCAG luminance, so it holds in grey) of the lightest line of its
// edge with the ground outside and with the dark beside it, the pixels its signs cover, the signs and the
// numbers it has, which of them meet each other, a road that leaves the place, or another place.
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(fileURLToPath(import.meta.url), '../../../../../..');
const { chromium } = await import(pathToFileURL(resolve(root, 'apps/client/node_modules/@playwright/test/index.mjs')).href);
const [, , file, out, looks = 'now,E,C,G,F,H'] = process.argv;
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1320, height: 1000 }, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.log('page error', e.message));
const rows = [];
for (const map of ['ridge', 'narrows', 'highway', 'crossroads'])
  for (const look of looks.split(',')) {
    await page.goto('about:blank');
    await page.goto(`${pathToFileURL(resolve(file)).href}#look=${look}&t=0`);
    const got = await page.evaluate(
      async ({ map, look }) => {
        const { st, idle, hold, frame, here, state, update, marksNow, MOMENTS, reels, data } = window.mockup;
        await idle();
        hold(true);
        const PHASES = ['empty', 'half', 'full', 'foe', 'nobody'];
        MOMENTS.push({ id: 'g', name: 'g', film: `${map}.grounds`, x: 0, y: 0, from: 0, to: 4, still: 0 });
        Object.assign(state, { m: 'g', look, t: 0 });
        update();
        await idle();
        const file = data.maps[map].map;
        const { width: W, height: H } = st.app.screen;
        const g = Object.assign(document.createElement('canvas'), { width: W, height: H }).getContext('2d', { willReadFrequently: true });
        const lin = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
        const mid = (list) => list.sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? null;
        const over = (a, b) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 1 && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 1;
        const layers = st.scene.layers.layer;
        const shot = () => {
          g.drawImage(st.app.canvas, 0, 0, W, H);
          return g.getImageData(0, 0, W, H).data;
        };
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
                const px = shot();
                // The same without the places and their pieces: what is different is covered by them.
                const off = ['nodes', 'groups', 'intents', 'badges'].map((l) => layers[l]);
                for (const l of off) l.renderable = false;
                frame(1);
                const bare = shot();
                for (const l of off) l.renderable = true;
                const lum = (x, y) => {
                  const i = (Math.round(y) * W + Math.round(x)) * 4;
                  return 0.2126 * lin(px[i]) + 0.7152 * lin(px[i + 1]) + 0.0722 * lin(px[i + 2]);
                };
                const all = new Map();
                for (const node of file.nodes) {
                  const p = here.places.get(node.id);
                  if (p === undefined) continue;
                  const drawn = look === 'now' ? marksNow(p) : here.drawn.get(node.id);
                  all.set(node.id, { p, drawn, x: node.x * z, y: node.y * z, boxes: drawn.signs.map((s) => ({ sign: s.sign, x0: s.box.x0 + node.x * z, x1: s.box.x1 + node.x * z, y0: s.box.y0 + node.y * z, y1: s.box.y1 + node.y * z })) });
                }
                for (const node of file.nodes) {
                  if (node.x < tx * w || node.x >= (tx + 1) * w || node.y < ty * h || node.y >= (ty + 1) * h) continue;
                  const at = st.place(node.x, node.y);
                  const [cx, cy] = [at.x, at.y];
                  if (cx < 70 || cy < 70 || cx > W - 70 || cy > H - 70) continue;
                  const mine = all.get(node.id);
                  if (mine === undefined) continue;
                  const { p, drawn, boxes } = mine;
                  const seen = view.nodes[node.id];
                  const r = drawn.edge;
                  const [light, dark] = [[], []];
                  for (let a = 0; a < 6.28; a += 0.04) {
                    const [c, s] = [Math.cos(a), Math.sin(a)];
                    if (drawn.signs.some(({ box: b }) => r * c > b.x0 - 3 && r * c < b.x1 + 3 && r * s > b.y0 - 3 && r * s < b.y1 + 3)) continue;
                    const line = [];
                    for (let q = r - 3; q <= r + 3.5; q += 0.5) line.push(lum(cx + q * c, cy + q * s));
                    light.push(Math.max(...line));
                    dark.push(Math.min(...line));
                  }
                  const ground = [];
                  for (let a = 0; a < 6.28; a += 0.05) for (let q = r + 6 + 2 * z; q < r + 11 + 2 * z; q++) ground.push(lum(cx + q * Math.cos(a), cy + q * Math.sin(a)));
                  let covered = 0;
                  for (let y = -68; y < 68; y++)
                    for (let x = -68; x < 68; x++) {
                      const i = (Math.round(cy + y) * W + Math.round(cx + x)) * 4;
                      if (Math.abs(px[i] - bare[i]) + Math.abs(px[i + 1] - bare[i + 1]) + Math.abs(px[i + 2] - bare[i + 2]) > 24) covered++;
                    }
                  const roads = file.edges.flatMap((e) => (e.a === node.id ? [e.b] : e.b === node.id ? [e.a] : [])).map((id) => {
                    const o = file.nodes[id];
                    return Math.atan2(o.y - node.y, o.x - node.x);
                  });
                  const onRoad = [];
                  const meets = [];
                  const others = [];
                  for (const [i, b] of boxes.entries()) {
                    if (roads.some((a) => [1, 1.15, 1.3, 1.5, 1.8, 2.1].some((k) => {
                      const [x, y] = [mine.x + r * k * Math.cos(a), mine.y + r * k * Math.sin(a)];
                      return x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1;
                    }))) onRoad.push(b.sign);
                    for (const c of boxes.slice(i + 1)) if (over(b, c)) meets.push(`${b.sign}+${c.sign}`);
                    for (const [id, o] of all) {
                      if (id === node.id) continue;
                      if (o.boxes.some((c) => over(b, c)) || Math.hypot(Math.max(b.x0 - o.x, 0, o.x - b.x1), Math.max(b.y0 - o.y, 0, o.y - b.y1)) < o.drawn.edge) others.push(b.sign);
                    }
                  }
                  rows.push({ map, look, phase: name, zoom: zoomName, node: node.id, terrain: node.terrain, kind: p.kind, whose: p.whose, fog: seen.detail === 'fog', light: mid(light), dark: mid(dark), ground: mid(ground), covered, signs: boxes.map((b) => b.sign), numbers: drawn.words.length + (p.helmet && (look !== 'G' || p.units === null) ? 1 : 0), onRoad, meets, others });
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
