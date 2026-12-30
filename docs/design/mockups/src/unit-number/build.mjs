// Builds docs/design/mockups/unit-number.html: one self-contained page (scripts, the recorded films, the
// maps, their backgrounds and the font inside). It bundles the client's own renderer; what the mockup
// changes is in `views/` and in the few replaced lines of `PATCHES`.
//
//   mise exec -- uv run python docs/design/mockups/src/unit-number/record.py <rec dir>
//   mise exec -- node docs/design/mockups/src/unit-number/build.mjs <rec dir> [out.html]
//
// With the films of `record.py <rec dir> all` the page is the one `measure.mjs` and the readers take.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../../../..');
const client = resolve(root, 'apps/client');
const render = resolve(client, 'src/render');
const rec = resolve(process.argv[2] ?? 'rec');
const out = resolve(process.argv[3] ?? resolve(here, '../../unit-number.html'));

const load = (path) => import(pathToFileURL(resolve(client, 'node_modules', path)).href);
const { svelte } = await load('@sveltejs/vite-plugin-svelte/src/index.js');
const { build } = await load('vite/dist/node/index.js');

const NOW = `import { here } from ${JSON.stringify(resolve(here, 'now.ts'))};\n`;
/** Lines of the client that the mockup replaces: a missing one fails the build. */
const PATCHES = {
  // Look E: a helmet has a higher least size, and the edge of a place steps out for it.
  'style.ts': [
    ['export const UNIT_MIN_SIDE_PX = 20;', 'export let UNIT_MIN_SIDE_PX = 20;\nexport const setLeastSide = (px: number): void => { UNIT_MIN_SIDE_PX = px; };'],
  ],
  // The count or the range alone at the foot of a place, where the client writes the count and the room.
  'placeLayout.ts': [
    ['export function figureText(look: PlaceLook): string | null {', `export function figureText(look: PlaceLook): string | null {
  if (here.look !== 'now' && !here.capacity) {
    // From far out a fight is one helmet a side: its own plate stands here.
    if (here.look === 'C' && look.fighting && here.zoom < 0.75) return null;
    if (look.span !== null) return look.span;
    if (here.look === 'C' && look.units !== null && look.units < look.capacity) return look.units === 0 ? null : String(look.units);
  }`],
    [/^/, NOW],
  ],
  'mapSigns.ts': [
    ['signs.capacity ||\n', 'signs.capacity ||\n    here.feet.has(id) ||\n'],
    [/^/, NOW],
  ],
};
const swap = {
  name: 'swap-views',
  enforce: 'pre',
  resolveId(source, importer) {
    if (source.startsWith('real:')) return resolve(render, `${source.slice(5)}.ts`);
    if (source === 'pixi.js' || source === 'pixi.js/unsafe-eval')
      return this.resolve(source, resolve(render, 'boot.ts'), { skipSelf: true });
    const path = source.startsWith('.') && importer !== undefined ? resolve(dirname(importer), source) : source;
    if (dirname(path) !== render) return null;
    const file = resolve(here, 'views', path.slice(render.length + 1));
    return existsSync(file) ? file : null;
  },
  transform(code, id) {
    if (dirname(id) !== render) return null;
    const list = PATCHES[id.slice(render.length + 1)];
    if (list === undefined) return null;
    let next = code;
    for (const [from, to] of list) {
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
    lib: { entry: resolve(here, 'page.ts'), formats: ['iife'], name: 'UnitNumber' },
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
