<script lang="ts">
  import { t } from '../../i18n/index.ts';
  import { loz } from './charterArt.ts';
  import SealPaints from './SealPaints.svelte';

  interface Props {
    /** The chapter numeral (I to V, or I and II on the Advanced road). */
    n: string;
    /** An Advanced chapter: "ADV" over the numeral. */
    advanced?: boolean;
  }

  let { n, advanced = false }: Props = $props();
</script>

<!-- The seal of a chapter result (Seal; docs/design/ui-style.md, section 95): done, so it is pressed
     in ivory as on the chapter select, once, when the window is there. -->
<SealPaints />
<svg class="seal" width="104" height="104" viewBox="-52 -52 104 104" aria-hidden="true">
  <path d={loz(0, 0, 50)} fill="url(#cs-hole)" class="rim" />
  <path d={loz(0, 0, 46)} fill="url(#cs-stone)" class="rim" />
  <g class="press">
    <path d={loz(0, 0, 46)} fill="url(#cs-ivory)" class="rim" />
    <path d={loz(0, 0, 42)} class="in" />
    <path d={loz(0, 0, 35)} class="ring" />
    {#if advanced}
      <text y="-7" class="over">{t('tutorial.sealAdv')}</text>
      <path d="M-10 -2.5H10" class="in" />
      <text y="15" class="num small">{n}</text>
    {:else}
      <text y="8.5" class="num" class:long={n.length > 2}>{n}</text>
    {/if}
  </g>
</svg>

<style>
  .seal {
    overflow: visible;
  }

  .rim {
    stroke: #050403;
    stroke-width: 2;
  }

  .in {
    fill: none;
    stroke: #7d7363;
    stroke-width: 1;
  }

  .ring {
    fill: none;
    stroke: #16130f;
    stroke-width: 1.5;
  }

  text {
    fill: #16130f;
    text-anchor: middle;
    font-family: var(--font-display);
    font-weight: 650;
    letter-spacing: 1px;
  }

  .num {
    font-size: 25px;
  }

  .num.long {
    font-size: 21px;
  }

  .num.small {
    font-size: 20px;
  }

  .over {
    font-size: 12px;
    letter-spacing: 1.5px;
  }

  /* The stamp of the chapter select: 3 % under and back. */
  .press {
    animation: press var(--t-change) var(--ease-settle) 0.4s both;
  }

  @keyframes press {
    0% {
      opacity: 0;
      transform: scale(1.14);
    }
    65% {
      opacity: 1;
      transform: scale(0.97);
    }
    100% {
      transform: none;
    }
  }

  :global(:root[data-motion='reduced']) .press {
    animation: none;
  }
</style>
