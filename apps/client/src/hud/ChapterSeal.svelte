<script lang="ts">
  import { tick } from 'svelte';
  import { t, type MessageKey } from '../i18n/index.ts';
  import type { Chapter } from '../protocol.gen.ts';
  import { modal } from '../theme/modal.ts';
  import { numeral } from '../tutorial/chapters.ts';
  import { star } from '../app/tutorial/charterArt.ts';
  import SealMark from '../app/tutorial/SealMark.svelte';
  import { chapterKicker, chapterName } from '../app/tutorial/texts.ts';

  interface Props {
    chapter: Chapter;
    /** The chapter's clock ran out (IV): won by VP, said under the title (#1054). */
    byClock?: boolean;
    /** Where the way goes on: the next chapter, the first match, or null: the chapter select. */
    next: 'chapter' | 'match' | null;
    /** Starts what is next at once; the answer is the line to show when it failed. */
    onnext: () => Promise<MessageKey | null>;
    /** "All chapters": the chapter select. */
    onchapters: () => void;
    /** "Play again": the chapter again at once, answered like `onnext`. */
    onagain: () => Promise<MessageKey | null>;
  }

  let { chapter, byClock = false, next, onnext, onchapters, onagain }: Props = $props();

  /** The button whose match is being made: nothing else can be pressed meanwhile. */
  let busy = $state<'next' | 'again' | null>(null);
  let failure = $state<MessageKey | null>(null);

  async function start(which: 'next' | 'again'): Promise<void> {
    if (busy !== null) return;
    busy = which;
    failure = null;
    try {
      failure = await (which === 'next' ? onnext() : onagain());
    } finally {
      busy = null;
    }
  }

  function leave(): void {
    if (busy === null) onchapters();
  }

  let primary: HTMLButtonElement | undefined = $state();
  $effect(() => {
    void tick().then(() => primary?.focus());
  });
</script>

<!-- The chapter result (Seal; docs/design/tutorial.md, section 1, round 7; ui-style 95): a stone
     window over the chapter's last moment, the seal in ivory, "Complete" and the way on: the next
     chapter, after V the first match, else all chapters. The result only, no lessons (#1075). -->
<div class="dim">
  <div
    class="window rule-frame"
    role="dialog"
    aria-modal="true"
    aria-labelledby="seal-title"
    aria-describedby={byClock ? 'seal-lab seal-by-clock' : 'seal-lab'}
    tabindex="-1"
    use:modal={{ onclose: leave }}
  >
    <SealMark n={numeral(chapter)} advanced={chapter.road === 'advanced'} />
    <p class="lab" id="seal-lab">{chapterKicker(chapter)} · {chapterName(chapter)}</p>
    <h2 id="seal-title">{t('tutorial.result.title')}</h2>
    {#if byClock}
      <p class="by-clock" id="seal-by-clock">{t('tutorial.result.byClock')}</p>
    {/if}
    {#if failure !== null}
      <p class="failure" role="alert">{t(failure)}</p>
    {/if}
    <div class="acts">
      {#if next !== null}
        <button
          type="button"
          class="lapis-btn primary"
          aria-disabled={busy !== null}
          aria-busy={busy === 'next'}
          bind:this={primary}
          onclick={() => {
            void start('next');
          }}
        >
          {#if busy === 'next'}
            {t('tutorial.starting')}
          {:else if next === 'match'}
            <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"
              ><path d={star(9, 9.6, 8.4, 3.6)} fill="currentColor" /></svg
            >{t('tutorial.match.name')}
          {:else}
            {t('tutorial.result.next')}
          {/if}
        </button>
        <button
          type="button"
          class="lapis-btn secondary"
          aria-disabled={busy !== null}
          onclick={leave}>{t('tutorial.allChapters')}</button
        >
      {:else}
        <button
          type="button"
          class="lapis-btn primary"
          aria-disabled={busy !== null}
          bind:this={primary}
          onclick={leave}>{t('tutorial.allChapters')}</button
        >
      {/if}
    </div>
    <button
      type="button"
      class="again"
      aria-disabled={busy !== null}
      aria-busy={busy === 'again'}
      onclick={() => {
        void start('again');
      }}
    >
      {#if busy === 'again'}
        {t('tutorial.starting')}
      {:else}
        <svg width="15" height="15" viewBox="-8 -8 16 16" aria-hidden="true"
          ><path
            d="M5.4-3.6A6.4 6.4 0 1 0 6.4 1.4M6.2-7v4.4H1.8"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
          /></svg
        >{t('tutorial.action.playAgain')}
      {/if}
    </button>
  </div>
</div>

<style>
  .dim {
    zoom: var(--match-scale, 1);
    position: absolute;
    inset: 0;
    z-index: 25;
    display: grid;
    overflow: auto;
    /* The seal stands half over the window. */
    padding: 60px 14px 14px;
    background: rgb(8 7 6 / 58%);
    container-type: size;
    pointer-events: auto;
  }

  .window {
    box-sizing: border-box;
    width: min(660px, 100%);
    margin: auto;
    padding: 62px 52px 22px;
    background: var(--stone-tex) var(--stone-panel);
    box-shadow: 0 30px 60px rgb(0 0 0 / 55%);
    color: var(--ink);
    text-align: center;
    animation: in 0.4s var(--ease-settle) both;
  }

  .window:focus {
    outline: none;
  }

  @keyframes in {
    from {
      opacity: 0;
      transform: translateY(12px);
    }
  }

  .window > :global(.seal) {
    position: absolute;
    left: 50%;
    top: 0;
    transform: translate(-50%, -50%);
    overflow: visible;
  }

  .lab {
    margin: 0;
    font: 500 12px/1.4 var(--font-display);
    letter-spacing: 0.2em;
    text-transform: uppercase;
    color: var(--ink-dim);
  }

  h2 {
    margin: 6px 0 8px;
    font: 500 34px/1.1 var(--font-display);
    letter-spacing: 0.06em;
  }

  .by-clock {
    margin: 0;
    font: italic 500 18px/1.35 var(--font-text);
  }

  .failure {
    margin: 10px 0 0;
    font: 500 17px/1.35 var(--font-text);
    text-decoration: underline;
    text-decoration-color: var(--enemy);
    text-decoration-thickness: 2px;
    text-underline-offset: 5px;
  }

  .acts {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 14px 20px;
    margin-top: 24px;
  }

  .acts .lapis-btn {
    height: 50px;
    min-width: 214px;
  }

  .again {
    display: inline-flex;
    align-items: center;
    gap: 9px;
    min-height: 44px;
    margin-top: 10px;
    padding: 0 12px;
    border: 0;
    background: none;
    color: var(--ink-soft);
    font: italic 500 18px/1 var(--font-text);
    text-decoration: underline;
    text-decoration-thickness: 1px;
    text-underline-offset: 4px;
    text-decoration-color: var(--rule);
    cursor: pointer;
  }

  .again:hover {
    color: var(--ink);
    text-decoration-color: var(--ink-soft);
  }

  .again:focus-visible {
    outline: 2px solid var(--ink);
    outline-offset: 0;
  }

  @container (max-width: 560px) {
    .window {
      padding: 60px 22px 14px;
    }

    .acts {
      flex-direction: column;
      margin-top: 18px;
      gap: 12px;
    }

    .acts .lapis-btn {
      width: 100%;
    }
  }

  :global(:root[data-motion='reduced']) .window {
    animation: none;
  }
</style>
