// Builds docs/design/mockups/fight-line-up.html: one self-contained page (scripts, the recorded
// cases, the map, its background and the font inside). It bundles the client's own renderer from
// apps/client/src/render, so T0 is the client itself, and swaps in the views of `views/`.
//
//   mise exec -- uv run python docs/design/mockups/src/fight-line-up/record.py <rec dir>
//   mise exec -- node docs/design/mockups/src/fight-line-up/build.mjs <rec dir> [out.html]
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../../../..');
const client = resolve(root, 'apps/client');
const render = resolve(client, 'src/render');
const rec = resolve(process.argv[2] ?? 'rec');
const out = resolve(process.argv[3] ?? resolve(here, '../../fight-line-up.html'));

const { svelte } = await import(
  pathToFileURL(resolve(client, 'node_modules/@sveltejs/vite-plugin-svelte/src/index.js')).href
);
const { build } = await import(pathToFileURL(resolve(client, 'node_modules/vite/dist/node/index.js')).href);

/** The client's views that the mockup replaces; `real:<name>` inside them is the client's own file. */
const SWAPPED = ['fightView', 'nameView', 'intentView', 'entityView', 'shapes', 'bakedShapes', 'alertView'];
const swap = {
  name: 'swap-views',
  enforce: 'pre',
  resolveId(source, importer) {
    if (source.startsWith('real:')) return resolve(render, `${source.slice(5)}.ts`);
    if (source === 'pixi.js' || source === 'pixi.js/unsafe-eval')
      return this.resolve(source, resolve(render, 'boot.ts'), { skipSelf: true });
    // From a file of the client (`./shapes.ts`) and from the mockup (`@client/render/shapes.ts`, an alias).
    const name = /^\.\/(\w+)\.ts$/.exec(source)?.[1];
    const path = name === undefined ? source : importer === undefined ? '' : resolve(dirname(importer), source);
    const swapped = SWAPPED.find((x) => path === resolve(render, `${x}.ts`));
    if (swapped !== undefined) return resolve(here, 'views', `${swapped}.ts`);
    return null;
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
    lib: { entry: resolve(here, 'page.ts'), formats: ['iife'], name: 'FightLineUp' },
  },
});
const chunks = (Array.isArray(result) ? result : [result]).flatMap((r) => r.output);
const script = chunks.find((c) => c.type === 'chunk').code;

const b64 = (path) => readFileSync(path).toString('base64');
// `<case>.json` is the game as it is; `<case>.contact.json` takes the plains charge at contact (accepted by
// the owner on 2026-12-27, not in the simulation yet): the page plays that one where there is one.
const names = readdirSync(rec).filter((name) => name.endsWith('.json'));
const cases = names
  .filter((name) => name.split('.').length === 2)
  .map((name) => name.slice(0, -5))
  .map((name) => [name, names.includes(`${name}.contact.json`) ? `${name}.contact.json` : `${name}.json`])
  .map(([name, file]) => [name, gzipSync(readFileSync(resolve(rec, file)), { level: 9 }).toString('base64')]);
const map = JSON.parse(readFileSync(resolve(root, 'maps/ridge.json'), 'utf8'));
const geo = JSON.parse(readFileSync(resolve(root, 'maps/geo/ridge.json'), 'utf8'));
const data = {
  map,
  geo,
  background: `data:image/webp;base64,${b64(resolve(root, 'maps/ridge.bg.webp'))}`,
  cases: Object.fromEntries(cases),
};
const font = `data:font/woff2;base64,${b64(resolve(client, 'src/theme/fonts/ebgaramond.woff2'))}`;
const page = readFileSync(resolve(here, 'page.html'), 'utf8')
  .replace('__FONT__', () => font)
  .replace('__DATA__', () => JSON.stringify(data).replaceAll('<', '\\u003c'))
  .replace('__SCRIPT__', () => script.replaceAll('</script', '<\\/script'));
writeFileSync(out, page);
console.log(`${out}: ${String(Math.round(page.length / 1024))} KB (script ${String(Math.round(script.length / 1024))} KB)`);
