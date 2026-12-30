<script lang="ts">
  import type { ComponentProps } from 'svelte';
  import { t } from '@client/i18n/index.ts';
  import { keyBindings } from '@client/app/keyBindingsState.svelte.ts';
  import Real from 'real:hud/TerrainBanner.svelte';
  import { hand } from '../../hand.ts';

  let { orders }: ComponentProps<typeof Real> = $props();
  const table = $derived(orders.visionTable);
  const GROUNDS = ['plains', 'forest', 'mountains'] as const;
  const BARS = { exact: 3, range: 2, presence: 1 } as const;
  const compact = hand.terrain === 'B';
  // The words of the mockup (the client's keys would take them): the title without its bracket, the shorter line.
  const TITLE = 'Terrain map mode';
  const LEGEND = 'Down: the ground of your group. Across: the ground it looks at.';
</script>

{#snippet bars(level: 'exact' | 'range' | 'presence')}
  <svg class="bars" width="14" height="12" aria-hidden="true">
    {#each [4.5, 8, 11.5] as h, i (h)}
      <rect class:on={i < BARS[level]} x={i * 5 + 0.5} y={12 - h} width="3" height={h - 0.5} />
    {/each}
  </svg>
{/snippet}
{#snippet ground(name: 'plains' | 'forest' | 'mountains')}
  <svg class="swatch {name}" width="20" height="16" aria-hidden="true">
    <rect width="20" height="16" />
    {#if name === 'plains'}
      <path class="dots" d="M4 4h.01M10 4h.01M16 4h.01M7 8h.01M13 8h.01M4 12h.01M10 12h.01M16 12h.01" />
    {:else if name === 'forest'}
      <path d="M6 3v10M3.4 7.4L6 4l2.6 3.4M2.6 11.4L6 7.4l3.4 4M14 3v10M11.4 7.4L14 4l2.6 3.4M10.6 11.4L14 7.4l3.4 4" />
    {:else}
      <path d="M0 6L6 0M0 12L12 0M2 16L18 0M8 16L20 4M14 16L20 10" />
    {/if}
  </svg>
{/snippet}

{#if hand.terrain === 'now'}
  <Real {orders} />
{:else if orders.ui.current.terrainMode}
  <section class="legend" class:compact aria-live="polite">
    <strong>{TITLE}<kbd>{keyBindings.label('terrain')}</kbd></strong>
    <table>
      <caption>{LEGEND}</caption>
      <thead>
        <tr>
          <td></td>
          {#each GROUNDS as target (target)}
            <th scope="col">{@render ground(target)}{t(`terrain.${target}`)}</th>
          {/each}
        </tr>
      </thead>
      <tbody>
        {#each GROUNDS as source (source)}
          <tr>
            <th scope="row">{@render ground(source)}{t(`terrain.${source}`)}</th>
            {#each GROUNDS as target (target)}
              {@const level = table[source][target]}
              <td>
                {@render bars(level)}{#if compact}<span class="hidden">{t(`terrain.sight.${level}`)}</span>{:else}{t(`terrain.sight.${level}`)}{/if}
              </td>
            {/each}
          </tr>
        {/each}
      </tbody>
    </table>
    {#if compact}
      <p class="key">
        {#each ['exact', 'range', 'presence'] as const as level (level)}
          <span>{@render bars(level)}{t(`terrain.sight.${level}`)}</span>
        {/each}
      </p>
    {/if}
  </section>
{/if}

<style>
  .legend {
    zoom: var(--match-scale, 1);
    position: absolute;
    top: auto;
    bottom: 12px;
    left: 12px;
    z-index: 4;
    max-width: calc(100% - 24px);
    padding: 10px 13px 9px;
    box-sizing: border-box;
    background: rgb(14 12 9 / 95%);
    /* One ivory rule inside the edge, as the panels of the match. */
    box-shadow: inset 0 0 0 3px rgb(14 12 9 / 95%), inset 0 0 0 4px rgb(204 192 166 / 45%);
    color: var(--ink);
    font: 14.5px/1.15 var(--font-text);
    text-align: left;
    pointer-events: none;
  }
  strong {
    display: flex;
    align-items: center;
    gap: 9px;
    font: 600 13px/1.2 var(--font-display);
    letter-spacing: 0.12em;
    text-transform: uppercase;
  }
  kbd {
    min-width: 19px;
    box-sizing: border-box;
    padding: 0 5px;
    border: 1px solid rgb(236 228 209 / 55%);
    font: 600 12px/17px var(--font-display);
    letter-spacing: 0.04em;
    text-align: center;
  }
  table {
    margin-top: 5px;
    border-collapse: collapse;
  }
  caption {
    padding-bottom: 5px;
    color: var(--ink-soft);
    font-size: 14px;
    text-align: left;
    white-space: nowrap;
  }
  th,
  td {
    padding: 2px 11px 2px 0;
    font-weight: 500;
    white-space: nowrap;
  }
  th {
    font-weight: 600;
  }
  thead th {
    border-bottom: 1px solid rgb(204 192 166 / 40%);
    padding-bottom: 5px;
  }
  tbody tr:first-child > * {
    padding-top: 6px;
  }
  .swatch {
    margin-right: 6px;
    vertical-align: -3px;
  }
  .swatch rect {
    stroke: rgb(204 192 166 / 55%);
    stroke-width: 1;
  }
  .plains rect {
    fill: #57543a;
  }
  .forest rect {
    fill: #24352b;
  }
  .mountains rect {
    fill: #3d3933;
  }
  .swatch path {
    fill: none;
    stroke: #ccc0a6;
    stroke-opacity: 0.8;
    stroke-width: 0.9;
  }
  .swatch .dots {
    stroke-width: 2;
    stroke-linecap: round;
  }
  .bars {
    margin-right: 6px;
    vertical-align: -1px;
  }
  .bars rect {
    fill: none;
    stroke: #ccc0a6;
    stroke-opacity: 0.55;
    stroke-width: 0.8;
  }
  .bars rect.on {
    fill: #ccc0a6;
    stroke-opacity: 1;
  }
  .compact thead th,
  .compact tbody td {
    text-align: center;
  }
  .compact tbody td .bars {
    margin: 0;
  }
  .key {
    display: flex;
    gap: 16px;
    margin: 6px 0 0;
    padding-top: 6px;
    border-top: 1px solid rgb(204 192 166 / 40%);
    font-size: 14px;
  }
  .hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
</style>
