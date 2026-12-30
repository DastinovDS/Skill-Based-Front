// Measures the numbers of units on the most crowded maps, in a headless browser:
//
//   mise exec -- uv run python docs/design/mockups/src/unit-number/record.py <rec dir> all
//   mise exec -- node docs/design/mockups/src/unit-number/build.mjs <rec dir> <all.html>
//   mise exec -- node docs/design/mockups/src/unit-number/measure.mjs <all.html> <out.json>
//
// Per pool map, screen and look, the whole map in view, density 1, a group in every place: the height of
// a digit, the width of the helmets, the signs (store, victory points, ground, star, wall, building, name)
// a number is drawn over and the numbers a sign is drawn over, both by the pixels, the numbers that meet
// another helmet or number, and the signs of two places that meet, both by their boxes.
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(fileURLToPath(import.meta.url), '../../../../../..');
const { chromium } = await import(pathToFileURL(resolve(root, 'apps/client/node_modules/@playwright/test/index.mjs')).href);
const [, , file, out, looks = 'now,A,B,C,D,E'] = process.argv;
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 2000, height: 1300 }, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.log('page error', e.message));
page.on('console', (m) => m.type() === 'error' && console.log('console', m.text()));
const rows = [];
for (const map of ['ridge', 'narrows', 'highway', 'crossroads'])
  for (const screen of ['1920x1080', '1280x720'])
    for (const look of looks.split(',')) {
      await page.goto('about:blank');
      await page.goto(`${pathToFileURL(resolve(file)).href}#v=${look}&map=${map}&frame=cases&screen=${screen}`);
      const row = await page.evaluate(async () => {
        const { stage, idle, hold, here, data, state } = window.mockup;
        await idle();
        hold();
        stage.settle();
        const z = stage.camera.scale;
        const scene = stage.scene;
        const { cities, forts, names } = scene;
        const nodes = data.maps[state.map].map.nodes;
        const at = (n) => {
          const p = scene.layers.world.toGlobal({ x: n.x, y: n.y });
          return p;
        };
        const box = (o) => {
          const b = o.getBounds();
          return { x0: b.minX, y0: b.minY, x1: b.maxX, y1: b.maxY };
        };
        const trim = (b, d) => ({ x0: b.x0 + d, y0: b.y0 + d, x1: b.x1 - d, y1: b.y1 - d });
        const over = (a, b) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 1.5 && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 1.5;
        const signs = [];
        for (const n of nodes) {
          const c = at(n);
          const place = cities.places[n.id];
          const [edge] = place.signBoxes();
          const put = (kind, b) => signs.push({ kind, id: n.id, x0: b.x0 + c.x, y0: b.y0 + c.y, x1: b.x1 + c.x, y1: b.y1 + c.y });
          put('edge', edge);
          const figure = place.figureBox();
          if (figure !== null) put('figure', { x0: figure.x, y0: figure.y, x1: figure.x + figure.w, y1: figure.y + figure.h });
          const row = cities.warehouseRow(n.id);
          if (row !== null) put('store', { x0: (row.x0 - n.x - row.half) * z, x1: (row.x1 - n.x + row.half) * z, y0: (row.y - n.y - row.half) * z, y1: (row.y - n.y + row.half) * z });
          for (const [kind, s] of [['star', place.star], ['points', place.points], ['ground', place.shield]]) {
            if (!s.visible) continue;
            signs.push({ kind, id: n.id, ...trim(box(s), 2) });
          }
          for (const kind of ['barracks', 'factory']) {
            const slot = cities.buildings[n.id]?.[kind];
            if (slot?.root.visible) signs.push({ kind: 'building', id: n.id, ...trim(box(slot.root), 1) });
          }
          const name = names.captions[n.id];
          if (name?.box.visible) signs.push({ kind: 'name', id: n.id, ...trim(box(name.text), 2) });
        }
        for (const m of forts.marks.values()) {
          const p = at(m);
          signs.push({ kind: 'wall', id: -1, x0: p.x - 6, y0: p.y - 6, x1: p.x + 6, y1: p.y + 6 });
        }
        const pieces = [];
        for (const token of here.tokens) {
          if (!token.view.visible || token.view.destroyed || token.view.parent === null) continue;
          let shown = true;
          for (let c = token.view; c !== null; c = c.parent) shown &&= c.visible && c.alpha > 0.05;
          if (!shown) continue;
          const spec = token.spec;
          const number = token.numberSprite();
          const helmet = trim(box(token.body), 1);
          const g = token.view.toGlobal({ x: 0, y: 0 });
          let nearest = null;
          for (const n of nodes) {
            const c = at(n);
            const d = Math.hypot(c.x - g.x, c.y - g.y);
            if (nearest === null || d < nearest.d) nearest = { d, id: n.id };
          }
          const inside = spec?.inside === true;
          const text = spec?.counts ? String(spec.counts.units) : (spec?.range ?? null);
          const seen = number !== null && text !== null && number.worldAlpha !== 0;
          let font = null;
          if (seen && here.look === 'now') font = (spec.counts ? 12.5 : 10) * Math.abs(token.view.worldTransform.a);
          if (seen && ['A', 'B', 'E'].includes(here.look) && spec.counts) font = token.px;
          pieces.push({ inside, id: inside ? nearest.id : -2 - pieces.length, helmet, width: token.width * Math.abs(token.view.worldTransform.a), text, font, number: seen ? trim(box(number), 2) : null });
        }
        const count = {};
        const add = (key) => (count[key] = (count[key] ?? 0) + 1);
        const { width: W, height: H } = stage.app.screen;
        const g = Object.assign(document.createElement('canvas'), { width: W, height: H }).getContext('2d', { willReadFrequently: true });
        const shot = () => {
          stage.draw(1);
          g.drawImage(stage.app.canvas, 0, 0, W, H);
          return g.getImageData(0, 0, W, H).data;
        };
        const numberSprites = [...cities.places.map((p) => p.figure), ...[...here.tokens].map((t) => t.numberSprite()).filter((n) => n !== null).flatMap((n) => (here.look === 'now' ? n.children : [n]))];
        const signSprites = [...cities.places.flatMap((p) => [p.store, p.points, p.star, p.shield]), ...names.captions.flatMap((n) => (n === null ? [] : [n.box])), ...cities.buildings.flatMap((b) => ['barracks', 'factory'].map((k) => b?.[k].root).filter(Boolean)), forts.walls];
        const show = (list, on) => {
          for (const o of list) o.renderable = on;
        };
        const all = shot();
        show(numberSprites, false);
        const signsOnly = shot();
        show(signSprites, false);
        const bare = shot();
        show(numberSprites, true);
        const numbersOnly = shot();
        show(signSprites, true);
        const differ = (p, q, x, y) => {
          const i = (y * W + x) * 4;
          return Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2]) > 60;
        };
        const LEAST = 8;
        const under = [];
        for (const s of signs) {
          if (s.kind === 'edge' || s.kind === 'figure') continue;
          let covered = 0;
          for (let y = Math.max(0, Math.floor(s.y0)); y < Math.min(H, s.y1); y++)
            for (let x = Math.max(0, Math.floor(s.x0)); x < Math.min(W, s.x1); x++) if (differ(signsOnly, bare, x, y) && differ(all, signsOnly, x, y)) covered++;
          if (covered >= LEAST) add(`over ${s.kind}`);
        }
        const figures = signs.filter((s) => s.kind === 'figure');
        for (const n of [...pieces.filter((p) => p.number !== null).map((p) => p.number), ...figures]) {
          add('numbers');
          let [whole, lost] = [0, 0];
          for (let y = Math.max(0, Math.floor(n.y0)); y < Math.min(H, n.y1); y++)
            for (let x = Math.max(0, Math.floor(n.x0)); x < Math.min(W, n.x1); x++) {
              if (!differ(numbersOnly, bare, x, y)) continue;
              whole++;
              if (differ(all, numbersOnly, x, y)) lost++;
            }
          if (whole > 0 && lost / whole > 0.12) {
            add('numbers under a sign');
            under.push([Math.round(n.x0), Math.round(n.y0), Math.round((100 * lost) / whole)]);
          }
        }
        const mine = [...pieces.filter((p) => p.number !== null), ...figures.map((f) => ({ id: f.id, number: f }))];
        mine.forEach((p, i) => {
          if (pieces.some((q) => q !== p && q.id !== p.id && over(p.number, q.helmet))) add('meets a helmet');
          if (mine.some((q, j) => j > i && q.id !== p.id && over(p.number, q.number))) add('meets a number');
        });
        // The signs of two places over each other: what a taller column or a larger edge costs.
        const met = new Set();
        for (let i = 0; i < signs.length; i++)
          for (let j = i + 1; j < signs.length; j++) {
            const [a, b] = [signs[i], signs[j]];
            if (a.id === b.id || !over(a, b)) continue;
            met.add(`${a.kind}:${b.kind}:${a.id}:${b.id}`);
          }
        const w = pieces.filter((p) => p.inside).map((p) => p.width);
        const fonts = pieces.map((p) => p.font).filter((f) => f !== null);
        return { map: state.map, screen: state.screen, look: here.look, zoom: z, ...count, places: met.size, met: [...met], under, textures: stage.sprites.screen.size, helmets: [Math.min(...w), Math.max(...w)], font: fonts.length ? [Math.min(...fonts), Math.max(...fonts)] : null };
      });
      rows.push(row);
      const { met, under, ...short } = row;
      console.log(JSON.stringify(short));
    }
await browser.close();
if (out !== undefined) writeFileSync(out, JSON.stringify(rows, null, 1));
