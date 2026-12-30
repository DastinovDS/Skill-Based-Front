<script lang="ts">
  import type { Terrain } from '../protocol.gen.ts';

  let { ground }: { ground: Terrain } = $props();
</script>

<!-- The sample of a ground in the terrain table: the colour and the mark of the map (`patternGround.ts`). -->
<svg class="swatch {ground}" width="20" height="16" aria-hidden="true">
  <rect width="20" height="16" />
  {#if ground === 'plains'}
    <path
      class="dots"
      d="M4 4h.01M10 4h.01M16 4h.01M7 8h.01M13 8h.01M4 12h.01M10 12h.01M16 12h.01"
    />
  {:else if ground === 'forest'}
    <path
      d="M6 3v10M3.4 7.4L6 4l2.6 3.4M2.6 11.4L6 7.4l3.4 4M14 3v10M11.4 7.4L14 4l2.6 3.4M10.6 11.4L14 7.4l3.4 4"
    />
  {:else}
    <path d="M0 6L6 0M0 12L12 0M2 16L18 0M8 16L20 4M14 16L20 10" />
  {/if}
</svg>

<style>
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
</style>
