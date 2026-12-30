<script lang="ts">
  import type { ComponentProps } from 'svelte';
  import { t, tf } from '@client/i18n/index.ts';
  import { keyBindings } from '@client/app/keyBindingsState.svelte.ts';
  import { chargedOfSplit } from '@client/match/splitState.svelte.ts';
  import { cycleFocus } from '@client/hud/focusCycle.ts';
  import { pointerAt } from '@client/hud/pointer.ts';
  import Radial from '@client/hud/Radial.svelte';
  import HelmetIcon from '@client/units/HelmetIcon.svelte';
  import Real from 'real:hud/SplitMenu.svelte';
  import Helm from '../../Helm.svelte';
  import { hand } from '../../hand.ts';
  import Slider from './Slider.svelte';

  let { orders, anchors, names }: ComponentProps<typeof Real> = $props();
  const look = hand.split;
  const menu = $derived(orders.splitMenu.current);
  const goes = $derived({ units: menu.n, charged: chargedOfSplit(menu.n, menu.charged) });
  const stays = $derived({ units: menu.units - menu.n, charged: menu.charged - goes.charged });
  /** Version B: the width of the row of units and of one place in it. */
  const ROW = 236;
  const cell = $derived(ROW / Math.max(1, menu.units));

  let row: HTMLInputElement | undefined = $state();
  $effect(() => {
    if (menu.open && look === 'B') queueMicrotask(() => row?.focus());
  });
  function onKey(event: KeyboardEvent): void {
    if (event.key !== 'Tab') return;
    event.preventDefault();
    event.stopPropagation();
    cycleFocus(event);
  }
</script>

