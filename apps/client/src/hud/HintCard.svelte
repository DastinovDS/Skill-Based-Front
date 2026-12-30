<script lang="ts">
  import { onDestroy } from 'svelte';
  import { settings } from '../app/settingsState.svelte.ts';
  import { keyBindings } from '../app/keyBindingsState.svelte.ts';
  import { t, tf, type MessageKey } from '../i18n/index.ts';
  import type { MapFile } from '../protocol.gen.ts';
  import type { MapAnchors } from '../render/anchors.ts';
  import { reducedMotion } from '../render/motion.ts';
  import type { HintCoach } from '../tutorial/hintCoach.svelte.ts';
  import type { HintShow } from '../tutorial/hints.ts';
  import { CardPlace } from '../tutorial/cardPlaceState.svelte.ts';
  import { hudRect, outlined, type MapRects } from '../tutorial/cardScene.ts';
  import type { Rect, Target } from '../tutorial/leader.ts';
  import { wideRing } from '../tutorial/hintSource.ts';
  import { richText, type Segment } from '../tutorial/rich.ts';
  import RichText from './RichText.svelte';

  interface Props {
    coach: HintCoach;
    map: MapFile;
    anchors: MapAnchors;
  }

  let { coach, map, anchors }: Props = $props();

  // The hint on screen, or the one that waits for a spot: it is measured unseen.
  const hint = $derived(coach.current ?? coach.candidate);

  /** The dictionary key of a hint's texts (the CP version of H3 has its own). */
  function keyOf(h: HintShow): string {
    return h.id === 'H3' && h.variant === 'cp' ? 'hint.H3cp' : `hint.${h.id}`;
  }

  const keys = $derived({
    label: (action: Parameters<typeof keyBindings.label>[0]) => keyBindings.label(action),
    shift: t('tutorial.shift'),
    esc: t('tutorial.esc'),
  });
  const title = $derived(hint === null ? '' : t(`${keyOf(hint)}.title` as MessageKey));
  const say = $derived<Segment[]>(
    hint === null
      ? []
      : richText(
          tf(keyOf(hint) as MessageKey, {
            node: hint.node === null ? '' : (map.nodes[hint.node]?.name ?? ''),
          }),
          keys,
        ),
  );
  const act = $derived<Segment[]>(
    hint === null || hint.id !== 'H4' ? [] : richText(t(`hint.${hint.id}.act`), keys),
  );

  // --- Where the card stands: by the rule of the chapter cards (tutorial/cardPlace.ts, #1092) ---

  let plate: HTMLElement | null = $state(null);
  let host: HTMLElement | null = $state(null);
  let hudBox = $state.raw<{ x: number; y: number; w: number; h: number } | null>(null);
  // The map and the anchors of a match never change (LiveMatch makes both once).
  // svelte-ignore state_referenced_locally
  const spot = new CardPlace(map, anchors);
  onDestroy(() => {
    spot.destroy();
  });
  const place = $derived(spot.of(coach.seq));
  const at = $derived(spot.styles(coach.seq));
  const leader = $derived(spot.leader);

  /** The middle of the arrow of an enemy planned order to `node`. */
  function enemyArrow(node: number | null): Rect | undefined {
    const boxes = anchors.arrows?.().find((a) => !a.own && a.target === node)?.boxes ?? [];
    return boxes[Math.floor(boxes.length / 2)];
  }

  function targetNow(h: HintShow): Target | null {
    if (h.hud !== null) {
      const rect = hudRect(h.hud);
      return rect === null
        ? null
        : { kind: 'box', x: rect.x, y: rect.y, w: rect.width, h: rect.height };
    }
    if (h.road !== null) {
      const a = anchors.node(h.road[0]);
      const b = anchors.node(h.road[1]);
      if (a === null || b === null) return null;
      return { kind: 'circle', x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, r: 6 };
    }
    // H7 speaks of the arrow, not of the place it points at.
    const arrow = h.id === 'H7' ? enemyArrow(h.node) : undefined;
    if (arrow !== undefined) {
      const [x0, y0, x1, y1] = arrow;
      return { kind: 'circle', x: (x0 + x1) / 2, y: (y0 + y1) / 2, r: (x1 - x0) / 2 };
    }
    const a = h.node === null ? null : anchors.node(h.node);
    if (a === null) return null;
    return { kind: 'circle', x: a.x, y: a.y, r: a.r + (wideRing(h.id) ? 13 : 8) };
  }

  /** What the hint names: its place, its road, the marked piece of the interface. */
  function namedBy(h: HintShow, rects: MapRects): Rect[] {
    const rect = h.hud === null ? null : hudRect(h.hud);
    return [
      ...(rect === null ? [] : [outlined(rect)]),
      ...(h.road === null ? [] : rects.road(h.road[0], h.road[1])),
      ...(h.node === null ? [] : [...rects.place(h.node), ...rects.arrows(h.node)]),
    ];
  }

  /** The own groups: a card never covers one, so no click on them is lost (#1146). */
  function ownGroups(rects: MapRects): Rect[] {
    const own = coach.own();
    return [
      ...own.groups.flatMap((node) => rects.place(node)),
      ...own.roads.flatMap(([a, b]) => rects.road(a, b)),
    ];
  }

  function frame(): void {
    const h = coach.current ?? coach.candidate;
    const target = h === null ? null : targetNow(h);
    const seq = coach.seq;
    spot.frame(
      h === null
        ? null
        : {
            seq,
            target,
            named: (rects) => [...namedBy(h, rects), ...ownGroups(rects)],
            // The other places the next click may go to: kept free while there is a spot for it.
            ahead: (rects) => coach.own().places.flatMap((node) => rects.place(node)),
            paused: false,
            waits: true,
          },
      plate,
      host,
    );
    // A hint never moves the map: with no spot it waits, and one that stood goes (section 8.1).
    if (spot.missed) {
      if (coach.current === null) coach.noSpot(seq);
      else coach.lost(seq);
    } else if (coach.current === null && spot.of(seq) !== null) {
      coach.shown(seq);
    }
    hudBox =
      coach.current !== null && target?.kind === 'box'
        ? { x: target.x, y: target.y, w: target.w, h: target.h }
        : null;
  }

  // The card, its leader and its HUD outline follow the map and the HUD every frame.
  $effect(() => {
    let id = requestAnimationFrame(function loop(): void {
      frame();
      id = requestAnimationFrame(loop);
    });
    return () => {
      cancelAnimationFrame(id);
    };
  });

  const leaderLen = $derived(
    leader === null ? 0 : Math.hypot(leader.to.x - leader.from.x, leader.to.y - leader.from.y),
  );
  const lozenge = (x: number, y: number, r: number): string =>
    `M${String(x)} ${String(y - r)}L${String(x + r)} ${String(y)}L${String(x)} ${String(y + r)}L${String(x - r)} ${String(y)}Z`;
