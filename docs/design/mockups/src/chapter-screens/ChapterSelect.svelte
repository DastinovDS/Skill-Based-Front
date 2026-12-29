<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import { t, tf } from '@client/i18n/index.ts';
  import FrontTop from '@client/app/FrontTop.svelte';
  import MenuBackdrop from '@client/app/MenuBackdrop.svelte';
  import { MENU_MAP } from '@client/app/menuMap.ts';
  import { loz } from '@client/app/tutorial/charterArt.ts';
  import { chapterKicker, chapterName } from '@client/app/tutorial/texts.ts';
  import type { ChapterId } from '@client/protocol.gen.ts';
  import { chapterOf } from '@client/tutorial/chapters.ts';
  import type { CharterSeat } from '@client/tutorial/progress.ts';
  import Detail from './Detail.svelte';
  import Seal from './Seal.svelte';
  import { FORK, PANEL, PIECES, SEAT, SHEET, slabFor, slabPath, twinPath, type Slab } from './road.ts';
  import { defaultSeat, isAdvanced, NUMERAL, openedBy, ORDER, sealStates, WORDS, type Moment, type Tie } from './states.ts';

  interface Props { moment: Moment; tie: Tie; still: boolean; fails: boolean; onnote: (text: string) => void }
  let { moment, tie, still, fails, onnote }: Props = $props();

  const states = $derived(sealStates(moment.progress));
  let chosen = $state<CharterSeat | null>(null);
  const sel = $derived<CharterSeat>(chosen ?? moment.sel ?? defaultSeat(states));
  let busy = $state(false);
  let failed = $state(false);

  // Coming back from a chapter: its seal is pressed, the road lights, what it leads to opens.
  const PRESS = 300;
  const LIGHT = PRESS + 320;
  const OPENS = LIGHT + 450;
  const back = $derived(still ? undefined : moment.back);
  const opened = $derived(back === undefined ? [] : ORDER.filter((seat) => states[seat] !== 'done' && openedBy(seat) === back));
  const pressOf = (seat: CharterSeat): number | null => (back === seat ? PRESS : null);
  const opensOf = (seat: CharterSeat): number | null => {
    const i = opened.indexOf(seat);
    return i < 0 ? null : OPENS + (i === 0 ? 0 : 60 + i * 60);
  };

  // The room under the bar decides the form, in the px of the interface scale.
  // The window decides, not the room left under the bar: the bar itself depends on the form.
  let areaW = $state(1280);
  let mainH = $state(772);
  const form = $derived(areaW >= 980 && mainH >= 552 ? 'road' : areaW >= 620 && areaW > mainH * 1.05 ? 'split' : 'list');
  const low = $derived(areaW < 700 || form === 'split');
  const areaH = $derived(mainH - (low ? 48 : 72));
  const k = $derived(Math.min(1.4, (areaW - (areaW < 1100 ? 32 : 96)) / SHEET.width, (areaH - 28) / SHEET.height));

  const nameOf = (seat: CharterSeat): string => (seat === 'match' ? t('tutorial.match.name') : chapterName({ id: seat as ChapterId }));
  /** The states are said, no longer written. */
  function labelOf(seat: CharterSeat): string {
    const state = states[seat] ?? 'locked';
    const before = openedBy(seat);
    const said =
      state === 'done' ? t(seat === 'match' ? 'tutorial.seat.played' : 'tutorial.seat.done')
      : state === 'next' ? t('tutorial.seat.next')
      : state === 'open' ? 'Open'
      : `Locked. ${tf('tutorial.opensAfter', { name: before === null ? '' : chapterName({ id: before }) })}`;
    return seat === 'match'
      ? tf('tutorial.seat.labelMatch', { name: nameOf(seat), state: said })
      : tf('tutorial.seat.label', { eyebrow: chapterKicker(chapterOf(seat as ChapterId)), name: nameOf(seat), state: said });
  }

  /** The focus goes to the chosen seal; the page shows its ring only to somebody at the keyboard. */
  const byKeys = document.body.matches(':has(:focus-visible)');
  let host: HTMLElement | undefined = $state();
  const button = (seat: CharterSeat): HTMLElement | null => host?.querySelector(`[data-seat="${seat}"]`) ?? null;

  // The slab goes on from where it is on the screen (motion.md 3.4).
  let slab = $state.raw<Slab>(untrack(() => slabFor(sel, null)));
  let twin = $state.raw({ dx: 0, dy: 0 });
  let frame = 0;
  const travel = (u: number): number => (u < 0.5 ? 4 * u ** 3 : 1 - (2 - 2 * u) ** 3 / 2);
  function glide(from: Slab, to: Slab, step: { dx: number; dy: number }): void {
    cancelAnimationFrame(frame);
    const start = performance.now();
    const go = (now: number): void => {
      const pin = (window as { slabAt?: number }).slabAt;
      const u = Math.min(1, (pin ?? now - start) / 450);
      const e = still ? 1 : travel(Math.max(0, u));
      const mix = (a: number, b: number): number => a + (b - a) * e;
      slab = {
        tx: from.th > 0.02 && to.th > 0 ? mix(from.tx, to.tx) : to.th > 0 ? to.tx : from.tx, th: mix(from.th, to.th),
        ry: from.rh > 0.02 && to.rh > 0 ? mix(from.ry, to.ry) : to.rh > 0 ? to.ry : from.ry, rh: mix(from.rh, to.rh),
      };
      twin = { dx: step.dx * (1 - e), dy: step.dy * (1 - e) };
      if (e < 1 || pin !== undefined) frame = requestAnimationFrame(go);
    };
    go(start);
  }

  async function choose(seat: CharterSeat, focus = false): Promise<void> {
    if (seat === sel || busy) return;
    const old = sel;
    const rows = form === 'list' && !still ? new Map(ORDER.map((s) => [s, button(s)?.getBoundingClientRect().top ?? 0])) : null;
    chosen = seat;
    failed = false;
    const [ax = 0, ay = 0] = SEAT[old] ?? [];
    const [bx = 0, by = 0] = SEAT[seat] ?? [];
    glide(slab, slabFor(seat, slab), { dx: ax - bx, dy: ay - by });
    await tick();
    if (focus) button(seat)?.focus({ preventScroll: true });
    if (form === 'split') button(seat)?.scrollIntoView({ block: 'nearest' });
    if (form !== 'list') return;
    host?.querySelector('.slot.on')?.scrollIntoView({ block: 'nearest' });
    // The rows go to their new places before the eyes; nothing is laid out while they move.
    if (rows !== null)
      for (const row of ORDER) {
        // The chosen one moves with its slab, over the rest.
        const el = button(row)?.closest(row === seat ? '.slot' : '.line');
        const dy = (rows.get(row) ?? 0) - (button(row)?.getBoundingClientRect().top ?? 0);
        if (el && Math.abs(dy) > 1)
          el.animate([{ transform: `translateY(${String(dy)}px)` }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(0.33, 1, 0.68, 1)' });
      }
  }

  function onkey(event: KeyboardEvent, seat: CharterSeat): void {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    const i = ORDER.indexOf(seat);
    const next = event.key === 'Home' ? ORDER[0] : event.key === 'End' ? ORDER.at(-1) : step && ORDER[(i + step + ORDER.length) % ORDER.length];
    if (!next) return;
    event.preventDefault();
    void choose(next, true);
  }

  function start(): void {
    busy = true;
    failed = false;
    setTimeout(() => {
      busy = false;
      if (fails) { failed = true; return; }
      onnote(sel === 'match' ? 'Here the first match begins.' : `Here ${chapterKicker(chapterOf(sel as ChapterId)).replace('C', 'c')} begins.`);
    }, 900);
  }
  const rules = (): void => { onnote('Here the rules open.'); };

  onMount(() => {
    void tick().then(() => {
      host?.querySelector('.slot.on')?.scrollIntoView({ block: 'nearest' });
      if (byKeys) button(sel)?.focus({ preventScroll: true });
    });
    return () => { cancelAnimationFrame(frame); };
  });
  const lit = (seat: CharterSeat): boolean => {
    const before = openedBy(seat);
    return seat === 'supply-distribution' ? states[seat] !== 'locked' : before === null || states[before] === 'done';
  };
</script>

{#snippet detail(at: 'road' | 'split' | 'list')}
  {#key sel}
    <div class="swap"><Detail seat={sel} seal={states[sel] ?? 'locked'} {tie} form={at} {busy} {failed} onstart={start} onrules={low ? null : rules} /></div>
  {/key}
{/snippet}

{#snippet seal(seat: CharterSeat, R: number, bare: boolean)}
  <Seal {seat} state={states[seat] ?? 'locked'} {R} {bare} quiet={seat !== sel} press={pressOf(seat)} opens={opensOf(seat)} />
{/snippet}

<main class="front select" class:low bind:this={host} bind:clientWidth={areaW} bind:clientHeight={mainH}>
  <MenuBackdrop map={MENU_MAP} phase="idle" />
  <div class="blurstone"></div>
  {#if low}
    <header class="bar">
      <button type="button" class="out" aria-label={WORDS.back} onclick={() => { onnote('Here the main menu opens.'); }}>
        <svg width="10" height="16" viewBox="0 0 10 16" aria-hidden="true"><path d="M8.5 1.5 2 8l6.5 6.5" fill="none" stroke="currentColor" stroke-width="1.8" /></svg>
      </button>
      <h1>{t('tutorial.title')}</h1>
      <button type="button" class="rules-link" onclick={rules}>{t('tutorial.rules')}</button>
    </header>
  {:else}
    <FrontTop player={{ nick: 'Ember', guest: true, onprofile: () => undefined }} onhelp={() => undefined} helpHere title={t('tutorial.title')} />
  {/if}

  <div class="area {form}">
    {#if form === 'road'}
      <section class="sheet rule-frame" class:compact={k < 0.93} aria-label={t('tutorial.chapters')}
        style:width="{SHEET.width}px" style:height="{SHEET.height}px" style:transform="translate(-50%, -50%) scale({k})">
        <svg class="ground" viewBox="0 0 {SHEET.width} {SHEET.height}" aria-hidden="true">
          {#snippet piece(p: (typeof PIECES)[number])}
            <path d={p.d} class="cut" /><path d={p.d} class="way" class:lit={lit(p.to) && !opened.includes(p.to)} transform="translate(0 .8)" />
            {#if opened.includes(p.to)}<path d={p.d} class="way lit lights" pathLength="1" transform="translate(0 .8)" style:--at="{LIGHT + (isAdvanced(p.to) ? 100 : 0)}ms" />{/if}
          {/snippet}
          {#each PIECES.filter((p) => p.under) as p (p.to)}{@render piece(p)}{/each}
          <path d={tie === 'twin' ? twinPath(sel, 0, twin.dx, twin.dy) : slabPath(slab, 0)} class="slab" />
          <path d={tie === 'twin' ? twinPath(sel, 1, twin.dx, twin.dy) : slabPath(slab, 1)} class="slab-ink" />
          <path d={tie === 'twin' ? twinPath(sel, 5, twin.dx, twin.dy) : slabPath(slab, 5)} class="slab-faint" />
          <path d="M40 104H104" class="cut" /><path d="M40 104H104" class="way lit" transform="translate(0 .8)" />
          {#each PIECES.filter((p) => !p.under) as p (p.to)}{@render piece(p)}{/each}
          <path d={loz(40, 104, 4.5)} class="joint" /><path d={loz(FORK[0], FORK[1], 6)} class="joint" />
          <path d="M738 97l8 7-8 7" class="arrow-case" /><path d="M738 97l8 7-8 7" class="arrow" class:lit={lit('match')} />
        </svg>
        <span class="side-name" class:lit={lit('group-orders')}>{t('tutorial.advanced')}</span>
        <div role="radiogroup" aria-label={t('tutorial.chaptersGroup')}>
          {#each ORDER as seat (seat)}
            {@const [x, y, R] = SEAT[seat] ?? [0, 0, 0]}
            <button type="button" class="place {states[seat]}" class:sel={seat === sel} data-seat={seat} role="radio" aria-checked={seat === sel}
              tabindex={seat === sel ? 0 : -1} aria-label={labelOf(seat)} style:left="{x}px" style:top="{y}px" style:--r="{R}px"
              onclick={() => { void choose(seat); }} onkeydown={(event) => { onkey(event, seat); }}>
              {@render seal(seat, R, false)}
              <span class="nm" aria-hidden="true">{nameOf(seat)}</span>
            </button>
          {/each}
        </div>
        <div class="panel" style:left="{PANEL.x0}px" style:top="{PANEL.y0}px" style:width="{PANEL.x1 - PANEL.x0}px" style:height="{PANEL.y1 - PANEL.y0}px">
          {@render detail('road')}
        </div>
      </section>
    {:else}
      <!-- The list: the road runs down at the left, the Advanced one on its own below it. -->
      <div class="scroll">
        <div class="seats" role={form === 'split' ? 'radiogroup' : undefined} aria-label={form === 'split' ? t('tutorial.chaptersGroup') : undefined}>
          {#each ORDER as seat, i (seat)}
            {@const on = seat === sel}
            {@const next = ORDER[i + 1]}
            {#if i === 6}<p class="adv-row" class:lit={lit('group-orders')}>{t('tutorial.advanced')}</p>{/if}
            <div class="slot" class:on>
              <div class="line">
                {#if i > 0 && i !== 6}<span class="up" class:lit={lit(seat)}></span>{/if}
                {#if i !== 5 && next}<span class="down" class:lit={lit(next)}></span>{/if}
                <button type="button" class="place {states[seat]}" class:sel={on} data-seat={seat}
                  role={form === 'split' ? 'radio' : undefined} aria-checked={form === 'split' ? on : undefined}
                  tabindex={form === 'split' && !on ? -1 : 0}
                  aria-expanded={form === 'list' ? on : undefined} aria-controls={form === 'list' && on ? 'chapter' : undefined}
                  aria-label={labelOf(seat)} onclick={() => { void choose(seat); }} onkeydown={(event) => { onkey(event, seat); }}>
                  <span class="dot">{@render seal(seat, 21, true)}</span>
                  <span class="nm" aria-hidden="true">{#if seat !== 'match'}<i>{NUMERAL[seat]}</i>{/if}{nameOf(seat)}</span>
                </button>
              </div>
              {#if on && form === 'list'}
                {#if i !== 5 && next}<span class="along" class:lit={lit(next)}></span>{/if}
                <div class="open" id="chapter" role="region" aria-label={nameOf(seat)}>{@render detail('list')}</div>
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
  .select { position: fixed; inset: 0 0 var(--legal-footer-h); overflow: hidden; }
  .blurstone { position: absolute; inset: 0; background: var(--stone-tex) rgb(22 19 15 / 80%); backdrop-filter: blur(9px) saturate(0.55); }
  .area { position: absolute; inset: 72px 0 0; }
  .low .area { inset: 48px 0 0; }

  /* --- The bar of a narrow or low window ----------------------------------------------------- */
  .bar {
    position: absolute; inset: 0 0 auto; z-index: 8; display: flex; align-items: center; height: 48px; padding: 0 6px 0 2px;
    border-bottom: 1px solid var(--cut); box-shadow: 0 1px 0 var(--line); background: rgb(22 19 15 / 82%);
  }
  .bar h1 { flex: 1; margin: 0; font: 500 14px/1 var(--font-display); letter-spacing: 0.26em; text-transform: uppercase; color: var(--ink); }
  .bar button { min-width: 44px; height: 44px; border: 0; background: none; color: var(--ink-soft); cursor: pointer; }
  .bar button:focus-visible { outline: 2px solid var(--ink); outline-offset: -3px; }
  .out { display: grid; place-items: center; }
  .rules-link { padding: 0 10px; font: italic 500 18px/1 var(--font-text); text-decoration: underline; text-decoration-thickness: 1px; text-underline-offset: 4px; text-decoration-color: var(--rule); }

  /* --- The sheet ----------------------------------------------------------------------------- */
  .sheet { position: absolute; left: 50%; top: 50%; background: var(--stone-tex) var(--stone-panel); box-shadow: 0 30px 60px rgb(0 0 0 / 50%); color: var(--ink); animation: in 0.4s var(--ease-settle) both; }
  @keyframes in { from { opacity: 0; } }
  .ground { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; pointer-events: none; }
  .ground path { fill: none; }
  .ground .cut { stroke: #050403; stroke-width: 3.4; stroke-opacity: 0.85; }
  .ground .way { stroke: rgb(214 200 172 / 34%); stroke-width: 1.2; stroke-dasharray: 5 6; }
  .ground .way.lit { stroke: rgb(236 228 209 / 82%); stroke-width: 1.8; stroke-dasharray: none; }
  .ground .way.lights { stroke-dasharray: 1; animation: light 0.45s var(--ease-travel) var(--at) both; }
  @keyframes light { from { stroke-dashoffset: 1; } to { stroke-dashoffset: 0; } }
  .ground .slab { fill: #2b261e; stroke: #050403; stroke-width: 3; }
  .ground .slab-ink { stroke: var(--ink-soft); stroke-width: 1.3; }
  .ground .slab-faint { stroke: rgb(214 200 172 / 22%); stroke-width: 1; }
  .ground .joint { fill: var(--frame-lozenge); stroke: #050403; stroke-width: 1.3; }
  .arrow-case { stroke: #050403; stroke-width: 4.6; }
  .ground .arrow { stroke: rgb(214 200 172 / 55%); stroke-width: 1.8; }
  .ground .arrow.lit { stroke: var(--ink); }

  .side-name { position: absolute; left: 1006px; top: 150px; transform: translateX(-50%); padding: 9px 0; background: #1b1813; font: 500 11px/1 var(--font-display); letter-spacing: 0.26em; text-indent: 0.26em; text-transform: uppercase; color: var(--ink-dim); }
  .side-name.lit, .adv-row.lit { color: var(--ink); }
  .place { padding: 0; border: 0; background: none; color: var(--ink); cursor: pointer; }
  .place:focus-visible { outline: none; }
  .sheet .place:focus-visible::after { content: ''; position: absolute; inset: 14.6%; transform: rotate(45deg); outline: 2.5px solid #fff8e9; outline-offset: 4px; }
  .line .place:focus-visible { outline: 2px solid #fff8e9; outline-offset: -6px; }
  .sheet .place { position: absolute; width: calc(var(--r) * 2); height: calc(var(--r) * 2); margin: calc(var(--r) * -1) 0 0 calc(var(--r) * -1); }
  .sheet .place :global(.seal) { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); }
  .sheet .nm {
    position: absolute; left: 50%; top: calc(100% + 9px); width: max-content; max-width: 122px; transform: translateX(-50%);
    font: 500 12.5px/1.28 var(--font-display); letter-spacing: 0.11em; text-transform: uppercase; text-wrap: balance; text-align: center;
  }
  .compact .nm { font-size: 13.5px; letter-spacing: 0.06em; }
  .compact :global(.lab), .compact .side-name { font-size: 13px; }
  .place.locked .nm { color: var(--ink-dim); }
  .place.sel .nm { color: #fff8e9; font-weight: 650; }
  .panel { position: absolute; }
  .panel .swap { height: 100%; }
  .swap { animation: in 0.22s var(--ease-settle) both; }

  /* --- The list ------------------------------------------------------------------------------ */
  .list .scroll { position: absolute; inset: 0; overflow: auto; padding: 8px 12px 6px; container: list / size; scroll-padding: 8px; }
  .seats { position: relative; width: min(600px, 100%); margin: 0 auto; }
  .slot { position: relative; }
  .line { position: relative; }
  .line .place { position: relative; z-index: 2; display: flex; align-items: center; width: 100%; height: 48px; padding-left: 70px; text-align: left; }
  .dot { position: absolute; left: 36px; top: 50%; width: 0; height: 0; }
  .dot :global(.seal) { position: absolute; transform: translate(-50%, -50%); }
  .line .nm { font: 500 15px/1.2 var(--font-display); letter-spacing: 0.05em; }
  .line .nm i { display: inline-block; min-width: 26px; margin-right: 6px; font-style: normal; color: var(--ink-dim); }
  .line .place.sel .nm { font-weight: 650; }
  .adv-row { position: relative; margin: 0; padding: 13px 0 3px 18px; font: 500 11.5px/1.3 var(--font-display); letter-spacing: 0.24em; text-transform: uppercase; color: var(--ink-dim); }

  /* The chosen row and its chapter are one slab. */
  .slot.on::before {
    content: ''; position: absolute; z-index: 1; inset: 0; background: #2b261e;
    box-shadow: inset 0 0 0 1.3px var(--ink-soft), inset 0 0 0 5px #2b261e, inset 0 0 0 6px rgb(214 200 172 / 20%), 0 0 0 1.5px #050403;
  }
  .list .slot.on { z-index: 3; margin: 4px 0; }
  .open { position: relative; z-index: 2; }

  .up, .down, .along { position: absolute; z-index: 0; --way: rgb(214 200 172 / 40%); }
  .up, .down, .along { left: 35px; width: 2px; }
  .up { top: -4px; height: 28px; }
  .down { top: 24px; bottom: -4px; }
  .along { top: 48px; bottom: -4px; display: none; }
  .line .up, .line .down { z-index: 1; }
  .up, .down, .along { background: repeating-linear-gradient(var(--way) 0 4px, transparent 4px 8px); }
  .up.lit, .down.lit, .along.lit { --way: rgb(236 228 209 / 78%); background: var(--way); }

  /* --- A phone held sideways ----------------------------------------------------------------- */
  .split .scroll { position: absolute; inset: 0 auto 0 0; z-index: 1; width: 298px; overflow: hidden auto; padding: 8px 0 8px 10px; box-sizing: border-box; }
  .split .seats { width: 100%; }
  .split .line .place { height: 44px; }
  .split .up { height: 26px; }
  .split .down { top: 22px; }
  .split .slot.on::before { inset: 0 -14px 0 0; }
  .split .adv-row { padding-top: 6px; }
  .split .line .nm { font-size: 14px; letter-spacing: 0.02em; }
  .beside {
    position: absolute; inset: 8px 12px 8px 291px; container: split / size; background: #2b261e;
    box-shadow: inset 0 0 0 1.3px var(--ink-soft), inset 0 0 0 5px #2b261e, inset 0 0 0 6px rgb(214 200 172 / 20%), 0 0 0 1.5px #050403;
  }
  .beside .swap { height: 100%; }

  :global(:root[data-motion='reduced']) .select * { animation: none; }
</style>
