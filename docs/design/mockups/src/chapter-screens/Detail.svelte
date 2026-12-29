<script lang="ts">
  // The chosen chapter: its goals, its map, and the way in. What the chapter intro (Sheet) showed.
  import { t, tf } from '@client/i18n/index.ts';
  import type { ChapterId } from '@client/protocol.gen.ts';
  import { chapterOf } from '@client/tutorial/chapters.ts';
  import { chapterKicker, chapterLength, chapterName, chapterWhy, goalsOf } from '@client/app/tutorial/texts.ts';
  import type { CharterSeat } from '@client/tutorial/progress.ts';
  import MapCrop from './MapCrop.svelte';
  import { isAdvanced, NUMERAL, openedBy, WORDS, type SealState, type Tie } from './states.ts';

  interface Props {
    seat: CharterSeat; seal: SealState; tie: Tie; form: 'road' | 'split' | 'list'; busy: boolean; failed: boolean;
    onstart: () => void; onrules: (() => void) | null;
  }
  let { seat, seal, tie, form, busy, failed, onstart, onrules }: Props = $props();

  const match = $derived(seat === 'match');
  const id = $derived(seat as ChapterId);
  const name = $derived(match ? t('tutorial.match.name') : chapterName({ id }));
  const kicker = $derived(match ? t('tutorial.eyebrow.match') : chapterKicker(chapterOf(id)));
  const why = $derived(match ? WORDS.matchWhy : chapterWhy({ id }));
  const goals = $derived(match ? [] : goalsOf(id));
  const locked = $derived(seal === 'locked');
  const before = $derived(openedBy(seat));
  /** How long it is, or what opens it. */
  const note = $derived(locked && before !== null ? tf('tutorial.opensAfter', { name: chapterName({ id: before }) }) : match ? null : chapterLength({ id }));
  const word = $derived(
    busy
      ? t('tutorial.sheet.starting')
      : seal === 'done'
        ? WORDS.playAgain
        : match
          ? t('tutorial.action.play')
          : tie === 'named'
            ? (isAdvanced(seat) ? WORDS.startAdvanced : WORDS.startNamed).replace('{n}', NUMERAL[seat])
            : t('tutorial.action.start'),
  );
  const label = $derived(
    locked && before !== null
      ? WORDS.lockedLabel.replace('{name}', name).replace('{before}', chapterName({ id: before }))
      : busy ? undefined : (seal === 'done' ? WORDS.againLabel : WORDS.startLabel).replace('{name}', name),
  );
  let nudge = $state(0);
  function press(): void {
    if (busy) return;
    if (locked) nudge += 1;
    else onstart();
  }
</script>