{#snippet part(group: { units: number; charged: number }, caption: string, fresh: boolean)}
  <div class="part" class:fresh>
    <Helm units={group.units} charged={group.charged} size={look === 'A' ? 60 : 0} />
    <span class="caption">{caption}</span>
    <span class="line">{tf('split.chargedN', { n: group.charged })}</span>
  </div>
{/snippet}

{#if look === 'now'}
  <Real {orders} {anchors} {names} />
{:else if menu.open}
  <Radial
    items={[]}
    disc={150}
    label={t('split.title')}
    at={() => anchors?.group(menu.group) ?? pointerAt()}
    hover={null}
    onhover={() => undefined}
    onchoose={() => undefined}
    onclose={() => orders.closeSplit()}
    closeLabel={t('split.close')}
    modal
    dim
  >
    {#snippet centre()}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="split" class:row={look === 'B'} onkeydown={onKey}>
        <p class="title">{t('split.title')}</p>
        {#if menu.dest !== null}
          <p class="dest">{tf('split.sendTo', { place: names?.(menu.dest) ?? String(menu.dest), n: menu.max })}</p>
        {/if}
        {#if look === 'A'}
          <div class="parts">
            {@render part(stays, t('split.stays'), false)}
            <i class="rule" aria-hidden="true"></i>
            {@render part(goes, t('split.goes'), true)}
          </div>
          <div class="slide">
            <Slider value={menu.n} min={1} max={menu.max} label={t('orders.splitUnits')} focusOnMount oninput={(n: number) => orders.splitMenu.set(n)} />
          </div>
        {:else}
          <!-- The units themselves, the charged first, as the new group takes them: the cut goes between two. -->
          <div class="units" style:width="{ROW}px">
            {#each { length: menu.units } as _, i (i)}
              <span class="unit" class:left={i < menu.n} style:left="{(i + 0.5) * cell + (i < menu.n ? -4 : 4)}px">
                <HelmetIcon side="own" size={Math.min(38, cell * 0.98)} share={i < menu.charged ? 1 : 0} engraved />
              </span>
            {/each}
            <i class="cut" style:left="{menu.n * cell}px" aria-hidden="true"></i>
            <input
              type="range"
              min={1}
              max={menu.max}
              value={menu.n}
              aria-label={t('orders.splitUnits')}
              bind:this={row}
              onpointerup={() => row?.focus()}
              style:left="{cell - 11}px"
              style:width="{(menu.max - 1) * cell + 22}px"
              oninput={(event) => orders.splitMenu.set(Number(event.currentTarget.value))}
            />
          </div>
          <div class="counts" style:width="{ROW}px">
            <span><b>{goes.units}</b>{t('split.goes')}<small>{tf('split.chargedN', { n: goes.charged })}</small></span>
            <span><b>{stays.units}</b>{t('split.stays')}<small>{tf('split.chargedN', { n: stays.charged })}</small></span>
          </div>
        {/if}
        <button
          type="button"
          class="lapis-btn primary sm confirm"
          class:hover={menu.hover}
          onpointerenter={() => orders.splitMenu.hover(true)}
          onpointerleave={() => orders.splitMenu.hover(false)}
          onclick={() => orders.confirmSplit()}
        >
          {menu.dest === null ? t('split.confirm') : t('split.confirmSend')}<kbd aria-hidden="true">↵</kbd>
        </button>
        <button type="button" class="cancel" onclick={() => orders.closeSplit()}>
          {t('split.cancel')}<kbd aria-hidden="true">{keyBindings.label('split')}</kbd><kbd aria-hidden="true">Esc</kbd>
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
  .parts {
    display: flex;
    align-items: stretch;
    justify-content: center;
    width: 100%;
  }
  .part {
    position: relative;
    display: flex;
    flex: 1;
    flex-direction: column;
    align-items: center;
    padding: 4px 0 2px;
  }
  .rule {
    width: 1px;
    margin: 6px 0;
    background: rgb(204 192 166 / 45%);
  }
  /* The new group is told by the corner ticks of a selected group and its caption, not by colour. */
  .part.fresh::before {
    --t: 1.7px;
    --a: 9px;
    content: '';
    position: absolute;
    top: 0;
    left: 50%;
    width: 72px;
    height: 58px;
    transform: translateX(-50%);
    background:
      linear-gradient(#ccc0a6 0 0) 0 0 / var(--a) var(--t), linear-gradient(#ccc0a6 0 0) 0 0 / var(--t) var(--a),
      linear-gradient(#ccc0a6 0 0) 100% 0 / var(--a) var(--t), linear-gradient(#ccc0a6 0 0) 100% 0 / var(--t) var(--a),
      linear-gradient(#ccc0a6 0 0) 0 100% / var(--a) var(--t), linear-gradient(#ccc0a6 0 0) 0 100% / var(--t) var(--a),
      linear-gradient(#ccc0a6 0 0) 100% 100% / var(--a) var(--t), linear-gradient(#ccc0a6 0 0) 100% 100% / var(--t) var(--a);
    background-repeat: no-repeat;
  }
  .caption {
    margin-top: 7px;
    font-weight: 600;
    font-size: 15px;
    line-height: 1.1;
  }
  .line {
    color: var(--ink-soft);
    font-size: 14px;
    line-height: 1.2;
  }
  .slide {
    width: 100%;
    margin: 5px 0 7px;
  }
  .units {
    position: relative;
    height: 56px;
    margin-top: 7px;
  }
  .unit {
    position: absolute;
    top: 50%;
    display: grid;
    transform: translate(-50%, -50%);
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
  .units input {
    position: absolute;
    top: -6px;
    height: 68px;
    margin: 0;
    opacity: 0;
    cursor: ew-resize;
  }
  .units::before,
  .units::after {
    content: '';
    position: absolute;
    left: 0;
    right: 0;
    height: 1px;
    background: rgb(204 192 166 / 60%);
  }
  .units::before {
    top: 0;
  }
  .units::after {
    top: 100%;
  }
  .units:has(input:focus-visible) .cut::before,
  .units:has(input:focus-visible) .cut::after {
    box-shadow: 0 0 0 3px var(--plate), 0 0 0 4px #ccc0a6;
  }
  .counts {
    display: flex;
    justify-content: space-between;
    margin: 10px 0 9px;
  }
  .counts span {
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
  .counts b {
    font-size: 24px;
    line-height: 1;
  }
  .counts small {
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
