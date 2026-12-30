<script lang="ts">
  import { tick } from 'svelte';
  import { t, tf } from '../i18n/index.ts';
  import { keyBindings } from '../app/keyBindingsState.svelte.ts';
  import HelmetIcon from '../units/HelmetIcon.svelte';
  import type { OrderController } from '../match/orderController.ts';
  import { chargedOfSplit } from '../match/splitState.svelte.ts';
  import type { MapAnchors } from '../render/anchors.ts';
  import { pageRect } from './pageRect.ts';
  import { pointerAt } from './pointer.ts';
  import Radial from './Radial.svelte';
  import { cycleFocus } from './focusCycle.ts';
  import type { NodeNamer } from './nodeName.ts';

  interface Props {
    orders: OrderController;
    /** Where the group is on screen: the menu opens on it. Without it, under the pointer. */
    anchors?: MapAnchors;
    /** The name of a place by its id (the target of a split that sends its part on, #762). */
    names?: NodeNamer;
  }

  let { orders, anchors, names }: Props = $props();

  /** Radius of the round menu; the row of units, the numbers and the buttons sit inside it. */
  const RADIUS = 150;

  const menu = $derived(orders.splitMenu.current);
  // The two groups the line describes, as plain arithmetic of the numbers the menu holds: the new
  // group takes the charged first (`chargedOfSplit`), the rest stays. No rule is decided here.
  const goes = $derived({ units: menu.n, charged: chargedOfSplit(menu.n, menu.charged) });
  const stays = $derived({
    units: menu.units - menu.n,
    charged: menu.charged - goes.charged,
  });

  // The row (#1209): the units themselves, the charged first (as the new group takes them,
  // `chargedOfSplit`), cut by a line between two of them: left of it the new group, right of it what
  // stays. So the line stands where the cut goes.
  /** The widest row, and the widest place of one unit in it, px. */
  const ROW = 236;
  const CELL = 44;
  const cell = $derived(Math.min(CELL, ROW / Math.max(1, menu.units)));
  const width = $derived(cell * menu.units);
  const places = $derived(Array.from({ length: menu.units }, (_, i) => i));
  /** A target with room for fewer (#762): the line stops at `max`, the units past it are told. */
  const capped = $derived(menu.max < menu.units - 1);
  const reach = $derived(capped ? menu.max * cell : width);

  let row: HTMLElement | undefined = $state();
  /** The range behind the row: the arrows, Home, End and the screen readers. */
  let range: HTMLInputElement | undefined = $state();
  let dragging = $state(false);

  const open = $derived(menu.open);
  $effect(() => {
    if (open) void tick().then(() => range?.focus());
  });

  /** The line goes to the place between two units nearest to the pointer. */
  function cutAt(event: PointerEvent): void {
    if (row === undefined) return;
    const box = pageRect(row);
    orders.splitMenu.set(((event.clientX - box.left) / box.width) * menu.units);
  }

  // Safari gives no focus on a click: the range takes it, so the arrows go on from the click.
  function grab(event: PointerEvent): void {
    if (event.button !== 0 || !(event.currentTarget instanceof HTMLElement)) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragging = true;
    range?.focus();
    cutAt(event);
  }

  // Tab stays in the menu: the line, Split, Close.
  function onKey(event: KeyboardEvent): void {
    if (event.key !== 'Tab') return;
    event.preventDefault();
    event.stopPropagation();
    cycleFocus(event);
  }

  /** Key labels are the keys themselves, not translations; the split key follows its binding (#966). */
  const SPLIT_KEY = $derived(keyBindings.label('split'));
  const ESC = 'Esc';
</script>

