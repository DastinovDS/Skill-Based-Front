<script lang="ts">
  // `hud/ChapterSeal.svelte` with the way on: the next chapter, the first match, or all chapters.
  import { tick } from 'svelte';
  import { t } from '@client/i18n/index.ts';
  import { modal } from '@client/theme/modal.ts';
  import { loz, star } from '@client/app/tutorial/charterArt.ts';
  import { chapterKicker, chapterName } from '@client/app/tutorial/texts.ts';
  import { chapterOf, numeral } from '@client/tutorial/chapters.ts';
  import I from '../../assets/tutorial-walk/IS.webp?url';
  import IV from '../../assets/tutorial-walk/IVS.webp?url';
  import V from '../../assets/tutorial-walk/VS.webp?url';
  import A2 from '../../assets/tutorial-walk/A3S.webp?url';
  import { WORDS, type Outcome } from './states.ts';

  interface Props { outcome: Outcome; still: boolean; fails: boolean; onnote: (text: string) => void }
  let { outcome, still, fails, onnote }: Props = $props();
  const chapter = $derived(chapterOf(outcome.chapter));
  const advanced = $derived(chapter.road === 'advanced');
  /** The chapter's last moment, and the place that a narrow window keeps in view. */
  const [frame, x] = $derived({ units: [I, 47], attack: [IV, 92], defence: [V, 50], 'supply-distribution': [A2, 92] }[outcome.chapter as string] ?? [I, 50]);
  let busy = $state(false);
  let failed = $state(false);
  let primary: HTMLButtonElement | undefined = $state();
  $effect(() => { void tick().then(() => primary?.focus()); });
  const chapters = (): void => { onnote('chapters'); };
  function go(): void {
    if (outcome.primary === 'chapters') { chapters(); return; }
    if (busy) return;
    busy = true;
    failed = false;
    setTimeout(() => { busy = false; if (fails) { failed = true; return; } onnote(outcome.primary === 'match' ? 'Here the first match begins.' : 'Here the next chapter begins.'); }, 900);
  }
</script>

