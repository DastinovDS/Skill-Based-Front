// Builds docs/design/mockups/older-hand.html: one self-contained page. The game inside its frame is a document
// of its own: the client's map, interface, styles, fonts and texts over a recorded film; what the mockup
// changes is in `views/`, `marks.ts` and the few replaced lines of `PATCHES`.
//
//   mise exec -- uv run python docs/design/mockups/src/older-hand/record.py <rec dir>
//   mise exec -- node docs/design/mockups/src/older-hand/build.mjs <rec dir> [out.html]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../../../..');
const client = resolve(root, 'apps/client');
const src = resolve(client, 'src');
const rec = resolve(process.argv[2] ?? 'rec');
const out = resolve(process.argv[3] ?? resolve(here, '../../older-hand.html'));
const load = (path) => import(pathToFileURL(resolve(client, 'node_modules', path)).href);
const { svelte } = await load('@sveltejs/vite-plugin-svelte/src/index.js');
const { build } = await load('vite/dist/node/index.js');

const use = (names, file) => [/^/, `import { ${names} } from ${JSON.stringify(resolve(here, file))};\n`];
/** Lines of the client that the mockup replaces: a missing one fails the build. */
const PATCHES = {
  'render/nameView.ts': [
    ['new TextStyle({\n        fontFamily', 'new TextStyle(nameStyle(kind, {\n        fontFamily'],
    ["stroke: { color: BG, width: CAPTION.strokePx, join: 'round' },\n      });", "stroke: { color: BG, width: CAPTION.strokePx, join: 'round' },\n      }));"],
    ['y: CAPTION.gapPx,', 'y: CAPTION.gapPx + nameShift(kind),'],
    ['alpha: CAPTION[kind].alpha,', 'alpha: nameAlpha(kind, CAPTION[kind].alpha),'],
    ['CAPTION[caption.kind].alpha * names.of(id)', 'nameAlpha(caption.kind, CAPTION[caption.kind].alpha) * names.of(id)'],
    use('nameAlpha, nameStyle, nameShift', 'marks.ts'),
  ],
  'render/fogView.ts': [
    ['this.ageStyle = new TextStyle({', 'this.ageStyle = new TextStyle(counter({'],
    ['stroke: GHOST_AGE_STROKE,\n    });', 'stroke: GHOST_AGE_STROKE,\n    }));'],
    ["this.age = new Text({ text: '', style, anchor: { x: 0.5, y: 1 }, resolution });", "this.age = plated(new Text({ text: '', style, anchor: { x: 0.5, y: 1 }, resolution }));"],
    // The range of a memory stands in the helmet too, as on the road.
    ['counts, range, ghost: true }', "counts, range, ghost: true, rangeInside: hand.plate !== 'now' }"],
    use('counter, plated', 'marks.ts'),
    use('hand', 'hand.ts'),
  ],
  'render/shapes.ts': [
    ['this.textStyle = new TextStyle({', 'this.textStyle = new TextStyle(counter({'],
    ['fill: GLYPH_COLOR,\n    });', 'fill: INK,\n    }));'],
    use('counter', 'marks.ts'),
  ],
  'render/entityView.ts': [
    ["new Text({\n          text: '',\n          style: this.kit.textStyle,\n          anchor: { x: 0, y: 0.5 },\n          resolution: this.labelResolution,\n        }),", "plated(new Text({\n          text: '',\n          style: this.kit.textStyle,\n          anchor: { x: 0, y: 0.5 },\n          resolution: this.labelResolution,\n        })),"],
    use('plated', 'marks.ts'),
  ],
  'render/bakedShapes.ts': [
    ['style = new TextStyle({\n      fontFamily: \'system-ui', 'style = new TextStyle(badgeNumber({\n      fontFamily: \'system-ui'],
    ["stroke: { color: CUT, width: 3, join: 'round' },\n    });\n    badgeStyles", "stroke: { color: CUT, width: 3, join: 'round' },\n    }));\n    badgeStyles"],
    use('badgeNumber', 'marks.ts'),
  ],
  'render/groupOrderView.ts': [
    ['private readonly style = new TextStyle({', 'private readonly style = new TextStyle(counter({'],
    ["stroke: { color: BG, width: 3, join: 'round' },\n  });", "stroke: { color: BG, width: 3, join: 'round' },\n  }));"],
    ["text = new Text({ text: '', style: this.style, resolution: this.resolution });", "text = plated(new Text({ text: '', style: this.style, resolution: this.resolution }));"],
    use('counter, plated', 'marks.ts'),
  ],
  'render/overlayView.ts': [
    ['etaStyle = new TextStyle({', 'etaStyle = new TextStyle(timeStyle({'],
    ["stroke: { color: BG, width: 3, join: 'round' },\n  });", "stroke: { color: BG, width: 3, join: 'round' },\n  }, 17, false));"],
    ['bonusStyle = new TextStyle({', 'bonusStyle = new TextStyle(timeStyle({'],
    ["fontWeight: '700',\n    fill: PAPER,\n  });", "fontWeight: '700',\n    fill: PAPER,\n  }, 18, true));"],
    ['sealStyle = new TextStyle({', 'sealStyle = new TextStyle(badgeNumber({'],
    ["fontWeight: '600',\n    fill: INK,\n  });", "fontWeight: '600',\n    fill: INK,\n  }));"],
    ['this.etaDisc\n      .circle(0, 0, M.radius)', "if (hand.time !== 'now') timeDisc(this.etaDisc, this.own);\n    else this.etaDisc\n      .circle(0, 0, M.radius)"],
    ['this.etaGlyph.visible = true;', "this.etaGlyph.visible = hand.time === 'now';"],
    ['this.eta.scale.set(scale);', 'timePlate(this.etaDisc, this.etaText, this.own);\n    this.eta.scale.set(scale);'],
    ['private drawBonus(value: string): void {', "private drawBonus(value: string): void {\n    if (hand.time !== 'now') {\n      bonusPlate(this.bonusPill, this.bonusText, value);\n      this.bonusKey = value;\n      return;\n    }"],
    use('badgeNumber, bonusPlate, timeDisc, timePlate, timeStyle', 'marks.ts'),
    use('hand', 'hand.ts'),
  ],
  'render/sightView.ts': [
    [".stroke({ color: PAPER, alpha: 0.5, width: 1 });", ".stroke({ color: PAPER, alpha: hand.terrain === 'now' ? 0.5 : 0, width: 1 });"],
    ['.fill({ color: BG, alpha: 0.9 })', ".fill({ color: hand.terrain === 'now' ? BG : DARK_PLATE, alpha: 0.9 })"],
    ['g.rect(x, y, width * k, h * k).fill(PAPER);', "g.rect(x, y, width * k, h * k).fill(hand.terrain === 'now' ? PAPER : INK);"],
    ['            color: PAPER,\n', "            color: hand.terrain === 'now' ? PAPER : INK,\n"],
    ["import { BG, PAPER } from './style.ts';", "import { BG, DARK_PLATE, INK, PAPER } from './style.ts';"],
    use('hand', 'hand.ts'),
  ],
  'render/mapView.ts': [
    ["private drawPatternGround(): Graphics {", "private drawPatternGround(): Graphics {\n    if (hand.terrain !== 'now') {\n      const made = patternGround(this.map, this.cells, this.convex);\n      this.stampParent.addChildAt(made, this.stampParent.getChildIndex(this.mapFrame));\n      made.visible = this.terrainMode;\n      return made;\n    }"],
    ['this.backdrop.visible = !flat;', "this.backdrop.visible = !flat || hand.terrain === 'B';"],
    use('patternGround', 'marks.ts'),
    use('hand', 'hand.ts'),
  ],
  // The page keeps the place on the map when a version is switched, and films it.
  'render/GameCanvas.svelte': [
    ['export function fitMap(): void {', 'export function inner(): { scene: MapScene | null; app: Application | null } {\n    return { scene, app };\n  }\n\n  export function fitMap(): void {'],
    ['antialias: true,', 'antialias: true,\n        preserveDrawingBuffer: true,'],
  ],
};
const inClient = (id) => (id.startsWith(`${src}/`) ? id.slice(src.length + 1) : null);
const swap = {
  name: 'swap-views',
  enforce: 'pre',
  resolveId(source, importer) {
    if (source.startsWith('real:')) return resolve(src, source.slice(5));
    // The sources here stand outside the client: its packages are the client's.
    if (/^(svelte|pixi\.js)(\/|$)/.test(source) && !importer?.startsWith(client)) return this.resolve(source, resolve(src, 'main.ts'), { skipSelf: true });
    if (importer === undefined || !source.startsWith('.')) return null;
    const name = inClient(resolve(dirname(importer), source));
    if (name === null) return null;
    const file = resolve(here, 'views', name);
    return existsSync(file) ? file : null;
  },
  transform(code, id) {
    const list = PATCHES[inClient(id) ?? ''];
    if (list === undefined) return null;
    let next = code;
    for (const [from, to] of list) {
      if (typeof from === 'string' && !next.includes(from)) throw new Error(`${id}: not found: ${from}`);
      next = next.replace(from, () => to);
    }
    return next;
  },
};
const bundle = async (entry, name) => {
  const result = await build({
    configFile: false,
    root: client,
    logLevel: 'warn',
    plugins: [swap, svelte({ configFile: false, compilerOptions: { runes: true } })],
    resolve: { alias: { '@client': src } },
    build: { write: false, minify: true, target: 'es2022', cssCodeSplit: false, lib: { entry: resolve(here, entry), formats: ['iife'], name } },
  });
  const files = (Array.isArray(result) ? result : [result]).flatMap((r) => r.output);
  return {
    js: files.find((f) => f.type === 'chunk').code,
    css: files.filter((f) => f.type === 'asset' && f.fileName.endsWith('.css')).map((f) => String(f.source)).join('\n'),
  };
};
const screen = await bundle('screen.svelte.ts', 'OlderHand');
screen.js = screen.js.replaceAll('</script', '<\\/script');
const { js } = await bundle('page.ts', 'Page');

const b64 = (path) => readFileSync(resolve(root, path)).toString('base64');
const json = (path) => JSON.parse(readFileSync(resolve(root, path), 'utf8'));
const data = {
  map: json('maps/ridge.json'),
  geo: json('maps/geo/ridge.json'),
  background: `data:image/webp;base64,${b64('maps/ridge.bg.webp')}`,
  film: gzipSync(readFileSync(resolve(rec, 'ridge.march.json')), { level: 9 }).toString('base64'),
};
const safe = (value) => JSON.stringify(value).replaceAll('<', '\\u003c');
const page = readFileSync(resolve(here, 'page.html'), 'utf8')
  .replace('__FONT__', () => `data:font/woff2;base64,${b64('apps/client/src/theme/fonts/ebgaramond.woff2')}`)
  .replace('__SCREEN__', () => safe(screen))
  .replace('__DATA__', () => safe(data))
  .replace('__SCRIPT__', () => js.replaceAll('</script', '<\\/script'));
writeFileSync(out, page);
console.log(`${out}: ${String(Math.round(page.length / 1024))} KB (screen ${String(Math.round(screen.js.length / 1024))} KB)`);
