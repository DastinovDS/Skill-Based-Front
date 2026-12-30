<script lang="ts">
  import { t } from '../i18n/index.ts';
  import { keyBindings } from '../app/keyBindingsState.svelte.ts';
  import type { OrderController } from '../match/orderController.ts';
  import GroundSwatch from './GroundSwatch.svelte';

  interface Props {
    orders: OrderController;
  }

  let { orders }: Props = $props();

  const ui = $derived(orders.ui.current);
  const table = $derived(orders.visionTable);
  /** The three grounds in the order of the table; the pattern of each is a CSS class of the same name. */
  const GROUNDS = ['plains', 'forest', 'mountains'] as const;
  /** Bars filled for a level: the server's word, shown as a count (never a colour alone). */
  const BARS = { exact: 3, range: 2, presence: 1 } as const;
</script>

<!-- The terrain map mode on `T` (#429): says it is on, and the vision table of the rules as its legend. -->
{#if ui.terrainMode}
  <section class="legend" aria-live="polite">
    <strong>{t('terrain.banner')}<kbd>{keyBindings.label('terrain')}</kbd></strong>
    <table>
      <caption>{t('terrain.legend')}</caption>
      <thead>
        <tr>
          <td></td>
          {#each GROUNDS as target (target)}
            <th scope="col"><GroundSwatch ground={target} />{t(`terrain.${target}`)}</th>
          {/each}
        </tr>
      </thead>
      <tbody>
        {#each GROUNDS as source (source)}
          <tr>
            <th scope="row"><GroundSwatch ground={source} />{t(`terrain.${source}`)}</th>
            {#each GROUNDS as target (target)}
              {@const level = table[source][target]}
              <td>
                <svg class="bars" width="14" height="12" aria-hidden="true">
                  {#each [4.5, 8, 11.5] as h, i (h)}
                    <rect
                      class:on={i < BARS[level]}
                      x={i * 5 + 0.5}
                      y={12 - h}
                      width="3"
                      height={h - 0.5}
                    />
                  {/each}
                </svg>{t(`terrain.sight.${level}`)}
              </td>
            {/each}
          </tr>
        {/each}
      </tbody>
    </table>
  </section>
{/if}

<style>
  /*
   * The bottom left corner: on the pool maps the middle of the bottom edge is a city more often than
   * not (#560). It takes no clicks, so the map under it stays usable.
   */
  .legend {
    zoom: var(--match-scale, 1);
    position: absolute;
    /* The HUD is a flex column: without `top` the banner would stretch from its static position. */
    top: auto;
    bottom: 12px;
    left: 12px;
    z-index: 4;
    max-width: calc(100% - 24px);
    padding: 10px 13px 9px;
    box-sizing: border-box;
    background: rgb(14 12 9 / 95%);
    /* One ivory rule inside the edge, as the panels of the match. */
    box-shadow:
      inset 0 0 0 3px rgb(14 12 9 / 95%),
      inset 0 0 0 4px rgb(204 192 166 / 45%);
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
</style>
