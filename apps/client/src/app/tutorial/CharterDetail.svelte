<script lang="ts">
  import { t, tf, type MessageKey } from '../../i18n/index.ts';
  import { chapterOf } from '../../tutorial/chapters.ts';
  import { openedBy, type CharterSeat, type SealState } from '../../tutorial/progress.ts';
  import type { MatchMap } from '../appState.svelte.ts';
  import ChapterMap from './ChapterMap.svelte';
  import type { CharterForm } from './charterRoad.ts';
  import { chapterKicker, chapterLength, chapterName, chapterWhy, goalsOf } from './texts.ts';

  interface Props {
    seat: CharterSeat;
    /** The map of the first match, once it is there. */
    matchMap: MatchMap | null;
    seal: SealState;
    form: CharterForm;
    /** The match is being made. */
    busy: boolean;
    /** Why it could not be made. */
    failure: MessageKey | null;
    onstart: () => void;
    /** The rules reference; null: the bar of the page has it. */
    onrules: (() => void) | null;
  }

  let { seat, matchMap, seal, form, busy, failure, onstart, onrules }: Props = $props();

  const match = $derived(seat === 'match');
  const words = $derived(
    seat === 'match'
      ? {
          name: t('tutorial.match.name'),
          kicker: t('tutorial.eyebrow.match'),
          why: t('tutorial.match.why'),
          goals: [],
          length: null,
        }
      : {
          name: chapterName({ id: seat }),
          kicker: chapterKicker(chapterOf(seat)),
          why: chapterWhy({ id: seat }),
          goals: goalsOf(seat),
          length: chapterLength({ id: seat }),
        },
  );
  const locked = $derived(seal === 'locked');
  const before = $derived(openedBy(seat));
  const opens = $derived(
    locked && before !== null
      ? tf('tutorial.opensAfter', { name: chapterName({ id: before }) })
      : null,
  );
  /** What opens it, or how long it is. */
  const note = $derived(opens ?? words.length);
  const word = $derived(
    busy
      ? t('tutorial.starting')
      : t(
          seal === 'done'
            ? 'tutorial.action.playAgain'
            : match
              ? 'tutorial.action.play'
              : 'tutorial.action.start',
        ),
  );
  // The name says which chapter the button starts; it begins with the words on it.
  const label = $derived.by(() => {
    if (busy) return undefined;
    const action = tf(
      seal === 'done'
        ? 'tutorial.action.playAgainLabel'
        : match
          ? 'tutorial.action.playLabel'
          : 'tutorial.action.startLabel',
      { name: words.name },
    );
    return opens === null ? action : tf('tutorial.action.lockedLabel', { action, opens });
  });

  /** A press on a locked start shakes its lock. */
  let nudge = $state(0);
  function press(): void {
    if (busy) return;
    if (locked) nudge += 1;
    else onstart();
  }
</script>

<!-- The chosen chapter on the chapter select (docs/design/ui-style.md, section 95): its goals, its
     map and the way in. A locked one is dimmed and says what opens it. -->
