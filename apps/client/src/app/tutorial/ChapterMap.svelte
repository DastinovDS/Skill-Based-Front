<script lang="ts">
  import { chapterGround, chapterMap, chapterOf } from '../../tutorial/chapters.ts';
  import type { CharterSeat } from '../../tutorial/progress.ts';
  import type { MatchMap } from '../appState.svelte.ts';
  import { starPoints } from '../menuScene.ts';
  import { loz } from './charterArt.ts';
  import { CROPS, fitBox } from './crops.ts';

  interface Props {
    seat: CharterSeat;
    /** The map of the first match, once the server gave it: an empty card until then. */
    matchMap: MatchMap | null;
    /** A locked chapter: grey and dark. */
    dim?: boolean;
  }

  let { seat, matchMap, dim = false }: Props = $props();

  let width = $state(400);
  let height = $state(286);
  const match = $derived(seat === 'match');
  const file = $derived(seat === 'match' ? null : chapterOf(seat));
  const map = $derived(file === null ? (matchMap?.file ?? null) : chapterMap(file));
  const ground = $derived(file === null ? (matchMap?.ground ?? null) : chapterGround(file));
  const world = $derived(map?.meta ?? { width: 1200, height: 700 });
  const crop = $derived(
    seat === 'match' ? { box: [0, 0, world.width, world.height] as const, goals: [] } : CROPS[seat],
  );
  const box = $derived(fitBox(crop.box, width / Math.max(1, height), world.width, world.height));
  // World units per CSS px of the card: the marks keep their size in px whatever the crop.
  const k = $derived(box.w / Math.max(1, width));
  const nodes = $derived(
    (map?.nodes ?? []).map((n) => ({
      id: n.id,
      x: n.x,
      y: n.y,
      name: n.name,
      capital: n.capital_of !== null,
      city: n.kind !== 'province',
      goal: crop.goals.some((name) => name === n.name),
      side: n.start_owner === 0 ? 'you' : n.start_owner === 1 ? 'enemy' : 'neutral',
    })),
  );
  const byId = $derived(new Map(nodes.map((n) => [n.id, n])));
  // Narrows shows its shape, not its places: smaller marks, on a small card smaller still, no names.
  const small = $derived(match ? 0.62 * Math.min(1, width / 300) : 1);
  const radius = (n: { capital: boolean; city: boolean }): number =>
    (n.capital ? 11 : n.city ? 8.5 : 5) * k * small;
</script>

<!-- The map of a chapter with the places its goals name ringed (docs/design/ui-style.md, section 95):
     the real graph on the map's own baked ground, the places by their start owner; for the first
     match the shape of its map. It fills the box it is given. -->
