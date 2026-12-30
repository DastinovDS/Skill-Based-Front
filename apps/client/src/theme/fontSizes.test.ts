import { describe, expect, it } from 'vitest';

// No label of the interface is under 12 px (docs/design/ui-style.md, section 7). The check reads the
// sizes written in the styles and the SVG attributes; the text PixiJS draws on the map is not in it.
const sources = import.meta.glob<string>('../**/*.{svelte,css}', {
  eager: true,
  import: 'default',
  query: '?raw',
});

const FLOOR = 12;
const DECLARATION = /(?<![\w-])font(?:-size)?\s*:\s*([^;{}]+)[;}]/g;
const ATTRIBUTE = /(?<![\w-])font-size=(?:"|\{(?:Math\.max\()?)([\d.]+)/g;

/** The sizes in px a style or an attribute writes, the smaller ones only. */
function small(source: string): number[] {
  const sizes = [
    ...[...source.matchAll(DECLARATION)].flatMap(([, value = '']) => {
      // The first length of a `font` shorthand is its size, the one after "/" the line height.
      const size = /([\d.]+)px/.exec(value.split('/')[0] ?? '');
      return size === null ? [] : [Number(size[1])];
    }),
    ...[...source.matchAll(ATTRIBUTE)].map(([, size]) => Number(size)),
  ];
  return sizes.filter((size) => size < FLOOR);
}

describe('label sizes', () => {
  it('reads the sources', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(50);
  });

  it('finds a small size in every way of writing one', () => {
    const written = 'a { font: 500 11.5px / 1.3 x; } b { font-size: calc(10px * var(--k)) }';
    expect(small(`${written} <text font-size={Math.max(9, r)}>`)).toEqual([11.5, 10, 9]);
  });

  it('writes no size under 12 px', () => {
    const found = Object.entries(sources).flatMap(([path, source]) =>
      small(source).map((size) => `${path}: ${String(size)}px`),
    );
    expect(found).toEqual([]);
  });
});
