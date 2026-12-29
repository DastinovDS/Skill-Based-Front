<script lang="ts">
  import LegalFooter from '@client/legal/LegalFooter.svelte';
  import ChapterResult from './ChapterResult.svelte';
  import ChapterSelect from './ChapterSelect.svelte';
  import EntryPopup from './EntryPopup.svelte';
  import Paints from './Paints.svelte';
  import { MOMENTS, OUTCOMES, type State } from './states.ts';

  let { view, onnote }: { view: { state: State; run: number }; onnote: (text: string) => void } = $props();
  const shown = $derived(view.state);
</script>

<Paints />
{#key `${shown.screen} ${shown.moment} ${shown.outcome} ${String(view.run)}`}
  {#if shown.screen === 'select' && MOMENTS[shown.moment]}
    <ChapterSelect moment={MOMENTS[shown.moment]!} tie={shown.tie} still={shown.still} fails={shown.fails} {onnote} />
  {:else if shown.screen === 'result' && OUTCOMES[shown.outcome]}
    <ChapterResult outcome={OUTCOMES[shown.outcome]!} still={shown.still} fails={shown.fails} {onnote} />
  {:else}
    <EntryPopup {onnote} />
  {/if}
{/key}
<LegalFooter />
