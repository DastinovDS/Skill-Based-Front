<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import { t, tf, type MessageKey } from '../../i18n/index.ts';
  import type { ChapterId, MapFile } from '../../protocol.gen.ts';
  import { reducedMotion } from '../../render/motion.ts';
  import { DURATION, EASE } from '../../theme/tokens.ts';
  import { chapterOf, numeral } from '../../tutorial/chapters.ts';
  import {
    CHARTER_ORDER,
    defaultSeat,
    openedBy,
    sealStates,
    type CharterSeat,
    type TutorialProgress,
  } from '../../tutorial/progress.ts';
  import type { MatchMap } from '../appState.svelte.ts';
  import FrontTop from '../FrontTop.svelte';
  import MenuBackdrop from '../MenuBackdrop.svelte';
  import { loz } from './charterArt.ts';
  import CharterDetail from './CharterDetail.svelte';
  import {
    FORK,
    formFor,
    isAdvanced,
    lowBar,
    opensAt,
    PANEL,
    PIECES,
    RETURN,
    ROAD_START,
    SEAT,
    SHEET,
    sheetScale,
    SLAB_MS,
    slabAt,
    slabFor,
    slabPath,
    type RoadPiece,
    type Slab,
  } from './charterRoad.ts';
  import CharterSeal from './CharterSeal.svelte';
  import SealPaints from './SealPaints.svelte';
  import { chapterKicker, chapterName } from './texts.ts';

  interface Props {
    progress: TutorialProgress;
    /** The seat chosen when the page opens; by default the next one. */
    initial?: CharterSeat | undefined;
    /** The chapter done just now, for the first time: its seal is pressed and the way opens. */
    justDone?: ChapterId | undefined;
    nick: string;
    hasPassword: boolean;
    map: MapFile | null;
    /** The map of the first match, once it is there. */
    matchMap: MatchMap | null;
    /** Another seat is chosen: the page opens on it when the player comes back from the rules. */
    onselect: (seat: CharterSeat) => void;
    /** Starts the chosen chapter or the first match; the answer is the line to show when it failed. */
    onstart: (seat: CharterSeat) => Promise<MessageKey | null>;
    /** The rules reference. */
    onrules: () => void;
    onprofile: () => void;
    /** The main menu. */
    onmenu: () => void;
  }

  let {
    progress,
    initial,
    justDone,
    nick,
    hasPassword,
    map,
    matchMap,
    onselect,
    onstart,
    onrules,
    onprofile,
    onmenu,
  }: Props = $props();

  const START = `M${String(ROAD_START[0])} ${String(ROAD_START[1])}H${String(SEAT.units[0])}`;
  /** The list: the Advanced road stands on its own, below the main one. */
  const FIRST_ADVANCED = CHARTER_ORDER.findIndex(isAdvanced);

  const states = $derived(sealStates(progress));
  let chosen = $state<CharterSeat | null>(null);
  const sel = $derived<CharterSeat>(chosen ?? initial ?? defaultSeat(progress));
  let busy = $state(false);
  let failure = $state<MessageKey | null>(null);

  // Coming back from a chapter: its seal is pressed, the road is drawn, what it leads to opens.
  // Once: a window that changes its form later does not play it again.
  let back = $state<ChapterId | undefined>(untrack(() => (reducedMotion() ? undefined : justDone)));
  const opened = $derived(
    back === undefined
      ? []
      : CHARTER_ORDER.filter((seat) => states[seat] !== 'done' && openedBy(seat) === back),
  );
  const opensOf = (seat: CharterSeat): number | null => {
    const i = opened.indexOf(seat);
    return i < 0 ? null : opensAt(i);
  };
  /** The Compass calls once per visit, until another seat is chosen. */
  let calls = $state(untrack(() => !reducedMotion()));

  // The window decides the form, not the room left under the bar: the bar itself depends on it.
  let areaW = $state(1280);
  let areaH = $state(772);
  const form = $derived(formFor(areaW, areaH));
  const low = $derived(lowBar(areaW, form));
  const k = $derived(sheetScale(areaW, areaH));

  const nameOf = (seat: CharterSeat): string =>
    seat === 'match' ? t('tutorial.match.name') : chapterName({ id: seat });

  /** The states are said, not written: the seal shows them. */
  function labelOf(seat: CharterSeat): string {
    const before = openedBy(seat);
    const state = {
      done: t(seat === 'match' ? 'tutorial.seat.played' : 'tutorial.seat.done'),
      next: t('tutorial.seat.next'),
      open: t('tutorial.seat.open'),
      locked: tf('tutorial.seat.locked', {
        opens:
          before === null ? '' : tf('tutorial.opensAfter', { name: chapterName({ id: before }) }),
      }),
    }[states[seat]];
    return seat === 'match'
      ? tf('tutorial.seat.labelMatch', { name: nameOf(seat), state })
      : tf('tutorial.seat.label', {
          eyebrow: chapterKicker(chapterOf(seat)),
          name: nameOf(seat),
          state,
        });
  }

  /**
   * The focus always goes to the chosen seal; its ring shows only to somebody at the keyboard: on
   * the way in (the button that led here had one) or as soon as a key is pressed.
   */
  let keys = $state(document.activeElement?.matches(':focus-visible') ?? false);

  let host: HTMLElement | undefined = $state();
  const button = (seat: CharterSeat): HTMLElement | null =>
    host?.querySelector<HTMLElement>(`[data-seat="${seat}"]`) ?? null;

  // The slab goes on from where it is on the screen (motion.md, section 3).
  let slab = $state.raw<Slab>(untrack(() => slabFor(sel, null)));
  let frame = 0;
  $effect(() => {
    const seat = sel;
    untrack(() => {
      glide(slabFor(seat, slab));
    });
  });
  function glide(to: Slab): void {
    cancelAnimationFrame(frame);
    const from = slab;
    if (reducedMotion() || slabPath(from, 0) === slabPath(to, 0)) {
      slab = to;
      return;
    }
    const start = performance.now();
    const step = (now: number): void => {
      const ms = Math.max(0, now - start);
      slab = slabAt(from, to, ms);
      if (ms < SLAB_MS) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  }

  async function choose(seat: CharterSeat, focus = false): Promise<void> {
    if (seat === sel || busy) return;
    const tops =
      form === 'list' && !reducedMotion()
        ? CHARTER_ORDER.map((row) => button(row)?.getBoundingClientRect().top ?? 0)
        : null;
    chosen = seat;
    failure = null;
    calls = false;
    onselect(seat);
    await tick();
    if (focus) button(seat)?.focus({ preventScroll: true });
    if (form === 'split') button(seat)?.scrollIntoView({ block: 'nearest' });
    if (form !== 'list') return;
    host?.querySelector('.slot.on')?.scrollIntoView({ block: 'nearest' });
    if (tops !== null) giveWay(tops, seat);
  }

  /** The rows of the list go to their new places; nothing is laid out while they move. */
  function giveWay(tops: readonly number[], open: CharterSeat): void {
    // The rectangles are in px of the window, the shift in px of the interface scale.
    const zoom =
      host === undefined || host.offsetWidth === 0
        ? 1
        : host.getBoundingClientRect().width / host.offsetWidth;
    CHARTER_ORDER.forEach((row, i) => {
      const at = button(row);
      // The chosen one moves with its slab, over the rest.
      const part = at?.closest(row === open ? '.slot' : '.line');
      const dy = ((tops[i] ?? 0) - (at?.getBoundingClientRect().top ?? 0)) / zoom;
      if (part && Math.abs(dy) > 1)
        part.animate([{ transform: `translateY(${String(dy)}px)` }, { transform: 'none' }], {
          duration: DURATION.change,
          easing: `cubic-bezier(${EASE.settle.join(', ')})`,
        });
    });
  }

  function onseatkey(event: KeyboardEvent, seat: CharterSeat): void {
    const last = CHARTER_ORDER.length - 1;
    const i = CHARTER_ORDER.indexOf(seat);
    const to = {
      ArrowRight: i === last ? 0 : i + 1,
      ArrowDown: i === last ? 0 : i + 1,
      ArrowLeft: i === 0 ? last : i - 1,
      ArrowUp: i === 0 ? last : i - 1,
      Home: 0,
      End: last,
    }[event.key];
    const next = to === undefined ? undefined : CHARTER_ORDER[to];
    if (next === undefined) return;
    event.preventDefault();
    void choose(next, true);
  }

  async function start(): Promise<void> {
    if (busy || states[sel] === 'locked') return;
    busy = true;
    failure = null;
    try {
      failure = await onstart(sel);
    } finally {
      busy = false;
    }
    if (failure === null) return;
    await tick();
    host?.querySelector('.detail .acts')?.scrollIntoView({ block: 'nearest' });
  }

  onMount(() => {
    void tick().then(() => {
      host?.querySelector('.slot.on')?.scrollIntoView({ block: 'nearest' });
      button(sel)?.focus({ preventScroll: true });
    });
    const rested = [
      setTimeout(() => (back = undefined), opensAt(CHARTER_ORDER.length)),
      setTimeout(() => (calls = false), 11_000),
    ];
    return () => {
      cancelAnimationFrame(frame);
      rested.forEach(clearTimeout);
    };
  });

  /** The player may go as far as this seat: the road to it is a whole line. */
  const lit = (seat: CharterSeat): boolean => {
    const before = openedBy(seat);
    return before === null || states[before] === 'done';
  };
</script>

<svelte:window
  onkeydowncapture={() => {
    keys = true;
  }}
/>

{#snippet detail(at: 'road' | 'split' | 'list')}
  {#key sel}
    <div class="swap">
      <CharterDetail
        seat={sel}
        seal={states[sel]}
        form={at}
        {matchMap}
        {busy}
        {failure}
        onstart={() => {
          void start();
        }}
        onrules={low ? null : onrules}
      />
    </div>
  {/key}
{/snippet}

{#snippet seal(seat: CharterSeat, R: number, bare: boolean)}
  <CharterSeal
    {seat}
    state={states[seat]}
    {R}
    {bare}
    {calls}
    quiet={seat !== sel}
    press={back === seat ? RETURN.press : null}
    opens={opensOf(seat)}
  />
{/snippet}

{#snippet piece(p: RoadPiece)}
  <path d={p.d} class="cut" />
  <path
    d={p.d}
    class="way"
    class:lit={lit(p.to) && !opened.includes(p.to)}
    transform="translate(0 .8)"
  />
  {#if opened.includes(p.to)}
    <path
      d={p.d}
      class="way lit lights"
      pathLength="1"
      transform="translate(0 .8)"
      style:--at="{RETURN.road + (isAdvanced(p.to) ? 100 : 0)}ms"
    />
  {/if}
{/snippet}

<!-- The chapter select, Charter (#806, #1104; docs/design/ui-style.md, section 95): a road of seals
     and the chosen chapter, its goals, its map and its start, in one slab. Three forms by the window:
     the road over the chapter, the list beside it, the list with the chapter in it. -->
<main
  class="front select"
  class:low
  class:keys
  bind:this={host}
  bind:clientWidth={areaW}
  bind:clientHeight={areaH}
>
  <SealPaints />
  <MenuBackdrop {map} phase="idle" />
  <div class="blurstone"></div>
  {#if low}
    <header class="bar">
      <button
        type="button"
        class="out"
        aria-label={t('tutorial.mainMenu')}
        disabled={busy}
        onclick={onmenu}
      >
        <svg width="10" height="16" viewBox="0 0 10 16" aria-hidden="true"
          ><path
            d="M8.5 1.5 2 8l6.5 6.5"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
          /></svg
        >
      </button>
      <h1>{t('tutorial.title')}</h1>
      <button type="button" class="rules-link" disabled={busy} onclick={onrules}
        >{t('tutorial.rules')}</button
      >
    </header>
  {:else}
    <FrontTop
      player={{ nick, guest: !hasPassword, onprofile }}
      onhelp={() => undefined}
      helpHere
      locked={busy}
      title={t('tutorial.title')}
    />
  {/if}

  <div class="area {form}">
    {#if form === 'road'}
      <section
        class="sheet rule-frame"
        class:compact={k < 0.93}
        aria-label={t('tutorial.chapters')}
        style:width="{SHEET.width}px"
        style:height="{SHEET.height}px"
        style:transform="translate(-50%, -50%) scale({k})"
      >
        <svg class="ground" viewBox="0 0 {SHEET.width} {SHEET.height}" aria-hidden="true">
          {#each PIECES.filter((p) => p.under) as p (p.to)}{@render piece(p)}{/each}
          <path d={slabPath(slab, 0)} class="slab" />
          <path d={slabPath(slab, 1)} class="slab-ink" />
          <path d={slabPath(slab, 5)} class="slab-faint" />
          <path d={START} class="cut" /><path
            d={START}
            class="way lit"
            transform="translate(0 .8)"
          />
          {#each PIECES.filter((p) => !p.under) as p (p.to)}{@render piece(p)}{/each}
          <path d={loz(ROAD_START[0], ROAD_START[1], 4.5)} class="joint" /><path
            d={loz(FORK[0], FORK[1], 6)}
            class="joint"
          />
          <path d="M738 97l8 7-8 7" class="arrow-case" /><path
            d="M738 97l8 7-8 7"
            class="arrow"
            class:lit={lit('match')}
            class:lights={opened.includes('match')}
            style:--at="{RETURN.road}ms"
          />
        </svg>
        <span class="side-name" class:lit={lit('group-orders')}>{t('tutorial.advanced')}</span>
        <div role="radiogroup" aria-label={t('tutorial.chaptersGroup')}>
          {#each CHARTER_ORDER as seat (seat)}
            {@const [x, y, R] = SEAT[seat]}
            <button
              type="button"
              class="place {states[seat]}"
              class:sel={seat === sel}
              data-seat={seat}
              role="radio"
              aria-checked={seat === sel}
              tabindex={seat === sel ? 0 : -1}
              aria-label={labelOf(seat)}
              style:left="{x}px"
              style:top="{y}px"
              style:--r="{R}px"
              onclick={() => {
                void choose(seat);
              }}
              onkeydown={(event) => {
                onseatkey(event, seat);
              }}
            >
              {@render seal(seat, R, false)}
              <span class="nm" aria-hidden="true">{nameOf(seat)}</span>
            </button>
          {/each}
        </div>
        <div
          class="panel"
          style:left="{PANEL.x0}px"
          style:top="{PANEL.y0}px"
          style:width="{PANEL.x1 - PANEL.x0}px"
          style:height="{PANEL.y1 - PANEL.y0}px"
        >
          {@render detail('road')}
        </div>
      </section>
    {:else}
      <!-- The list: the road runs down at the left, the Advanced one on its own below it. -->
      <div class="scroll">
        <div
          class="seats"
          role={form === 'split' ? 'radiogroup' : undefined}
          aria-label={form === 'split' ? t('tutorial.chaptersGroup') : undefined}
        >
          {#each CHARTER_ORDER as seat, i (seat)}
            {@const on = seat === sel}
            {@const next = CHARTER_ORDER[i + 1]}
            {#if i === FIRST_ADVANCED}<p class="adv-row" class:lit={lit('group-orders')}>
                {t('tutorial.advanced')}
              </p>{/if}
            <div class="slot" class:on>
              <div class="line">
                {#if i > 0 && i !== FIRST_ADVANCED}<span class="up" class:lit={lit(seat)}
                  ></span>{/if}
                {#if i + 1 !== FIRST_ADVANCED && next}<span class="down" class:lit={lit(next)}
                  ></span>{/if}
                <button
                  type="button"
                  class="place {states[seat]}"
                  class:sel={on}
                  data-seat={seat}
                  role={form === 'split' ? 'radio' : undefined}
                  aria-checked={form === 'split' ? on : undefined}
                  tabindex={form === 'split' && !on ? -1 : 0}
                  aria-expanded={form === 'list' ? on : undefined}
                  aria-controls={form === 'list' && on ? 'chapter' : undefined}
                  aria-label={labelOf(seat)}
                  onclick={() => {
                    void choose(seat);
                  }}
                  onkeydown={(event) => {
                    onseatkey(event, seat);
                  }}
                >
                  <span class="dot">{@render seal(seat, 21, true)}</span>
                  <span class="nm" aria-hidden="true"
                    >{#if seat !== 'match'}<i>{numeral(chapterOf(seat))}</i>{/if}{nameOf(
                      seat,
                    )}</span
                  >
                </button>
              </div>
              {#if on && form === 'list'}
                {#if i + 1 !== FIRST_ADVANCED && next}<span class="along" class:lit={lit(next)}
                  ></span>{/if}
                <div class="open" id="chapter" role="region" aria-label={nameOf(seat)}>
                  {@render detail('list')}
                </div>
              {/if}
            </div>
          {/each}
        </div>
      </div>
      {#if form === 'split'}<div class="beside">{@render detail('split')}</div>{/if}
    {/if}
  </div>
</main>

<style>
  .select {
    position: fixed;
    inset: 0 0 var(--legal-footer-h);
    overflow: hidden;
  }

  .blurstone {
    position: absolute;
    inset: 0;
    background: var(--stone-tex) rgb(22 19 15 / 80%);
    backdrop-filter: blur(9px) saturate(0.55);
  }

  .area {
    position: absolute;
    inset: 72px 0 0;
  }

  .low .area {
    inset: 48px 0 0;
  }

  /* --- The bar of a narrow or low window ----------------------------------------------------- */
  .bar {
    position: absolute;
    inset: 0 0 auto;
    z-index: 8;
    display: flex;
    align-items: center;
    height: 48px;
    padding: 0 6px 0 2px;
    border-bottom: 1px solid var(--cut);
    box-shadow: 0 1px 0 var(--line);
    background: rgb(22 19 15 / 82%);
  }

  .bar h1 {
    flex: 1;
    margin: 0;
    font: 500 14px/1 var(--font-display);
    letter-spacing: 0.26em;
    text-transform: uppercase;
    color: var(--ink);
  }

  .bar button {
    min-width: 44px;
    height: 44px;
    border: 0;
    background: none;
    color: var(--ink-soft);
    cursor: pointer;
  }

  .bar button:focus-visible {
    outline: 2px solid var(--ink);
    outline-offset: -3px;
  }

  .out {
    display: grid;
    place-items: center;
  }

  .rules-link {
    padding: 0 10px;
    font: italic 500 18px/1 var(--font-text);
    text-decoration: underline;
    text-decoration-thickness: 1px;
    text-underline-offset: 4px;
    text-decoration-color: var(--rule);
  }

  /* --- The sheet ----------------------------------------------------------------------------- */
  .sheet {
    position: absolute;
    left: 50%;
    top: 50%;
    background: var(--stone-tex) var(--stone-panel);
    box-shadow: 0 30px 60px rgb(0 0 0 / 50%);
    color: var(--ink);
    animation: in 0.4s var(--ease-settle) both;
  }

  @keyframes in {
    from {
      opacity: 0;
    }
  }

  .ground {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    overflow: visible;
    pointer-events: none;
  }

  .ground path {
    fill: none;
  }

  .ground .cut {
    stroke: #050403;
    stroke-width: 3.4;
    stroke-opacity: 0.85;
  }

  .ground .way {
    stroke: rgb(214 200 172 / 34%);
    stroke-width: 1.2;
    stroke-dasharray: 5 6;
  }

  .ground .way.lit {
    stroke: rgb(236 228 209 / 82%);
    stroke-width: 1.8;
    stroke-dasharray: none;
  }

  .ground .way.lights {
    stroke-dasharray: 1;
    animation: light 450ms var(--ease-travel) var(--at) both;
  }

  @keyframes light {
    from {
      stroke-dashoffset: 1;
    }

    to {
      stroke-dashoffset: 0;
    }
  }

  .ground .slab {
    fill: #2b261e;
    stroke: #050403;
    stroke-width: 3;
  }

  .ground .slab-ink {
    stroke: var(--ink-soft);
    stroke-width: 1.3;
  }

  .ground .slab-faint {
    stroke: rgb(214 200 172 / 22%);
    stroke-width: 1;
  }

  .ground .joint {
    fill: var(--frame-lozenge);
    stroke: #050403;
    stroke-width: 1.3;
  }

  .arrow-case {
    stroke: #050403;
    stroke-width: 4.6;
  }

  .ground .arrow {
    stroke: rgb(214 200 172 / 55%);
    stroke-width: 1.8;
  }

  .ground .arrow.lit {
    stroke: var(--ink);
  }

  .ground .arrow.lights {
    animation: arrow var(--t-quick) var(--ease-settle) var(--at) both;
  }

  @keyframes arrow {
    from {
      stroke: rgb(214 200 172 / 55%);
    }
  }

  .side-name {
    position: absolute;
    left: 1006px;
    top: 150px;
    transform: translateX(-50%);
    padding: 9px 0;
    background: #1b1813;
    font: 500 11px/1 var(--font-display);
    letter-spacing: 0.26em;
    text-indent: 0.26em;
    text-transform: uppercase;
    color: var(--ink-dim);
  }

  .side-name.lit,
  .adv-row.lit {
    color: var(--ink);
  }

  .place {
    padding: 0;
    border: 0;
    background: none;
    color: var(--ink);
    cursor: pointer;
  }

  .place:focus-visible {
    outline: none;
  }

  .keys .sheet .place:focus-visible::after {
    content: '';
    position: absolute;
    inset: 14.6%;
    transform: rotate(45deg);
    outline: 2.5px solid #fff8e9;
    outline-offset: 4px;
  }

  .keys .line .place:focus-visible {
    outline: 2px solid #fff8e9;
    outline-offset: -6px;
  }

  .sheet .place {
    position: absolute;
    width: calc(var(--r) * 2);
    height: calc(var(--r) * 2);
    margin: calc(var(--r) * -1) 0 0 calc(var(--r) * -1);
  }

  .sheet .place :global(.seal) {
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
  }

  .sheet .nm {
    position: absolute;
    left: 50%;
    top: calc(100% + 9px);
    width: max-content;
    max-width: 122px;
    transform: translateX(-50%);
    font: 500 12.5px/1.28 var(--font-display);
    letter-spacing: 0.11em;
    text-transform: uppercase;
    text-wrap: balance;
    text-align: center;
  }

  .compact :global(.go) {
    height: 56px;
  }

  .compact .nm {
    font-size: 13.5px;
    letter-spacing: 0.06em;
  }

  .compact :global(.lab),
  .compact .side-name {
    font-size: 13px;
  }

  .place.locked .nm {
    color: var(--ink-dim);
  }

  .place.sel .nm {
    color: #fff8e9;
    font-weight: 650;
  }

  .panel {
    position: absolute;
  }

  .panel .swap {
    height: 100%;
  }

  .swap {
    animation: in 0.22s var(--ease-settle) both;
  }

  /* --- The list ------------------------------------------------------------------------------ */
  .list .scroll {
    position: absolute;
    inset: 0;
    overflow: auto;
    padding: 8px 12px 6px;
    container: list / size;
    scroll-padding: 8px;
  }

  .seats {
    position: relative;
    width: min(600px, 100%);
    margin: 0 auto;
  }

  .slot {
    position: relative;
  }

  .line {
    position: relative;
  }

  .line .place {
    position: relative;
    z-index: 2;
    display: flex;
    align-items: center;
    width: 100%;
    height: 48px;
    padding-left: 70px;
    text-align: left;
  }

  .dot {
    position: absolute;
    left: 36px;
    top: 50%;
    width: 0;
    height: 0;
  }

  .dot :global(.seal) {
    position: absolute;
    transform: translate(-50%, -50%);
  }

  .line .nm {
    font: 500 15px/1.2 var(--font-display);
    letter-spacing: 0.05em;
  }

  .line .nm i {
    display: inline-block;
    min-width: 26px;
    margin-right: 6px;
    font-style: normal;
    color: var(--ink-dim);
  }

  .line .place.sel .nm {
    font-weight: 650;
  }

  .adv-row {
    position: relative;
    margin: 0;
    padding: 13px 0 3px 18px;
    font: 500 11.5px/1.3 var(--font-display);
    letter-spacing: 0.24em;
    text-transform: uppercase;
    color: var(--ink-dim);
  }

  /* The chosen row and its chapter are one slab. */
  .slot.on::before {
    content: '';
    position: absolute;
    z-index: 1;
    inset: 0;
    background: #2b261e;
    box-shadow:
      inset 0 0 0 1.3px var(--ink-soft),
      inset 0 0 0 5px #2b261e,
      inset 0 0 0 6px rgb(214 200 172 / 20%),
      0 0 0 1.5px #050403;
  }

  .list .slot.on {
    z-index: 3;
    margin: 4px 0;
  }

  .open {
    position: relative;
    z-index: 2;
  }

  .up,
  .down,
  .along {
    position: absolute;
    z-index: 0;
    --way: rgb(214 200 172 / 40%);
  }

  .up,
  .down,
  .along {
    left: 35px;
    width: 2px;
  }

  .up {
    top: -4px;
    height: 28px;
  }

  .down {
    top: 24px;
    bottom: -4px;
  }

  .along {
    top: 48px;
    bottom: -4px;
    display: none;
  }

  .line .up,
  .line .down {
    z-index: 1;
  }

  .up,
  .down,
  .along {
    background: repeating-linear-gradient(var(--way) 0 4px, transparent 4px 8px);
  }

  .up.lit,
  .down.lit,
  .along.lit {
    --way: rgb(236 228 209 / 78%);
    background: var(--way);
  }

  /* --- A phone held sideways ----------------------------------------------------------------- */
  .split .scroll {
    position: absolute;
    inset: 0 auto 0 0;
    z-index: 1;
    width: 298px;
    overflow: hidden auto;
    padding: 8px 0 8px 10px;
    box-sizing: border-box;
  }

  .split .seats {
    width: 100%;
  }

  .split .line .place {
    height: 44px;
  }

  .split .up {
    height: 26px;
  }

  .split .down {
    top: 22px;
  }

  .split .slot.on::before {
    inset: 0 -14px 0 0;
  }

  .split .adv-row {
    padding-top: 6px;
  }

  .split .line .nm {
    font-size: 14px;
    letter-spacing: 0.02em;
  }

  .beside {
    position: absolute;
    inset: 8px 12px 8px 291px;
    container: split / size;
    background: #2b261e;
    box-shadow:
      inset 0 0 0 1.3px var(--ink-soft),
      inset 0 0 0 5px #2b261e,
      inset 0 0 0 6px rgb(214 200 172 / 20%),
      0 0 0 1.5px #050403;
  }

  .beside .swap {
    height: 100%;
  }

  :global(:root[data-motion='reduced']) .select * {
    animation: none;
  }
</style>
