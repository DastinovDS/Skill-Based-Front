<script lang="ts">
  import { untrack } from 'svelte';
  import { MatchAudio } from '../audio/matchAudio.ts';
  import { sound } from '../audio/soundState.svelte.ts';
  import { HudChrome } from '../hud/chrome.svelte.ts';
  import Hud from '../hud/Hud.svelte';
  import { routeKey } from '../hud/hudKeys.ts';
  import { markProblem } from '../hud/markProblem.ts';
  import { diagnostics, watchFrames } from '../diagnostics.ts';
  import { HudState } from '../hud/hudState.svelte.ts';
  import { forwardKey } from '../match/keyEvents.ts';
  import { OrderController } from '../match/orderController.ts';
  import { PauseState } from '../match/pauseState.svelte.ts';
  import { MatchSession } from '../match/session.ts';
  import { resultDelayMs } from '../match/resultDelay.ts';
  import type { GeoFile } from '../map/geography.ts';
  import type { ConnectionStatus } from '../net/matchConnection.ts';
  import type {
    ChapterId,
    MapFile,
    MatchEndMsg,
    PausedMsg,
    PlayerId,
    RulesetPublic,
    ServerMsg,
  } from '../protocol.gen.ts';
  import type { MessageKey } from '../i18n/index.ts';
  import ChapterSeal from '../hud/ChapterSeal.svelte';
  import TutorialCoachView from '../hud/TutorialCoach.svelte';
  import { CAPITAL_RESULT_DELAY_MS } from '../render/style.ts';
  import type { RenderSource } from '../render/source.ts';
  import { chapterOf } from '../tutorial/chapters.ts';
  import { TutorialCoach } from '../tutorial/coach.svelte.ts';
  import { FULL_GATE } from '../tutorial/gate.ts';
  import { TutorialSource } from '../tutorial/tutorialSource.ts';
  import HintCard from '../hud/HintCard.svelte';
  import { MapRects } from '../tutorial/cardScene.ts';
  import { NO_ROOM, type CardRoom } from '../tutorial/cardPlaceState.svelte.ts';
  import { HintCoach, type HintProgress } from '../tutorial/hintCoach.svelte.ts';
  import { HintWatcher } from '../tutorial/hints.ts';
  import { HintSource } from '../tutorial/hintSource.ts';
  import { cardKicker } from './tutorial/texts.ts';
  import { anchorsOf, type AnchorSource } from '../render/anchors.ts';
  import { NO_INSETS, type Insets } from '../render/camera.ts';
  import GameCanvas from '../render/GameCanvas.svelte';
  import { renderRules } from '../render/renderRules.ts';
  import type { ColourIds } from '../render/style.ts';
  import { colourVar } from '../theme/tokens.ts';
  import type { MatchSummary } from './matchSummary.ts';
  import MatchLoading from './MatchLoading.svelte';
  import MatchStatus from './MatchStatus.svelte';
  import { statusKeyAction, statusView, type StatusAction } from './matchStatus.ts';

  interface Props {
    matchId: string;
    token: string;
    map: MapFile;
    /** The server's baked background of the map (`MapSummary.background_url`), if it has one. */
    backgroundUrl?: string | null;
    /** The vector file of the map (DEC-36), if the map has one: the areas of the territory. */
    geo?: GeoFile | null;
    /** The server said the match is over. */
    onend: (me: PlayerId, end: MatchEndMsg, summary: MatchSummary | null) => void;
    onexit: () => void;
    /** Reloads the page after a protocol version mismatch (a test replaces it). */
    onreload?: () => void;
    /**
     * A tutorial chapter (#806): the coach draws its beats, the HUD shows what they unlock, and the
     * goal ends on the chapter's result (Seal) instead of the result screen.
     */
    chapter?: ChapterId | null;
    /** A chapter: where its result leads (`ChapterSeal`). */
    next?: 'chapter' | 'match' | null;
    /** A chapter: the primary button of its result; answers with the line of a failure. */
    onnext?: () => Promise<MessageKey | null>;
    /** A chapter: "All chapters" on its result, or the chapter left. */
    onchapters?: () => void;
    /** A chapter: "Play again" on its result; answers like `onnext`. */
    onagain?: () => Promise<MessageKey | null>;
    /** A chapter's goal was reached (its progress is kept). */
    onchapterdone?: (chapter: ChapterId) => void;
    /**
     * The hints of the match (#806, section 5), kept in the tutorial progress; null: none (a
     * tutorial chapter, or the progress is not loaded).
     */
    hints?: HintProgress | null;
  }

  let {
    matchId,
    token,
    map,
    backgroundUrl = null,
    geo = null,
    onend,
    onexit,
    onreload = () => {
      window.location.reload();
    },
    chapter = null,
    next = null,
    onnext = () => Promise.resolve(null),
    onchapters = () => undefined,
    onagain = () => Promise.resolve(null),
    onchapterdone = () => undefined,
    hints = null,
  }: Props = $props();

  // The chapter file of a tutorial chapter (#806), bundled at build time.
  const chapterFile = $derived(chapter === null ? null : chapterOf(chapter));
  // The coach exists once `welcome` gave the side and the HUD (its locks read the own groups).
  let coach = $state.raw<TutorialCoach | null>(null);
  // The hints of the match (#806, section 5); null in a tutorial chapter.
  let hintCoach = $state.raw<HintCoach | null>(null);

  // `welcome` brings the ruleset and the side, so the HUD exists only after it.
  let hud = $state.raw<HudState | null>(null);
  let rules = $state.raw<RulesetPublic | null>(null);
  let me = $state<PlayerId>(0);
  // Both players' colours by player id (DEC-49), from `welcome` (the same again on a reconnect).
  let colours = $state.raw<ColourIds | null>(null);
  let session = $state.raw<MatchSession | null>(null);
  let status = $state<ConnectionStatus>('connecting');
  let paused = $state.raw<PausedMsg | null>(null);
  const pauseState = new PauseState();
  let rendererFailed = $state(false);
  let canvas:
    | (AnchorSource & {
        fitMap: () => void;
        setInsets: (insets: Insets, glide?: boolean) => void;
        focusNode: (node: number) => void;
      })
    | undefined = $state.raw();
  let insets: Insets = $state.raw(NO_INSETS);
  // The room a card of the tutorial or a hint asks of the map (#1092): a band at the lower edge the
  // camera keeps free, and a strip under the map.
  let cardRoom = $state.raw<CardRoom>(NO_ROOM);
  // Where things of the map are on screen, for the HUD and the cards over it; read when needed.
  const anchors = anchorsOf(() => canvas);
  let pauseLeft = $state(0);
  const chrome = new HudChrome();

  // The result screen after a capital capture waits for its flood (#819).
  let endTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => () => {
    clearTimeout(endTimer);
  });

  function handle(msg: ServerMsg): void {
    pauseState.onMessage(msg, me);
    hintCoach?.onMessage(msg);
    if (msg.type === 'tutorial') {
      coach?.onMessage(msg);
      return;
    }
    if (msg.type === 'match_end' && chapterFile !== null) {
      endChapter(msg);
      return;
    }
    if (msg.type === 'paused') {
      paused = msg.paused ? msg : null;
      pauseLeft = msg.ends_in_s ?? 0;
    } else if (msg.type === 'match_end') {
      // The capture of a capital is seen before the result screen (#819); other ends go at once.
      const nicks = hud?.summary() ?? null;
      const summary = nicks === null || colours === null ? nicks : { ...nicks, colours };
      const player = me;
      const wait = resultDelayMs(msg);
      if (wait <= 0) onend(player, msg, summary);
      else {
        clearTimeout(endTimer);
        endTimer = setTimeout(() => {
          endTimer = undefined;
          onend(player, msg, summary);
        }, wait);
      }
    } else if (msg.type === 'reach') {
      orders?.onReach(msg);
    }
  }

  /**
   * The end of a chapter: the goal (the scripted side forfeits, or chapter IV's capital) shows the
   * result over the last frame once the capture is seen; leaving it (the player's own forfeit) goes
   * to the chapter select.
   */
  function endChapter(end: MatchEndMsg): void {
    const file = chapterFile;
    if (file === null) return;
    clearTimeout(endTimer);
    if (end.winner !== me) {
      onchapters();
      return;
    }
    onchapterdone(file.id);
    const wait = Math.max(resultDelayMs(end), CAPITAL_RESULT_DELAY_MS);
    endTimer = setTimeout(() => {
      endTimer = undefined;
      coach?.finish();
    }, wait);
  }

  $effect(() => {
    const file = untrack(() => chapterFile);
    const current = new MatchSession({
      matchId,
      token,
      context: (welcome) => {
        const state = new HudState(
          {
            me: welcome.player,
            nicks: welcome.nicks,
            rules: welcome.ruleset_public,
            map,
          },
          { startBanner: file === null },
        );
        if (file !== null) {
          coach = new TutorialCoach(file, {
            resume: () => {
              current.resume();
            },
            context: {
              map,
              groupNode: (id: string) => {
                const at = state.ownGroup(id)?.location;
                return at?.kind === 'node' ? at.node : null;
              },
            },
          });
        }
        const progress = file === null ? hints : null;
        if (progress !== null && hintCoach === null) {
          hintCoach = new HintCoach(
            new HintWatcher(map, welcome.player, welcome.ruleset_public.tick_hz),
            progress,
          );
        }
        me = welcome.player;
        colours = welcome.colours;
        rules = welcome.ruleset_public;
        hud = state;
        return {
          hud: state,
          rules: renderRules(welcome.ruleset_public),
          audio: new MatchAudio({
            me: welcome.player,
            play: (id) => {
              sound.play(id);
            },
          }),
        };
      },
      onStatus: (next) => {
        status = next;
      },
      onServerMessage: handle,
      still: (msg) => coach?.stillOf(msg) ?? null,
    });
    session = current;
    current.start();
    return () => {
      current.stop();
      session = null;
      coach = null;
      hintCoach?.destroy();
      hintCoach = null;
      drawn = false;
      hud?.destroy();
      hud = null;
      chrome.closeAll();
    };
  });

  $effect(() => {
    canvas?.setInsets(insets);
  });

  // End-to-end tests ask where the things on the map are while a card shows (e2e, `cards.spec.ts`).
  $effect(() => {
    if (coach === null && hintCoach === null) return undefined;
    window.cardRects = new MapRects(map, anchors);
    return () => {
      delete window.cardRects;
    };
  });

  // The band of a card: the camera glides away from it, and back when no card shows.
  let banded = false;
  $effect(() => {
    const { room } = cardRoom;
    if (room === 0 && !banded) return;
    banded = room > 0;
    untrack(() => canvas?.setInsets({ ...insets, bottom: insets.bottom + room }, true));
  });

  // The diagnostics name this match, and count its frames for stalls (#810).
  $effect(() => {
    diagnostics.setMatch(matchId);
    const stop = watchFrames(diagnostics);
    return () => {
      stop();
      diagnostics.setMatch(null);
    };
  });

  // Counts the pause down between server messages (the server sends whole seconds once).
  $effect(() => {
    if (paused === null) {
      return undefined;
    }
    const timer = setInterval(() => {
      pauseLeft = Math.max(0, pauseLeft - 1);
    }, 1000);
    return () => {
      clearInterval(timer);
    };
  });

  const orders = $derived.by(() => {
    const live = session;
    if (live === null || hud === null || rules === null) {
      return null;
    }
    const tutor = coach;
    return new OrderController({
      hud,
      map,
      rules,
      locks: tutor,
      book: live.orders,
      send: (cmd) => live.send(cmd),
      alerts: hud.alerts,
      onHeld: (group) => {
        hintCoach?.onHeld(group);
      },
      focusNode: (node) => canvas?.focusNode(node),
      queryReach: (group) => {
        live.queryReach(group);
      },
    });
  });

  $effect(() => {
    const current = orders;
    return () => {
      current?.destroy();
    };
  });

  // A UI beat of the chapter begins on a selection (I.2, IV.3, A1.2): the coach looks at each one.
  $effect(() => {
    const tutor = coach;
    const state = hud;
    if (tutor === null || state === null) return undefined;
    const look = (): void => {
      const selection = state.selection;
      if (selection?.kind !== 'group') {
        tutor.onSelection(null);
        return;
      }
      const at = state.ownGroup(selection.id)?.location;
      tutor.onSelection({ node: at?.kind === 'node' ? at.node : null });
    };
    look();
    return state.listen(look);
  });

  // What is selected or open says which click of a card's order comes next (#1092).
  $effect(() => {
    const tutor = coach;
    const state = hud;
    const ctl = orders;
    if (tutor === null || state === null || ctl === null) return undefined;
    const menu = ctl.cityMenu.current;
    const stance = ctl.radial.current.open;
    const fort = ctl.ui.current.fortFrom;
    const look = (): void => {
      const selection = state.selection;
      const at = selection?.kind === 'group' ? state.ownGroup(selection.id)?.location : undefined;
      tutor.onFacts({
        group: at?.kind === 'node' ? at.node : null,
        menu: menu.open ? menu.target : null,
        fort,
        stance,
      });
    };
    look();
    return state.listen(look);
  });

  // A new card closes a city menu it does not point into (review 6, pass 2, #1062: III.5 asked to
  // open Millbrook's menu while Fernhill's stayed open from the recruit).
  $effect(() => {
    const tutor = coach;
    if (tutor === null) return;
    // Runs again whenever another card shows (`seq`).
    if (tutor.current.seq < 0) return;
    untrack(() => {
      const ctl = orders;
      const menu = ctl?.cityMenu.current;
      if (ctl == null || menu === undefined || !menu.open || menu.target === null) return;
      if (!tutor.keepsMenu(menu.target)) ctl.closeCityMenu();
    });
  });

  // A chapter's clock (IV.10, #1054): the match timer shows the time left to it.
  $effect(() => {
    hud?.setClockEnd(coach?.current.clockEnd ?? null);
  });

  // In a chapter the map draws what the beat shows, and the goal marks of its card (#806).
  const source = $derived.by<RenderSource | null>(() => {
    const live = session;
    const tutor = coach;
    const hinter = hintCoach;
    if (live !== null && hinter !== null) {
      return new HintSource(live, () => ({ hint: hinter.current, seq: hinter.seq }));
    }
    if (live === null || tutor === null) return live;
    return new TutorialSource(live, tutor, map);
  });
  const gate = $derived(coach?.current.gate ?? FULL_GATE);
  const kicker = $derived(chapterFile === null ? null : cardKicker(chapterFile));

  function doStatusAction(action: StatusAction): void {
    if (action === 'retry') session?.retry();
    else if (action === 'reload') onreload();
    else if (action === 'resume') session?.resume();
    else onexit();
  }

  function handleKey(event: KeyboardEvent): void {
    if (event.type === 'keydown') {
      // The bar's own keys first (`Enter` the main action, `Esc` out of a dead match); `Enter` on a
      // focused button presses that button.
      const action = statusKeyAction(bar, event.key);
      if (
        action !== null &&
        !(event.key === 'Enter' && event.target instanceof HTMLButtonElement)
      ) {
        event.preventDefault();
        doStatusAction(action);
        return;
      }
    }
    // The HUD's own keys and the open overlays first, then the keys of the orders.
    if (
      routeKey(chrome, event, {
        fit: () => canvas?.fitMap(),
        mute: () => {
          sound.toggleMute();
        },
        mark: () => {
          void markProblem(hud?.toasts ?? null);
        },
        idle: () => orders?.isIdle() ?? true,
      })
    ) {
      return;
    }
    if (orders !== null && forwardKey(orders, event)) {
      event.preventDefault();
    }
  }

  const bar = $derived(statusView({ status, paused, me, pauseLeft }));
  // Joining: before `welcome` the socket is still opening; after it the first snapshot is awaited.
  // Once drawn it stays drawn: a reconnect empties the HUD data for a moment, the map stays.
  let drawn = $state(false);
  $effect(() => {
    if (hud?.current != null) drawn = true;
  });
  const loadingStage = $derived(drawn ? null : hud === null ? 'connect' : 'frame');
