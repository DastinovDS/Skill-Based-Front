// Builds docs/design/mockups/chapter-screens.html: one self-contained page. The screen inside its frame is a
// document of its own with the client's styles, fonts, texts, maps and components, so the media and container
// queries see the real size.
//
//   mise exec -- node docs/design/mockups/src/chapter-screens/build.mjs [out.html]
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../../../..');
const client = resolve(root, 'apps/client');
const out = resolve(process.argv[2] ?? resolve(here, '../../chapter-screens.html'));
const load = (path) => import(pathToFileURL(resolve(client, 'node_modules', path)).href);
const { svelte } = await load('@sveltejs/vite-plugin-svelte/src/index.js');
const { build } = await load('vite/dist/node/index.js');

/** Only the grounds these screens show go into the page. */
const trim = {
  name: 'trim-grounds',
  enforce: 'pre',
  // The sources here stand outside the client: Svelte is the client's.
  resolveId(source, importer) {
    return /^svelte(\/|$)/.test(source) && !importer?.startsWith(client) ? this.resolve(source, resolve(client, 'src/main.ts'), { skipSelf: true }) : null;
  },
  transform(code, id) {
    if (id.endsWith('src/tutorial/chapters.ts')) return code
        .replace('maps/tutorial/*.bg.webp', 'maps/tutorial/tut-{attack,build,defence,flow,group,move,supply}.bg.webp')
        // Rally points leave the road (#1104), so supply distribution is Advanced II.
        .replace('ROMAN[chapter.number - 1]', "ROMAN[chapter.id === 'supply-distribution' ? 1 : chapter.number - 1]");
    if (id.endsWith('src/app/menuMap.ts')) return code.replace('maps/menu/*.bg.webp', 'maps/menu/marches.bg.webp');
    return null;
  },
};
const bundle = async (entry, name) => {
  const result = await build({
    configFile: false,
    root: client,
    logLevel: 'warn',
    plugins: [trim, svelte({ configFile: false, compilerOptions: { runes: true } })],
    resolve: {
      alias: { '@client': resolve(client, 'src') },
    },
    build: { write: false, minify: true, target: 'es2022', cssCodeSplit: false, lib: { entry: resolve(here, entry), formats: ['iife'], name } },
  });
  const files = (Array.isArray(result) ? result : [result]).flatMap((r) => r.output);
  return {
    js: files.find((f) => f.type === 'chunk').code,
    css: files.filter((f) => f.type === 'asset' && f.fileName.endsWith('.css')).map((f) => String(f.source)).join('\n'),
  };
};
const screen = await bundle('screen.svelte.ts', 'ChapterScreens');
screen.js = screen.js.replaceAll('</script', '<\\/script');
const { js } = await bundle('page.ts', 'Page');
const font = readFileSync(resolve(client, 'src/theme/fonts/ebgaramond.woff2')).toString('base64');
const page = readFileSync(resolve(here, 'page.html'), 'utf8')
  .replace('__FONT__', () => `data:font/woff2;base64,${font}`)
  .replace('__SCREEN__', () => JSON.stringify(screen).replaceAll('<', '\\u003c'))
  .replace('__SCRIPT__', () => js.replaceAll('</script', '<\\/script'));
writeFileSync(out, page);
console.log(`${out}: ${String(Math.round(page.length / 1024))} KB`);
