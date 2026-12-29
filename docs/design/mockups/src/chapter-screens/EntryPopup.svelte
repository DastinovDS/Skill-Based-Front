<script lang="ts">
  // `app/tutorial/TutorialOffer.svelte` over the main screen: `Start the tutorial` begins chapter I at once.
  import TutorialOffer from '@client/app/tutorial/TutorialOffer.svelte';
  import MenuBackdrop from '@client/app/MenuBackdrop.svelte';
  import { MENU_MAP } from '@client/app/menuMap.ts';
  import FrontTop from '@client/app/FrontTop.svelte';
  import { t } from '@client/i18n/index.ts';

  let { onnote }: { onnote: (text: string) => void } = $props();
  let busy = $state(false);
  let host: HTMLElement | undefined = $state();
  function answer(start: boolean): void {
    if (busy) return;
    if (!start) { onnote('Here the popup closes.'); return; }
    busy = true;
    setTimeout(() => { busy = false; onnote('Here chapter I begins.'); }, 900);
  }
  // The state while the match of chapter I is made: the button says so.
  $effect(() => {
    const button = host?.querySelector<HTMLButtonElement>('.lapis-btn.primary');
    if (!button) return;
    button.textContent = t(busy ? 'tutorial.sheet.starting' : 'tutorial.offer.start');
    button.setAttribute('aria-busy', String(busy));
  });
</script>

<main class="front" style:position="fixed" style:inset="0 0 var(--legal-footer-h)">
  <MenuBackdrop map={MENU_MAP} phase="idle" />
  <FrontTop player={{ nick: 'Ember', guest: true, onprofile: () => undefined }} onhelp={() => undefined} />
</main>
<div bind:this={host}><TutorialOffer onanswer={answer} /></div>
