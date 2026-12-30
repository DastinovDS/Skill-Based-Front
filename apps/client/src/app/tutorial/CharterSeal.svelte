<script lang="ts">
  import { chapterOf, numeral } from '../../tutorial/chapters.ts';
  import type { CharterSeat, SealState } from '../../tutorial/progress.ts';
  import { compassPoints, loz, tickPath } from './charterArt.ts';
  import CharterEmblem from './CharterEmblem.svelte';
  import { isAdvanced } from './charterRoad.ts';

  interface Props {
    seat: CharterSeat;
    state: SealState;
    /** The half-diagonal of the seal. */
    R: number;
    /** The next chapter while another one is chosen: its ring stands back. */
    quiet?: boolean;
    /** The Compass calls: one turn, four breaths; once per visit. */
    calls?: boolean;
    /** In the list: no numeral (it stands before the name). */
    bare?: boolean;
    /** The delay in ms of the press of a chapter just done. */
    press?: number | null;
    /** The delay in ms of the opening of a seat. */
    opens?: number | null;
  }

  let {
    seat,
    state,
    R,
    quiet = false,
    calls = false,
    bare = false,
    press = null,
    opens = null,
  }: Props = $props();

  const box = $derived(Math.round(2 * R + 80));
  const match = $derived(seat === 'match');
  const face = $derived(R - Math.max(2, R * 0.06));
  const ring = $derived(bare ? R * 0.72 + 7 : R * 0.78 + 9);
  const gap = $derived(bare ? 0 : 6);
  const lift = $derived(match || bare ? 0 : -R * 0.12);
  const size = $derived(R * (bare ? 0.78 : match ? 0.74 : 0.6));
  const at = $derived(bare ? R * 0.62 : R * 0.52);
  const mark = $derived(bare ? 9 : Math.max(11, R * 0.24));
  const n = $derived(seat === 'match' ? '' : numeral(chapterOf(seat)));
  const foot = $derived(R * (isAdvanced(seat) ? 0.47 : 0.52));
</script>

