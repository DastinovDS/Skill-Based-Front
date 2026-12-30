<script lang="ts">
  import HelmetIcon from '@client/units/HelmetIcon.svelte';

  // The own helmet of the map with its number inside: ink on a halo, cut dark into a full charge.
  let { units, charged, size = 60 }: { units: number; charged: number; size?: number } = $props();
  const full = $derived(units > 0 && charged >= units);
</script>

<span class="helm" class:full style:font-size="{size * 0.5}px">
  <HelmetIcon side="own" {size} share={units > 0 ? charged / units : 0} engraved />
  <b>{units}</b>
</span>

<style>
  .helm {
    position: relative;
    display: inline-grid;
    place-items: center;
  }
  b {
    position: absolute;
    top: 42%;
    left: 50%;
    transform: translate(-50%, -50%);
    font-family: var(--font-text);
    font-weight: 700;
    line-height: 1;
    color: #ccc0a6;
    paint-order: stroke;
    -webkit-text-stroke: 5px #050403;
  }
  .full b {
    font-weight: 800;
    color: #050403;
    -webkit-text-stroke: 0;
  }
</style>
