// Builds docs/design/mockups/bounce-sweep.html: one self-contained page (scripts, the recorded films, the
// maps, their backgrounds and the fonts inside). It bundles the client's own map scene, with the roads of
// `../bounce-and-roads` (B Inlay) and the numbers of `../unit-number` (B Two inks).
//
//   mise exec -- uv run python docs/design/mockups/src/bounce-sweep/record.py <rec dir>
//   mise exec -- node docs/design/mockups/src/bounce-sweep/build.mjs <rec dir> [out.html]
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../../../..');
const client = resolve(root, 'apps/client');
const render = resolve(client, 'src/render');
const rec = resolve(process.argv[2] ?? 'rec');
const out = resolve(process.argv[3] ?? resolve(here, '../../bounce-sweep.html'));

const load = (path) => import(pathToFileURL(resolve(client, 'node_modules', path)).href);
const { svelte } = await load('@sveltejs/vite-plugin-svelte/src/index.js');
const { build } = await load('vite/dist/node/index.js');

/** The views of the client this mockup replaces: own roads are the Inlay, the number is Two inks. */
const VIEWS = {
  'mapView.ts': '../bounce-and-roads/views/mapView.ts',
  'shapes.ts': '../unit-number/views/shapes.ts',
  'figureView.ts': '../unit-number/views/figureView.ts',
};
const NOW = `import { here } from ${JSON.stringify(resolve(here, '../unit-number/now.ts'))};\n`;
/** Lines of the client that #1156 replaces (the range of an enemy at the foot of its place): a missing one fails the build. */
const PATCHES = {
  'placeLayout.ts': [
    [
      'export function figureText(look: PlaceLook): string | null {',
      `export function figureText(look: PlaceLook): string | null {
  if (!here.capacity && look.span !== null) return look.span;`,
    ],
    [/^/, NOW],
  ],
  'mapSigns.ts': [
    ['signs.capacity ||\n', 'signs.capacity ||\n    here.feet.has(id) ||\n'],
    [/^/, NOW],
  ],
};
/** `real:<name>` inside a view of the mockup is the client's own file. */
const swap = {
  name: 'swap-views',
  enforce: 'pre',
  resolveId(source, importer) {
    if (source.startsWith('real:')) return resolve(render, `${source.slice(5)}.ts`);
    if (source === 'pixi.js' || source === 'pixi.js/unsafe-eval')
      return this.resolve(source, resolve(render, 'boot.ts'), { skipSelf: true });
    const path = source.startsWith('.') && importer !== undefined ? resolve(dirname(importer), source) : source;
    if (dirname(path) !== render) return null;
    const view = VIEWS[path.slice(render.length + 1)];
    return view === undefined ? null : resolve(here, view);
  },
  transform(code, id) {
    if (dirname(id) !== render) return null;
    let next = code;
    for (const [from, to] of PATCHES[id.slice(render.length + 1)] ?? []) {
      if (typeof from === 'string' && !next.includes(from)) throw new Error(`${id}: not found: ${from}`);
      next = next.replace(from, () => to);
    }
    return next;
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
    lib: { entry: resolve(here, 'page.ts'), formats: ['iife'], name: 'BounceSweep' },
  },
});
const chunks = (Array.isArray(result) ? result : [result]).flatMap((r) => r.output);
const script = chunks.find((c) => c.type === 'chunk').code;

const b64 = (path) => readFileSync(path).toString('base64');
const json = (path) => JSON.parse(readFileSync(resolve(root, path), 'utf8'));
const films = readdirSync(rec).filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -5));
const maps = [...new Set(films.map((name) => name.split('.')[0]))].map((name) => [
  name,
  {
    map: json(`maps/${name}.json`),
    geo: json(`maps/geo/${name}.json`),
    background: `data:image/webp;base64,${b64(resolve(root, `maps/${name}.bg.webp`))}`,
  },
]);
const data = {
  maps: Object.fromEntries(maps),
  films: Object.fromEntries(films.map((name) => [name, gzipSync(readFileSync(resolve(rec, `${name}.json`)), { level: 9 }).toString('base64')])),
};
const page = readFileSync(resolve(here, 'page.html'), 'utf8')
  .replace('__FONT__', () => `data:font/woff2;base64,${b64(resolve(client, 'src/theme/fonts/ebgaramond.woff2'))}`)
  .replace('__DATA__', () => JSON.stringify(data).replaceAll('<', '\\u003c'))
  .replace('__SCRIPT__', () => script.replaceAll('</script', '<\\/script'));
writeFileSync(out, page);
console.log(`${out}: ${String(Math.round(page.length / 1024))} KB (script ${String(Math.round(script.length / 1024))} KB)`);