<!-- One seal of the chapter select (docs/design/ui-style.md, section 95). Its corner says the state,
     also in grey: a tick, a play sign or a lock; done is filled with ivory, open has a wide rim and
     a lit stone, locked is a dark hole with a dashed rim; the Compass stands round the next one. -->
{#snippet hole(moving: boolean)}
  <g class:leaves={moving}>
    <path class="ring locked-ring" d={loz(0, 0, R * 0.8)} />
    <CharterEmblem {seat} y={lift} {size} tone="dim" stroke={1.7} />
    {#if !match && !bare}<text y={foot} class="num dim" font-size={Math.max(10, R * 0.21)}>{n}</text
      >{/if}
    <g class="lock" transform="translate({at} {-at}) scale({bare ? 0.72 : R > 45 ? 1.08 : 0.92})">
      <path d="M-6.5 -1.5h13v10.5h-13z" class="lk-case" />
      <path d="M-6.5 -1.5h13v10.5h-13z" class="lk-body" />
      <path d="M-3.6 -1.5v-3.6a3.6 3.6 0 0 1 7.2 0v3.6" class="lk-shackle-case" />
      <path d="M-3.6 -1.5v-3.6a3.6 3.6 0 0 1 7.2 0v3.6" class="lk-shackle" />
      <circle cy="3.6" r="1.4" class="lk-hole" />
    </g>
  </g>
{/snippet}

{#snippet stone()}
  <path d={loz(0, 3, face)} fill="#000" fill-opacity=".5" filter="url(#cs-glow)" />
  <!-- A wide ivory rim and a lit stone in it: it can be played. Filled ivory: it was. -->
  <path d={loz(0, 0, face)} fill="url(#cs-ivory)" class="face-rim" />
  <path
    d={loz(0, 0, face - (bare ? 4 : R * 0.13))}
    fill="url(#{match ? 'cs-stone-deep' : 'cs-stone'})"
    class="well"
  />
  {#if match && !bare}<path class="ring minium" d={loz(0, 0, face * 0.76)} />{/if}
  <CharterEmblem {seat} y={lift} {size} tone={match ? 'minium' : 'ink'} stroke={bare ? 2.2 : 1.9} />
  {#if !match && !bare}<text y={foot} class="num" font-size={Math.max(10, R * 0.21)}>{n}</text>{/if}
{/snippet}

<svg
  class="seal"
  viewBox="{-box / 2} {-box / 2} {box} {box}"
  width={box}
  height={box}
  aria-hidden="true"
  style:--press="{press ?? 0}ms"
  style:--opens="{opens ?? 0}ms"
>
  <path d={loz(0, 1.5, R)} class="seat-lip" />
  <path d={loz(0, 0, R)} fill="url(#cs-hole)" />
  <path d={loz(0, 0, R)} fill="none" stroke="url(#cs-rim)" stroke-width="1.6" />
  {#if state === 'locked'}
    {@render hole(false)}
  {:else if state === 'done'}
    {#if press !== null}<g class="under">{@render stone()}</g>{/if}
    <g class="lift" class:pressed={press !== null}>
      <path d={loz(0, 3, face)} fill="#000" fill-opacity=".45" filter="url(#cs-glow)" />
      <path d={loz(0, 0, face)} fill="url(#cs-ivory)" class="face-rim" />
      {#if !bare}<path d={loz(0, 0, face - 4)} class="face-in-dark" />{/if}
      <path class="ring done-ring" d={loz(0, 0, face * 0.8)} />
      <CharterEmblem {seat} y={lift} {size} tone="dark" stroke={bare ? 2.3 : 2} />
      {#if !match && !bare}<text y={foot} class="num dark" font-size={Math.max(10, R * 0.21)}
          >{n}</text
        >{/if}
    </g>
    <g class:late={press !== null}>
      <path d={loz(at, -at, mark)} fill="url(#cs-ivory)" class="tick-case" />
      <path d={tickPath(at, -at, mark)} class="tick" />
    </g>
  {:else}
    {#if opens !== null}{@render hole(true)}{/if}
    <g class:rises={opens !== null}>
      {#if state === 'next'}
        <!-- The Compass: the way goes on here. -->
        <g class="compass" class:quiet class:calls>
          {#if !bare}<circle r={ring + 4} class="cc-glow" filter="url(#cs-soft)" />{/if}
          <circle r={ring} class="cc-case" /><circle r={ring} class="cc-ink" />
          {#if !bare && !quiet}<circle r={ring + gap} class="cc-case thin" /><circle
              r={ring + gap}
              class="cc-dash"
            />{/if}
          <g class="spin">
            {#each compassPoints(ring + (quiet ? 0 : gap)) as d, i (i)}<path
                {d}
                class="cc-point"
              />{/each}
          </g>
        </g>
      {/if}
      <g class="lift">{@render stone()}</g>
      <!-- One place for the state: a tick, a lock, or this. -->
      <path d={loz(at, -at, mark)} fill="url(#cs-stone-deep)" class="go-case" /><path
        d={loz(at, -at, mark)}
        class="go-rim"
      />
      <path
        d="M{at - mark * 0.24} {-at - mark * 0.4}L{at + mark * 0.44} {-at}L{at - mark * 0.24} {-at +
          mark * 0.4}Z"
        class="go-mark"
      />
    </g>
  {/if}
</svg>

<style>
  .seal {
    display: block;
    overflow: visible;
    pointer-events: none;
  }

  .seat-lip {
    fill: #d6c8ac;
    fill-opacity: 0.14;
  }

  .ring {
    fill: none;
    stroke-width: 1.6;
  }

  .locked-ring {
    stroke: #8f8573;
    stroke-opacity: 0.85;
    stroke-width: 1.2;
    stroke-dasharray: 4 4;
  }

  .done-ring {
    stroke: #16130f;
    stroke-width: 1.4;
  }

  .ring.minium {
    stroke: var(--enemy);
  }

  .well {
    stroke: #16130f;
    stroke-width: 1.2;
  }

  .face-rim {
    stroke: #050403;
    stroke-width: 2;
  }

  .face-in-dark {
    fill: none;
    stroke: #7d7363;
    stroke-width: 1;
  }

  .num {
    text-anchor: middle;
    font-family: var(--font-display);
    font-weight: 650;
    letter-spacing: 1px;
    fill: var(--ink-soft);
  }

  .num.dim {
    fill: #8f8573;
  }

  .num.dark {
    fill: #2c271f;
  }

  .lk-case {
    fill: #0b0a08;
    stroke: #060504;
    stroke-width: 2.6;
    stroke-linejoin: round;
  }

  .lk-body {
    fill: var(--ink-soft);
  }

  .lk-shackle-case {
    fill: none;
    stroke: #060504;
    stroke-width: 4.2;
  }

  .lk-shackle {
    fill: none;
    stroke: var(--ink-soft);
    stroke-width: 2;
  }

  .lk-hole {
    fill: #0b0a08;
  }

  .tick-case {
    stroke: #060504;
    stroke-width: 1.6;
  }

  .tick {
    fill: none;
    stroke: #060504;
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .go-case {
    stroke: #060504;
    stroke-width: 3;
  }

  .go-rim {
    fill: none;
    stroke: var(--ink);
    stroke-width: 1.4;
  }

  .go-mark {
    fill: var(--ink);
  }

  .cc-glow {
    fill: none;
    stroke: rgb(236 228 209 / 50%);
    stroke-width: 7;
    opacity: 0.45;
  }

  .cc-case {
    fill: none;
    stroke: #060504;
    stroke-width: 4.4;
  }

  .cc-case.thin {
    stroke-width: 3;
  }

  .cc-ink {
    fill: none;
    stroke: var(--ink);
    stroke-width: 2;
  }

  .cc-dash {
    fill: none;
    stroke: rgb(236 228 209 / 55%);
    stroke-width: 1;
    stroke-dasharray: 3 5;
  }

  .cc-point {
    fill: var(--ink);
    stroke: #060504;
    stroke-width: 1.2;
    stroke-linejoin: round;
  }

  .spin {
    transform-box: fill-box;
    transform-origin: center;
  }

  .calls .cc-glow {
    animation: breathe 1.2s var(--ease-engrave) 4;
  }

  .calls .spin {
    animation: spin 9s var(--ease-travel) 1 both;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  .quiet .cc-glow {
    opacity: 0;
  }

  .quiet .cc-ink {
    stroke-width: 1.4;
    stroke: var(--ink-soft);
  }

  @keyframes breathe {
    50% {
      opacity: 0.95;
    }
  }

  .lift {
    transition: transform var(--t-quick) var(--ease-settle);
  }

  :global(.place:hover) .lift {
    transform: translateY(-2px);
  }

  /* A chapter just done: ivory is pressed over the dark stone, 3 % under and back. */
  .pressed {
    animation: press var(--t-change) var(--ease-settle) var(--press) both;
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

  .under {
    animation: gone 1ms linear calc(var(--press) + 320ms) both;
  }

  .late {
    animation: come var(--t-quick) var(--ease-settle) calc(var(--press) + 260ms) both;
  }

  /* A seat opens: the lock and the dashes go, the stone comes up in the hole. */
  .leaves {
    animation: gone var(--t-quick) var(--ease-settle) var(--opens) both;
  }

  .rises {
    animation: rise var(--t-change) var(--ease-settle) calc(var(--opens) + 100ms) both;
  }

  @keyframes gone {
    to {
      opacity: 0;
    }
  }

  @keyframes come {
    from {
      opacity: 0;
    }
  }

  @keyframes rise {
    from {
      opacity: 0;
      transform: scale(0.88);
    }
  }

  :global(:root[data-motion='reduced']) .seal * {
    animation: none;
    transition: none;
  }

  :global(:root[data-motion='reduced']) .under,
  :global(:root[data-motion='reduced']) .leaves {
    display: none;
  }
</style>
