/**
 * The captures behind the screens before a match (#866): a loop of captures of cities and
 * provinces on the menu map, as the match draws one (#1148): the group walks to the city, both sides open
 * into two lines of helmets and fight (`menuLines.ts`), the survivors walk in and the engraved front
 * reveals the new owner's Border band; the fallen lie for a few seconds. Decoration on a fixed script:
 * nothing here is the game.
 *
 * The script is cyclic: every node a capture takes is taken back later in the loop, so the owners
 * at the end of a period are the owners at its start (`MenuWorld.owners`). Each capture runs on
 * its own clock, `(g - at) mod period`, so the loop has no seam: a capture never restarts and the
 * territory never jumps.
 *
 * Pure functions of the clock, like the rest of the motion (`menuMotion.ts`).
 */
import { cityLight, floodLook, type CityLight, type FloodLook } from '../render/captureLayout.ts';
import { easeTravel } from '../theme/tokens.ts';
import { fightTimes, type Fight, type Force } from './menuFights.ts';

/** `by` takes `node`; its group walks in from the neighbour `from`, which `by` holds then. */
export interface Capture {
  readonly node: number;
  readonly from: number;
  readonly by: 0 | 1;
  /** Seconds into the loop when the group sets out. */
  readonly at: number;
  /** Who comes and who stands in the city, and who shoots in each round: `by`, or both. */
  readonly force: Force;
  readonly guard: Force;
  readonly rounds: readonly ('by' | 'both')[];
}

export interface CaptureScript {
  /** The length of the loop, seconds. */
  readonly period: number;
  readonly captures: readonly Capture[];
}

/**
 * The timeline of one capture, seconds after it sets out: the group walks to the city (`approach`), the
 * garrison shows meanwhile (`guard`); at the contact both open into their lines and fight a round every
 * 2 s; after the last shot the winner gathers, walks in and the city changes hands (`fightTimes`, the
 * beats of the match); it stands there for `stands`, then goes in over `goes`.
 */
export const CAPTURE_TIMES = {
  approach: 2.2,
  guard: [1.1, 1.7],
  stands: 1,
  goes: 0.8,
} as const;

/** Ticks of the match a second. */
export const TICK_HZ = 10;

/** When the steps of `capture` are over, seconds after it sets out. */
export interface CaptureEnds {
  readonly lastShot: number;
  /** The city changes hands: the flood starts. */
  readonly flip: number;
  /** The winner stands in the city. */
  readonly calm: number;
  /** Nothing of it is left: the winner has gone in, the fallen are gone. */
  readonly over: number;
}

export function captureEnds(capture: Capture): CaptureEnds {
  const t = fightTimes(capture.rounds.length);
  const at = (ticks: number): number => CAPTURE_TIMES.approach + ticks / TICK_HZ;
  const inside = at(t.calm) + CAPTURE_TIMES.stands + CAPTURE_TIMES.goes;
  return {
    lastShot: at(t.lastShot),
    flip: at(t.flip),
    calm: at(t.calm),
    over: Math.max(at(t.over), inside),
  };
}

/** The fight of `capture` for `menuLines.ts`; `road`: the number of the road from `from`. */
export function fightOf(capture: Capture, road: number): Fight {
  const { by, force, guard } = capture;
  return {
    node: capture.node,
    road,
    outer: by,
    forces: by === 0 ? [force, guard] : [guard, force],
    rounds: capture.rounds.map((r) => (r === 'both' ? r : by)),
    end: 'captured',
  };
}

const mod = (v: number, m: number): number => ((v % m) + m) % m;

let frozenAt: number | null = null;

/**
 * The dev scenes freeze the picture at `seconds` of its clock (`/?menu=<id>&bt=<s>`: the frames of
 * a capture, the seam of the loop); `null` lets it run.
 */
export function freezeBackdrop(seconds: number | null): void {
  frozenAt = seconds;
}

/** The moment the picture is frozen at, or null. */
export function backdropFrozenAt(): number | null {
  return frozenAt;
}

/** The owners at `g` seconds of the loop: `base` with the captures that have flipped by then. */
export function ownersAt(
  base: readonly (0 | 1 | null)[],
  script: CaptureScript,
  g: number,
): (0 | 1 | null)[] {
  const now = mod(g, script.period);
  const owners = [...base];
  // Per node the latest flip at or before now, else the latest of the loop (it wraps round).
  const latest = new Map<number, { readonly at: number; readonly by: 0 | 1 }>();
  const last = new Map<number, { readonly at: number; readonly by: 0 | 1 }>();
  for (const capture of script.captures) {
    const at = mod(capture.at + captureEnds(capture).flip, script.period);
    const flip = { at, by: capture.by };
    const seen = latest.get(capture.node);
    if (at <= now && (seen === undefined || at > seen.at)) latest.set(capture.node, flip);
    const wrap = last.get(capture.node);
    if (wrap === undefined || at > wrap.at) last.set(capture.node, flip);
  }
  for (const [node, flip] of last) owners[node] = (latest.get(node) ?? flip).by;
  return owners;
}

/** Every node a capture of `script` takes: their owner changes, the supply and the drills keep off. */
export function capturedNodes(script: CaptureScript): number[] {
  return [...new Set(script.captures.map((c) => c.node))].sort((a, b) => a - b);
}

/** A capture under way: `u` seconds since it set out. */
export interface CaptureMoment {
  readonly capture: Capture;
  readonly u: number;
}

/** The captures under way at `g`, by their place in the script. */
export function capturesAt(script: CaptureScript, g: number): CaptureMoment[] {
  const out: CaptureMoment[] = [];
  for (const capture of script.captures) {
    const u = mod(g - capture.at, script.period);
    if (u < captureEnds(capture).over) out.push({ capture, u });
  }
  return out;
}

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

/** What a capture shows at `u` seconds beside its line-up: each part `null` when it is not on. */
export interface CaptureLook {
  /** The attacker on its way from `from` to the city (0..1, eased), its alpha. */
  readonly approach: { readonly share: number; readonly alpha: number } | null;
  /** The garrison in the city: its alpha. */
  readonly guard: number | null;
  /** The clock of the fight, ticks from the contact. */
  readonly fight: number | null;
  /** The winner standing in the city: its alpha. */
  readonly winner: number | null;
  /** The flood of the area (`floodLook` of the match), from the moment the owner changes. */
  readonly flood: FloodLook | null;
  /** The ring leaving the city (`cityLight` of the match). */
  readonly ring: CityLight | null;
}

/** The look of `capture` `u` seconds after it set out; the opponent's is calm (half strength). */
export function captureLook(capture: Capture, u: number): CaptureLook {
  const T = CAPTURE_TIMES;
  const { flip, calm } = captureEnds(capture);
  const quiet = capture.by === 1;
  const flipMs = (u - flip) * 1000;
  const look = floodLook(flipMs, quiet, false);
  const stood = u - calm;
  return {
    approach:
      u < T.approach ? { share: easeTravel(u / T.approach), alpha: clamp01(u / 0.35) } : null,
    guard:
      u >= T.guard[0] && u < T.approach
        ? clamp01((u - T.guard[0]) / (T.guard[1] - T.guard[0]))
        : null,
    fight: u >= T.approach ? (u - T.approach) * TICK_HZ : null,
    winner:
      stood >= 0 && stood < T.stands + T.goes ? 1 - clamp01((stood - T.stands) / T.goes) : null,
    flood: flipMs >= 0 && !look.done ? look : null,
    ring: cityLight(flipMs, quiet, false),
  };
}