</script>

<!-- A hint of a match (#806, section 5): the chapter card (Leader) without the step
     lozenges, with a close button and "Turn off hints". It never pauses the match; the map rings
     its place (render/coachMarkView.ts), an outline marks a HUD piece. -->
{#if hint !== null}
  <div class="hints" class:still={reducedMotion()} bind:this={host}>
    <svg class="marks" aria-hidden="true">
      {#key coach.seq}
        {#if hudBox !== null}
          {@const x = hudBox.x - 7}
          {@const y = hudBox.y - 7}
          {@const w = hudBox.w + 14}
          {@const h = hudBox.h + 14}
          <g class="hudmark">
            <rect class="glow" x={x - 3} y={y - 3} width={w + 6} height={h + 6} />
            <rect class="casing" {x} {y} width={w} height={h} />
            <rect class="ink" {x} {y} width={w} height={h} />
            {#each [[x, y], [x + w, y], [x + w, y + h], [x, y + h]] as [cx, cy], k (k)}
              <path class="corner" d={lozenge(cx ?? 0, cy ?? 0, 5)} />
            {/each}
          </g>
        {/if}
        {#if leader !== null && place !== null}
          <path
            class="leadcase"
            style:--len={leaderLen}
            d="M{leader.to.x} {leader.to.y}L{leader.from.x} {leader.from.y}"
          />
          <path
            class="leadline"
            style:--len={leaderLen}
            d="M{leader.to.x} {leader.to.y}L{leader.from.x} {leader.from.y}"
          />
          <path class="leadfoot" d={lozenge(leader.to.x, leader.to.y, 4)} />
        {/if}
      {/key}
    </svg>

    {#key coach.seq}
      <section
        class="plate"
        class:placed={place !== null}
        class:large={settings.matchScale > 1}
        style:width={at?.width}
        style:left={at?.left ?? '-9999px'}
        style:top={at?.top ?? '-9999px'}
        aria-live="polite"
        aria-label={tf('hint.kicker', { title })}
        bind:this={plate}
        onpointerenter={() => {
          coach.hold(true);
        }}
        onpointerleave={() => {
          coach.hold(plate?.contains(document.activeElement) ?? false);
        }}
        onfocusin={() => {
          coach.hold(true);
        }}
        onfocusout={(event: FocusEvent) => {
          if (!(plate?.contains(event.relatedTarget as Node | null) ?? false)) coach.hold(false);
        }}
      >
        <span class="pt u"></span><span class="pt d"></span>
        <div class="head">
          <span class="lab">{tf('hint.kicker', { title })}</span>
          <button
            type="button"
            class="x"
            aria-label={t('hint.close')}
            onclick={() => {
              coach.close();
            }}
            ><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"
              ><path d="M1.5 1.5l9 9M10.5 1.5l-9 9" /></svg
            ></button
          >
        </div>
        <p class="say"><RichText segments={say} /></p>
        {#if act.length > 0}
          <p class="act"><RichText segments={act} /></p>
        {/if}
        <div class="row">
          <button
            type="button"
            class="linkish"
            onclick={() => {
              coach.turnOff();
            }}>{t('hint.off')}</button
          >
        </div>
      </section>
    {/key}
  </div>
{/if}

<style>
  /* Over the radial menus (21), like the chapter coach; under the result (25). */
  .hints {
    position: absolute;
    inset: 0;
    z-index: 22;
    pointer-events: none;
    color: var(--ink);
    font-family: var(--font-text);
    font-variant-numeric: lining-nums tabular-nums;
  }

  .marks {
    position: fixed;
    inset: 0;
    width: 100%;
    height: 100%;
    overflow: visible;
    pointer-events: none;
  }

  /* --- The HUD outline (Compass on the HUD) ---------------------------------------------------- */
  .hudmark .glow {
    fill: none;
    stroke: rgb(236 228 209 / 45%);
    stroke-width: 6;
    filter: blur(4px);
    animation: breathe 2.4s var(--ease-engrave) 4 alternate both;
  }

  .hudmark .casing {
    fill: none;
    stroke: var(--casing);
    stroke-width: 4;
  }

  .hudmark .ink {
    fill: none;
    stroke: var(--ink);
    stroke-width: 1.5;
  }

  .corner {
    fill: var(--ink);
    stroke: var(--casing);
    stroke-width: 1.2;
  }

  @keyframes breathe {
    from {
      opacity: 0.25;
    }
    to {
      opacity: 0.85;
    }
  }

  /* --- The leader ------------------------------------------------------------------------------ */
  .leadline {
    fill: none;
    stroke: var(--ink);
    stroke-width: 1.2;
    stroke-dasharray: var(--len);
    stroke-dashoffset: var(--len);
    animation: rule-in 0.16s linear 0.05s forwards;
  }

  .leadcase {
    fill: none;
    stroke: var(--casing);
    stroke-width: 3.4;
    opacity: 0.85;
    stroke-dasharray: var(--len);
    stroke-dashoffset: var(--len);
    animation: rule-in 0.16s linear 0.05s forwards;
  }

  .leadfoot {
    fill: var(--ink);
    stroke: var(--casing);
    stroke-width: 1;
    opacity: 0;
    animation: ink 0.1s linear 0.05s forwards;
  }

  @keyframes rule-in {
    to {
      stroke-dashoffset: 0;
    }
  }

  @keyframes ink {
    to {
      opacity: 1;
    }
  }

  /* --- The plate (Leader) ---------------------------------------------------------------------- */
  .plate {
    zoom: var(--match-scale, 1);
    position: absolute;
    box-sizing: border-box;
    width: 340px;
    max-width: calc(100vw - 32px);
    padding: 12px 15px;
    border: 1px solid rgb(236 228 209 / 60%);
    background: rgb(14 12 9 / 95%);
    box-shadow:
      inset 0 0 0 3px rgb(14 12 9 / 95%),
      inset 0 0 0 4px rgb(236 228 209 / 25%),
      0 14px 34px rgb(0 0 0 / 55%);
    color: var(--ink);
    pointer-events: auto;
    visibility: hidden;
  }

  .plate.placed {
    visibility: visible;
    /* The burin cuts it in from the left. */
    mask-image: linear-gradient(90deg, #000 0 63.3%, transparent 70%);
    mask-size: 300% 100%;
    mask-position: 100% 0;
    mask-repeat: no-repeat;
    animation: burin 0.55s var(--ease-engrave) 0.2s forwards;
  }

  @keyframes burin {
    to {
      mask-position: 45% 0;
    }
  }

  .pt {
    position: absolute;
    left: 0;
    width: 5px;
    height: 5px;
    margin-left: -3px;
    background: var(--ink);
    box-shadow: 0 0 0 1px var(--casing);
    transform: rotate(45deg);
    opacity: 0;
  }

  .placed .pt {
    animation: point 0.55s var(--ease-engrave) 0.2s both;
  }

  .pt.u {
    top: -3px;
  }

  .pt.d {
    bottom: -3px;
  }

  @keyframes point {
    0% {
      left: 0;
      opacity: 1;
    }
    88% {
      opacity: 1;
    }
    100% {
      left: 110%;
      opacity: 0;
    }
  }

  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 7px;
  }

  .lab {
    margin: 0;
    font: 500 12px/1.3 var(--font-display);
    letter-spacing: 0.15em;
    text-transform: uppercase;
    color: var(--ink-dim);
    white-space: nowrap;
  }

  /* Scaled up (ui-style 67) the narrow card comes up more often: a long kicker takes two lines. */
  .large .lab {
    white-space: normal;
  }

  .x {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    margin: -4px -6px -4px 0;
    padding: 0;
    border: 0;
    background: none;
    color: var(--ink-dim);
    cursor: pointer;
  }

  .x path {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.5;
    stroke-linecap: round;
  }

  .x:hover {
    color: var(--ink);
  }

  .say {
    margin: 0;
    font: 500 17.5px/1.32 var(--font-text);
    text-wrap: pretty;
  }

  .act {
    position: relative;
    margin: 10px 0 0;
    padding: 8px 0 0 17px;
    border-top: 1px solid var(--line);
    font: italic 600 16.5px/1.4 var(--font-text);
    color: var(--ink);
    text-wrap: pretty;
  }

  /* What to do now (review 5): ivory on the plate, under a rule, a lozenge before it. */
  .act::before {
    content: '';
    position: absolute;
    left: 2px;
    top: 16px;
    width: 6px;
    height: 6px;
    background: var(--ink);
    box-shadow:
      0 0 0 1px var(--casing),
      0 0 0 3.5px rgb(236 228 209 / 20%);
    transform: rotate(45deg);
  }

  .row {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    margin-top: 8px;
    padding-top: 7px;
    border-top: 1px solid var(--line);
  }

  .linkish {
    border: 0;
    background: none;
    padding: 0;
    color: var(--ink-soft);
    font: italic 500 15px/1.2 var(--font-text);
    text-decoration: underline;
    text-decoration-color: var(--rule);
    text-underline-offset: 3px;
    cursor: pointer;
  }

  .linkish:hover {
    color: var(--ink);
  }

  .x:focus-visible,
  .linkish:focus-visible {
    outline: 2px solid var(--ink);
    outline-offset: 2px;
  }

  /* "Less motion" (#871): the card is there at once, the outline holds still. */
  .still .plate.placed,
  .still .placed .pt,
  .still .leadline,
  .still .leadcase,
  .still .leadfoot,
  .still .hudmark .glow {
    animation: none;
    mask-image: none;
    stroke-dashoffset: 0;
    opacity: 1;
  }

  .still .hudmark .glow {
    opacity: 0.6;
  }

  .still .placed .pt {
    opacity: 0;
  }
</style>
