// Builds docs/design/mockups/fallen.html: one self-contained page (scripts, the recorded films,
// the map, its background and the font inside). It bundles the client's own renderer with
// the views of the accepted looks (`../recruit-at-city/views`, `../fight-line-up/views`) and on top of
// them the ones in `views/` here.
//
//   mise exec -- uv run python docs/design/mockups/src/fallen/record.py <rec dir>
//   mise exec -- node docs/design/mockups/src/fallen/build.mjs <rec dir> [out.html]
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url));
const layers = [here, resolve(here, '../recruit-at-city'), resolve(here, '../fight-line-up')];
const root = resolve(here, '../../../../..');
const client = resolve(root, 'apps/client');
const render = resolve(client, 'src/render');
const rec = resolve(process.argv[2] ?? 'rec');
const out = resolve(process.argv[3] ?? resolve(here, '../../fallen.html'));

const load = (path) => import(pathToFileURL(resolve(client, 'node_modules', path)).href);
const { svelte } = await load('@sveltejs/vite-plugin-svelte/src/index.js');
const { build } = await load('vite/dist/node/index.js');

/** The client's views that the mockups replace; `real:<name>` inside them is the client's own file. */
const SWAPPED = ['fightView', 'nameView', 'intentView', 'entityView', 'shapes', 'bakedShapes', 'alertView'];
const swap = {
  name: 'swap-views',
  enforce: 'pre',
  resolveId(source, importer) {
    if (source.startsWith('real:')) return resolve(render, `${source.slice(5)}.ts`);
    if (source === 'pixi.js' || source === 'pixi.js/unsafe-eval')
      return this.resolve(source, resolve(render, 'boot.ts'), { skipSelf: true });
    const name = /^\.\/(\w+)\.ts$/.exec(source)?.[1];
    const path = name === undefined ? source : importer === undefined ? '' : resolve(dirname(importer), source);
    const swapped = SWAPPED.find((x) => path === resolve(render, `${x}.ts`));
    if (swapped === undefined) return null;
    return layers.map((dir) => resolve(dir, 'views', `${swapped}.ts`)).find((file) => existsSync(file)) ?? null;
  },
};

const result = await build({
  configFile: false,
  root: client,
  logLevel: 'warn',
  plugins: [swap, svelte({ configFile: false, compilerOptions: { css: 'injected' } })],
  resolve: { alias: { '@client': resolve(client, 'src') } },
  build: {
    write: false,
    minify: true,
    target: 'es2022',
    lib: { entry: resolve(here, 'page.ts'), formats: ['iife'], name: 'Fallen' },
  },
});
const chunks = (Array.isArray(result) ? result : [result]).flatMap((r) => r.output);
const script = chunks.find((c) => c.type === 'chunk').code;

const b64 = (path) => readFileSync(path).toString('base64');
const json = (path) => JSON.parse(readFileSync(resolve(root, path), 'utf8'));
const films = readdirSync(rec).filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -5));
const data = {
  map: json('maps/ridge.json'),
  geo: json('maps/geo/ridge.json'),
  background: `data:image/webp;base64,${b64(resolve(root, 'maps/ridge.bg.webp'))}`,
  cases: Object.fromEntries(films.map((name) => [name, gzipSync(readFileSync(resolve(rec, `${name}.json`)), { level: 9 }).toString('base64')])),
};
const page = readFileSync(resolve(here, 'page.html'), 'utf8')
  .replace('__FONT__', () => `data:font/woff2;base64,${b64(resolve(client, 'src/theme/fonts/ebgaramond.woff2'))}`)
  .replace('__DATA__', () => JSON.stringify(data).replaceAll('<', '\\u003c'))
  .replace('__SCRIPT__', () => script.replaceAll('</script', '<\\/script'));
writeFileSync(out, page);
console.log(`${out}: ${String(Math.round(page.length / 1024))} KB (script ${String(Math.round(script.length / 1024))} KB)`);
