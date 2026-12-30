// Measures how well the place names read (macOS): every name of the pool maps on its own ground at the zoom of the
// whole map, seen and in fog, at density 1, made smaller step by step until the text recognition of the system
// loses it. The lower the size at which it is still read, the better the typeface.
//
//   mise exec -- node docs/design/mockups/src/older-hand/names.mjs <tmp dir>
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../../../..');
const { chromium } = createRequire(resolve(root, 'apps/client/package.json'))('@playwright/test');
const tmp = resolve(process.argv[2] ?? 'names');
mkdirSync(tmp, { recursive: true });
const uri = (path, type) => `data:${type};base64,${readFileSync(resolve(root, path)).toString('base64')}`;
const pool = readdirSync(resolve(root, 'maps')).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
const maps = pool.map((name) => ({
  ...JSON.parse(readFileSync(resolve(root, `maps/${name}.json`), 'utf8')),
  picture: uri(`maps/${name}.bg.webp`, 'image/webp'),
}));
const fonts = [['EB Garamond', 'ebgaramond', 'normal'], ['EB Garamond', 'ebgaramond-italic', 'italic'], ['Cinzel', 'cinzel', 'normal']]
  .map(([family, file, style]) => `@font-face{font-family:'${family}';src:url(${uri(`apps/client/src/theme/fonts/${file}.woff2`, 'font/woff2')});font-weight:400 900;font-style:${style}}`).join('');
/** As in `marks.ts` and `CAPTION`. */
const LOOKS = {
  city: {
    today: { font: '700 13px system-ui', fill: '#f0f6fc', halo: '#0d1117', width: 3, alpha: 1 },
    garamond: { font: "700 17px 'EB Garamond'", fill: '#ccc0a6', halo: '#050403', width: 3.2, alpha: 1 },
    cinzel: { font: '700 12.5px Cinzel', fill: '#ccc0a6', halo: '#050403', width: 3.2, alpha: 1, space: '0.3px' },
  },
  province: {
    today: { font: '500 12px system-ui', fill: '#f0f6fc', halo: '#0d1117', width: 3, alpha: 0.78 },
    garamond: { font: "600 16px 'EB Garamond'", fill: '#ccc0a6', halo: '#050403', width: 3, alpha: 0.9 },
  },
};
const SHARES = [1, 0.8, 0.7, 0.6, 0.5, 0.42];

