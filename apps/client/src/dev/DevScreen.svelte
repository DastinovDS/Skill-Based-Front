<script lang="ts">
  import { untrack } from 'svelte';
  import { HudChrome } from '../hud/chrome.svelte.ts';
  import { DEV_PLAYER, DEV_RULES } from '../hud/devFeed.ts';
  import MatchStatus from '../app/MatchStatus.svelte';
  import { statusView } from '../app/matchStatus.ts';
  import Hud from '../hud/Hud.svelte';
  import { routeKey } from '../hud/hudKeys.ts';
  import { markProblem } from '../hud/markProblem.ts';
  import { HudState } from '../hud/hudState.svelte.ts';
  import { STATUS_INPUTS, isStatusScene } from './statusScenes.ts';
  import { createDevMatch } from './devMatch.ts';
  import { parseEta, pinEta } from './etaPin.ts';
  import { parseUndo, pinUndo } from './undoPin.ts';
  import { pinGroup } from './groupPin.ts';
  import { DEMO_SCENE, FIXTURE_SCENES, parseFlood, sceneSource } from './scenarios.ts';
  import { rallyPlay } from './groupScene.ts';
  import type { FilmPlay } from './films.ts';
  import { supplyPlay } from './flowScene.ts';
  import { OrderBook } from '../match/orderBook.ts';
  import { forwardKey } from '../match/keyEvents.ts';
  import { OrderController } from '../match/orderController.ts';
  import type { Command, ReachNode, ReachSplit } from '../protocol.gen.ts';
  import { BUNDLED_MAPS, DEFAULT_MAP, backgroundUrl, bundledGeo } from '../map/bundledMaps.ts';
  import { anchorsOf, type AnchorSource } from '../render/anchors.ts';
  import { NO_INSETS, type Insets } from '../render/camera.ts';
  import GameCanvas from '../render/GameCanvas.svelte';
  import { otherPlayer, type ColourIds } from '../render/style.ts';
  import { CONTRAST_COLOUR, PLAYER_COLOUR_IDS, colourVar } from '../theme/tokens.ts';
  import { GatedSource } from '../render/renderGate.ts';
  import { FULL_GATE, UI_FLAGS } from '../tutorial/gate.ts';
  import type { UiFlag } from '../protocol.gen.ts';
  import HintCard from '../hud/HintCard.svelte';
  import { EMPTY_PROGRESS } from '../tutorial/progress.ts';
  import { HintCoach } from '../tutorial/hintCoach.svelte.ts';
  import { HintWatcher } from '../tutorial/hints.ts';
  import { HintSource } from '../tutorial/hintSource.ts';
  import { parseHint } from './hintPin.ts';

  // Dev screen: a bundled map with the camera and a scene (a protocol fixture frozen at its tick,
  // or a live match against the dev server). The lobby replaces it.
  // `?scene=<id>` opens a scene right away (the Playwright reference screenshots use it).
  const params = new URLSearchParams(window.location.search);
  const requested = params.get('scene');
  // `?menus` lets a fixture scene open the menus of the map (orders go nowhere): the screenshots
  // of the radial menus (`mise run shots`) use it. Without it a fixture only selects.
  const menusOn = params.has('menus');
  // `?motion` makes the live demo move: a group marches along a road, the charges cycle (#508, `devMotion.ts`).
  const motionOn = params.has('motion');
  // `?map=<name>` opens the demo on a bundled map (the FPS check wants a 45-55 node one).
  const mapParam = params.get('map');
  // `?at=<tick>` freezes a fixture scene at another render tick (also a fractional one): a round of a fight frame by frame.
  const atParam = Number(params.get('at'));
  // A scene with a film (`fight_*`, #1077) is played up to `at`; the window event `dev-play` lets it go on.
  const at = params.has('at') && Number.isFinite(atParam) ? atParam : undefined;
  // `?eta=<from>,<to>,<ticks>[,<via>...]` pins the travel-time label of an order to a frozen scene (#432).
  const etaPinned = parseEta(params.get('eta'));
  // `?flood=<ms>,<node>:<owner before>,...` shows a capture under way on a fixture scene, held at that age (#819).
  const floodPinned = parseFlood(params.get('flood')) ?? undefined;
  // `?beat=<0..1>` holds the sign of the capital in danger at that part of its beat (#1089), 0 without it.
  const beatParam = Number(params.get('beat'));
  const beatPinned = params.has('beat') && beatParam >= 0 && beatParam <= 1 ? beatParam : undefined;
  const undoPinned = parseUndo(params.get('undo'));
  // `?split=<node>[,<units>[,<ticks>[,<via>...]]]` makes a fixture scene answer the `reach` of a
  // selected group with that node under `split` (the group is too big for it, DEC-20) and the size
  // that fits there (0 by default): the hint "split the group" (#468) and the click that opens the
  // split menu (#762); with `ticks`, the route of that part through `via` (#1004), else the
  // straight road to the node.
  const splitParts = (params.get('split') ?? '').split(',').map(Number);
  const splitPinned =
    params.has('split') && Number.isInteger(splitParts[0])
      ? {
          node: splitParts[0] ?? 0,
          units: Number.isInteger(splitParts[1]) ? (splitParts[1] ?? 0) : 0,
          ticks: Number.isInteger(splitParts[2]) ? (splitParts[2] ?? 1) : 1,
          via: splitParts.slice(3).filter(Number.isInteger),
        }
      : null;
  // `?reach=<to>,<ticks>[,<via>...]` makes a fixture scene answer the `reach` of a selected group with
  // that target, its travel time and the route through `via` (#793): the ghost and the bonus counter
  // of a planned order (Shift over the target) are drawn only for a target the answer lists.
  const reachParts = (params.get('reach') ?? '').split(',').map(Number);
  const reachPinned =
    params.has('reach') && reachParts.length >= 2 && reachParts.every(Number.isInteger)
      ? { node: reachParts[0] ?? 0, ticks: reachParts[1] ?? 0, via: reachParts.slice(2) }
      : null;
  // `?banner` keeps the intro banner of a match up on a frozen scene (#968): the scenes are past
  // the first three seconds, so the banner and the ring round the capital would never show.
  const bannerPinned = params.has('banner');
  const cpParam = Number(params.get('cp'));
  const cpPinned = params.has('cp') && Number.isInteger(cpParam) ? Math.max(0, cpParam) : null;
  // `?full=<node>` marks that own city of a frozen scene as full (`recruit_full`, #1106).
  const fullPinned = params.has('full') ? Number(params.get('full')) : null;
  // `?clock=<seconds>` sets the time left of a frozen scene (the match clock of #1005): the match
  // ends that many seconds after the scene's tick.
  const clockParam = Number(params.get('clock'));
  const clockPinned =
    params.has('clock') && Number.isInteger(clockParam) ? Math.max(0, clockParam) : null;
  // `?capture=<node>` turns on the price of a capture (`capture.charge_cost = 1`, DEC-38) and adds a
  // `capture_failed` event at that node to a fixture scene: its toast and the capture tip on a target
  // the player does not own (#580) can be looked at.
  // `?play=rally` on the scene `rally_due` (#930): on the window event `dev-play` a walk is paid,
  // then a VP credit comes, for the HUD (the map stays frozen).
  const playRally = params.get('play') === 'rally';
  // `?play=supply` on the scene `stances` (#1067): on `dev-play` the capital makes its charge, a
  // factory makes its own, then the stance changes, for the HUD (the map stays frozen).
  const playSupply = params.get('play') === 'supply';
  // `?stale` keeps the bar of a frozen scene as a reconnect leaves it (#1069): dimmed, the last numbers.
  const stalePinned = params.has('stale');
  // `?pause` shows the pause button of a private match (the widest top bar, `visual/topbar.spec.ts`).
  const pausePinned = params.has('pause') ? () => undefined : undefined;
  const capturePinned =
    params.has('capture') && Number.isInteger(Number(params.get('capture')))
      ? Number(params.get('capture'))
      : null;
  // `?status=<state>` puts an in-match status bar over a fixture scene (#602, `statusScenes.ts`);
  // `renderer` is the notice of a map that could not be drawn.
  const statusParam = params.get('status');
  const statusId = isStatusScene(statusParam) ? statusParam : null;
  const status = statusId === null ? null : statusView(STATUS_INPUTS[statusId]);
  // `?retreat=none` plays the rules of DEC-40 (`combat.retreat = "none"`): a group in a fight has
  // no cancel in its menu and sends no move.
  const retreatNone = params.get('retreat') === 'none';
  // `?gate=cp,notices` (`none`: nothing): a frozen scene shown as a tutorial beat shows it (#806):
  // only those pieces of the HUD and the map; without it everything, as in a match.
  const gateParam = params.get('gate');
  const gate: ReadonlySet<UiFlag> | null =
    gateParam === null
      ? null
      : new Set(UI_FLAGS.filter((flag) => gateParam.split(',').includes(flag)));
  // `?hint=<id>[,<node>]`: a hint of the first match pinned over a frozen scene (#806, `hintPin.ts`).
  const hintPinned = parseHint(params.get('hint'));
  const rules = {
    ...DEV_RULES,
    ...(capturePinned === null ? {} : { capture: { charge_cost: 1 } }),
    ...(retreatNone ? { combat: { ...DEV_RULES.combat, retreat: 'none' as const } } : {}),
  };
  const fixtureScene = (id: string | null) => FIXTURE_SCENES.find((scene) => scene.id === id);
  let rendererFailed = $state(statusId === 'renderer');
  let sceneId = $state(
    fixtureScene(requested) === undefined ? DEMO_SCENE : (requested ?? DEMO_SCENE),
  );
  let mapName = $state(
    fixtureScene(requested)?.map ??
      BUNDLED_MAPS.find((m) => m.meta.name === mapParam)?.meta.name ??
      DEFAULT_MAP.meta.name,
  );
  let fps = $state(0);
  // The part of the GameCanvas instance the HUD uses (spelled out: typescript-eslint cannot see
  // the types of .svelte imports).
  let canvas:
    | (AnchorSource & {
        fitMap: () => void;
        setInsets: (insets: Insets) => void;
        focusNode: (node: number) => void;
      })
    | undefined = $state.raw();
  const anchors = anchorsOf(() => canvas);

  // Screen margins the HUD covers: "fit map" keeps the map out of them.
  let insets: Insets = $state.raw(NO_INSETS);

  $effect(() => {
    canvas?.setInsets(insets);
  });

  const map = $derived(BUNDLED_MAPS.find((m) => m.meta.name === mapName) ?? DEFAULT_MAP);
  // A pinned hint fires no trigger: its watcher never reads the map.
  const hintCoach = (() => {
    if (hintPinned === null) return null;
    const coach = new HintCoach(new HintWatcher(DEFAULT_MAP, DEV_PLAYER, DEV_RULES.tick_hz), {
      current: EMPTY_PROGRESS,
      hintShown: () => undefined,
      turnHintsOff: () => undefined,
    });
    coach.pin(hintPinned);
    return coach;
  })();
  // `?own=<units>,<charged>` sets the size of the first own group of a fixture scene: the split
  // dialog at any size (#1209).
  const ownPinned = (params.get('own') ?? '').split(',').map(Number);
  function withOwn(scene: (typeof FIXTURE_SCENES)[number] | undefined): typeof scene {
    const [units, charged] = ownPinned;
    const first = scene?.snapshot.view.groups[0];
    if (scene === undefined || first === undefined || !units || charged === undefined) return scene;
    const { view } = scene.snapshot;
    const groups = [{ ...first, units, charged }, ...view.groups.slice(1)];
    return { ...scene, snapshot: { ...scene.snapshot, view: { ...view, groups } } };
  }
  const fixture = $derived(withOwn(fixtureScene(sceneId)));
  // A scene may give the players their colours (DEC-49): the map and the HUD follow. `?colour=<id>`: the own one.
  const ownColour = PLAYER_COLOUR_IDS.find((id) => id === params.get('colour'));
  const colours: ColourIds | null = $derived(
    ownColour === undefined ? (fixture?.colours ?? null) : [ownColour, CONTRAST_COLOUR[ownColour]],
  );
  // A scene may play other rules (#649): the HUD and the menus follow them.
  const sceneRules = $derived.by(() => {
    const base = fixture?.rules ?? rules;
    if (clockPinned === null || fixture === undefined) return base;
    return { ...base, match_ticks: fixture.snapshot.tick + clockPinned * base.tick_hz };
  });

  // The HUD numbers for the map on screen.
  const hud = $derived(
    new HudState({ me: DEV_PLAYER, nicks: ['Ember', 'Bot'], rules: sceneRules, map }),
  );
  const chrome = new HudChrome();

  // The demo scene is a live match against the dev server (until SRV-03); a fixture is a frozen
  // snapshot. Either way the map and the HUD read the same snapshots.
  const match = $derived(
    fixture === undefined
      ? createDevMatch(
          map,
          rules,
          hud,
          (msg) => {
            orders.onReach(msg);
          },
          motionOn,
        )
      : null,
  );
  let filmOn = false;
  $effect(() => {
    const play = (): void => {
      filmOn = true;
    };
    window.addEventListener('dev-play', play);
    return () => {
      window.removeEventListener('dev-play', play);
    };
  });
  /** A film that goes on (`dev-play`) goes on in the HUD too. */
  const filmPlay: FilmPlay = {
    on: () => filmOn,
    onsnapshot: (snapshot, events) => {
      untrack(() => {
        for (const event of events) hud.onEvent(event);
        hud.onSnapshot(snapshot);
      });
    },
  };
  const source = $derived.by(() => {
    const plain =
      match === null
        ? fixture === undefined
          ? null
          : sceneSource(fixture, at, floodPinned, filmPlay, beatPinned)
        : match.session;
    const gated = plain === null || gate === null ? plain : new GatedSource(plain, gate);
    const hinter = hintCoach;
    return gated === null || hinter === null
      ? gated
      : new HintSource(gated, () => ({ hint: hinter.current, seq: hinter.seq }));
  });

  $effect(() => {
    const current = match;
    if (current === null) {
      return undefined;
    }
    current.start();
    return () => {
      current.stop();
    };
  });

  $effect(() => {
    if (fixture !== undefined) {
      // A film stands at `?at=` for the HUD too.
      const reel = fixture.film?.();
      const stands = reel === undefined || at === undefined ? null : Math.floor(at);
      const scene =
        reel === undefined || stands === null
          ? fixture
          : {
              ...fixture,
              snapshot: reel.snapshot(stands),
              events: reel.events.filter((e) => e.tick <= stands),
            };
      // The HUD reads and writes its own state: feeding it must not make this effect depend on it.
      untrack(() => {
        // `?cp=<hundredths>` sets the own CP of the frozen scene (the CP shortage, #762).
        const { view } = scene.snapshot;
        // The signs at the screen edge tell how long a danger lasts and what was before it (#1100).
        for (let tick = reel?.first ?? scene.snapshot.tick; tick < scene.snapshot.tick; tick++) {
          const ago = ((scene.snapshot.tick - tick) * 1000) / sceneRules.tick_hz;
          if (reel !== undefined) {
            hud.cityThreats.onSnapshot(reel.snapshot(tick), performance.now() - ago);
          }
        }
        // A pinned hint stays; the frozen view tells its card what is the player's own (#1146).
        hintCoach?.onMessage(scene.snapshot);
        hud.onSnapshot(
          cpPinned === null && fullPinned === null
            ? scene.snapshot
            : {
                ...scene.snapshot,
                view: {
                  ...view,
                  me: cpPinned === null ? view.me : { ...view.me, cp: cpPinned },
                  nodes: view.nodes.map((n) =>
                    n.id === fullPinned ? { ...n, recruit_full: true } : n,
                  ),
                },
              },
        );
        for (const event of scene.events) {
          hud.onEvent(event);
        }
        if (capturePinned !== null) {
          hud.onEvent({
            type: 'event',
            tick: scene.snapshot.tick,
            kind: 'capture_failed',
            data: { node: capturePinned, player: DEV_PLAYER, group: 'dev', result: 'bounce' },
          });
        }
        // A frozen scene has no render clock: its toasts show at once.
        hud.onRender(Number.POSITIVE_INFINITY);
        if (bannerPinned) hud.banner = true;
        if (stalePinned) hud.reset();
      });
      const steps =
        playRally && scene.id === 'rally_due'
          ? rallyPlay(map)
          : playSupply && scene.id === 'stances'
            ? supplyPlay(map)
            : null;
      if (steps !== null) {
        // The steps start on the window event `dev-play`, so a screenshot script times its frames;
        // `dev-step` (a `CustomEvent` with the step's index) gives one step at once instead.
        const timers: ReturnType<typeof setTimeout>[] = [];
        const give = (step: (typeof steps)[number]): void => {
          for (const event of step.events) hud.onEvent(event);
          hud.onSnapshot(step.snapshot);
        };
        const play = (): void => {
          for (const step of steps) {
            timers.push(
              setTimeout(() => {
                give(step);
              }, step.atMs),
            );
          }
        };
        const one = (event: Event): void => {
          const step = steps[event instanceof CustomEvent ? Number(event.detail) : -1];
          if (step !== undefined) give(step);
        };
        window.addEventListener('dev-play', play);
        window.addEventListener('dev-step', one);
        return () => {
          window.removeEventListener('dev-play', play);
          window.removeEventListener('dev-step', one);
          for (const timer of timers) clearTimeout(timer);
        };
      }
    }
    return undefined;
  });

  // `?reject=<code>` (with `menus`) makes a fixture scene refuse every command with that code at
  // once, as an `ack` would: the cut-off arrow of `NOT_ENOUGH_CP` (#762) can be looked at.
  const rejectPinned = params.get('reject');
  let rejectSeq = 0;
  /** The `send` of a fixture scene with `menus`: nowhere, or refused at once (`?reject`). */
  function frozenSend(book: OrderBook): (cmd: Command) => number {
    if (rejectPinned === null) return () => 0;
    return () => {
      rejectSeq += 1;
      const seq = rejectSeq;
      queueMicrotask(() => {
        book.onAck({
          type: 'ack',
          seq,
          applied_tick: 0,
          path: null,
          arrive_tick: null,
          reject_code: rejectPinned,
          kind: null,
          cost: null,
          members: null,
        });
      });
      return seq;
    };
  }

  // Clicks and keys on the map; orders go to the match, a fixture scene only selects.
  const orders = $derived.by(() => {
    const book = match?.session.orders ?? new OrderBook();
    return new OrderController({
      hud,
      map,
      rules: sceneRules,
      book,
      // A scene that pins a selection (DEC-48) orders like a player too: the preview needs a sender.
      send:
        match === null
          ? menusOn || fixture?.pins !== undefined
            ? frozenSend(book)
            : null
          : (cmd) => match.session.send(cmd),
      alerts: hud.alerts,
      focusNode: (node) => canvas?.focusNode(node),
      queryReach: (group) => {
        match?.session.queryReach(group);
        const from = hud.current?.group?.node ?? null;
        if (match === null && (splitPinned !== null || (reachPinned !== null && from !== null))) {
          const nodes: ReachNode[] = [];
          if (reachPinned !== null && from !== null) {
            const [next, ...rest] = [...reachPinned.via, reachPinned.node];
            nodes.push({
              node: reachPinned.node,
              ticks: reachPinned.ticks,
              path: [from, next, ...rest],
            });
          }
          const split: ReachSplit[] = [];
          if (splitPinned !== null) {
            const { node, units, ticks, via } = splitPinned;
            const [next, ...rest] = [...via, node];
            const part = units > 0 && from !== null;
            split.push({
              node,
              units,
              ticks: part ? ticks : null,
              path: part ? [from, next, ...rest] : null,
            });
          }
          orders.onReach({ type: 'reach', group, tick: 0, nodes, split });
        }
      },
    });
  });

  $effect(() => {
    const current = orders;
    return () => {
      current.destroy();
    };
  });

  const etaInteraction = $derived(etaPinned === null ? orders : pinEta(orders, etaPinned));
  const undoInteraction = $derived(
    undoPinned === null ? etaInteraction : pinUndo(etaInteraction, undoPinned),
  );
  // The `group_*` scenes hold their selection, `E` and the pointer (DEC-48, #896).
  const interaction = $derived(
    fixture?.pins === undefined ? undoInteraction : pinGroup(orders, fixture.pins),
  );

  function handleKey(event: KeyboardEvent): void {
    // The mark key shows its toast as if the server took it (the dev screen sends nothing, #810).
    const mark = (): void => {
      const tick = hud.current?.tick ?? null;
      void markProblem(hud.toasts, { mark: () => Promise.resolve({ sent: true, tick }) });
    };
    if (
      routeKey(chrome, event, { fit: () => canvas?.fitMap(), mark, idle: () => orders.isIdle() })
    ) {
      return;
    }
    if (forwardKey(orders, event)) {
      event.preventDefault();
    }
  }

  function selectScene(id: string): void {
    sceneId = id;
    const scene = fixtureScene(id);
    if (scene !== undefined) {
      mapName = scene.map;
    }
  }

  function selectMap(name: string): void {
    mapName = name;
    // A fixture is written for one map: picking another map leaves it for the demo.
    if (fixtureScene(sceneId)?.map !== name) {
      sceneId = DEMO_SCENE;
    }
  }

  function handleRendererError(error: unknown): void {
    console.error(error);
    rendererFailed = true;
  }
