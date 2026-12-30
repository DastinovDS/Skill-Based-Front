<script lang="ts">
  import './boot.ts';
  import { Application, Assets } from 'pixi.js';
  import { onMount, untrack } from 'svelte';
  import type { GeoFile } from '../map/geography.ts';
  import type { MapFile, PlayerId } from '../protocol.gen.ts';
  import type { Anchor, CameraState, PlanArrow, ScreenBox, SignHit, Walker } from './anchors.ts';
  import { NO_INSETS, type Insets } from './camera.ts';
  import type { MapInteraction } from './interaction.ts';
  import { createSceneSprites, MapScene, type SceneSprites } from './mapScene.ts';
  import { pieceFontReady } from './pieceFont.ts';
  import type { RenderSource } from './source.ts';
  import { CANVAS_BACKGROUND, type ColourIds } from './style.ts';

  interface Props {
    map: MapFile;
    /** Frames and events to draw on the map; without it only the static map is shown. */
    source?: RenderSource | null;
    /** Selection, ghost orders and preview to draw, and where clicks go. */
    interaction?: MapInteraction | null;
    /** The viewing player (own groups and packets). Default 0. */
    player?: PlayerId;
    /** The colours of the players by id (DEC-49); without them today's look (own Lapis, enemy Minium). */
    colours?: ColourIds | null;
    /** URL of the baked background (WebP) of the map, if it has one. */
    backgroundUrl?: string | null;
    /** The vector file of the map (DEC-36), if it has one: the areas of the territory. */
    geo?: GeoFile | null;
    /** The part of the map (world units) to look at at the start; default: the whole map. */
    viewRect?: { x: number; y: number; width: number; height: number } | null;
    /** Called when the renderer cannot start (for example, no WebGL) or the map keeps failing to draw. */
    onerror?: (error: unknown) => void;
    /** Frames per second, reported twice a second (not every frame) for the dev HUD. */
    onfps?: (fps: number) => void;
    /**
     * Called once, when the player sees the map: its first snapshot is drawn, the baked background
     * is in (or failed) and two more frames of the page have passed. A tutorial chapter waits for it.
     */
    onshown?: () => void;
  }

  let {
    map,
    source = null,
    interaction = null,
    player = 0,
    colours = null,
    backgroundUrl = null,
    geo = null,
    viewRect = null,
    onerror,
    onfps,
    onshown,
  }: Props = $props();

  const FPS_REPORT_MS = 500;
  /** The map waits this long for the font of its names; a later one still replaces the fallback. */
  const FONT_WAIT_MS = 2000;

  // PixiJS objects live outside Svelte reactivity (AGENTS.md §7.2): plain locals, no $state.
  // The canvas element belongs to Svelte markup, so PixiJS never inserts or removes DOM nodes.
  let host: HTMLDivElement;
  let canvas: HTMLCanvasElement;
  let app: Application | null = null;
  let scene: MapScene | null = null;
  // The baked shapes live as long as the renderer: a scene that replaces another finds them made.
  let sprites: SceneSprites | null = null;
  // The background URL the scenes have loaded. A scene never unloads it (the next scene of the same
  // map gets the same cached texture, #617): it is unloaded here once no scene shows it.
  let heldBackground: string | null = null;
  let insets: Insets = NO_INSETS;
  let shown = false;

  function checkShown(): void {
    const { tick, background } = host.dataset;
    if (shown || tick === undefined || background === 'pending') return;
    shown = true;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (app !== null) onshown?.();
      });
    });
  }

  /** "Fit map": show the whole map. Called by the HUD button through `bind:this`. */
  export function fitMap(): void {
    scene?.fit();
  }

  /** Moves the camera to a city (`Space`: the next alert). */
  export function focusNode(node: number): void {
    scene?.focusNode(node);
  }

  /** Where a city is on screen (client px) with the radius of its circle; `null` before the map is up. */
  export function nodeAnchor(node: number): Anchor | null {
    return scene?.nodeAnchor(node) ?? null;
  }

  /** Where an own group's token is on screen; `null`: not drawn. */
  export function groupAnchor(group: string): Anchor | null {
    return scene?.groupAnchor(group) ?? null;
  }

  /** The signs and the names of the places on screen (client px). */
  export function signBoxes(): ScreenBox[] {
    return scene?.signBoxes() ?? [];
  }

  /** The sign with a line on hover under a page point; `null`: none. */
  export function signAt(x: number, y: number): SignHit | null {
    return scene?.signAt(x, y) ?? null;
  }

  /** The signs, the name and the recruits of one place (client px). */
  export function signsOf(node: number): ScreenBox[] {
    return scene?.signsOf(node) ?? [];
  }

  /** A road as a row of boxes along it (client px). */
  export function roadBoxes(edge: number): ScreenBox[] {
    return scene?.roadBoxes(edge) ?? [];
  }

  /** Who walks the roads now (client px). */
  export function walkers(): Walker[] {
    return scene?.walkers() ?? [];
  }

  /** The arrows of the planned orders (client px). */
  export function planArrows(): PlanArrow[] {
    return scene?.planArrows() ?? [];
  }

  /** The bonus counter over the target of a planned order (client px); `null`: none. */
  export function bonusBox(): ScreenBox | null {
    return scene?.bonusBox() ?? null;
  }

  export function cameraState(): CameraState {
    return scene?.cameraState() ?? { fitted: true, easing: false };
  }

  /** The line-ups of the fights on screen (client px): a hint card keeps clear of them. */
  export function fightBoxes(): ScreenBox[] {
    return scene?.fightBoxes() ?? [];
  }

  /** The band of the own capital in danger at the edge of the screen (client px); empty: none (#1089). */
  export function capitalBand(): ScreenBox[] {
    return scene?.capitalBand() ?? [];
  }

  /** The screen margins the HUD covers: "fit map" keeps the map out of them; `glide`: in sight. */
  export function setInsets(next: Insets, glide = false): void {
    insets = next;
    scene?.setInsets(next, glide);
  }

  function show(next: MapFile, viewing: PlayerId, sides: ColourIds | null): void {
    const current = app;
    if (current === null) {
      return;
    }
    scene?.destroy();
    // `data-background`: none, pending, loaded or failed; end-to-end tests wait for a baked
    // background before a screenshot.
    host.dataset.background = backgroundUrl === null ? 'none' : 'pending';
    // Only the map rebuilds the scene; a new source is handed to the running one below.
    scene = untrack(
      () =>
        new MapScene(current, next, insets, {
          sprites: sprites ?? undefined,
          source,
          interaction,
          player: viewing,
          colours: sides,
          backgroundUrl,
          geo,
          onbackground: (state: 'loaded' | 'failed') => {
            host.dataset.background = state;
            checkShown();
          },
          onframefailure: (error: unknown) => {
            onerror?.(error);
          },
          onsnapshot: (tick: number) => {
            // A plain attribute: end-to-end tests wait for it before taking a screenshot.
            host.dataset.tick = String(tick);
            checkShown();
          },
        }),
    );
    if (viewRect !== null) scene.showRect(viewRect);
    if (heldBackground !== null && heldBackground !== backgroundUrl) {
      void Assets.unload(heldBackground);
    }
    heldBackground = backgroundUrl;
  }

  // The colours by value: a reconnect hands an equal pair again, which must not rebuild the scene.
  const colourKey = $derived(colours === null ? '' : colours.join(','));

  // Rebuild the scene when the map, the viewing player or the colours change (the replay viewer
  // switches the side, #599); the first build happens once init() resolves.
  $effect(() => {
    // The key is the dependency; the pair itself is taken untracked.
    show(map, player, colourKey === '' ? null : untrack(() => colours));
  });

  $effect(() => {
    scene?.setSource(source);
  });

  $effect(() => {
    scene?.setInteraction(interaction);
  });

  onMount(() => {
    const pending = new Application();
    let disposed = false;
    let stopWatchingDpr = (): void => undefined;
    let fpsTimer: ReturnType<typeof setInterval> | undefined;
    let room: ResizeObserver | undefined;

    // A window moved to a screen with another pixel ratio: re-render at the new density.
    const watchDpr = (): void => {
      const query = window.matchMedia(`(resolution: ${String(window.devicePixelRatio)}dppx)`);
      const onChange = (): void => {
        pending.renderer.resolution = window.devicePixelRatio;
        pending.resize();
        watchDpr();
      };
      query.addEventListener('change', onChange, { once: true });
      stopWatchingDpr = () => {
        query.removeEventListener('change', onChange);
      };
    };

    // The names of the map are measured and drawn in their own font: it is there first (#1207).
    const font = pieceFontReady(FONT_WAIT_MS);
    pending
      .init({
        canvas,
        resizeTo: host,
        antialias: true,
        resolution: window.devicePixelRatio,
        autoDensity: true,
        background: CANVAS_BACKGROUND,
      })
      .then(() => font)
      .then(() => {
        // init() is async: the component may already be unmounted when it resolves.
        if (disposed) {
          pending.destroy({ removeView: false }, { children: true });
          return;
        }
        app = pending;
        // The renderer follows the window; the room of the map changes without it when a card docks.
        if (typeof ResizeObserver !== 'undefined') {
          room = new ResizeObserver(() => {
            pending.queueResize();
          });
          room.observe(host);
        }
        sprites = createSceneSprites(pending.renderer);
        show(map, player, colours);
        if (typeof window.matchMedia === 'function') {
          watchDpr();
        }
        fpsTimer = setInterval(() => {
          onfps?.(pending.ticker.FPS);
        }, FPS_REPORT_MS);
      })
      .catch((error: unknown) => {
        if (!disposed) {
          onerror?.(error);
        }
      });

    return () => {
      disposed = true;
      clearInterval(fpsTimer);
      room?.disconnect();
      stopWatchingDpr();
      scene?.destroy();
      scene = null;
      if (app !== null) {
        app.destroy({ removeView: false }, { children: true });
        app = null;
      }
      // After the renderer: no frame has the textures bound any more.
      sprites?.world.destroy();
      sprites?.screen.destroy();
      sprites = null;
      if (heldBackground !== null) {
        void Assets.unload(heldBackground);
        heldBackground = null;
      }
    };
  });
</script>

<div class="game-canvas" bind:this={host}>
  <canvas bind:this={canvas}></canvas>
</div>

<style>
  .game-canvas {
    position: absolute;
    inset: 0;
    overflow: hidden;
  }

  canvas {
    display: block;
    /* The canvas handles drag and wheel itself: no browser panning or pinch zoom on touch. */
    touch-action: none;
  }
</style>