const browser = await chromium.launch({ args: ['--mute-audio'] });
const page = await browser.newPage({ deviceScaleFactor: 1 });
await page.setContent(`<style>${fonts}</style><body></body>`);
const made = { out: [], sizes: {}, clash: {} };
// One map at a time: all the crops at once are more than one message carries.
for (const map of maps) {
  const part = await page.evaluate(async ({ maps, LOOKS, SHARES }) => {
  for (const kind of Object.values(LOOKS)) for (const look of Object.values(kind)) await document.fonts.load(look.font);
  const out = [];
  const sizes = {};
  for (const map of maps) {
    const image = new Image();
    image.src = map.picture;
    await image.decode();
    const k = image.width / map.meta.width;
    for (const node of map.nodes) {
      const kind = node.kind === 'province' ? 'province' : 'city';
      // A province shows from zoom 0.7, a city from 0.45.
      const zoom = kind === 'province' ? 0.7 : 0.5;
      for (const [look, L] of Object.entries(LOOKS[kind])) for (const fog of [false, true]) {
        const c = document.createElement('canvas');
        [c.width, c.height] = [150, 34];
        const g = c.getContext('2d');
        const w = 150 / zoom; const h = 34 / zoom;
        g.drawImage(image, (node.x - w / 2) * k, (node.y + 40) * k, w * k, h * k, 0, 0, 150, 34);
        g.fillStyle = `rgb(13 17 23 / ${fog ? 0.55 : 0.18})`;
        g.fillRect(0, 0, 150, 34);
        if (fog) { g.fillStyle = 'rgb(6 5 4 / 60%)'; for (let y = 1; y < 34; y += 4) g.fillRect(0, y, 150, 1.4); }
        g.globalAlpha = L.alpha;
        Object.assign(g, { font: L.font, textAlign: 'center', textBaseline: 'middle', lineJoin: 'round', lineWidth: L.width, strokeStyle: L.halo, fillStyle: L.fill, letterSpacing: L.space ?? '0px' });
        g.strokeText(node.name, 75, 17);
        g.fillText(node.name, 75, 17);
        const m = g.measureText(node.name);
        (sizes[`${kind} ${look}`] ??= []).push(m.width);
        for (const share of SHARES) {
          const s = document.createElement('canvas');
          [s.width, s.height] = [Math.round(150 * share), Math.round(34 * share)];
          const sg = s.getContext('2d');
          sg.imageSmoothingQuality = 'high';
          sg.drawImage(c, 0, 0, s.width, s.height);
          const b = document.createElement('canvas');
          [b.width, b.height] = [600, 136];
          const bg = b.getContext('2d');
          bg.imageSmoothingQuality = 'high';
          bg.drawImage(s, 0, 0, 600, 136);
          out.push({ kind, look, fog, share, name: node.name, jpg: b.toDataURL('image/jpeg', 0.95).split(',')[1] });
        }
      }
    }
  }
  // Names of cities that run into another name or onto the ring of another place, with the whole map in view.
  const clash = {};
  for (const look of Object.keys(LOOKS.city)) for (const zoom of [0.5, 0.6]) {
    const g = document.createElement('canvas').getContext('2d');
    Object.assign(g, { font: LOOKS.city[look].font, letterSpacing: LOOKS.city[look].space ?? '0px' });
    let n = 0;
    for (const map of maps) {
      const cities = map.nodes.filter((c) => c.kind !== 'province').map((c) => ({ x: c.x * zoom, y: c.y * zoom + 40, w: g.measureText(c.name).width + 6, id: c.id }));
      for (const c of cities) {
        const name = cities.some((o) => o.id !== c.id && Math.abs(o.x - c.x) < (o.w + c.w) / 2 && Math.abs(o.y - c.y) < 16);
        const ring = map.nodes.some((o) => o.id !== c.id && Math.hypot(Math.max(0, Math.abs(o.x * zoom - c.x) - c.w / 2), Math.max(0, Math.abs(o.y * zoom - c.y) - 8)) < 17);
        if (name || ring) n += 1;
      }
    }
    clash[`${look} zoom ${String(zoom)}`] = n;
  }
  return { out, sizes, clash };
}, { maps: [map], LOOKS, SHARES });
  made.out.push(...part.out);
  for (const [name, n] of Object.entries(part.clash)) made.clash[name] = (made.clash[name] ?? 0) + n;
  for (const [name, list] of Object.entries(part.sizes)) (made.sizes[name] ??= []).push(...list);
}
await browser.close();

const files = made.out.map((o, i) => {
  const path = resolve(tmp, `${String(i)}.jpg`);
  writeFileSync(path, Buffer.from(o.jpg, 'base64'));
  return path;
});
execFileSync('/usr/bin/swiftc', ['-O', resolve(here, 'read.swift'), '-o', resolve(tmp, 'read')]);
const read = new Map(execFileSync(resolve(tmp, 'read'), { input: files.join('\n'), maxBuffer: 1e8, encoding: 'utf8' }).trim().split('\n').map((l) => l.split('\t')));
const plain = (s) => s.toLowerCase().replace(/[^a-z]/g, '');
const table = {};
made.out.forEach((o, i) => {
  const row = (table[`${o.kind} ${o.look} ${o.fog ? 'fog' : 'seen'}`] ??= {});
  const cell = (row[o.share] ??= { n: 0, ok: 0 });
  cell.n += 1;
  if (plain(read.get(files[i]) ?? '') === plain(o.name)) cell.ok += 1;
});
for (const [name, row] of Object.entries(table))
  console.log(name.padEnd(24), SHARES.map((s) => `${String(Math.round((100 * row[s].ok) / row[s].n))} %`.padStart(6)).join(''), ` n ${String(row[1].n)}`);
for (const [name, list] of Object.entries(made.sizes)) console.log('width', name.padEnd(18), 'mean', (list.reduce((a, b) => a + b, 0) / list.length).toFixed(1), 'max', Math.max(...list).toFixed(1));

console.log('names that touch another name or ring:', JSON.stringify(made.clash));
