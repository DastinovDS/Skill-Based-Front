<script lang="ts">
  import { onDestroy } from 'svelte';
  import { pageRect } from './pageRect.ts';
  import { settings } from '../app/settingsState.svelte.ts';
  import { keyBindings } from '../app/keyBindingsState.svelte.ts';
  import { DICTIONARIES, getLocale, t, tf, type MessageKey } from '../i18n/index.ts';
  import type { OrderController } from '../match/orderController.ts';
  import type { HudPiece, MapFile, Mark } from '../protocol.gen.ts';
  import type { MapAnchors } from '../render/anchors.ts';
  import { reducedMotion } from '../render/motion.ts';
  import { CardPlace, type CardAbout, type CardRoom } from '../tutorial/cardPlaceState.svelte.ts';
  import { hudRect, menuRoom, outlined, type MapRects } from '../tutorial/cardScene.ts';
  import { nodeNamed } from '../tutorial/chapters.ts';
  import type { CoachCard, TutorialCoach } from '../tutorial/coach.svelte.ts';
  import type { Rect, Target } from '../tutorial/leader.ts';
  import { richText, type Segment } from '../tutorial/rich.ts';
  import RichText from './RichText.svelte';

  interface Props {
    coach: TutorialCoach;
    /** The chapter's kicker in the card's head ("I · Units and movement"). */
    kicker: string;
    map: MapFile;
    orders: OrderController;
    anchors: MapAnchors;
    /** The room the card asks of the map: a band the camera keeps free, a strip under the map. */
    onroom: (room: CardRoom) => void;
  }

  let { coach, kicker, map, orders, anchors, onroom }: Props = $props();

  const view = $derived(coach.current);
  const card = $derived(view.card);

  /** A dictionary key that may be missing (an optional action line). */
  function has(key: string): key is MessageKey {
    return Object.hasOwn(DICTIONARIES[getLocale()], key);
  }

  const keys = $derived({
    label: (action: Parameters<typeof keyBindings.label>[0]) => keyBindings.label(action),
    shift: t('tutorial.shift'),
    esc: t('tutorial.esc'),
  });

  const text = (key: string | null): Segment[] =>
    key !== null && has(key) ? richText(t(key), keys) : [];
  const say = $derived(text(card?.key ?? null));
  const act = $derived(text(card === null ? null : `${card.key}.act`));

  // --- Where the card stands (#1092) ---------------------------------------------------------

  let plate: HTMLElement | null = $state(null);
  let host: HTMLElement | null = $state(null);
  // The map and the anchors of a match never change (LiveMatch makes both once).
  // svelte-ignore state_referenced_locally
  const spot = new CardPlace(map, anchors, onroom);
  onDestroy(() => {
    spot.destroy();
  });
  /** HUD outlines and the rings of marked menu items, in client px. */
  let hudBoxes = $state.raw<{ piece: HudPiece; x: number; y: number; w: number; h: number }[]>([]);
  let itemRings = $state.raw<{ x: number; y: number; r: number }[]>([]);

  /** The ring round the picture of a marked item of an open menu, client px (`r`: of the picture). */
  function itemRing(selector: string, r = 16): { x: number; y: number; r: number } | null {
    const el = document.querySelector(`.radial ${selector} .glyph`);
    if (el === null) return null;
    const rect = pageRect(el);
    if (rect.width === 0) return null;
    const scale = settings.matchScale;
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2, r: r * scale };
  }

  /** The numbers of a stance stand right under its picture: its ring is close and single. */
  const STANCE_R = 9;

  const id = (name: string | null | undefined): number | undefined =>
    name == null ? undefined : nodeNamed(map, name);

  /** The place a mark names, but for its roads. */
  function placeOf(mark: Mark): number | undefined {
    return id(
      mark.node ??
        mark.group ??
        mark.vp_badge ??
        mark.capacity ??
        mark.warehouse ??
        mark.warning ??
        mark.count ??
        mark.enemy ??
        mark.recruit ??
        mark.fight ??
        mark.bonus ??
        mark.at,
    );
  }

  /** The target of the card: the first thing on screen it marks, or else is about. */
  function targetOf(shown: CoachCard): Target | null {
    for (const mark of [...shown.marks, ...shown.subjects]) {
      if (mark.hud != null) {
        const rect = hudRect(mark.hud);
        if (rect !== null)
          return { kind: 'box', x: rect.x, y: rect.y, w: rect.width, h: rect.height };
        continue;
      }
      const ring =
        mark.menu != null
          ? itemRing(`[data-coach-menu="${mark.menu}"]`)
          : mark.stance != null
            ? itemRing(`[data-coach-menu="${mark.stance}"]`, STANCE_R)
            : null;
      if (ring !== null) return { kind: 'circle', ...ring };
      const way = mark.road ?? mark.order;
      if (way != null) {
        const [a, b] = [id(way[0]), id(way[1])];
        const pa = a === undefined ? null : anchors.node(a);
        const pb = b === undefined ? null : anchors.node(b);
        if (pa !== null && pb !== null)
          return { kind: 'circle', x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2, r: 6 };
        continue;
      }
      const node = placeOf(mark);
      const a = node === undefined ? null : anchors.node(node);
      if (a !== null)
        return { kind: 'circle', x: a.x, y: a.y, r: a.r + (mark.ring === true ? 13 : 8) };
    }
    return null;
  }

  /** The label of a terrain over a place reaches so far from its middle and over its ring, px. */
  const LABEL = { half: 48, high: 36 } as const;

  /** What the card names and marks: every click of its order, not only the next one. */
  function namedBy(shown: CoachCard, rects: MapRects): Rect[] {
    const out: Rect[] = [];
    for (const mark of [...shown.allMarks, ...shown.subjects]) {
      if (mark.hud != null) {
        const rect = hudRect(mark.hud);
        if (rect !== null) out.push(outlined(rect));
      }
      const way = mark.road ?? mark.order;
      const [a, b] = [id(way?.[0]), id(way?.[1])];
      if (a !== undefined && b !== undefined) out.push(...rects.road(a, b));
      if (mark.order != null && b !== undefined) out.push(...rects.arrows(b));
      const node = placeOf(mark);
      if (node === undefined) continue;
      out.push(...rects.place(node), ...rects.arrows(node));
      if (mark.enemy != null) out.push(...rects.enemies(node));
      if (mark.bonus != null) out.push(...rects.bonus());
    }
    for (const area of shown.areas)
      for (const name of area.nodes) {
        const node = id(name);
        const a = node === undefined ? null : anchors.node(node);
        if (node === undefined || a === null) continue;
        const top = a.y - a.r - LABEL.high;
        out.push(...rects.place(node, 8), [a.x - LABEL.half, top, a.x + LABEL.half, a.y]);
      }
    return out;
  }

  /** The menus the next clicks will open. */
  function aheadOf(shown: CoachCard, area: Rect): Rect[] {
    const out: Rect[] = [];
    for (const mark of shown.allMarks) {
      if (mark.stance != null)
        out.push(menuRoom((area[0] + area[2]) / 2, (area[1] + area[3]) / 2, area));
      const node = mark.menu == null ? undefined : id(mark.at);
      const a = node === undefined ? null : anchors.node(node);
      if (a !== null) out.push(menuRoom(a.x, a.y, area));
    }
    return out;
  }

  function about(shown: CoachCard): CardAbout {
    return {
      seq: view.seq,
      target: targetOf(shown),
      named: (rects) => namedBy(shown, rects),
      ahead: (_rects, area) => aheadOf(shown, area),
      paused: view.paused,
    };
  }

  function frame(): void {
    // The HUD outlines and the ring of a marked menu item follow their element.
    hudBoxes = coach
      .hudMarks()
      .map((piece) => {
        const r = hudRect(piece);
        return r === null ? null : { piece, x: r.x, y: r.y, w: r.width, h: r.height };
      })
      .filter((b): b is NonNullable<typeof b> => b !== null);
    const open = orders.cityMenu.current;
    const stance = coach.stanceMark();
    itemRings = [
      ...coach
        .menuMarks()
        .filter((m) => open.open && open.target === m.node)
        .map((m) => itemRing(`[data-coach-menu="${m.item}"]`)),
      stance === null ? null : itemRing(`[data-coach-menu="${stance}"]`, STANCE_R),
    ].filter((r): r is NonNullable<typeof r> => r !== null);
    spot.frame(card === null ? null : about(card), plate, host);
    if (place !== null && shownFor !== view.seq) {
      shownFor = view.seq;
      shownAt = performance.now();
    }
  }

  // The card, its leader and the HUD outlines follow the map and the HUD every frame.
  $effect(() => {
    let request = requestAnimationFrame(function loop(): void {
      frame();
      request = requestAnimationFrame(loop);
    });
    return () => {
      cancelAnimationFrame(request);
    };
  });

  // --- A click anywhere goes on (#1092) --------------------------------------------------------

  /** A click so soon after the card came was meant for something else (a double click), ms. */
  const TOO_SOON_MS = 350;
  let shownFor = -1;
  let shownAt = 0;
  /** The press under way began on a card that goes on with a click. */
  let pressed = false;

  /** The buttons that are no part of the game: leave, sound, settings; the bar of a lost connection. */
  function systemButton(target: EventTarget | null): boolean {
    return target instanceof Element && target.closest('.hud .bar .icon-button, .dock, a') !== null;
  }

  /** A menu is open over the stop (the stance): it takes its own clicks and keys, and goes first. */
  const menuOpen = (): boolean => document.querySelector('.radial svg[role="menu"]') !== null;

  /** The click belongs to the card alone: nothing under it is selected or ordered. */
  function swallow(event: Event): void {
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  function goOn(): void {
    if (shownFor === view.seq && performance.now() - shownAt >= TOO_SOON_MS) coach.continue();
  }

  function onPointer(event: PointerEvent): void {
    if (event.type === 'pointerdown') {
      pressed = false;
      if (card?.canContinue !== true || event.button !== 0) return;
      if (systemButton(event.target) || menuOpen()) return;
      pressed = true;
    } else if (!pressed) return;
    swallow(event);
  }

  function onClick(event: MouseEvent): void {
    const own = pressed;
    pressed = false;
    // A click without a press is made by the keyboard or by a reading aid on the card's button.
    const made = event.detail === 0 && plate?.contains(event.target as Node | null) === true;
    if (card?.canContinue !== true || (!own && !made)) return;
    swallow(event);
    goOn();
  }

  function onKey(event: KeyboardEvent): void {
    if (card?.canContinue !== true || (event.key !== 'Enter' && event.key !== ' ')) return;
    if (systemButton(event.target) || menuOpen()) return;
    swallow(event);
    if (event.type === 'keydown' && !event.repeat) goOn();
  }

  const leader = $derived(spot.leader);
  const place = $derived(spot.of(view.seq));
  const at = $derived(spot.styles(view.seq));
  const leaderLen = $derived(
    leader === null ? 0 : Math.hypot(leader.to.x - leader.from.x, leader.to.y - leader.from.y),
  );
  const stepsLabel = $derived(
    card === null ? '' : tf('tutorial.card.steps', { n: card.step, total: card.steps }),
  );
  const lozenge = (x: number, y: number, r: number): string =>
    `M${String(x)} ${String(y - r)}L${String(x + r)} ${String(y)}L${String(x)} ${String(y + r)}L${String(x - r)} ${String(y)}Z`;
</script>

<svelte:window
  onpointerdowncapture={onPointer}
  onpointerupcapture={onPointer}
  onclickcapture={onClick}
  onkeydowncapture={onKey}
/>

<div class="coach" class:still={reducedMotion()} bind:this={host}>
  <!-- The HUD outlines (Compass on the HUD: an outline with corner lozenges) and the ring of a
       marked menu item; the marks of places are the map's (render/coachMarkView.ts). -->
  <svg class="marks" aria-hidden="true">
    {#each hudBoxes as box (box.piece)}
      {@const x = box.x - 7}
      {@const y = box.y - 7}
      {@const w = box.w + 14}
      {@const h = box.h + 14}
      <g class="hudmark">
        <rect class="glow" x={x - 3} y={y - 3} width={w + 6} height={h + 6} />
        <rect class="casing" {x} {y} width={w} height={h} />
        <rect class="ink" {x} {y} width={w} height={h} />
        {#each [[x, y], [x + w, y], [x + w, y + h], [x, y + h]] as [cx, cy], k (k)}
          <path class="corner" d={lozenge(cx ?? 0, cy ?? 0, 5)} />
        {/each}
      </g>
    {/each}
    {#each itemRings as ring, k (k)}
      <g class="itemmark">
        <circle class="casing" cx={ring.x} cy={ring.y} r={ring.r + 9} />
        <circle class="ink" cx={ring.x} cy={ring.y} r={ring.r + 9} />
        {#if ring.r > STANCE_R}
          <circle class="casing thin" cx={ring.x} cy={ring.y} r={ring.r + 15} />
          <circle class="dash" cx={ring.x} cy={ring.y} r={ring.r + 15} />
        {/if}
      </g>
    {/each}
    {#if card !== null && leader !== null && place !== null}
      {#key view.seq}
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
      {/key}
    {/if}
  </svg>

  {#if card !== null}
    {#key view.seq}
      <section
        class="plate"
        data-card={card.key}
        class:placed={place !== null}
        class:docked={spot.docked}
        class:large={settings.matchScale > 1}
        style:width={at?.width}
        style:left={at?.left ?? '-9999px'}
        style:top={at?.top ?? '-9999px'}
        aria-live="polite"
        bind:this={plate}
      >
        <span class="pt u"></span><span class="pt d"></span>
        <div class="head">
          <span class="lab">{kicker}</span>
          {#if card.fail}
            <span class="lab again">{t('tutorial.card.tryAgain')}</span>
          {:else}
            <span class="steps" class:dense={card.steps > 10} role="img" aria-label={stepsLabel}>
              {#each [...Array(card.steps).keys()] as i (i)}
                <span class="lz" class:on={i + 1 < card.step} class:now={i + 1 === card.step}
                ></span>
              {/each}
            </span>
          {/if}
        </div>
        <p class="say"><RichText segments={say} /></p>
        {#if act.length > 0}
          {#key coach.pulse}
            <p class="act" class:pulse={coach.pulse > 0}><RichText segments={act} /></p>
          {/key}
        {/if}
        {#if card.canContinue}
          <button type="button" class="act go">{t('tutorial.card.continue')}</button>
        {/if}
      </section>
    {/key}
  {/if}
</div>

<style>
  /* Over the radial menus (21), whose items the marks point at; under the result (25). */
  .coach {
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

  /* --- The HUD outline (Compass on the HUD) and a menu item's ring ---------------------------- */
  .hudmark .glow {
    fill: none;
    stroke: rgb(236 228 209 / 45%);
    stroke-width: 6;
    filter: blur(4px);
    animation: breathe 2.4s var(--ease-engrave) 4 alternate both;
  }

  .hudmark .casing,
  .itemmark .casing {
    fill: none;
    stroke: var(--casing);
    stroke-width: 4;
  }

  .itemmark .casing.thin {
    stroke-width: 3;
  }

  .hudmark .ink,
  .itemmark .ink {
    fill: none;
    stroke: var(--ink);
    stroke-width: 1.5;
  }

  .itemmark .dash {
    fill: none;
    stroke: rgb(236 228 209 / 55%);
    stroke-width: 1;
    stroke-dasharray: 3 5;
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

  /* Scaled up (ui-style 67) the narrow card comes up more often, and a long kicker leaves the steps no
     room beside it there: they stand under it. */
  .large .head {
    flex-wrap: wrap;
  }

  .lab {
    margin: 0;
    font: 500 12px/1.3 var(--font-display);
    letter-spacing: 0.15em;
    text-transform: uppercase;
    color: var(--ink-dim);
    white-space: nowrap;
  }

  .lab.again {
    color: var(--ink-soft);
  }

  .steps {
    display: flex;
    align-items: center;
    gap: 7px;
  }

  .lz {
    display: inline-block;
    width: 6px;
    height: 6px;
    transform: rotate(45deg);
    box-shadow: 0 0 0 1px var(--ink-soft);
  }

  /* A long chapter (IV has 13 steps since review 6, #1059): smaller and closer lozenges, so the
     row keeps beside the kicker inside the plate. */
  .steps.dense {
    gap: 5px;
  }

  .steps.dense .lz {
    width: 5px;
    height: 5px;
  }

  .lz.on {
    background: var(--ink);
  }

  .lz.now {
    background: var(--ink);
    box-shadow:
      0 0 0 1px var(--ink),
      0 0 0 3px rgb(236 228 209 / 18%);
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

  /* A locked control was used: the action line says again what to do. */
  .act.pulse {
    animation: pulse 0.9s var(--ease-engrave) 1;
  }

  @keyframes pulse {
    0%,
    100% {
      color: var(--ink);
      transform: none;
    }
    30% {
      color: #fff8e9;
      transform: translateX(3px);
    }
    60% {
      transform: translateX(-2px);
    }
  }

  /* "Click anywhere to continue": the whole page is the button, this line says so. */
  .go {
    display: block;
    width: 100%;
    border-width: 1px 0 0;
    background: none;
    text-align: left;
    cursor: pointer;
  }

  .go:focus-visible {
    outline: 2px solid var(--ink);
    outline-offset: 3px;
  }

  /* In the strip under the map (#1092): wide and low, the action beside the text. */
  .docked {
    box-shadow: none;
  }

  /* "Less motion" (#871): the card is there at once, the marks hold still. */
  .still .plate.placed,
  .still .placed .pt,
  .still .leadline,
  .still .leadcase,
  .still .leadfoot,
  .still .hudmark .glow,
  .still .act.pulse {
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
