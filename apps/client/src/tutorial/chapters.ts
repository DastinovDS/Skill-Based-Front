/**
 * The tutorial chapters (#806, `docs/design/tutorial.md`, section 7.3): the chapter files of
 * `tutorial/chapters/` and their maps of `maps/tutorial/`, bundled at build time like the menu maps
 * (`app/menuMap.ts`). The server reads the same files and walks the beats; the client draws the
 * beat it names (`tutorial` message), so nothing here decides a trigger or a goal.
 */
import type { Beat, Chapter, ChapterId, MapFile } from '../protocol.gen.ts';

const files = import.meta.glob<Chapter>('../../../../tutorial/chapters/*.json', {
  eager: true,
  import: 'default',
});
const maps = import.meta.glob<MapFile>('../../../../maps/tutorial/*.json', {
  eager: true,
  import: 'default',
});
// The baked grounds of the chapter maps (fetched when the chapter select shows the map, not bundled inline).
const grounds = import.meta.glob<string>('../../../../maps/tutorial/*.bg.webp', {
  eager: true,
  import: 'default',
  query: '?url',
});

/** The chapters of the main road, I to V, in order. */
export const MAIN_CHAPTERS = ['units', 'economy', 'building', 'attack', 'defence'] as const;
/** The Advanced chapters, I and II; they open when V is done (Q8). */
export const ADVANCED_CHAPTERS = ['group-orders', 'supply-distribution'] as const;
/** Every chapter, main road first. */
export const CHAPTER_IDS: readonly ChapterId[] = [...MAIN_CHAPTERS, ...ADVANCED_CHAPTERS];

const byId = new Map<string, Chapter>();
for (const chapter of Object.values(files)) byId.set(chapter.id, chapter);

/** The chapter file of `id`; a chapter id always has one (the build bundles them all). */
export function chapterOf(id: ChapterId): Chapter {
  const chapter = byId.get(id);
  if (chapter === undefined)
    throw new Error(`the chapter file tutorial/chapters/${id}.json is missing`);
  return chapter;
}

export function isChapterId(value: unknown): value is ChapterId {
  return typeof value === 'string' && CHAPTER_IDS.some((id) => id === value);
}

/** The map of a chapter (`maps/tutorial/<map>.json`). */
export function chapterMap(chapter: Chapter): MapFile {
  const found = Object.entries(maps).find(([path]) => path.endsWith(`/${chapter.map}.json`));
  if (found === undefined)
    throw new Error(`the chapter map maps/tutorial/${chapter.map}.json is missing`);
  return found[1];
}

/** The URL of the baked ground of a chapter map, or null. */
export function chapterGround(chapter: Chapter): string | null {
  const found = Object.entries(grounds).find(([path]) => path.endsWith(`/${chapter.map}.bg.webp`));
  return found === undefined ? null : found[1];
}

const ROMAN = ['I', 'II', 'III', 'IV', 'V'] as const;

/** The numeral of a chapter on its road: I to V, or I and II on the Advanced road. */
export function numeral(chapter: Chapter): string {
  return ROMAN[chapter.number - 1] ?? String(chapter.number);
}

/** How many goals the chapter select lists (`tutorial.<id>.goal<n>` for n = 1..count). */
export const GOAL_COUNT: Readonly<Record<ChapterId, number>> = {
  units: 1,
  economy: 1,
  building: 3,
  attack: 2,
  defence: 2,
  'group-orders': 1,
  'supply-distribution': 1,
};

/** Where a beat stands in its chapter: its index in `beats`, or the failure beat. */
export interface BeatAt {
  readonly beat: Beat;
  /** Index in `chapter.beats`; -1 for a failure beat. */
  readonly index: number;
  readonly fail: boolean;
}

export function beatAt(chapter: Chapter, id: string | null): BeatAt | null {
  if (id === null) return null;
  const index = chapter.beats.findIndex((b) => b.id === id);
  if (index >= 0) return { beat: chapter.beats[index] as Beat, index, fail: false };
  const fail = chapter.fails?.find((b) => b.id === id);
  return fail === undefined ? null : { beat: fail, index: -1, fail: true };
}

/** The node id of a place named in a chapter file, or undefined. */
export function nodeNamed(map: MapFile, name: string): number | undefined {
  return map.nodes.find((n) => n.name === name)?.id;
}
