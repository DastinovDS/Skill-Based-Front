import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MapFile } from '../protocol.gen.ts';
import GameCanvas from './GameCanvas.svelte';

// Stand-ins for pixi.js Application (init() resolves when the test says so) and for MapScene.
const fakes = vi.hoisted(() => {
  class FakeApplication {
    static instances: FakeApplication[] = [];

    readonly ticker = { FPS: 60 };
    readonly destroy = vi.fn();
    resolveInit: () => void = () => undefined;
    rejectInit: (error: unknown) => void = () => undefined;
    readonly init = vi.fn(
      () =>
        new Promise<void>((resolve, reject) => {
          this.resolveInit = resolve;
          this.rejectInit = reject;
        }),
    );

    constructor() {
      FakeApplication.instances.push(this);
    }
  }

  class FakeMapScene {
    static instances: FakeMapScene[] = [];

    readonly fit = vi.fn();
    readonly setSource = vi.fn();
    readonly destroy = vi.fn();

    constructor(
      readonly app: unknown,
      readonly map: unknown,
      readonly insets: unknown,
      readonly options: {
        sprites?: unknown;
        player?: number;
        backgroundUrl?: string | null;
        onsnapshot?: (tick: number) => void;
        onbackground?: (state: 'loaded' | 'failed') => void;
      },
    ) {
      FakeMapScene.instances.push(this);
    }
  }
  /** The baked shapes the canvas makes per Application (`createSceneSprites`). */
  class FakeSprites {
    static instances: FakeSprites[] = [];

    readonly world = { destroy: vi.fn() };
    readonly screen = { destroy: vi.fn() };

    constructor() {
      FakeSprites.instances.push(this);
    }
  }
  /** The background textures `Assets` caches by URL (the scenes load them). */
  const assets = { unload: vi.fn(() => Promise.resolve()), setPreferences: vi.fn() };
  return { FakeApplication, FakeMapScene, FakeSprites, assets };
});

vi.mock('pixi.js', () => ({ Application: fakes.FakeApplication, Assets: fakes.assets }));
vi.mock('./mapScene.ts', () => ({
  MapScene: fakes.FakeMapScene,
  createSceneSprites: () => new fakes.FakeSprites(),
}));

const { FakeApplication, FakeMapScene, FakeSprites, assets } = fakes;

function mapNamed(name: string): MapFile {
  return {
    meta: { name, version: 1, symmetry: 'rot180', width: 100, height: 100 },
    nodes: [],
    edges: [],
    mirror: { nodes: {}, edges: {} },
  };
}

function last<T>(items: readonly T[]): T {
  const item = items.at(-1);
  if (item === undefined) {
    throw new Error('nothing was created');
  }
  return item;
}

// Lets the promise callbacks of init() run.
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function destroyCalls(objects: readonly { destroy: { mock: { calls: unknown[] } } }[]): number {
  return objects.reduce((sum, o) => sum + o.destroy.mock.calls.length, 0);
}