</script>

<svelte:window
  onkeydown={handleKey}
  onkeyup={handleKey}
  onblur={() => {
    orders?.key({ type: 'keyup', code: '', shiftKey: false });
  }}
/>

<main
  class="match"
  class:player-sides={colours !== null}
  style:--card-strip="{cardRoom.dock}px"
  style:--own={colours === null ? undefined : colourVar(colours[me])}
  style:--enemy={colours === null ? undefined : colourVar(colours[me === 0 ? 1 : 0])}
>
  {#if hud !== null && orders !== null}
    <GameCanvas
      bind:this={canvas}
      {map}
      {source}
      interaction={orders}
      player={me}
      {colours}
      {backgroundUrl}
      {geo}
      onshown={chapterFile === null
        ? undefined
        : () => {
            session?.shown();
          }}
      onerror={(error: unknown) => {
        console.error(error);
        rendererFailed = true;
      }}
    />
    <Hud
      {rendererFailed}
      {onreload}
      {hud}
      {orders}
      {chrome}
      paused={paused !== null}
      {gate}
      chapter={kicker}
      onpause={pauseState.available && status === 'ready' && paused === null
        ? () => {
            session?.pause();
          }
        : undefined}
      oninsets={(next: Insets) => {
        insets = next;
      }}
      {anchors}
    />
  {/if}

  {#if coach !== null && orders !== null && chapterFile !== null && kicker !== null}
    <!-- The coach stands over the menus it marks; a dialog of the HUD hides it (#806). -->
    {#if !coach.sealed && !chrome.exitOpen && !chrome.settingsOpen}
      <TutorialCoachView
        {coach}
        {kicker}
        {map}
        {orders}
        {anchors}
        onroom={(room: CardRoom) => {
          cardRoom = room;
        }}
      />
    {:else if coach.sealed}
      <ChapterSeal
        chapter={chapterFile}
        byClock={coach.current.byClock}
        {next}
        {onnext}
        {onchapters}
        {onagain}
      />
    {/if}
  {/if}

  {#if hintCoach !== null && !chrome.exitOpen && !chrome.settingsOpen}
    <HintCard coach={hintCoach} {map} {anchors} />
  {/if}

  {#if loadingStage !== null}
    <MatchLoading stage={loadingStage} stalled={bar?.tone === 'alert'} />
  {/if}

  {#if bar !== null}
    <MatchStatus view={bar} lifted={rendererFailed} onaction={doStatusAction} />
  {/if}
</main>

<style>
  .match {
    position: fixed;
    /* Under the map: the legal footer, and the strip of a card that found no free spot (#1092). */
    inset: 0 0 calc(var(--legal-footer-h) + var(--card-strip, 0px));
  }
</style>
