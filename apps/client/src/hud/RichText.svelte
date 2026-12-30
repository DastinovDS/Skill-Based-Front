<script lang="ts">
  import { t } from '../i18n/index.ts';
  import type { Segment } from '../tutorial/rich.ts';

  interface Props {
    segments: readonly Segment[];
  }

  let { segments }: Props = $props();
</script>

<!-- The text of a tutorial card (#806, `tutorial/rich.ts`): bold words, key caps, the mouse glyph
     and the amber sign drawn inline; no markup string reaches the page. -->
{#each segments as segment, i (i)}
  {#if segment.kind === 'text'}{segment.text}{:else if segment.kind === 'bold'}<b>{segment.text}</b
    >{:else if segment.kind === 'key'}<kbd class="kbd">{segment.text}</kbd
    >{:else if segment.kind === 'mouse'}<span
      class="mouse"
      role="img"
      aria-label={t('tutorial.mouse')}
    ></span>{:else}<svg
      class="warn"
      width="14"
      height="14"
      viewBox="0 0 14 14"
      role="img"
      aria-label={t('tutorial.warnSign')}
      ><path class="warn-body" d="M7 1 13 7 7 13 1 7Z" /><path
        class="warn-bang"
        d="M6.2 3.6h1.6v4.2H6.2ZM6.2 8.8h1.6v1.6H6.2Z"
      /></svg
    >{/if}
{/each}

<style>
  b {
    font-weight: 600;
    color: #fff6e2;
  }

  .kbd {
    display: inline-grid;
    place-items: center;
    min-width: 22px;
    height: 22px;
    box-sizing: border-box;
    padding: 0 6px;
    margin: 0 2px;
    vertical-align: 2px;
    font: normal 500 10.5px/1 var(--font-display);
    letter-spacing: 0.1em;
    color: var(--ink);
    background: #14110d;
    box-shadow:
      inset 0 0 0 1px rgb(236 228 209 / 55%),
      inset 0 -2px 0 rgb(0 0 0 / 45%);
  }

  .mouse {
    display: inline-block;
    position: relative;
    width: 13px;
    height: 18px;
    box-sizing: border-box;
    margin: 0 6px 0 1px;
    vertical-align: -3px;
    border: 1.4px solid var(--ink);
    border-radius: 7px;
  }

  .mouse::after {
    content: '';
    position: absolute;
    left: 50%;
    top: 0;
    width: 1.4px;
    height: 6px;
    margin-left: -0.7px;
    background: var(--ink);
  }

  .mouse::before {
    content: '';
    position: absolute;
    left: 1px;
    top: 1px;
    width: 4px;
    height: 6px;
    border-radius: 5px 0 0 0;
    background: var(--ink);
  }

  .warn {
    display: inline-block;
    vertical-align: -1px;
    margin: 0 1px;
  }

  /* The first empty charge of a store that waits (ui-style 93): a dark lozenge, amber rim and bang. */
  .warn-body {
    fill: var(--plate);
    stroke: var(--warn);
    stroke-width: 1.5;
  }

  .warn-bang {
    fill: var(--warn);
  }
</style>