<!-- The split menu (S): a disc with the row of units, the line that cuts it and the buttons, same style and closing as the radials. -->
{#if menu.open}
  <Radial
    items={[]}
    disc={RADIUS}
    label={t('split.title')}
    at={() => anchors?.group(menu.group) ?? pointerAt()}
    hover={null}
    onhover={() => undefined}
    onchoose={() => undefined}
    onclose={() => {
      orders.closeSplit();
    }}
    closeLabel={t('split.close')}
    modal
    dim
  >
    {#snippet centre()}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="split" onkeydown={onKey}>
        <p class="title">{t('split.title')}</p>
        {#if menu.dest !== null}
          <!-- Opened by a click at a place too small for the group (#762): the part goes there. -->
          <p class="dest">
            {tf('split.sendTo', { place: names?.(menu.dest) ?? String(menu.dest), n: menu.max })}
          </p>
        {/if}
        <!-- The pointer is the row's own: the place under the line, not one shifted by a thumb. -->
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div
          class="units"
          class:dragging
          style:width="{width}px"
          bind:this={row}
          onpointerdown={grab}
          onpointermove={(event) => {
            if (dragging) cutAt(event);
          }}
          onpointerup={() => {
            dragging = false;
          }}
          onlostpointercapture={() => {
            dragging = false;
          }}
        >
          <i class="hit" aria-hidden="true"></i>
          <i class="rail" style:width="{reach}px" aria-hidden="true"></i>
          {#if capped}
            <i class="rail out" style:left="{reach}px" aria-hidden="true"></i>
          {/if}
          {#each places as i (i)}
            <span
              class="unit"
              class:left={i < menu.n}
              class:charged={i < menu.charged}
              class:out={capped && i >= menu.max}
              style:left="{(i + 0.5) * cell + (i < menu.n ? -4 : 4)}px"
            >
              <HelmetIcon
                side="own"
                size={Math.min(38, cell * 0.98)}
                share={i < menu.charged ? 1 : 0}
                engraved
              />
            </span>
          {/each}
          <i class="cut" style:left="{menu.n * cell}px" aria-hidden="true"></i>
          <input
            type="range"
            min={1}
            max={menu.max}
            value={menu.n}
            aria-label={t('orders.splitUnits')}
            aria-valuetext={tf('split.valueText', { goes: goes.units, stays: stays.units })}
            bind:this={range}
            oninput={(event) => {
              orders.splitMenu.set(Number(event.currentTarget.value));
            }}
          />
        </div>
        <div class="counts">
          <span class="side goes">
            <span class="count n">{goes.units}</span>
            <span class="line">{t('split.goes')}</span>
            <span class="line charged">{tf('split.chargedN', { n: goes.charged })}</span>
          </span>
          <span class="side stays">
            <span class="count">{stays.units}</span>
            <span class="line">{t('split.stays')}</span>
            <span class="line">{tf('split.chargedN', { n: stays.charged })}</span>
          </span>
        </div>
        <button
          type="button"
          class="lapis-btn primary sm confirm"
          class:hover={menu.hover}
          onpointerenter={() => {
            orders.splitMenu.hover(true);
          }}
          onpointerleave={() => {
            orders.splitMenu.hover(false);
          }}
          onclick={() => {
            orders.confirmSplit();
          }}
        >
          {menu.dest === null ? t('split.confirm') : t('split.confirmSend')}<kbd
            class="k"
            aria-hidden="true">↵</kbd
          >
        </button>
        <button
          type="button"
          class="cancel"
          onclick={() => {
            orders.closeSplit();
          }}
        >
          {t('split.cancel')}<kbd class="k" aria-hidden="true">{SPLIT_KEY}</kbd><kbd
            class="k"
            aria-hidden="true">{ESC}</kbd
          >
        </button>
      </div>
    {/snippet}
  </Radial>
{/if}

<style>
  .split {
    display: flex;
    flex-direction: column;
    align-items: center;
    width: 100%;
    text-align: center;
    color: var(--ink);
  }
  .title {
    margin: 0 0 7px;
    font: 600 13px/1.2 var(--font-display);
    letter-spacing: 0.14em;
    text-transform: uppercase;
  }
  .dest {
    margin: -3px 0 5px;
    color: var(--ink-soft);
    font-size: 14px;
    line-height: 1.2;
  }
  /* The row: two hairlines, the units between them. It is grabbed as a whole. */
  .units {
    position: relative;
    height: 56px;
    margin-top: 7px;
    cursor: ew-resize;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
  }
  .hit {
    position: absolute;
    inset: -8px -12px;
  }
  .unit {
    position: absolute;
    top: 50%;
    display: grid;
    transform: translate(-50%, -50%);
  }
  .unit.out {
    opacity: 0.4;
  }
  .cut {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 1.5px;
    margin-left: -0.75px;
    background: var(--ink);
  }
  .cut::before,
  .cut::after {
    content: '';
    position: absolute;
    left: 50%;
    width: 9px;
    height: 9px;
    background: var(--ink);
    outline: 1.5px solid var(--plate);
    transform: translate(-50%, -50%) rotate(45deg);
  }
  .cut::before {
    top: 0;
  }
  .cut::after {
    top: 100%;
  }
  /* Never under the pointer and never seen: the row draws what it says. */
  .units input {
    position: absolute;
    inset: 0;
    width: 100%;
    margin: 0;
    opacity: 0;
    pointer-events: none;
  }
  .rail {
    position: absolute;
    top: 0;
    bottom: 0;
    left: 0;
    border: solid rgb(204 192 166 / 60%);
    border-width: 1px 0;
    pointer-events: none;
  }
  .rail.out {
    right: 0;
    border-style: dashed;
    border-color: rgb(204 192 166 / 45%);
  }
  /* The line under the pointer: its lozenges grow. */
  .units:hover .cut::before,
  .units:hover .cut::after,
  .units.dragging .cut::before,
  .units.dragging .cut::after {
    width: 11px;
    height: 11px;
  }
  .units:has(input:focus-visible) .cut::before,
  .units:has(input:focus-visible) .cut::after {
    box-shadow:
      0 0 0 3px var(--plate),
      0 0 0 4px #ccc0a6;
  }
  .counts {
    display: flex;
    justify-content: space-between;
    width: 236px;
    margin: 10px 0 9px;
  }
  .side {
    display: grid;
    grid-template-columns: auto auto;
    align-items: baseline;
    justify-content: start;
    column-gap: 6px;
    font-weight: 600;
    font-size: 15px;
    line-height: 1.15;
    text-align: left;
  }
  .count {
    grid-row: span 2;
    font-weight: 700;
    font-size: 24px;
    line-height: 1;
    font-variant-numeric: lining-nums tabular-nums;
  }
  .side .line.charged,
  .side .line:last-child {
    grid-column: 2;
    color: var(--ink-soft);
    font-weight: 400;
    font-size: 14px;
  }
  .confirm {
    width: 200px;
    height: 36px;
    gap: 10px;
    font-weight: 600;
    letter-spacing: 0.12em;
  }
  .confirm.hover {
    background: #fff8e9;
  }
  kbd {
    display: inline-block;
    min-width: 19px;
    box-sizing: border-box;
    padding: 0 5px;
    border: 1px solid rgb(236 228 209 / 55%);
    font: 600 12px/17px var(--font-display);
    letter-spacing: 0.04em;
    text-align: center;
    text-transform: none;
  }
  .confirm kbd {
    border-color: rgb(22 19 15 / 60%);
    font-family: var(--font-text);
  }
  .cancel {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 28px;
    margin-top: 5px;
    padding: 0 6px;
    border: 0;
    background: none;
    color: var(--ink-soft);
    font: 600 14px/1 var(--font-text);
    cursor: pointer;
  }
  .cancel:hover {
    color: var(--ink);
  }
  .cancel:focus-visible {
    outline: 1.5px solid var(--ink);
    outline-offset: 2px;
  }
</style>