<div class="mapcard" class:dim bind:clientWidth={width} bind:clientHeight={height}>
  <svg
    viewBox="{box.x} {box.y} {box.w} {box.h}"
    preserveAspectRatio="none"
    style:--k={k}
    aria-hidden="true"
    focusable="false"
  >
    {#if ground !== null}
      <image href={ground} width={world.width} height={world.height} preserveAspectRatio="none" />
    {/if}
    <rect x={box.x} y={box.y} width={box.w} height={box.h} class="shade" />
    {#each map?.edges ?? [] as edge (edge.id)}
      {@const a = byId.get(edge.a)}
      {@const b = byId.get(edge.b)}
      {#if a !== undefined && b !== undefined}
        <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} class="casing" />
        <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} class="road" />
      {/if}
    {/each}
    {#each nodes as node (node.id)}
      {@const r = radius(node)}
      {#if !match}<circle cx={node.x} cy={node.y} r={r + 6 * k} class="cap-ring" />{/if}
      {#if node.city}
        <circle cx={node.x} cy={node.y} r={r + 2.5 * k} class="cut" />
        <circle cx={node.x} cy={node.y} {r} class="city {node.side}" />
        {#if node.capital}<polygon
            points={starPoints(node.x, node.y, r * 0.66, 5, 0.45)}
            class="star"
          />{/if}
      {:else}
        <circle cx={node.x} cy={node.y} {r} class="prov {node.side}" />
      {/if}
      {#if !match && node.x > box.x && node.x < box.x + box.w && node.y > box.y && node.y < box.y + box.h}
        <!-- A capital's name hangs lower, so it clears the name of the city beside it. -->
        {@const drop = (node.capital ? 7 : 0) * k}
        {@const low = node.y + r + drop + (node.goal ? 27 : 19) * k > box.y + box.h}
        {@const half = node.name.length * 3.9 * k + 6 * k}
        <!-- A name stays on the card: it slides in from its sides and goes over a place at its foot. -->
        <text
          x={Math.min(Math.max(node.x, box.x + half), box.x + box.w - half)}
          y={low
            ? node.y - r - (node.goal ? 17 : 11) * k
            : node.y + r + drop + (node.goal ? 23 : 16) * k}
          class="name"
          class:goal={node.goal}>{node.name}</text
        >
      {/if}
    {/each}
    {#each nodes.filter((n) => n.goal) as goal (goal.id)}
      {@const r = radius(goal) + 8 * k}
      <circle cx={goal.x} cy={goal.y} {r} class="ring-case" />
      <circle cx={goal.x} cy={goal.y} {r} class="ring" />
      <path d={loz(goal.x, goal.y - r, 4 * k)} class="ring-mark" />
    {/each}
  </svg>
</div>

<style>
  .mapcard {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: #100e0b;
  }

  .mapcard::after {
    content: '';
    position: absolute;
    inset: 0;
    pointer-events: none;
    box-shadow:
      inset 0 0 0 1px var(--line),
      inset 0 0 0 4px rgb(16 14 11 / 70%),
      inset 0 0 0 5px rgb(214 200 172 / 14%);
  }

  svg {
    display: block;
    width: 100%;
    height: 100%;
  }

  .dim svg {
    filter: grayscale(1) brightness(0.62);
  }

  .shade {
    fill: var(--plate);
    opacity: 0.18;
  }

  .casing {
    stroke: var(--casing);
    stroke-opacity: 0.8;
    stroke-width: calc(3.4px * var(--k));
    stroke-linecap: round;
  }

  .road {
    stroke: var(--ink);
    stroke-opacity: 0.62;
    stroke-width: calc(1.1px * var(--k));
    stroke-linecap: round;
  }

  .cut {
    fill: var(--cut);
    fill-opacity: 0.85;
  }

  .city {
    fill: var(--neutral-fill);
    stroke: var(--neutral);
    stroke-width: calc(1.2px * var(--k));
  }

  .city.you {
    fill: var(--own);
    stroke: var(--ink);
  }

  .city.enemy {
    fill: var(--enemy);
    stroke: var(--ink);
  }

  .star {
    fill: var(--casing);
  }

  .prov {
    fill: var(--plate);
    stroke: var(--neutral);
    stroke-width: calc(1.8px * var(--k));
  }

  .prov.you {
    stroke: var(--own);
  }

  .prov.enemy {
    stroke: var(--enemy);
  }

  .cap-ring {
    fill: none;
    stroke: var(--ink);
    stroke-opacity: 0.4;
    stroke-width: calc(1.6px * var(--k));
    stroke-dasharray: calc(3px * var(--k)) calc(1.4px * var(--k));
  }

  .name {
    fill: var(--ink-soft);
    font-family: system-ui, sans-serif;
    font-size: calc(12px * var(--k));
    font-weight: 650;
    text-anchor: middle;
    paint-order: stroke;
    stroke: var(--casing);
    stroke-width: calc(3px * var(--k));
    stroke-linejoin: round;
  }

  .name.goal {
    fill: #fff8e9;
    font-size: calc(12px * var(--k));
    font-weight: 700;
  }

  .ring-case {
    fill: none;
    stroke: var(--casing);
    stroke-width: calc(4px * var(--k));
  }

  .ring {
    fill: none;
    stroke: var(--ink);
    stroke-width: calc(1.7px * var(--k));
  }

  .ring-mark {
    fill: var(--ink);
    stroke: var(--casing);
    stroke-width: calc(1px * var(--k));
  }
</style>
