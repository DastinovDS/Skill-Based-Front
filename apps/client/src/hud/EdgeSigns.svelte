<script lang="ts">
  import { pageRect } from './pageRect.ts';
  import { settings } from '../app/settingsState.svelte.ts';
  import { t, tf } from '../i18n/index.ts';
  import type { CityThreat, CityThreatKind, CityThreats } from '../match/cityThreats.ts';
  import type { MapAnchors } from '../render/anchors.ts';
  import { reducedMotion } from '../render/motion.ts';
  import type { Box } from './edgePiles.ts';
  import { EdgeSigns } from './edgeSigns.ts';
  import type { NodeNamer } from './nodeName.ts';

  interface Props {
    threats: CityThreats;
    /** Where the cities are on screen (client px). */
    anchors: MapAnchors;
    /** The height the top bar covers: the signs keep to the map below it. */
    top: number;
    names: NodeNamer;
    /** The capital calls: no other sign pulses (#1087). */
    alarm: () => boolean;
    /** Takes the camera to a city. */
    onshow?: ((node: number) => void) | undefined;
  }

  let { threats, anchors, top, names, alarm, onshow }: Props = $props();

  /**
   * What a sign never lies on: the strips and notices, open menus, the cards of the tutorial and the hints, the
   * bars at the bottom; the band of the own capital in danger (#1089) comes from the map.
   */
  const INTERFACE = [
    '.alerts > .strip',
    '.toasts > *',
    '.radial svg',
    '.coach .plate',
    '.hints .plate',
    '.hud > .card',
    '.hud > .legend',
    '.hud > .renderer',
    '.hud > .dev',
    '.dock > *',
  ].join(',');
  /**
   * The strip of the alerts hangs in the middle of the upper edge: so far to each side of the middle and so deep
   * no sign stands, whether it is there or not, so a strip that comes moves no sign (px at 100 %).
   */
  const STRIP = { half: 130, deep: 34 } as const;
  /** The camera rests once it stood still for so long, ms. */
  const REST_MS = 120;
  /** The cities and names in view are read anew this often while the camera rests, ms. */
  const LOOK_MS = 250;
  /** The first frame after a pause of the loop counts as one of this length, ms. */
  const FRAME_MS = 16;

  const SAYS = {
    fight: 'edge.fight',
    plan: 'edge.plan',
    taken: 'edge.taken',
  } as const satisfies Record<CityThreatKind, string>;

  /** Every city of a pile by its name, the top one first. */
  function says(pile: readonly CityThreat[]): string {
    const [first = '', ...rest] = pile.map(({ node, kind }) =>
      tf(SAYS[kind], { city: names(node) }),
    );
    return rest.length === 0 ? first : tf('edge.pile', { first, rest: rest.join(', ') });
  }

  let root: HTMLElement | undefined = $state();

  $effect(() => {
    const host = root;
    if (host === undefined) return undefined;
    const log = threats;
    const signs = new EdgeSigns(host, (node) => onshow?.(node), says);

    let last: number | null = null;
    /** Where two far cities stood: they tell a move and a zoom of the camera. */
    let stood = '';
    let movedAt = -Infinity;
    let soft: readonly Box[] = [];
    let lookedAt = -Infinity;

    /** Draws one frame; `true` while there is something to watch (the loop goes on). */
    function frame(now: number): boolean {
      const current = log.current;
      const frameOf = host?.getBoundingClientRect();
      if (frameOf === undefined || anchors.node(0) === null) return current.length > 0;
      const { left, top: high, width, height } = frameOf;
      const box = (x0: number, y0: number, x1: number, y1: number): Box => ({
        x0: x0 - left,
        y0: y0 - high,
        x1: x1 - left,
        y1: y1 - high,
      });
      const place = (node: number): { x: number; y: number } => {
        const at = anchors.node(node);
        return at === null ? { x: width / 2, y: height / 2 } : { x: at.x - left, y: at.y - high };
      };

      const stands = [place(0), place(1)]
        .map(({ x, y }) => `${x.toFixed(1)} ${y.toFixed(1)}`)
        .join(' ');
      if (stands !== stood) movedAt = stood === '' ? -Infinity : now;
      stood = stands;
      const moving = now - movedAt < REST_MS;
      if (moving) lookedAt = -Infinity;
      else if (now - lookedAt >= LOOK_MS) {
        lookedAt = now;
        soft = (anchors.signs?.() ?? []).map((b) => box(...b));
      }
      const scale = settings.matchScale;
      const busy: Box[] = [
        {
          x0: width / 2 - STRIP.half * scale,
          y0: top,
          x1: width / 2 + STRIP.half * scale,
          y1: top + STRIP.deep * scale,
        },
      ];
      for (const piece of document.querySelectorAll(INTERFACE)) {
        const r = pageRect(piece);
        if (r.width > 0) busy.push(box(r.left, r.top, r.right, r.bottom));
      }
      for (const b of anchors.capital?.() ?? []) busy.push(box(...b));
      const drawn = signs.update(
        {
          threats: current,
          view: { x0: 0, y0: top, x1: width, y1: height },
          busy,
          soft,
          place,
          moving,
          now,
          still: reducedMotion(),
          alarm: alarm(),
        },
        last === null ? FRAME_MS : now - last,
      );
      last = now;
      return drawn || current.length > 0;
    }

    // The loop runs only while there is a threat to watch; a new one wakes it up.
    let handle = 0;
    const loop = (now: number): void => {
      const on = frame(now);
      if (!on) last = null;
      handle = on ? requestAnimationFrame(loop) : 0;
    };
    const wake = (): void => {
      if (handle === 0) handle = requestAnimationFrame(loop);
    };
    wake();
    const stopListening = log.listen(wake);
    return () => {
      stopListening();
      cancelAnimationFrame(handle);
      signs.destroy();
    };
  });
