<script lang="ts">
  import type { Data, Film } from './film.ts';
  import type { Game, Shown } from './screen.svelte.ts';
  import Match from './Match.svelte';

  let { shown, data, film, box }: { shown: { now: Shown | null }; data: Data; film: Film; box: { game: Game | null } } = $props();
</script>

{#if shown.now !== null}
  {#key shown.now.run}
    <Match shown={shown.now} {data} {film} {box} />
  {/key}
{/if}
