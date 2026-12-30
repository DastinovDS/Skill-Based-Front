/**
 * The map's source in a tutorial chapter (#806): the match session's frames filtered by the gate of
 * the current beat (`render/renderGate.ts`), and the goal marks of the card on screen resolved to
 * node ids for the map (`render/coachMarkView.ts`). Plain TypeScript.
 */
import type { EventMsg, MapFile, Terrain } from '../protocol.gen.ts';
import { t } from '../i18n/index.ts';
import type { RenderFrame } from '../net/interpolate.ts';
import type { CoachMarks } from '../render/coachMarks.ts';
import { FrameGate, type RenderGate } from '../render/renderGate.ts';
import type { RenderSource } from '../render/source.ts';
import { nodeNamed } from './chapters.ts';
import type { TutorialCoach } from './coach.svelte.ts';

const TERRAINS: readonly Terrain[] = ['plains', 'forest', 'mountains'];

export class TutorialSource implements RenderSource {
  readonly #session: RenderSource;
  readonly #coach: TutorialCoach;
  readonly #map: MapFile;
  readonly #gate = new FrameGate();
  #marks: CoachMarks | null = null;
  #marksKey = '';

  constructor(session: RenderSource, coach: TutorialCoach, map: MapFile) {
    this.#session = session;
    this.#coach = coach;
    this.#map = map;
  }

  get rules(): RenderSource['rules'] {
    return this.#session.rules;
  }

  get floodFrom(): RenderSource['floodFrom'] {
    return this.#session.floodFrom;
  }

  get floodHoldMs(): RenderSource['floodHoldMs'] {
    return this.#session.floodHoldMs;
  }

  frame(): RenderFrame | null {
    const frame = this.#session.frame();
    // A beat shows once the map has drawn its tick (review 4, P1).
    if (frame !== null) this.#coach.onRender(frame.base.tick);
    this.#gate.setGate(this.#coach.current.gate);
    return this.#gate.frame(frame);
  }

  events(): readonly EventMsg[] {
    this.#gate.setGate(this.#coach.current.gate);
    return this.#gate.events(this.#session.events());
  }

  gate(): RenderGate {
    return this.#coach.current.gate;
  }

  coachMarks(): CoachMarks | null {
    const view = this.#coach.current;
    const card = view.card;
    const marks = card?.marks ?? view.focus;
    // The result (Seal) stands over the last frame: no marks under it; a card that went (the
    // player did what it asks) takes its marks with it.
    if (marks === null || this.#coach.sealed) return null;
    const key = `${String(view.seq)}:${String(card?.click ?? 0)}`;
    if (key === this.#marksKey) return this.#marks;
    this.#marksKey = key;
    const id = (name: string | null | undefined): number | undefined =>
      name === null || name === undefined ? undefined : nodeNamed(this.#map, name);
    const nodes: { id: number; ring: boolean }[] = [];
    const groupsAt: number[] = [];
    const charges: (readonly [number, number])[] = [];
    const roads: (readonly [number, number])[] = [];
    const enemies: number[] = [];
    const vpBadges: number[] = [];
    const capacities: number[] = [];
    const warehouses: number[] = [];
    const counts: number[] = [];
    const warnings: number[] = [];
    const add = (into: number[], name: string | null | undefined): void => {
      const node = id(name);
      if (node !== undefined) into.push(node);
    };
    for (const mark of marks) {
      const node = id(mark.node);
      if (node !== undefined) nodes.push({ id: node, ring: mark.ring === true });
      add(groupsAt, mark.group);
      add(enemies, mark.enemy);
      add(vpBadges, mark.vp_badge);
      add(capacities, mark.capacity);
      add(warehouses, mark.warehouse);
      add(counts, mark.count);
      add(warnings, mark.warning);
      // A road: the charges moving on it are lit, not the road (review 5, P8). An order: its way.
      for (const [pair, into] of [
        [mark.road, charges],
        [mark.order, roads],
      ] as const) {
        const a = id(pair?.[0]);
        const b = id(pair?.[1]);
        if (a !== undefined && b !== undefined) into.push([a, b]);
      }
      // A menu item is marked in the HTML (`TutorialCoach.svelte`).
    }
    const areas = (card?.areas ?? []).map((area) => ({
      label: TERRAINS.some((x) => x === area.word)
        ? t(`terrain.${area.word as Terrain}`)
        : area.word,
      nodes: area.nodes.map((name) => id(name)).filter((n): n is number => n !== undefined),
    }));
    this.#marks = {
      seq: view.seq,
      // The next click lights another thing: its motion begins then.
      since: performance.now(),
      nodes,
      groupsAt,
      enemies,
      roads,
      charges,
      vpBadges,
      capacities,
      warehouses,
      counts,
      warnings,
      bonus: marks.some((mark) => mark.bonus != null),
      areas,
      focus: card === null,
    };
    return this.#marks;
  }
}
