<script lang="ts">
  import type { ComponentProps } from 'svelte';
  import Real from 'real:hud/Slider.svelte';
  import { tick } from 'svelte';
  import { hand } from '../../hand.ts';

  let props: ComponentProps<typeof Real> = $props();
  const { value, min, max, step = 1, label } = $derived(props);
  let input: HTMLInputElement | undefined = $state();
  $effect(() => {
    if (props.focusOnMount === true) void tick().then(() => input?.focus());
  });
  const p = $derived(max > min ? (value - min) / (max - min) : 0);
  // A stroke per step; a long range (the volume) has ten.
  const strokes = $derived(Math.max(1, Math.min(20, (max - min) / step) === (max - min) / step ? (max - min) / step : 10));
</script>

{#if hand.split === 'now'}
  <Real {...props} />
{:else}
  <!-- The same native range: a ruled scale and a lozenge on it. -->
  <span class="scale" style:--p={p} style:--n={strokes}>
    <i class="strokes" aria-hidden="true"></i>
    <i class="line" aria-hidden="true"></i>
    <input
      type="range"
      {min}
      {max}
      {step}
      {value}
      aria-label={label}
      bind:this={input}
      onpointerup={() => input?.focus()}
      oninput={(event) => props.oninput?.(Number(event.currentTarget.value))}
      onchange={(event) => props.onchange?.(Number(event.currentTarget.value), event.currentTarget)}
    />
  </span>
{/if}

<style>
  .scale {
    --thumb: 22px;
    position: relative;
    display: block;
    width: 100%;
    height: 28px;
  }
  .strokes,
  .line {
    position: absolute;
    left: calc(var(--thumb) / 2);
    right: calc(var(--thumb) / 2);
    pointer-events: none;
  }
  .strokes {
    top: 6px;
    height: 16px;
    margin-right: -1px;
    background: repeating-linear-gradient(90deg, rgb(204 192 166 / 60%) 0 1px, transparent 1px calc((100% - 1px) / var(--n)));
  }
  .line {
    top: 12.5px;
    height: 3px;
    background:
      linear-gradient(90deg, var(--own) calc(100% * var(--p)), transparent 0) 0 0 / 100% 3px no-repeat,
      linear-gradient(rgb(204 192 166 / 75%), rgb(204 192 166 / 75%)) 0 1px / 100% 1px no-repeat;
    outline: 1.5px solid var(--plate);
  }
  input {
    position: absolute;
    inset: 0;
    appearance: none;
    box-sizing: border-box;
    width: 100%;
    height: 28px;
    margin: 0;
    background: none;
    cursor: pointer;
    outline: none;
  }
  input::-webkit-slider-runnable-track {
    height: 28px;
    background: none;
  }
  input::-moz-range-track {
    height: 28px;
    background: none;
  }
  input::-webkit-slider-thumb {
    appearance: none;
    width: var(--thumb);
    height: 28px;
    border: 0;
    border-radius: 0;
    background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='22' height='28'%3E%3Cpath d='M11 3l10 11-10 11L1 14z' fill='%23060504'/%3E%3Cpath d='M11 5.6l7.8 8.4-7.8 8.4L3.2 14z' fill='%23ece4d1'/%3E%3Cpath d='M11 9.4l4.2 4.6-4.2 4.6L6.8 14z' fill='none' stroke='%2316130f'/%3E%3C/svg%3E") center no-repeat;
  }
  input::-moz-range-thumb {
    width: var(--thumb);
    height: 28px;
    border: 0;
    border-radius: 0;
    background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='22' height='28'%3E%3Cpath d='M11 3l10 11-10 11L1 14z' fill='%23060504'/%3E%3Cpath d='M11 5.6l7.8 8.4-7.8 8.4L3.2 14z' fill='%23ece4d1'/%3E%3Cpath d='M11 9.4l4.2 4.6-4.2 4.6L6.8 14z' fill='none' stroke='%2316130f'/%3E%3C/svg%3E") center no-repeat;
  }
  /* The focus: a second lozenge round the handle, a shape and not a colour. */
  .scale:has(input:focus-visible)::after {
    content: '';
    position: absolute;
    top: 14px;
    left: calc(var(--thumb) / 2 + (100% - var(--thumb)) * var(--p));
    width: 19px;
    height: 19px;
    border: 1px solid #ccc0a6;
    transform: translate(-50%, -50%) rotate(45deg);
    pointer-events: none;
  }
  .scale:has(input:disabled) {
    opacity: 0.45;
  }
</style>