<div class="detail {form}" class:locked>
  <div class="words">
    {#if form !== 'list'}
      <p class="lab">{kicker}{#if note !== null && form === 'road'}<i>{note}</i>{/if}</p>
      <h2>{name}</h2>
    {/if}
    {#if failed}<p class="failure" role="alert">{t('error.api.unavailable')}</p>
    {:else}<p class="why" class:only={match}>{why}</p>{/if}
    {#if goals.length > 0}
      <ul class="goals">
        {#each goals as goal (goal)}<li><span class="lz" aria-hidden="true"></span>{goal}</li>{/each}
      </ul>
    {/if}
    {#if form === 'list' && match && !locked}<p class="len bot">{kicker}</p>{:else if form !== 'road' && note !== null}<p class="len" class:bot={match}>{note}</p>{/if}
  </div>
  <div class="map" class:whole={match}><MapCrop {seat} dim={locked} /></div>
  <div class="acts">
    <button type="button" class="lapis-btn go {seal === 'done' ? 'secondary' : 'primary'}" class:shut={locked}
      aria-disabled={locked || busy} aria-busy={busy} aria-label={label} onclick={press}>
      {#if locked}
        {#key nudge}
          <svg class="lock" class:nudge={nudge > 0} width="15" height="18" viewBox="-8 -10 16 20" aria-hidden="true"
            ><path d="M-6.5 -1.5h13v10.5h-13z" fill="currentColor" /><path
              d="M-3.6 -1.5v-3.6a3.6 3.6 0 0 1 7.2 0v3.6" fill="none" stroke="currentColor" stroke-width="2" /></svg>
        {/key}
      {/if}
      {word}
    </button>
    {#if onrules !== null}<button type="button" class="quiet" onclick={onrules}>{t('tutorial.rules')}</button>{/if}
  </div>
</div>

<style>
  .detail { display: grid; color: var(--ink); }
  .road { box-sizing: border-box; height: 100%; padding: 24px 28px 26px 26px; grid-template: 1fr auto / 1fr 424px; gap: 0 26px; }
  .road .map { grid-area: 1 / 2 / 3 / 3; align-self: center; height: 288px; }
  .road .map.whole { height: auto; aspect-ratio: 1.714; }
  .words { min-width: 0; }
  .lab { margin: 0; font: 500 11.5px/1.3 var(--font-display); letter-spacing: 0.22em; text-transform: uppercase; color: var(--ink-dim); }
  .lab i, .len { font: italic 500 16px/1 var(--font-text); letter-spacing: 0; text-transform: none; color: var(--ink-dim); }
  .lab i { margin-left: 12px; white-space: nowrap; }
  .len { margin: 7px 0 0 19px; }
  .len.bot { margin-left: 0; }
  h2 { margin: 5px 0 6px; font: 500 28px/1.08 var(--font-display); letter-spacing: 0.03em; }
  .why { margin: 0; font: italic 500 18px/1.32 var(--font-text); color: var(--ink-soft); }
  .failure { margin: 0 0 8px; padding-left: 12px; border-left: 3px solid var(--enemy); font: 500 17px/1.3 var(--font-text); }
  .goals { display: grid; gap: 5px; margin: 12px 0 0; padding: 0; list-style: none; }
  .goals li { display: grid; grid-template-columns: 8px 1fr; gap: 11px; font: 500 18px/1.25 var(--font-text); }
  .lz { width: 7px; height: 7px; margin-top: 7px; transform: rotate(45deg); box-shadow: 0 0 0 1.2px var(--ink-soft); }
  .locked h2, .locked .why, .locked .goals { color: var(--ink-dim); }
  .locked .lz { box-shadow: 0 0 0 1px var(--rule); }
  .detail .acts { margin: 0; display: flex; align-items: center; gap: 24px; }
  .go { height: 52px; min-width: 196px; font-size: 15px; }
  .go.shut { background: none; color: var(--ink-dim); cursor: default; box-shadow: inset 0 0 0 1px var(--rule), inset 0 0 0 4px var(--rule-faint); }
  .go.shut:hover { background: none; box-shadow: inset 0 0 0 1px var(--rule), inset 0 0 0 4px var(--rule-faint); }
  .nudge { animation: nudge 0.24s linear; }
  @keyframes nudge { 20% { transform: translateX(-2px); } 45% { transform: translateX(2px); } 70% { transform: translateX(-1px); } }
  .quiet {
    min-height: 44px; border: 0; background: none; padding: 2px 4px; color: var(--ink-soft); font: italic 500 18px/1.2 var(--font-text);
    text-decoration: underline; text-decoration-thickness: 1px; text-underline-offset: 4px; text-decoration-color: var(--rule); cursor: pointer;
  }
  .road .quiet { min-height: 54px; }
  .quiet:hover { color: var(--ink); text-decoration-color: var(--ink-soft); }
  .quiet:focus-visible { outline: 2px solid var(--ink); outline-offset: 1px; }

  /* The list: the map, the goals, the button, one under the other. */
  .list { grid-template-columns: minmax(0, 1fr); gap: 11px; padding: 4px 13px 13px; }
  .list .map { order: -1; aspect-ratio: 1.72; }
  .list .why:not(.only) { display: none; }
  .list .goals { margin: 0; gap: 3px; }
  .list .go { width: 100%; }
  @container list (max-width: 519px) and (max-height: 800px) { .list .map:not(.whole) { aspect-ratio: 1.8; } }
  @container list (min-width: 520px) {
    .list { padding: 6px 20px 20px; gap: 16px; }
    .list .why:not(.only) { display: block; }
    .list .goals { margin-top: 10px; }
    .list .go { width: auto; flex: 1; }
  }

  /* A phone held sideways, or a low window: the list at the left, the chapter beside it. */
  .split { box-sizing: border-box; height: 100%; padding: 14px 16px 14px 18px; grid-template: 1fr auto / minmax(0, 1fr) minmax(0, 52%); gap: 8px 18px; }
  .split .map { grid-area: 1 / 2 / 3 / 3; align-self: center; aspect-ratio: 1.55; max-height: 100%; width: 100%; }
  .split .map.whole { aspect-ratio: 1.714; }
  .split h2 { font-size: 21px; margin: 3px 0 5px; }
  .split .why, .split .goals li { font-size: 16.5px; }
  .split .goals { margin-top: 0; gap: 3px; }
  .split .len { margin-top: 5px; font-size: 15.5px; }
  .split .why:not(.only) { display: none; }
  .split .go { height: 46px; min-width: 0; padding: 0 20px; flex: 1; }
  @container split (max-height: 290px) { .split { padding-block: 9px 10px; } .split .goals { gap: 0; } }
  @container split (min-height: 380px) {
    .split .why:not(.only) { display: block; margin-bottom: 8px; }
  }
  :global(:root[data-motion='reduced']) .nudge { animation: none; }
</style>
