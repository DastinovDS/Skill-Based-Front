/**
 * The map's source in a match with hints (#806, section 5): the match session's frames as they are
 * (the gate is "everything"), plus the Compass mark of the hint on screen (`render/coachMarkView.ts`).
 * Plain TypeScript.
 */
import type { EventMsg } from '../protocol.gen.ts';
import type { RenderFrame } from '../net/interpolate.ts';
import type { CoachMarks } from '../render/coachMarks.ts';
import type { RenderSource } from '../render/source.ts';
import type { HintShow } from './hints.ts';

/** The hints whose ring is wide: a place over its capacity, cut off, or in a fight. */
export function wideRing(id: HintShow['id']): boolean {
  return id === 'H2' || id === 'H4' || id === 'H6' || id === 'H8';
}

/** The marks of one hint. */
export function hintMarks(hint: HintShow, seq: number, since: number): CoachMarks {
  return {
    seq,
    since,
    nodes: hint.node === null ? [] : [{ id: hint.node, ring: wideRing(hint.id) }],
    groupsAt: [],
    roads: hint.road === null ? [] : [hint.road],
    charges: [],
    vpBadges: [],
    capacities: [],
    warehouses: [],
    counts: [],
    turns: null,
    turn: 0,
    turnSince: since,
    focus: false,
  };
}

export class HintSource implements RenderSource {
  readonly #session: RenderSource;
  readonly #hint: () => { readonly hint: HintShow | null; readonly seq: number };
  #marks: CoachMarks | null = null;

  constructor(
    session: RenderSource,
    hint: () => { readonly hint: HintShow | null; readonly seq: number },
  ) {
    this.#session = session;
    this.#hint = hint;
  }

  get rules(): RenderSource['rules'] {
    return this.#session.rules;
  }

  frame(): RenderFrame | null {
    return this.#session.frame();
  }

  events(): readonly EventMsg[] {
    return this.#session.events();
  }

  coachMarks(): CoachMarks | null {
    const { hint, seq } = this.#hint();
    if (hint === null) {
      this.#marks = null;
      return null;
    }
    if (this.#marks?.seq !== seq) this.#marks = hintMarks(hint, seq, performance.now());
    return this.#marks;
  }
}