<div class="detail {form}" class:locked class:failed={failure !== null}>
  <div class="words">
    {#if form !== 'list'}
      <p class="lab">
        {words.kicker}{#if note !== null && form === 'road'}<i>{note}</i>{/if}
      </p>
      <h2>{words.name}</h2>
    {/if}
    {#if failure !== null && form !== 'list'}
      <p class="failure" role="alert">{t(failure)}</p>
    {:else}
      <p class="why" class:only={match}>{words.why}</p>
    {/if}
    {#if words.goals.length > 0}
      <ul class="goals">
        {#each words.goals as goal (goal)}<li>
            <span class="lz" aria-hidden="true"></span>{goal}
          </li>{/each}
      </ul>
    {/if}
    {#if form === 'list' && match && !locked}<p class="len bot">
        {words.kicker}
      </p>{:else if form !== 'road' && note !== null}<p class="len" class:bot={match}>
        {note}
      </p>{/if}
    {#if failure !== null && form === 'list'}
      <p class="failure" role="alert">{t(failure)}</p>
    {/if}
  </div>
  <div class="map" class:whole={match}><ChapterMap {seat} {matchMap} dim={locked} /></div>
  <div class="acts">
    <button
      type="button"
      class="lapis-btn go {seal === 'done' ? 'secondary' : 'primary'}"
      class:shut={locked}
      aria-disabled={locked || busy}
      aria-busy={busy}
      aria-label={label}
      onclick={press}
    >
      {#if locked}
        {#key nudge}
          <svg
            class="lock"
            class:nudge={nudge > 0}
            width="15"
            height="18"
            viewBox="-8 -10 16 20"
            aria-hidden="true"
            ><path d="M-6.5 -1.5h13v10.5h-13z" fill="currentColor" /><path
              d="M-3.6 -1.5v-3.6a3.6 3.6 0 0 1 7.2 0v3.6"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
            /></svg
          >
        {/key}
      {/if}
      {word}
    </button>
    {#if onrules !== null}<button
        type="button"
        class="quiet"
        aria-disabled={busy}
        onclick={() => {
          if (!busy) onrules();
        }}>{t('tutorial.rules')}</button
      >{/if}
  </div>
</div>

<style>
  .detail {
    display: grid;
    color: var(--ink);
  }

  .road {
    box-sizing: border-box;
    height: 100%;
    padding: 24px 28px 26px 26px;
    grid-template: 1fr auto / 1fr 424px;
    gap: 0 26px;
  }

  .road .map {
    grid-area: 1 / 2 / 3 / 3;
    align-self: center;
    height: 288px;
  }

  .road .map.whole {
    height: auto;
    aspect-ratio: 1.714;
  }

  .words {
    min-width: 0;
  }

  .lab {
    margin: 0;
    font: 500 11.5px/1.3 var(--font-display);
    letter-spacing: 0.22em;
    text-transform: uppercase;
    color: var(--ink-dim);
  }

  .lab i,
  .len {
    font: italic 500 16px/1 var(--font-text);
    letter-spacing: 0;
    text-transform: none;
    color: var(--ink-dim);
  }

  .lab i {
    margin-left: 12px;
    white-space: nowrap;
  }

  .len {
    margin: 7px 0 0 19px;
  }

  .len.bot {
    margin-left: 0;
  }

  h2 {
    margin: 5px 0 6px;
    font: 500 28px/1.08 var(--font-display);
    letter-spacing: 0.03em;
  }

  .why {
    margin: 0;
    font: italic 500 18px/1.32 var(--font-text);
    color: var(--ink-soft);
  }

  .failure {
    margin: 0 0 8px;
    padding-left: 12px;
    border-left: 3px solid var(--enemy);
    font: 500 17px/1.3 var(--font-text);
  }

  .goals {
    display: grid;
    gap: 5px;
    margin: 12px 0 0;
    padding: 0;
    list-style: none;
  }

  .goals li {
    display: grid;
    grid-template-columns: 8px 1fr;
    gap: 11px;
    font: 500 18px/1.25 var(--font-text);
  }

  .lz {
    width: 7px;
    height: 7px;
    margin-top: 7px;
    transform: rotate(45deg);
    box-shadow: 0 0 0 1.2px var(--ink-soft);
  }

  .locked h2,
  .locked .why,
  .locked .goals {
    color: var(--ink-dim);
  }

  .locked .lz {
    box-shadow: 0 0 0 1px var(--rule);
  }

  .detail .acts {
    margin: 0;
    display: flex;
    align-items: center;
    gap: 24px;
  }

  .go {
    height: 52px;
    min-width: 196px;
    font-size: 15px;
  }

  .go.shut {
    background: none;
    color: var(--ink-dim);
    cursor: default;
    box-shadow:
      inset 0 0 0 1px var(--rule),
      inset 0 0 0 4px var(--rule-faint);
  }

  .go.shut:hover {
    background: none;
    box-shadow:
      inset 0 0 0 1px var(--rule),
      inset 0 0 0 4px var(--rule-faint);
  }

  .nudge {
    animation: nudge 0.24s linear;
  }

  @keyframes nudge {
    20% {
      transform: translateX(-2px);
    }

    45% {
      transform: translateX(2px);
    }

    70% {
      transform: translateX(-1px);
    }
  }

  .quiet {
    min-height: 44px;
    border: 0;
    background: none;
    padding: 2px 4px;
    color: var(--ink-soft);
    font: italic 500 18px/1.2 var(--font-text);
    text-decoration: underline;
    text-decoration-thickness: 1px;
    text-underline-offset: 4px;
    text-decoration-color: var(--rule);
    cursor: pointer;
  }

  .road .quiet {
    min-height: 54px;
  }

  .quiet:hover {
    color: var(--ink);
    text-decoration-color: var(--ink-soft);
  }

  .quiet:focus-visible {
    outline: 2px solid var(--ink);
    outline-offset: 1px;
  }

  /* The list: the map, the goals, the button, one under the other. */
  .list {
    grid-template-columns: minmax(0, 1fr);
    gap: 11px;
    padding: 4px 13px 13px;
  }

  .list .map {
    order: -1;
    aspect-ratio: 1.72;
  }

  .list .why:not(.only) {
    display: none;
  }

  .list .goals {
    margin: 0;
    gap: 3px;
  }

  .list .go {
    width: 100%;
  }

  .list .failure {
    margin: 9px 0 0;
  }

  @container list (max-width: 519px) and (max-height: 800px) {
    .list .map:not(.whole) {
      aspect-ratio: 1.8;
    }
  }

  @container list (min-width: 520px) {
    .list {
      padding: 6px 20px 20px;
      gap: 16px;
    }

    .list .why:not(.only) {
      display: block;
    }

    .list .goals {
      margin-top: 10px;
    }

    .list .go {
      width: auto;
      flex: 1;
    }
  }

  /* A phone held sideways, or a low window: the list at the left, the chapter beside it. */
  .split {
    box-sizing: border-box;
    height: 100%;
    padding: 14px 16px 14px 18px;
    grid-template: 1fr auto / minmax(0, 1fr) minmax(0, 52%);
    gap: 8px 18px;
  }

  .split .map {
    grid-area: 1 / 2 / 3 / 3;
    align-self: center;
    aspect-ratio: 1.55;
    max-height: 100%;
    width: 100%;
  }

  .split .map.whole {
    aspect-ratio: 1.714;
  }

  .split h2 {
    font-size: 21px;
    margin: 3px 0 5px;
  }

  .split .why,
  .split .goals li {
    font-size: 16.5px;
  }

  .split .goals {
    margin-top: 0;
    gap: 3px;
  }

  /* The line of a failure takes the place of the goals: `Start` stays in view. */
  .split.failed .goals,
  .split.failed .len {
    display: none;
  }

  .split .len {
    margin-top: 5px;
    font-size: 15.5px;
  }

  .split .why:not(.only) {
    display: none;
  }

  .split .go {
    height: 46px;
    min-width: 0;
    padding: 0 20px;
    flex: 1;
  }

  @container split (max-height: 290px) {
    .split {
      padding-block: 9px 10px;
    }

    .split .goals {
      gap: 0;
    }
  }

  @container split (min-height: 380px) {
    .split .why:not(.only) {
      display: block;
      margin-bottom: 8px;
    }
  }

  :global(:root[data-motion='reduced']) .nudge {
    animation: none;
  }
</style>
