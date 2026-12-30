/**
 * The films of the dev scenes: real `mvp-7` matches on the map `ridge` (`bounce_longest`: `highway`), tick by tick. The fights `fight_*`
 * (#1077, `fightFilms.json`, written by `scripts/fight_films.py`), the recruiting cities `recruit_*` (#1084,
 * `recruitFilms.json`, `scripts/recruit_films.py`), the threatened cities `edge_*` (#1100, `edgeFilms.json`,
 * `scripts/edge_films.py`), the own capital in danger `capital_*` (#1089, `capitalFilms.json`,
 * `scripts/capital_films.py`), the ways home after a bounce `bounce_*` (#1160, `bounceFilms.json`,
 * `scripts/bounce_films.py`), and `crowd`, the worst case of the frame time.
 */
import { interpolateFrame } from '../net/interpolate.ts';
import type {
  EventMsg,
  FightRoundView,
  MapFile,
  RulesetPublic,
  SnapshotMsg,
} from '../protocol.gen.ts';
import { renderRules } from '../render/renderRules.ts';
import type { RenderSource } from '../render/source.ts';
import { arterySnapshot } from './arteryScene.ts';
import bounces from './bounceFilms.json';
import capitals from './capitalFilms.json';
import edges from './edgeFilms.json';
import fights from './fightFilms.json';
import recruits from './recruitFilms.json';

/** A match from tick `first` to `last`: a snapshot of every tick and all events in their order. */
export interface Film {
  readonly first: number;
  readonly last: number;
  readonly rules: RulesetPublic;
  readonly events: readonly EventMsg[];
  snapshot(tick: number): SnapshotMsg;
}

/** What `record.py` (`diff`) writes: replace it, change these keys, change these items of the list. */
type Diff =
  | { readonly '=': unknown }
  | { readonly '~': Readonly<Record<string, Diff>> }
  | { readonly '#': Readonly<Record<string, Diff>> };

function apply(old: unknown, diff: Diff): unknown {
  if ('=' in diff) return diff['='];
  if ('~' in diff) {
    const next: Record<string, unknown> = { ...(old as Record<string, unknown>) };
    for (const [key, change] of Object.entries(diff['~'])) next[key] = apply(next[key], change);
    return next;
  }
  const next = [...(old as unknown[])];
  for (const [i, change] of Object.entries(diff['#']))
    next[Number(i)] = apply(next[Number(i)], change);
  return next;
}

export type FilmName =
  | keyof typeof fights.films
  | keyof typeof recruits.films
  | keyof typeof edges.films
  | keyof typeof capitals.films
  | keyof typeof bounces.films;

/** What a file of films holds: the first snapshot of the first one, the rules, the films by name. */
interface Reels {
  readonly base: unknown;
  readonly rules: unknown;
  readonly films: Readonly<Record<string, unknown>>;
}
const FILES: readonly Reels[] = [fights, recruits, edges, capitals, bounces];

const loaded = new Map<FilmName, Film>();

/** The film `name`, unfolded once. */
export function film(name: FilmName): Film {
  const known = loaded.get(name);
  if (known !== undefined) return known;
  const data = FILES.find((file) => name in file.films);
  if (data === undefined) throw new Error(`no film ${name}`);
  const { first, steps, events, rules } = data.films[name] as {
    first: Diff;
    steps: (Diff | null)[];
    events: EventMsg[];
    rules?: RulesetPublic;
  };
  const shots = [apply(data.base, first) as SnapshotMsg];
  for (const step of steps) {
    const last = shots.at(-1) as SnapshotMsg;
    shots.push(step === null ? last : (apply(last, step) as SnapshotMsg));
  }
  const start = shots[0]?.tick ?? 0;
  const made: Film = {
    first: start,
    last: start + steps.length,
    rules: rules ?? (data.rules as RulesetPublic),
    events,
    snapshot: (tick) => {
      const i = Math.min(Math.max(0, Math.floor(tick) - start), steps.length);
      return at(shots[i] as SnapshotMsg, start, start + i);
    },
  };
  loaded.set(name, made);
  return made;
}

/** The snapshot at `tick`: what the file keeps as seen at `start` is seen now. */
function at(snapshot: SnapshotMsg, start: number, tick: number): SnapshotMsg {
  const now = <T extends { readonly tick: number }>(seen: T | null): T | null =>
    seen === null || seen.tick !== start ? seen : { ...seen, tick };
  const { view } = snapshot;
  return {
    ...snapshot,
    tick,
    view: {
      ...view,
      nodes: view.nodes.map((n) => ({ ...n, seen: now(n.seen) })),
      edges: view.edges.map((e) => ({
        ...e,
        halves: [
          { ...e.halves[0], seen: now(e.halves[0].seen) },
          { ...e.halves[1], seen: now(e.halves[1].seen) },
        ],
      })),
    },
  };
}

/** The fights of `crowd`: cities and roads of `artery`, `CROWD.units` a side in each. */
const CROWD = {
  nodes: [1, 2, 3, 5, 6, 9, 12, 14],
  edges: [3, 10, 16, 22],
  units: 12,
  rounds: 12,
  round: 20,
} as const;

