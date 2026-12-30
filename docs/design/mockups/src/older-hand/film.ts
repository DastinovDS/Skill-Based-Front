/** The recorded film as the client's render source, and the moments the page shows of it. */
import { interpolateFrame } from '@client/net/interpolate.ts';
import type { EventMsg, MapFile, RulesetPublic, SnapshotMsg } from '@client/protocol.gen.ts';
import type { GeoFile } from '@client/map/geography.ts';
import { renderRules } from '@client/render/renderRules.ts';
import type { RenderSource } from '@client/render/source.ts';

export interface Data {
  readonly map: MapFile;
  readonly geo: GeoFile;
  readonly background: string;
  readonly film: string;
}
type Diff = { '=': unknown } | { '~': Record<string, Diff> } | { '#': Record<string, Diff> };
export interface Film {
  readonly snaps: readonly SnapshotMsg[];
  readonly events: readonly EventMsg[];
  readonly rules: RulesetPublic;
}

function apply(old: unknown, d: Diff): unknown {
  if ('=' in d) return d['='];
  if ('~' in d) {
    const next = { ...(old as Record<string, unknown>) };
    for (const [k, v] of Object.entries(d['~'])) next[k] = apply(next[k], v);
    return next;
  }
  const list = [...(old as unknown[])];
  for (const [k, v] of Object.entries(d['#'])) list[Number(k)] = apply(list[Number(k)], v);
  return list;
}

export async function unpack(packed: string): Promise<Film> {
  const bytes = Uint8Array.from(atob(packed), (c) => c.charCodeAt(0));
  const text = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  const rec = JSON.parse(text) as { first: SnapshotMsg; diffs: Diff[]; events: EventMsg[]; rules: RulesetPublic };
  const snaps = [rec.first];
  for (const d of rec.diffs) snaps.push(apply(snaps.at(-1), d) as SnapshotMsg);
  return { snaps, events: rec.events, rules: rec.rules };
}

/** The ticks run before the one shown, so the map has seen who came out of the fog. */
const LEAD = 26;

/** Stands at `at` (ticks of the film) or runs on from there; a new one walks up to it first. */
export class Reel implements RenderSource {
  readonly rules;
  tick: number;
  /** Ticks a second while it runs; 0: it stands. */
  speed = 0;
  private last = 0;
  private list: readonly EventMsg[] = [];
  private told = -1;

  constructor(
    private readonly film: Film,
    public at: number,
    /** Where a run ends and starts again. */
    private readonly loop: readonly [number, number],
    private readonly onsnapshot: (snapshot: SnapshotMsg, events: readonly EventMsg[]) => void,
  ) {
    this.rules = renderRules(film.rules);
    this.tick = Math.max(0, at - LEAD);
  }

  /** It has walked up to its tick. */
  get ready(): boolean {
    return this.tick === this.at;
  }

  frame(): ReturnType<RenderSource['frame']> {
    const now = performance.now();
    if (this.speed > 0) {
      this.at += (Math.min(100, now - this.last) / 1000) * this.speed;
      if (this.at >= this.loop[1]) this.at = this.loop[0];
      this.tick = this.at;
    } else if (this.tick > this.at) this.tick = this.at;
    else if (this.tick < this.at) this.tick = Math.min(this.at, this.tick + 1);
    this.last = now;
    const { snaps } = this.film;
    const i = Math.min(snaps.length - 1, Math.floor(this.tick + 1e-6));
    const base = snaps[i] as SnapshotMsg;
    if (i !== this.told) {
      const from = this.told < 0 || this.told > i ? base.tick - 1 : (snaps[this.told] as SnapshotMsg).tick;
      this.told = i;
      this.onsnapshot(base, this.film.events.filter((e) => e.tick > from && e.tick <= base.tick));
      this.list = this.film.events.filter((e) => e.tick <= base.tick);
    }
    return interpolateFrame(base, snaps[i + 1] ?? null, (snaps[0] as SnapshotMsg).tick + this.tick);
  }

  events(): readonly EventMsg[] {
    return this.list;
  }
}