</script>

<svelte:window
  onkeydown={handleKey}
  onkeyup={handleKey}
  onblur={() => {
    orders.key({ type: 'keyup', code: '', shiftKey: false });
  }}
/>

<main
  class="app"
  class:player-sides={colours !== null}
  style:--own={colours === null ? undefined : colourVar(colours[DEV_PLAYER])}
  style:--enemy={colours === null ? undefined : colourVar(colours[otherPlayer(DEV_PLAYER)])}
>
  <GameCanvas
    bind:this={canvas}
    {map}
    {source}
    {interaction}
    player={DEV_PLAYER}
    {colours}
    backgroundUrl={backgroundUrl(map.meta.name)}
    geo={bundledGeo(map)}
    viewRect={fixture?.view ?? null}
    onerror={handleRendererError}
    onfps={(value: number) => {
      fps = value;
    }}
  />
  <Hud
    {rendererFailed}
    dev={{
      maps: BUNDLED_MAPS.map((m) => m.meta.name),
      mapName,
      scenes: [DEMO_SCENE, ...FIXTURE_SCENES.map((scene) => scene.id)],
      sceneId,
      fps,
      onselectmap: selectMap,
      onselectscene: selectScene,
    }}
    {hud}
    {orders}
    {chrome}
    gate={gate ?? FULL_GATE}
    paused={statusId === 'paused-you' || statusId === 'paused-enemy'}
    onreload={() => undefined}
    onpause={pausePinned}
    oninsets={(next: Insets) => {
      insets = next;
    }}
    {anchors}
  />
  {#if hintCoach !== null}
    <HintCard coach={hintCoach} {map} {anchors} />
  {/if}
  {#if status !== null}
    <MatchStatus view={status} lifted={rendererFailed} onaction={() => undefined} />
  {/if}
</main>

<style>
  .app {
    position: fixed;
    inset: 0;
  }
</style>
