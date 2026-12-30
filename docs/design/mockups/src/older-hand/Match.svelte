<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { HudChrome } from '@client/hud/chrome.svelte.ts';
  import Hud from '@client/hud/Hud.svelte';
  import { routeKey } from '@client/hud/hudKeys.ts';
  import { HudState } from '@client/hud/hudState.svelte.ts';
  import { forwardKey } from '@client/match/keyEvents.ts';
  import { OrderBook } from '@client/match/orderBook.ts';
  import { OrderController } from '@client/match/orderController.ts';
  import { anchorsOf, type AnchorSource } from '@client/render/anchors.ts';
  import type { Camera, Insets } from '@client/render/camera.ts';
  import GameCanvas from '@client/render/GameCanvas.svelte';
  import type { MapInteraction, OverlayState } from '@client/render/interaction.ts';
  import { colourVar } from '@client/theme/tokens.ts';
  import { Reel, type Data, type Film } from './film.ts';
  import type { Game, Shown } from './screen.svelte.ts';

  let { shown, data, film, box }: { shown: Shown; data: Data; film: Film; box: { game: Game | null } } = $props();
  const { moment, camera, colours, at } = untrack(() => shown);
  const { map, geo, background } = untrack(() => data);

  interface Inside {
    controller: { current: Camera; fitted: boolean; moveNow(camera: Camera): void; fitNow(): void };
  }
  let canvas:
    | (AnchorSource & { fitMap: () => void; setInsets: (insets: Insets) => void; focusNode: (node: number) => void; inner: () => { scene: Inside | null } })
    | undefined = $state.raw();
  let ready = $state(false);

  const hud = new HudState({ me: 0, nicks: ['Ember', 'Bot'], rules: untrack(() => film).rules, map });
  const chrome = new HudChrome();
  const orders = new OrderController({
    hud, map, rules: untrack(() => film).rules, book: new OrderBook(), send: () => 0, alerts: hud.alerts,
    focusNode: (node: number) => canvas?.focusNode(node),
    queryReach: () => undefined,
  });
  const reel = new Reel(untrack(() => film), at, moment.loop, (snapshot, events) => {
    untrack(() => {
      for (const event of events) hud.onEvent(event);
      hud.onSnapshot(snapshot);
      hud.onRender(Number.POSITIVE_INFINITY);
    });
  });

  // The travel time and the bonus of the order the pointer would give: the server is not here to answer.
  const picked = (): string | undefined => {
    const { pick } = moment;
    return pick === undefined ? undefined : film.snaps[moment.at]?.view.groups.find((g) => g.location.kind === 'node' && g.location.node === pick.node)?.id;
  };
  const id = untrack(picked);
  let seen: OverlayState | null = null;
  let pinned: OverlayState | null = null;
  const interaction: MapInteraction = {
    overlay() {
      const overlay = orders.overlay();
      const { pick } = moment;
      const from = pick?.path[0];
      const to = pick?.path.at(-1);
      if (pick === undefined || pick.path.length < 2 || from === undefined || to === undefined || overlay.selection?.kind !== 'group' || overlay.selection.id !== id) return overlay;
      if (overlay !== seen || pinned === null) {
        seen = overlay;
        pinned = { ...overlay, eta: { from, node: to, ticks: pick.ticks, path: [...pick.path] }, ...(pick.bonus === undefined ? {} : { bonus: { node: to, bonus: pick.bonus } as NonNullable<OverlayState['bonus']> }) };
      }
      return pinned;
    },
    click: (hit, shift) => orders.click(hit, shift),
    hover: (hit) => orders.hover(hit),
    wheel: (input) => orders.wheel(input),
    selectBox: (ids) => orders.selectBox(ids),
  };

  function frame(): void {
    const c = canvas?.inner().scene?.controller;
    if (c === undefined) return;
    if (camera !== null) {
      c.fitted = false;
      c.moveNow(camera);
    } else if (moment.look !== null) {
      const scale = window.innerWidth / moment.look.width;
      c.fitted = false;
      c.moveNow({ scale, x: moment.look.x, y: moment.look.y - 24 / scale });
    }
  }

  onMount(() => {
    const press = (code: string): void => {
      orders.key({ type: 'keydown', code, shiftKey: false });
      orders.key({ type: 'keyup', code, shiftKey: false });
    };
    let raf = 0;
    const wait = (): void => {
      if (!reel.ready || canvas?.inner().scene == null) {
        raf = requestAnimationFrame(wait);
        return;
      }
      frame();
      if (id !== undefined) orders.click({ kind: 'group', id }, false);
      if (moment.terrain === true) press(orders.keys.terrain);
      raf = requestAnimationFrame(() => {
        raf = requestAnimationFrame(() => {
          if (moment.split === true) press(orders.keys.split);
          ready = true;
        });
      });
    };
    wait();
    box.game = {
      camera: () => {
        const now = canvas?.inner().scene?.controller;
        return now === undefined || now.fitted ? null : { ...now.current };
      },
      at: () => reel.at,
      seek: (next) => {
        reel.speed = 0;
        reel.at = next;
      },
      play: (speed) => {
        reel.speed = speed;
      },
      ready: () => ready,
      scene: () => canvas?.inner().scene ?? null,
    };
    return () => {
      cancelAnimationFrame(raf);
      orders.destroy();
    };
  });

  function onkey(event: KeyboardEvent): void {
    if (routeKey(chrome, event, { fit: () => canvas?.fitMap(), mark: () => undefined, idle: () => orders.isIdle() })) return;
    if (forwardKey(orders, event)) event.preventDefault();
  }
</script>

<svelte:window onkeydown={onkey} onkeyup={onkey} />

<main class="player-sides" class:ready style:--own={colourVar(colours[0])} style:--enemy={colourVar(colours[1])}>
  <GameCanvas bind:this={canvas} {map} source={reel} {interaction} player={0} {colours} backgroundUrl={background} {geo} />
  <Hud rendererFailed={false} {hud} {orders} {chrome} oninsets={(next: Insets) => canvas?.setInsets(next)} anchors={anchorsOf(() => canvas)} />
</main>

<style>
  main {
    position: fixed;
    inset: 0;
    visibility: hidden;
  }
  main.ready {
    visibility: visible;
  }
</style>