<div class="last" style:background-image="url({frame})" style:background-position="{x}% 50%"></div>
<div class="dim">
  <div class="window rule-frame" class:still role="dialog" aria-modal="true" aria-labelledby="seal-title" aria-describedby="seal-lab" tabindex="-1" use:modal={{ onclose: chapters }}>
    <svg class="mark" width="104" height="104" viewBox="-52 -52 104 104" aria-hidden="true">
      <path d={loz(0, 0, 50)} fill="url(#cs-hole)" stroke="#050403" stroke-width="2" />
      <path d={loz(0, 0, 46)} fill="url(#cs-stone)" class="rim" />
      <g class="press">
        <path d={loz(0, 0, 46)} fill="url(#cs-ivory)" class="rim" />
        <path d={loz(0, 0, 42)} class="in" /><path d={loz(0, 0, 35)} class="ring" />
        {#if advanced}<text y="-7" class="over">{t('tutorial.sealAdv')}</text><path d="M-10 -2.5H10" class="in" /><text y="15" class="num small">{numeral(chapter)}</text>
        {:else}<text y="8.5" class="num" class:long={numeral(chapter).length > 2}>{numeral(chapter)}</text>{/if}
      </g>
    </svg>
    <p class="lab" id="seal-lab">{chapterKicker(chapter)} · {chapterName(chapter)}</p>
    <h2 id="seal-title">{t('tutorial.result.title')}</h2>
    {#if outcome.byClock}<p class="by-clock">{t('tutorial.result.byClock')}</p>{/if}
    {#if failed}<p class="failure" role="alert">{t('error.api.unavailable')}</p>{/if}
    <div class="acts">
      <button type="button" class="lapis-btn primary" aria-disabled={busy} aria-busy={busy} bind:this={primary} onclick={go}>
        {#if busy}{t('tutorial.sheet.starting')}
        {:else if outcome.primary === 'match'}<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d={star(9, 9.6, 8.4, 3.6)} fill="currentColor" /></svg>{t('tutorial.match.name')}
        {:else}{outcome.primary === 'next' ? WORDS.nextChapter : t('tutorial.allChapters')}{/if}
      </button>
      {#if outcome.primary !== 'chapters'}<button type="button" class="lapis-btn secondary" onclick={chapters}>{t('tutorial.allChapters')}</button>{/if}
    </div>
    <button type="button" class="again" onclick={() => { onnote('Here the same chapter begins again.'); }}>
      <svg width="15" height="15" viewBox="-8 -8 16 16" aria-hidden="true"><path d="M5.4-3.6A6.4 6.4 0 1 0 6.4 1.4M6.2-7v4.4H1.8" fill="none" stroke="currentColor" stroke-width="1.5" /></svg>{WORDS.playAgain}
    </button>
  </div>
</div>

<style>
  .last { position: fixed; inset: 0 0 var(--legal-footer-h); background: #0b0c0d center / cover no-repeat; }
  .dim { position: fixed; inset: 0 0 var(--legal-footer-h); z-index: 25; display: grid; overflow: auto; padding: 60px 14px 14px; background: rgb(8 7 6 / 58%); container-type: size; }
  .window {
    box-sizing: border-box; width: min(660px, 100%); margin: auto; padding: 62px 52px 22px; background: var(--stone-tex) var(--stone-panel);
    box-shadow: 0 30px 60px rgb(0 0 0 / 55%); color: var(--ink); text-align: center; animation: in 0.4s var(--ease-settle) both;
  }
  .window:focus { outline: none; }
  @keyframes in { from { opacity: 0; transform: translateY(12px); } }
  .mark { position: absolute; left: 50%; top: 0; transform: translate(-50%, -50%); overflow: visible; }
  .rim { stroke: #050403; stroke-width: 2; }
  .in { fill: none; stroke: #7d7363; stroke-width: 1; }
  .ring { fill: none; stroke: #16130f; stroke-width: 1.5; }
  text { text-anchor: middle; font-family: var(--font-display); font-weight: 650; letter-spacing: 1px; fill: #16130f; }
  .num { font-size: 25px; } .num.long { font-size: 21px; } .num.small { font-size: 20px; }
  .over { font-size: 9px; letter-spacing: 2.2px; }
  .press { animation: press 0.32s var(--ease-settle) 0.4s both; }
  @keyframes press { 0% { opacity: 0; transform: scale(1.14); } 65% { opacity: 1; transform: scale(0.97); } 100% { transform: none; } }
  .lab { margin: 0; font: 500 11.5px/1.4 var(--font-display); letter-spacing: 0.2em; text-transform: uppercase; color: var(--ink-dim); }
  h2 { margin: 6px 0 8px; font: 500 34px/1.1 var(--font-display); letter-spacing: 0.06em; }
  .by-clock { margin: 0; font: italic 500 18px/1.35 var(--font-text); }
  .failure { margin: 10px 0 0; font: 500 17px/1.35 var(--font-text); text-decoration: underline; text-decoration-color: var(--enemy); text-decoration-thickness: 2px; text-underline-offset: 5px; }
  .acts { display: flex; flex-wrap: wrap; justify-content: center; gap: 14px 20px; margin-top: 24px; }
  .acts .lapis-btn { height: 50px; min-width: 214px; }
  .again {
    display: inline-flex; align-items: center; gap: 9px; min-height: 44px; margin-top: 10px; padding: 0 12px; border: 0; background: none; color: var(--ink-soft);
    font: italic 500 18px/1 var(--font-text); text-decoration: underline; text-decoration-thickness: 1px; text-underline-offset: 4px; text-decoration-color: var(--rule); cursor: pointer;
  }
  .again:hover { color: var(--ink); text-decoration-color: var(--ink-soft); }
  .again:focus-visible { outline: 2px solid var(--ink); outline-offset: 0; }
  @container (max-width: 560px) {
    .window { padding: 60px 22px 14px; }
    .acts { flex-direction: column; margin-top: 18px; gap: 12px; }
    .acts .lapis-btn { width: 100%; }
  }
  :global(:root[data-motion='reduced']) .window, :global(:root[data-motion='reduced']) .press { animation: none; }
</style>
