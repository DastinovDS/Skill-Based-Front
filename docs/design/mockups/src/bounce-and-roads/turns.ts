/**
 * Who bounced, read from what the client knows already: the stories of its line-ups (`LineTeller`), the end of the
 * fight (`fight_ended`, sent to both players) and the pieces on the roads. A turn is one group (or enemy figure)
 * that goes home from one fight. Nothing here looks past the fog: a figure that is not sent is not followed.
 */
import type { RenderFrame } from '@client/net/interpolate.ts';
import type { EventMsg, MapFile, PlayerId } from '@client/protocol.gen.ts';
import { roadOf, type Helm, type Story } from '@client/render/lineStory.ts';

export interface Turn {
  readonly key: string;
  /** As told last: a story is told again while more of its fight is seen. */
  story: Story;
  helm: Helm;
  /** Who bounced, and who holds the city (`null`: a road, or nobody's place). */
  readonly side: PlayerId;
  readonly holder: PlayerId | null;
  readonly node: number | null;
  readonly edge: number;
  /** On a road the way home may be the one to its end `a`: against `LinePlaces.roadAngle`. */
  readonly back: boolean;
  /** The helmets have closed up and turn to go, ticks of the clock of the stories. */
  readonly t: number;
  /** It is home, in another fight, or nobody sees it any more; `Infinity`: on its way. */
  gone: number;
}

export class Turns {
  private readonly all = new Map<string, Turn>();

  constructor(private readonly map: MapFile) {}

  list(): readonly Turn[] {
    return [...this.all.values()];
  }

  update(stories: readonly Story[], frame: RenderFrame, events: readonly EventMsg[], clock: number): void {
    for (const story of stories) {
      if (story.end === null || story.ending === 'captured' || story.ending === 'unpaid') continue;
      const winner = events.find((e) => e.kind === 'fight_ended' && e.data['fight'] === story.key)?.data['winner'];
      story.helms.forEach((helm, i) => {
        const last = helm.keys.at(-1)?.spot.at;
        if (helm.side === winner || last === 'centre' || helm.t0 < (story.lastShot ?? 0)) return;
        const key = `${story.key}/${String(i)}`;
        const known = this.all.get(key);
        if (known !== undefined) {
          known.story = story;
          known.helm = helm;
          return;
        }
        const edge = helm.mover?.road?.edge ?? roadOf(helm.units[0]?.keys[0]?.spot)?.edge ?? story.road;
        if (edge === null) return;
        const holder = story.node === null ? null : (story.was?.nodes[story.node]?.owner ?? null);
        const nodes = frame.base.view.nodes;
        const back = story.node === null && nodes[this.map.edges[edge]?.a ?? -1]?.owner === helm.side;
        this.all.set(key, { key, story, helm, side: helm.side, holder, node: story.node, edge, back, t: story.free, gone: Infinity });
      });
    }
    for (const turn of this.all.values()) {
      if (turn.gone !== Infinity || clock < turn.t) continue;
      const id = turn.helm.mover?.id;
      // The line-up still draws the helmet itself.
      if (clock < turn.helm.gone) continue;
      const own = frame.groups.find((g) => g.group.id === id);
      const seen = own?.location.kind === 'edge' || frame.enemies.some((e) => e.figure.id === id);
      const fights = frame.base.view.fights.some((f) => id !== undefined && f.groups.includes(id));
      if (!seen || fights) turn.gone = clock;
    }
  }
}