/** Twelve fights of twelve units a side at once: every round each side spends a charge. */
export function crowdFilm(map: MapFile, rules: RulesetPublic): Film {
  const base = arterySnapshot(map);
  const { units, round } = CROWD;
  const first = base.tick;
  const places = [
    ...CROWD.nodes.map((node) => ({ node, edge: null, point: null })),
    ...CROWD.edges.map((edge) => ({ node: null, edge, point: 1000 })),
  ];
  const id = (n: number): string => (0xf00 + n).toString(16).padStart(16, '0');
  const last = (tick: number): FightRoundView => ({
    tick,
    shots: [1, 1],
    virtual: [0, 0],
    spent: [1, 1],
    losses: [0, 0],
    burned: [0, 0],
  });
  const events: EventMsg[] = [];
  for (let k = 0; k <= CROWD.rounds; k++)
    places.forEach((place, i) => {
      events.push({
        type: 'event',
        tick: first + k * round,
        kind: k === 0 ? 'fight_started' : 'fight_round',
        data: { fight: id(100 + i), ...place, ...(k === 0 ? {} : rounded(last(0))) },
      });
    });
  return {
    first,
    last: first + (CROWD.rounds + 1) * round,
    rules,
    events,
    snapshot: (tick) => {
      const k = Math.min(CROWD.rounds, Math.floor((tick - first) / round));
      return {
        ...base,
        tick,
        view: {
          ...base.view,
          intents: [],
          packets: [],
          groups: places.map(({ node, edge }, i) => ({
            id: id(i),
            units,
            charged: units - k,
            mode: 'attack',
            location:
              node !== null
                ? { kind: 'node', node }
                : {
                    kind: 'edge',
                    edge,
                    from_node: map.edges[edge]?.a ?? 0,
                    progress: 500,
                  },
            order: null,
          })),
          fights: places.map((place, i) => ({
            id: id(100 + i),
            ...place,
            attacker: place.node === null ? null : ((i % 2) as 0 | 1),
            start_tick: first,
            next_round_tick: first + (k + 1) * round,
            groups: [id(i)],
            enemy_units: units,
            enemy_charged: units - k,
            shots: [k, k],
            losses: [0, 0],
            virtual_left: [0, 0],
            mute: [0, 0],
            last_round: k === 0 ? null : last(first + k * round),
          })),
        },
      };
    },
  };
}

/** The pairs of a round as the fields of its event. */
function rounded(round: FightRoundView): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [key, pair] of Object.entries(round) as [string, number | [number, number]][]) {
    if (typeof pair === 'number') continue;
    out[`${key}_0`] = pair[0];
    out[`${key}_1`] = pair[1];
  }
  return out;
}

/** A film that goes on: whether it may, and what gets every snapshot shown with the events since the last one. */
export interface FilmPlay {
  on(): boolean;
  onsnapshot(snapshot: SnapshotMsg, events: readonly EventMsg[]): void;
}

/** The steps, one a frame, on the way to the tick held: first as a replay file has them, then every tick. */
const STEP = { far: 5, near: 1, from: 40 } as const;

/**
 * Plays a film to the map. It runs from the start to `hold` in steps, one a frame, as fast as it is
 * drawn: an ending is told only by what came before it. There it stands until
 * `play` says so; then it goes on in real time to the end of the film.
 */
export class FilmSource implements RenderSource {
  readonly rules;
  private tick: number;
  private events_: readonly EventMsg[] = [];
  private since: number | null = null;
  private told: SnapshotMsg | null = null;
  /** The two snapshots in use. */
  private shots: readonly SnapshotMsg[] = [];

  constructor(
    private readonly film: Film,
    private readonly hold: number,
    private readonly play: FilmPlay | null = null,
    private readonly clock: () => number = () => performance.now(),
    /** The sign of the capital stands at this part of its beat until the film goes on (`?beat=`). */
    private readonly beat = 0,
  ) {
    this.rules = renderRules(film.rules);
    this.tick = film.first;
  }

  get dangerBeat(): number | undefined {
    return this.since === null ? this.beat : undefined;
  }

  frame(): ReturnType<RenderSource['frame']> {
    const { film, hold } = this;
    if (this.since !== null) {
      const ran = ((this.clock() - this.since) * film.rules.tick_hz) / 1000;
      this.tick = Math.min(film.last, hold + ran);
    } else if (this.tick < hold)
      this.tick = Math.min(hold, this.tick + (hold - this.tick > STEP.from ? STEP.far : STEP.near));
    else if (this.play?.on() === true) this.since = this.clock();
    const whole = Math.floor(this.tick);
    const next = whole < film.last ? this.shot(whole + 1) : null;
    const base = this.shot(whole);
    if (this.since !== null && base !== this.told) {
      const from = this.told?.tick ?? hold;
      this.told = base;
      this.play?.onsnapshot(
        base,
        film.events.filter((e) => e.tick > from && e.tick <= base.tick),
      );
    }
    return interpolateFrame(base, next, this.tick);
  }

  events(): readonly EventMsg[] {
    const count = this.film.events.filter((e) => e.tick <= this.tick).length;
    if (count !== this.events_.length) this.events_ = this.film.events.slice(0, count);
    return this.events_;
  }

  /** One object per tick: a new one is a new snapshot for the map. */
  private shot(tick: number): SnapshotMsg {
    const known = this.shots.find((s) => s.tick === tick);
    if (known !== undefined) return known;
    const shot = this.film.snapshot(tick);
    this.shots = [shot, ...this.shots.slice(0, 1)];
    return shot;
  }
}