describe('GameCanvas', () => {
  let target: HTMLElement;

  beforeEach(() => {
    FakeApplication.instances = [];
    FakeMapScene.instances = [];
    FakeSprites.instances = [];
    assets.unload.mockClear();
    target = document.createElement('div');
    document.body.appendChild(target);
  });

  afterEach(() => {
    target.remove();
  });

  it('destroys the application and the scene on each of 20 mount/unmount cycles', async () => {
    for (let i = 0; i < 20; i += 1) {
      const component = mount(GameCanvas, { target, props: { map: mapNamed('a') } });
      flushSync();
      last(FakeApplication.instances).resolveInit();
      await settle();
      expect(last(FakeApplication.instances).init).toHaveBeenCalledWith(
        expect.objectContaining({ canvas: target.querySelector('canvas') }),
      );
      expect(FakeMapScene.instances).toHaveLength(i + 1);
      await unmount(component);
    }

    expect(FakeApplication.instances).toHaveLength(20);
    expect(destroyCalls(FakeApplication.instances)).toBe(20);
    expect(destroyCalls(FakeMapScene.instances)).toBe(20);
    // The baked shapes live as long as the Application and go with it.
    expect(FakeSprites.instances).toHaveLength(20);
    expect(destroyCalls(FakeSprites.instances.map((sprites) => sprites.world))).toBe(20);
    expect(destroyCalls(FakeSprites.instances.map((sprites) => sprites.screen))).toBe(20);
  });

  it('destroys the application when init() finishes after unmount', async () => {
    const component = mount(GameCanvas, { target, props: { map: mapNamed('a') } });
    flushSync();
    await unmount(component);
    const app = last(FakeApplication.instances);
    expect(app.destroy).not.toHaveBeenCalled();

    app.resolveInit();
    await settle();

    expect(app.destroy).toHaveBeenCalledTimes(1);
    expect(FakeMapScene.instances).toHaveLength(0);
  });

  it('reports a failed init() and does not destroy an uninitialized application', async () => {
    const onerror = vi.fn();
    const component = mount(GameCanvas, { target, props: { map: mapNamed('a'), onerror } });
    flushSync();
    const failure = new Error('WebGL is not supported');
    last(FakeApplication.instances).rejectInit(failure);
    await settle();

    expect(onerror).toHaveBeenCalledWith(failure);
    await unmount(component);
    expect(last(FakeApplication.instances).destroy).not.toHaveBeenCalled();
  });

  it('replaces the scene when the map changes and forwards "fit map"', async () => {
    const props = $state({ map: mapNamed('a') });
    const component = mount(GameCanvas, { target, props });
    flushSync();
    last(FakeApplication.instances).resolveInit();
    await settle();
    const first = last(FakeMapScene.instances);
    expect(first.map).toBe(props.map);

    props.map = mapNamed('b');
    flushSync();

    expect(FakeMapScene.instances).toHaveLength(2);
    expect(first.destroy).toHaveBeenCalledTimes(1);
    const second = last(FakeMapScene.instances);
    expect((second.map as MapFile).meta.name).toBe('b');

    // typescript-eslint cannot see the types of .svelte imports: name the export explicitly.
    (component as { fitMap: () => void }).fitMap();
    expect(second.fit).toHaveBeenCalledTimes(1);

    await unmount(component);
    expect(second.destroy).toHaveBeenCalledTimes(1);
  });

  // #617: switching the viewing player (the replay's "View as") rebuilds the scene; the background
  // the old scene loaded is the very texture the new one gets from the `Assets` cache, so it must
  // not be unloaded, and the baked shapes of the Application must outlive the scenes.
  it('says the map is shown once: the first tick drawn, the background in, two frames later', async () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) =>
      frames.push(callback),
    );
    const frame = (): void => {
      for (const callback of frames.splice(0)) callback(0);
    };
    const onshown = vi.fn();
    const component = mount(GameCanvas, {
      target,
      props: { map: mapNamed('a'), backgroundUrl: '/bg.webp', onshown },
    });
    flushSync();
    last(FakeApplication.instances).resolveInit();
    await settle();
    const { options } = last(FakeMapScene.instances);
    options.onsnapshot?.(0);
    frame();
    frame();
    expect(onshown).not.toHaveBeenCalled(); // the background is still on its way
    options.onbackground?.('loaded');
    frame();
    expect(onshown).not.toHaveBeenCalled();
    frame();
    options.onsnapshot?.(1);
    frame();
    frame();
    expect(onshown).toHaveBeenCalledTimes(1);
    await unmount(component);
    vi.unstubAllGlobals();
  });

  it('keeps the background and the baked shapes alive while the player switches', async () => {
    const props = $state<{ map: MapFile; player: 0 | 1; backgroundUrl: string | null }>({
      map: mapNamed('a'),
      player: 0,
      backgroundUrl: 'a.bg.webp',
    });
    const component = mount(GameCanvas, { target, props });
    flushSync();
    last(FakeApplication.instances).resolveInit();
    await settle();
    const sprites = last(FakeSprites.instances);

    for (let i = 1; i <= 6; i += 1) {
      props.player = i % 2 === 0 ? 0 : 1;
      flushSync();
      expect(FakeMapScene.instances).toHaveLength(i + 1);
      const scene = last(FakeMapScene.instances);
      expect(scene.options.player).toBe(props.player);
      expect(scene.options.sprites).toBe(sprites);
      expect(scene.options.backgroundUrl).toBe('a.bg.webp');
    }

    // Every replaced scene went once; the current one is up; nothing shared was freed.
    expect(
      FakeMapScene.instances.slice(0, -1).every((s) => s.destroy.mock.calls.length === 1),
    ).toBe(true);
    expect(last(FakeMapScene.instances).destroy).not.toHaveBeenCalled();
    expect(FakeSprites.instances).toHaveLength(1);
    expect(sprites.world.destroy).not.toHaveBeenCalled();
    expect(sprites.screen.destroy).not.toHaveBeenCalled();
    expect(assets.unload).not.toHaveBeenCalled();

    // Another background: the old one is shown by no scene now and goes.
    props.backgroundUrl = 'b.bg.webp';
    flushSync();
    expect(assets.unload).toHaveBeenCalledTimes(1);
    expect(assets.unload).toHaveBeenLastCalledWith('a.bg.webp');

    await unmount(component);
    expect(assets.unload).toHaveBeenCalledTimes(2);
    expect(assets.unload).toHaveBeenLastCalledWith('b.bg.webp');
    expect(sprites.world.destroy).toHaveBeenCalledTimes(1);
  });
});