</script>

<!-- The own cities out of view where something happens (ui-style 94): each pressed to the edge of the screen on
     its way, cities in one direction as a pile. A sign is a button: it takes the camera there. -->
<div class="edge-signs" role="group" aria-label={t('edge.title')} bind:this={root}></div>

<style>
  .edge-signs {
    position: absolute;
    inset: 0;
    z-index: 2;
    overflow: hidden;
    pointer-events: none;
  }

  /* The signs are made in the script: no scope class on them. A broken rim is a plan, a whole one with a fine line
     a fight, a heavy one in the enemy's colour a city that is taken: the kind reads without colour. */
  .edge-signs :global(.edge-sign) {
    position: absolute;
    top: -24px;
    left: -24px;
    width: 48px;
    height: 48px;
    margin: 0;
    padding: 0;
    border: 0;
    background: none;
    cursor: pointer;
    will-change: transform;
  }

  .edge-signs :global(.edge-sign:focus-visible) {
    outline: 2px solid var(--paper);
    outline-offset: -1px;
  }

  .edge-signs :global(svg) {
    display: block;
    width: 48px;
    height: 48px;
    overflow: visible;
    pointer-events: none;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .edge-signs :global(.plate) {
    fill: color-mix(in srgb, #231e16 var(--behind, 0%), var(--plate));
    fill-opacity: 0.97;
    stroke: var(--casing);
    stroke-width: 4.4;
  }

  .edge-signs :global(.rim),
  .edge-signs :global(.fine) {
    fill: none;
    stroke: var(--rim, var(--warn));
    stroke-linecap: butt;
  }

  .edge-signs :global(.rim) {
    stroke-width: 1.8;
  }

  .edge-signs :global(.fine) {
    stroke-width: 0.8;
  }

  .edge-signs :global([data-kind='taken'] .rim) {
    stroke: var(--enemy);
    stroke-width: 3.42;
  }

  .edge-signs :global(.own) {
    fill: var(--own);
  }

  .edge-signs :global(.enemy) {
    fill: var(--enemy);
  }

  .edge-signs :global(.dark) {
    fill: var(--casing);
  }

  .edge-signs :global(.line) {
    fill: none;
  }

  .edge-signs :global(.casing) {
    stroke: var(--casing);
  }

  .edge-signs :global(.ink) {
    stroke: var(--ink);
  }

  .edge-signs :global(.ivory) {
    stroke: #ccc0a6;
  }

  .edge-signs :global(.sharp) {
    stroke-linejoin: miter;
  }
</style>
