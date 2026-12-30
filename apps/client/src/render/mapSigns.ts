/**
 * Which signs of a place the map shows (ui-style 93, #1107): its name and the figure of its room
 * ("5/8"). Two settings of the player (`City names`, `City capacity`) and the places that show a sign
 * by themselves. Pure rules and one page-wide choice (as `motion.ts`), no PixiJS.
 */
import { easeSettle } from '../theme/tokens.ts';
import { SIGN_FADE_MS } from './style.ts';

/** The two settings: a sign is on at every place, or only where it has a reason. */
export interface MapSigns {
  readonly names: boolean;
  readonly capacity: boolean;
}

export const DEFAULT_SIGNS: MapSigns = { names: true, capacity: false };

let chosen: MapSigns = DEFAULT_SIGNS;

/** The choice of the player (`app/settingsState.svelte.ts`). */
export function setMapSigns(signs: MapSigns): void {
  chosen = signs;
}

export function mapSigns(): MapSigns {
  return chosen;
}

/** Why a place shows a sign whose setting is off. */
export interface SignReasons {
  /** The place under the pointer and the selected one (`null`: none). */
  readonly hover: number | null;
  readonly selected: number | null;
  /** Where the selected own groups can go: `reach.nodes` and `reach.split` of the server. */
  readonly targets: ReadonlySet<number>;
  /** Places as full as they may be, or over it (`isFull`). */
  readonly full: ReadonlySet<number>;
  /** Places where only a range of the enemy's units is known (`3-5`). */
  readonly ranges: ReadonlySet<number>;
  /** Places an alert or a toast speaks of now. */
  readonly spoken: readonly number[];
}

/** The place `id` shows its name. */
export function nameDue(id: number, signs: MapSigns, why: SignReasons): boolean {
  return signs.names || id === why.hover || id === why.selected || why.spoken.includes(id);
}

/**
 * The place `id` shows its figure (a province without units has none to show). A range is too wide for the
 * helmet, so it always stands there (#1156).
 */
export function figureDue(id: number, signs: MapSigns, why: SignReasons): boolean {
  return why.ranges.has(id) || roomDue(id, signs, why);
}

/** The figure of `id` says the room of the place too ("5/8"), not the range alone. */
export function roomDue(id: number, signs: MapSigns, why: SignReasons): boolean {
  return (
    signs.capacity ||
    id === why.hover ||
    id === why.selected ||
    why.full.has(id) ||
    why.targets.has(id)
  );
}

/** Full: as many units as the place holds, or more; units nobody knows exactly are not full. */
export function isFull(units: number | null, capacity: number | null): boolean {
  return units !== null && capacity !== null && units >= capacity;
}

/**
 * How much of a sign each place shows now, 0 to 1. A sign comes and goes in `SIGN_FADE_MS`, turns back
 * from where it is, and with less motion is there or gone at once.
 */
export class SignFade {
  private readonly share: number[];

  constructor(count: number) {
    this.share = new Array<number>(count).fill(0);
  }

  /** A frame of `ms` (`Infinity`: at once); returns the places whose sign moved. */
  step(due: (id: number) => boolean, ms: number): number[] {
    const by = ms / SIGN_FADE_MS;
    const moved: number[] = [];
    for (let id = 0; id < this.share.length; id++) {
      const from = this.share[id] ?? 0;
      const to = due(id) ? 1 : 0;
      if (from === to) continue;
      this.share[id] = to > from ? Math.min(1, from + by) : Math.max(0, from - by);
      moved.push(id);
    }
    return moved;
  }

  of(id: number): number {
    return easeSettle(this.share[id] ?? 0);
  }
}
