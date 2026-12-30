import { Assets, type Application, type Renderer, type Texture } from 'pixi.js';
import { SpriteCache } from './bake.ts';
import type { MapFile, PlayerId } from '../protocol.gen.ts';
import { throughCities } from '../net/interpolate.ts';
import { labelResolution, NO_INSETS, type Camera, type Insets } from './camera.ts';
import { CameraController } from './cameraController.ts';
import { BounceView } from './bounceView.ts';
import { CityView } from './cityView.ts';
import { AlertView } from './alertView.ts';
import { capitalLandOf, type CapitalLand } from './capitalLand.ts';
import { CapitalView } from './capitalView.ts';
import {
  capitalDanger,
  capitalNode,
  dangerFrom,
  type CapitalDanger,
} from '../match/capitalDanger.ts';
import type { Box } from './lineWait.ts';
import { EffectsView } from './effectsView.ts';
import { hairFloor } from './engraving.ts';
import { FrameGuard } from './frameGuard.ts';
import { EntityView } from './entityView.ts';
import { FallenView } from './fallenView.ts';
import { FogView } from './fogView.ts';
import { veilCities } from './fogLayout.ts';
import { FortView } from './fortView.ts';
import { TollView } from './tollView.ts';
import { IntentView } from './intentView.ts';
import { createLayers, type MapLayers } from './layers.ts';
import { MapView } from './mapView.ts';
import { NameView } from './nameView.ts';
import { onPieceFont } from './pieceFont.ts';
import {
  EMPTY_OVERLAY,
  type MapInteraction,
  type OverlayState,
  type PickHit,
  type WheelInput,
  type WorldRect,
} from './interaction.ts';
import { insideRect } from './groupOrderLayout.ts';
import { GroupOrderView } from './groupOrderView.ts';
import { OverlayView } from './overlayView.ts';
import { UndoView } from './undoView.ts';
import { nodePoint } from './layout.ts';
import { onPlace, pickAt } from './pick.ts';
import { DEFAULT_TICK_HZ } from './renderRules.ts';
import type { RenderSource } from './source.ts';
import { SightView } from './sightView.ts';
import { CoachMarkView } from './coachMarkView.ts';
import { compassReach, type CoachMarks } from './coachMarks.ts';
import { ringRadius } from './cityLayout.ts';
import { edgeRadius, laurelAt } from './placeLayout.ts';
import {
  DEFAULT_SIGNS,
  SignFade,
  figureDue,
  mapSigns,
  nameDue,
  roomDue,
  type SignReasons,
} from './mapSigns.ts';
import { reducedMotion } from './motion.ts';
import type { RenderFrame } from '../net/interpolate.ts';
import type { Anchor, CameraState, PlanArrow, ScreenBox, SignHit, Walker } from './anchors.ts';
import type { Point } from './camera.ts';
import type { GeoFile } from '../map/geography.ts';
import { JUMP_STEP_S, playerColours, type ColourIds } from './style.ts';
import { placeSigns, signRoom, signBlocks, threatBlocks, type PlaceSigns } from './lineBlocks.ts';
import { landOf, type LandAt } from './lineLand.ts';
import { LineStage } from './lineStage.ts';
import { LineTeller, type Past } from './lineTeller.ts';
import { LineView } from './lineView.ts';
import { RecruitTeller } from './recruitTeller.ts';
import { RecruitView } from './recruitView.ts';

/** Half the room of a helmet that waits or lies beside a fight, CSS px. */
const HELMET_ROOM = 18;

/** The casing round the compass points, world units. */
const COMPASS_CASING = 2;
/** The room a hint card keeps from the line-up of a fight, px. */
const FIGHT_PAD = 12;
/** Half the width kept for a road with the pieces and the arrows on it: world units, and at least so many px. */
const ROAD_ROOM = { half: 16, least: 14 } as const;
/** Kept free beside the arrow of a planned order, px. */
const ARROW_AIR = 3;
/** Half the room of a piece on a road, with the number under it: a share of its width. */
const WALKER_HALF = 0.75;
/** Failed frames in a row before the player is told (a transient error is only skipped). */
const FRAME_FAILURE_LIMIT = 3;

/** Frame time assumed when the ticker gives none (60 FPS), ms. */
const DEFAULT_FRAME_MS = 1000 / 60;

/**
 * The baked shapes of the map (`bake.ts`): in world units (cities, tokens: re-baked when the zoom
 * changes) and in screen px (the line-ups of fights: the device pixel ratio only). They belong to the
 * Application (`GameCanvas`), so a scene that replaces another finds the textures made already.
 */
export interface SceneSprites {
  readonly world: SpriteCache;
  readonly screen: SpriteCache;
}

/** The caches of a renderer; the owner destroys them after the Application. */
export function createSceneSprites(renderer: Renderer): SceneSprites {
  return { world: new SpriteCache(renderer), screen: new SpriteCache(renderer) };
}

export interface SceneOptions {
  /** The baked shapes; without them the scene makes its own and frees them with itself. */
  sprites?: SceneSprites;
  /** Frames and events to draw; without it only the static map is shown. */
  source?: RenderSource | null;
  /** The viewing player: own groups and packets are this player's. Default 0. */
  player?: PlayerId;
  /**
   * The colour ids of the players by player id (DEC-49: `welcome.colours`, a replay header);
   * without them today's look (the viewer Lapis, the opponent Minium).
   */
  colours?: ColourIds | null;
  /**
   * URL of the baked background (`maps/<id>.bg.webp`); without it flat terrain colours with the
   * terrain stamps (a map with a background has no stamps). Loaded through `Assets`, which caches
   * it by URL, so the scene that replaces this one gets the same texture. The scene never unloads
   * it: the unload of `Assets` is async and would destroy the texture a new scene of the same map
   * has just been handed (#617). The caller unloads the URL once no scene shows it (`GameCanvas`).
   */
  backgroundUrl?: string | null;
  /**
   * The vector file of the map (DEC-36, `map/geography.ts`): the areas of the tint, the borders,
   * the veil and a click come from it instead of the Voronoi cells. Without it, or when it does
   * not fit the map, the Voronoi cells.
   */
  geo?: GeoFile | null;
  /** Selection, ghost orders and preview to draw, and where clicks go (CLI-06, #62). */
  interaction?: MapInteraction | null;
  /** Called once when the background has loaded or has failed to (tests wait for it). */
  onbackground?: (state: 'loaded' | 'failed') => void;
  /** Called when a frame built on a new snapshot is drawn for the first time (tick of it). */
  onsnapshot?: (tick: number) => void;
  /** Called once when frames keep failing (`FRAME_FAILURE_LIMIT` in a row): the map is not drawing. */
  onframefailure?: (error: unknown) => void;
}

/**
 * One map on the stage: layers, the static map view and the camera. Created per map and
 * destroyed as a whole; the Application outlives it.
 */
export class MapScene {
  readonly layers: MapLayers;
  private readonly view: MapView;
  /** Baked shapes in world units (cities, tokens): re-baked when the zoom changes. */
  private readonly sprites: SpriteCache;
  /** Baked shapes drawn in screen px (the line-ups of fights, the buildings): the device pixel ratio only. */
  private readonly screenSprites: SpriteCache;
  /** Made by the scene itself (not handed in): freed with it. */
  private readonly ownedSprites: SceneSprites | null;
  private readonly cities: CityView;
  private readonly names: NameView;
  private readonly entities: EntityView;
  private readonly intents: IntentView;
  private readonly effects: EffectsView;
  /**
   * The fights (#1077): what happens in them, what the rest of the map shows meanwhile, the drawing, and
   * the fallen after them (#1110).
   */
  private readonly teller: LineTeller;
  private readonly stage: LineStage;
  private readonly lines: LineView;
  private readonly fallen: FallenView;
  /** The arrows of those thrown back, on their way home (#1160). */
  private readonly bounces: BounceView;
  private land: LandAt | null = null;
  /** The recruit stacks over the cities (#1084): what they show, and the drawing. */
  private readonly recruits = new RecruitTeller();
  private readonly stacks: RecruitView;
  private readonly fog: FogView;
  private readonly overlay: OverlayView;
  /** The group order and the rally points on the map (DEC-48): the seal, the waits, the muster rings. */
  private readonly groupOrders: GroupOrderView;
  /** The Shift+drag selection box being dragged (world units); `null`: none (DEC-48, item K1). */
  private box: WorldRect | null = null;
  private readonly undo: UndoView;
  /** The road fortifications (DEC-43, item D; #707). */
  private readonly forts: FortView;
  /** The toll of the lines (K6): its own layer. */
  private readonly tolls: TollView;
  private readonly sight: SightView;
  private readonly alerts: AlertView;
  /** The own capital in danger (#1089); `null`: the map gives the player no capital. */
  private readonly capital: CapitalView | null;
  private readonly capitalId: number | null;
  /** What it is in and where the enemy comes from, by the snapshot drawn; what stands round it. */
  private danger: CapitalDanger = 'none';
  private dangerWays: { ways: readonly number[]; guess: readonly number[] } = {
    ways: [],
    guess: [],
  };
  private capitalSigns: { zoom: number; signs: readonly Box[]; places: readonly Box[] } | null =
    null;
  /** Who waits beside a line-up in this frame (#1136), world units by id. */
  private held: ReadonlyMap<string, Point> = new Map();
  /** The time of the last picture, ticks. */
  private shownTick: number | null = null;
  /** The goal marks of a tutorial card (#806). */
  private readonly coach: CoachMarkView;
  /** The marks the bonus counter was last cleared of. */
  private compassFor: CoachMarks | null = null;
  private interaction: MapInteraction | null;
  private hovering = false;
  /** The place under the pointer: its signs show whatever the settings are (ui-style 93). */
  private pointed: number | null = null;
  /** The names and the figures of the places, coming and going. */
  private readonly places: readonly number[];
  private readonly nameFade: SignFade;
  private readonly figureFade: SignFade;
  /** Where the selected groups can go now, read anew with a new overlay or new marks of a card. */
  private targets: ReadonlySet<number> = new Set();
  private targetsOf: { overlay: OverlayState; coach: CoachMarks | null } | null = null;
  private readonly controller: CameraController;
  private readonly me: PlayerId;
  private source: RenderSource | null;
  /** The snapshot drawn: as it came, and as the map shows it (`LineStage`). */
  private raw: RenderFrame['base'] | null = null;
  private base: RenderFrame['base'] | null = null;
  /** The tick of the snapshot drawn: a capture floods only when the picture runs on from it. */
  private baseTick: number | null = null;
  private destroyed = false;
  private terrainOn = false;
  private readonly onsnapshot: ((tick: number) => void) | undefined;
  /** A frame that throws is skipped, not the end of the loop (CLI-03, #418). */
  private readonly guard: FrameGuard;
  private readonly onbackground: ((state: 'loaded' | 'failed') => void) | undefined;

  constructor(
    private readonly app: Application,
    private readonly map: MapFile,
    private insets: Insets = NO_INSETS,
    options: SceneOptions = {},
  ) {
    const me = options.player ?? 0;
    this.me = me;
    this.source = options.source ?? null;
    this.interaction = options.interaction ?? null;
    this.onsnapshot = options.onsnapshot;
    this.onbackground = options.onbackground;
    this.guard = new FrameGuard(FRAME_FAILURE_LIMIT, (error) => options.onframefailure?.(error));
    this.layers = createLayers();
    this.places = map.nodes.map((node) => node.id);
    this.nameFade = new SignFade(map.nodes.length);
    this.figureFade = new SignFade(map.nodes.length);
    const colours = playerColours(me, options.colours);
    // Label resolution 1 is a placeholder: the controller reports the first camera right away.
    const hasBackground = options.backgroundUrl !== undefined && options.backgroundUrl !== null;
    const shapes = options.sprites ?? createSceneSprites(app.renderer);
    this.ownedSprites = options.sprites === undefined ? shapes : null;
    this.sprites = shapes.world;
    this.screenSprites = shapes.screen;
    this.view = new MapView(
      map,
      this.layers,
      me,
      app.renderer,
      hasBackground,
      options.geo ?? null,
      colours,
    );
    this.cities = new CityView(map, this.layers, me, this.sprites, this.screenSprites, colours);
    const radiusOf = (node: number): number => this.cities.radiusOf(node);
    this.names = new NameView(map, this.layers, (node) => this.cities.captionTop(node), 1);
    // The buildings stand at the ends of the names (#1065), and once more if their font comes late.
    const seatNames = (): void => {
      this.cities.setNames((node) => this.names.widthOf(node));
    };
    seatNames();
    onPieceFont(() => {
      if (!this.destroyed) seatNames();
    });
    this.entities = new EntityView(
      map,
      this.layers,
      me,
      1,
      radiusOf,
      this.sprites,
      this.screenSprites,
      colours,
    );
    this.entities.setNumbers((node) => this.cities.numberShare(node));
    this.entities.setSigns((node) => [
      ...this.cities.signBoxes(node),
      ...this.stacks.boxesOf(node),
    ]);
    this.intents = new IntentView(map, this.layers, me, radiusOf, colours);
    this.intents.setWarehouseSlots((node, index) => this.cities.warehouseSlot(node, index));
    this.forts = new FortView(map, this.layers, me, () => this.view.territoryEdges, colours);
    this.effects = new EffectsView(this.layers, me, radiusOf, colours);
    this.stacks = new RecruitView(
      this.layers.layer.effects,
      { map, radiusOf, nameWidth: (node) => this.names.widthOf(node) },
      me,
      this.screenSprites,
      colours,
    );
    this.teller = new LineTeller(map, me);
    this.stage = new LineStage(map, me);
    const signs: PlaceSigns = {
      radiusOf,
      fixedNameBox: (node, zoom, fights, units) =>
        this.cities.fixedNameBox(node, zoom, fights, units),
      fixedStack: (node, zoom, road) => this.stacks.fixedBoxes(node, zoom, road),
    };
    this.lines = new LineView(
      this.layers.layer.effects,
      {
        map,
        me,
        radiusOf,
        blocks: (zoom, node, view, road) => [
          ...signBlocks(map, zoom, node, signs, view, road),
          ...threatBlocks(map, me, view.intents, radiusOf, zoom),
        ],
        signs: (zoom, node, view, road) => placeSigns(map, zoom, node, signs, view, road),
        land: (x, y) => {
          this.land ??= landOf(this.view.cells, map.meta.width, map.meta.height);
          return this.land(x, y);
        },
        figureBox: (node) => this.cities.figureBox(node),
        numberShare: (node) => this.cities.numberShare(node),
      },
      this.screenSprites,
      this.entities.kit,
      colours,
    );
    // Before the fog view: over the veil, under the ghosts of the remembered enemies.
    this.fallen = new FallenView(
      this.layers.layer.fog,
      this.screenSprites,
      this.lines.places,
      me,
      colours,
    );
    const { places } = this.lines;
    // Under the names and the pieces of the same layer.
    this.bounces = new BounceView(
      this.layers.layer.groups,
      {
        map,
        helmSpot: (helm) => this.lines.helmSpot(helm),
        get far() {
          return places.far;
        },
        onRoad: (id) => this.entities.onRoad(id),
        placeBoxes: (node) => ({
          edge: edgeRadius(radiusOf(node), this.layers.world.scale.x),
          boxes: [...this.cities.markBoxes(node), ...this.stacks.boxesOf(node)],
        }),
        placeRoom: (id) => {
          const zoom = this.layers.world.scale.x;
          const [node, radius] = [map.nodes[id], radiusOf(id)];
          const capacity = this.base?.view.nodes[id]?.capacity ?? 0;
          return {
            edge: edgeRadius(radius, zoom),
            boxes: node === undefined ? [] : signRoom(node, radius, capacity, zoom),
          };
        },
      },
      this.screenSprites,
      colours,
    );
    this.tolls = new TollView(
      this.layers.layer.tolls,
      map,
      me,
      1,
      (node, edge) => this.forts.lineAt(node, edge),
      colours,
    );
    this.fog = new FogView(
      map,
      this.layers,
      me,
      this.entities.kit,
      1,
      this.source?.rules.tickHz ?? DEFAULT_TICK_HZ,
      radiusOf,
    );
    this.overlay = new OverlayView(map, this.layers, me, radiusOf, colours[me]);
    this.groupOrders = new GroupOrderView(map, this.layers, me, radiusOf, this.sprites, colours);
    this.undo = new UndoView(map, this.layers, radiusOf);
    this.sight = new SightView(map, this.layers, me, radiusOf);
    this.alerts = new AlertView(map, this.layers, me, radiusOf, colours);
    app.stage.addChild(this.layers.world);
    this.capitalId = capitalNode(map, me);
    this.capital =
      this.capitalId === null
        ? null
        : new CapitalView(
            this.layers.layer.territory,
            app.stage,
            this.screenSprites,
            colours[me],
            this.landOfCapital,
          );
    this.coach = new CoachMarkView(map, this.layers, radiusOf, this.sprites);
    this.controller = new CameraController(
      app.canvas,
      this.layers.world,
      { width: map.meta.width, height: map.meta.height },
      { width: app.screen.width, height: app.screen.height },
      this.onCamera,
      insets,
    );
    this.controller.setHandlers({
      onclick: this.onClick,
      onhover: this.onHover,
      onwheel: this.onWheel,
      onbox: this.onBox,
    });
    app.renderer.on('resize', this.onResize);
    app.ticker.add(this.onFrame);
    if (options.backgroundUrl !== undefined && options.backgroundUrl !== null) {
      void this.loadBackground(options.backgroundUrl);
    }
  }

  setSource(source: RenderSource | null): void {
    this.source = source;
    this.raw = null;
    this.base = null;
    this.baseTick = null;
    this.shownTick = null;
  }

  setInteraction(interaction: MapInteraction | null): void {
    this.interaction = interaction;
  }

  /** Moves the camera to a city (the jump of `Space` to an alert). */
  focusNode(node: number): void {
    const at = nodePoint(this.map, node);
    if (at !== undefined) this.controller.focus(at);
  }

  /** Where the city `id` is on the page and the radius of its circle there (CSS px). */
  nodeAnchor(id: number): Anchor | null {
    const at = nodePoint(this.map, id);
    if (at === undefined) return null;
    const radius = this.cities.radiusOf(id);
    const anchor = this.anchorAt(at, radius);
    // The edge and the laurel on it reach past the body: a tag keeps clear of them.
    const laurel = laurelAt(radius, this.layers.world.scale.x);
    return { ...anchor, reach: Math.hypot(laurel.x, laurel.y) + laurel.size };
  }

  /** Where the own group `id` is drawn on the page (CSS px); `null`: no such token now. */
  groupAnchor(id: string): Anchor | null {
    const spot = this.entities.groupPoints().get(id);
    return spot === undefined ? null : this.anchorAt(spot, (spot.side * spot.scale) / 2);
  }

  /** The line-ups of the fights drawn now on the page (CSS px). */
  fightBoxes(): ScreenBox[] {
    return this.lines.boxes(this.teller.stories, this.teller.now).map((b) => {
      const from = this.anchorAt(b, 0);
      const to = this.anchorAt({ x: b.x + b.w, y: b.y + b.h }, 0);
      return [from.x - FIGHT_PAD, from.y - FIGHT_PAD, to.x + FIGHT_PAD, to.y + FIGHT_PAD] as const;
    });
  }

  /** The sign with a line on hover under the page point `(px, py)`; `null`: none (#1092). */
  signAt(px: number, py: number): SignHit | null {
    for (const node of this.map.nodes) {
      const { x, y } = this.anchorAt(node, 0);
      for (const b of this.cities.lineSigns(node.id)) {
        const box = [x + b.x0, y + b.y0, x + b.x1, y + b.y1] as const;
        if (px >= box[0] && px <= box[2] && py >= box[1] && py <= box[3]) {
          return { key: `${b.sign}:${String(node.id)}`, sign: b.sign, box };
        }
      }
    }
    return null;
  }

  /** The signs and names of all places on the page (CSS px). */
  signBoxes(): ScreenBox[] {
    return this.map.nodes.flatMap((node) => this.signsOf(node.id));
  }

  /** The signs, the name and the recruits of one place on the page (CSS px). */
  signsOf(id: number): ScreenBox[] {
    const node = this.map.nodes[id];
    if (node === undefined) return [];
    const { x, y } = this.anchorAt(node, 0);
    return [...this.cities.signBoxes(id), ...this.stacks.boxesOf(id)].map(
      (b) => [x + b.x0, y + b.y0, x + b.x1, y + b.y1] as const,
    );
  }

  /** The road `edge` on the page as a row of boxes along it, with room for the pieces and arrows on it. */
  roadBoxes(edge: number): ScreenBox[] {
    const road = this.map.edges[edge];
    const [a, b] = [this.map.nodes[road?.a ?? -1], this.map.nodes[road?.b ?? -1]];
    if (a === undefined || b === undefined) return [];
    const from = this.anchorAt(a, 0);
    const to = this.anchorAt(b, 0);
    const half = Math.max(ROAD_ROOM.least, ROAD_ROOM.half * this.layers.world.scale.x);
    const n = Math.max(1, Math.round(Math.hypot(to.x - from.x, to.y - from.y) / half));
    return Array.from({ length: n + 1 }, (_, i) => {
      const x = from.x + ((to.x - from.x) * i) / n;
      const y = from.y + ((to.y - from.y) * i) / n;
      return [x - half, y - half, x + half, y + half] as const;
    });
  }

  /** The arrows of the planned orders on the page (CSS px). */
  planArrows(): PlanArrow[] {
    return this.intents.arrows().map(({ own, target, axis, body }) => {
      // The head is wider than the body.
      const half = body * this.layers.world.scale.x + ARROW_AIR;
      return {
        own,
        target,
        boxes: axis.map((point): ScreenBox => {
          const { x, y } = this.anchorAt(point, 0);
          return [x - half, y - half, x + half, y + half];
        }),
      };
    });
  }

  /** Who walks the roads now, on the page (CSS px): the own groups and the figures of the opponent. */
  walkers(): Walker[] {
    const box = (at: Point, half: number): ScreenBox => {
      const p = this.anchorAt(at, half);
      return [p.x - p.r, p.y - p.r, p.x + p.r, p.y + p.r];
    };
    const out: Walker[] = [];
    for (const group of this.base?.view.groups ?? []) {
      const spot = this.entities.roadGroupPoints().get(group.id);
      if (spot === undefined || group.location.kind === 'node') continue;
      out.push({
        edge: group.location.edge,
        own: true,
        waiting: this.entities.waits(group.id),
        box: box(spot, WALKER_HALF * spot.width * spot.scale),
      });
    }
    for (const { id, edge, at, width } of this.entities.enemyFigures())
      out.push({
        edge,
        own: false,
        waiting: this.entities.waits(id),
        box: box(at, WALKER_HALF * width),
      });
    return out;
  }

  /** The bonus counter over the target of a planned order, on the page (CSS px); `null`: none. */
  bonusBox(): ScreenBox | null {
    const b = this.overlay.bonusBox();
    if (b === null) return null;
    const from = this.anchorAt(b, 0);
    const to = this.anchorAt({ x: b.x + b.w, y: b.y + b.h }, 0);
    return [from.x, from.y, to.x, to.y];
  }

  cameraState(): CameraState {
    return { fitted: this.controller.isFitted, easing: this.controller.easing };
  }

  private anchorAt(world: Point, radius: number): Anchor {
    const box = this.app.canvas.getBoundingClientRect();
    const { position, scale } = this.layers.world;
    return {
      x: box.left + position.x + world.x * scale.x,
      y: box.top + position.y + world.y * scale.y,
      r: radius * scale.x,
    };
  }

  /** Shows a rectangle of the map (world units), for a scene that looks at one part of it. */
  showRect(rect: { x: number; y: number; width: number; height: number }): void {
    this.controller.showRect(rect);
  }

  /** "Fit map": show the whole map. */
  fit(): void {
    this.controller.fit();
  }

  /** The part of the screen the HUD covers; while the camera is fitted, the map moves out of it. */
  setInsets(insets: Insets, glide = false): void {
    this.insets = insets;
    this.controller.setInsets(insets, glide);
  }

  destroy(): void {
    this.destroyed = true;
    this.app.renderer.off('resize', this.onResize);
    this.app.ticker.remove(this.onFrame);
    this.controller.destroy();
    this.fog.destroy();
    this.alerts.destroy();
    this.capital?.destroy();
    this.coach.destroy();
    this.lines.destroy();
    this.fallen.destroy();
    this.bounces.destroy();
    this.stacks.destroy();
    this.effects.destroy();
    this.intents.destroy();
    this.entities.destroy();
    this.overlay.destroy();
    this.groupOrders.destroy();
    this.undo.destroy();
    this.forts.destroy();
    this.tolls.destroy();
    this.sight.destroy();
    this.names.destroy();
    this.cities.destroy();
    this.view.destroy();
    // Its own caches go with it; the Application's stay for the next scene.
    this.ownedSprites?.world.destroy();
    this.ownedSprites?.screen.destroy();
    // The background stays loaded: the owner of the URL unloads it (see `SceneOptions.backgroundUrl`).
    // Layers are empty now; destroy the containers themselves.
    this.layers.world.destroy({ children: true });
  }

  private async loadBackground(url: string): Promise<void> {
    try {
      const texture = await Assets.load<Texture>(url);
      if (this.destroyed) return;
      this.view.setBackground(texture);
      this.onbackground?.('loaded');
    } catch (error) {
      // No background is not fatal: the flat terrain colours stay, with the stamps.
      console.warn('map background failed to load', error);
      if (!this.destroyed) {
        this.view.showStamps();
        this.onbackground?.('failed');
      }
    }
  }

  /** The ticker listener: PixiJS stops asking for frames if a listener throws, so it never does. */
  private readonly onFrame = (ticker?: { deltaMS: number }): void => {
    this.frameMs = ticker?.deltaMS ?? DEFAULT_FRAME_MS;
    this.guard.run(this.drawFrame);
  };

  /** Real time the last frame took, ms: what the charge fills ease by (#508). */
  private frameMs = DEFAULT_FRAME_MS;

  /** What a replay can show of an earlier tick (`RenderSource.past`); a match cannot. */
  private get past(): Past | undefined {
    const { source } = this;
    return source?.past === undefined ? undefined : (tick) => source.past?.(tick) ?? null;
  }

  /** Every frame: owners and road widths from a new snapshot, then the moving entities. */
  private readonly drawFrame = (): void => {
    // The camera glides first, so everything below is placed for the camera of this frame.
    this.controller.step(this.frameMs);
    // Textures dropped a frame ago may go now (see `SpriteCache.endFrame`).
    this.sprites.endFrame();
    this.screenSprites.endFrame();
    const sampled = this.source?.frame();
    if (sampled === undefined || sampled === null || this.source === null) return;
    const drawn = throughCities(sampled, this.map);
    const events = this.source.events();
    const fresh = drawn.base !== this.raw;
    this.raw = drawn.base;
    this.teller.update(drawn, events, this.past);
    const { stories, lying, now } = this.teller;
    const rules = this.source.rules;
    const reduced = reducedMotion();
    const { tickHz } = rules;
    this.recruits.update(drawn, events, stories, now, rules.recruitTicks, tickHz, reduced);
    // From here on the map counts a made unit once its helmet is in the city, shows a taken city as it
    // was until its winner has walked in, and leaves the pieces in the fights to the line-ups.
    const held = this.lines.hold(stories, now, this.layers.world.scale.x, reduced, lying);
    this.held = held;
    const staged = this.stage.stage(this.recruits.hold(drawn), stories, now, held);
    const { frame } = staged;
    const overlay = this.interaction?.overlay() ?? EMPTY_OVERLAY;
    this.setTerrainMode(overlay.terrain);
    // The area a click would pick or aim at is lit lightly (#762); not the selected city itself.
    const hovered = overlay.hover?.node ?? null;
    const selectedNode = overlay.selection?.kind === 'node' ? overlay.selection.id : null;
    this.view.setHover(hovered === selectedNode ? null : hovered);
    const announce = frame.base !== this.base;
    if (announce) {
      // The first snapshot shows the map as it is; later changes of owners flood (#819), unless the
      // picture jumped (a replay scrubbed back or far ahead, a reconnect): then they are drawn at once.
      const first = this.base === null;
      const step = this.baseTick === null ? 0 : frame.base.tick - this.baseTick;
      const flowing = step >= 0 && step <= JUMP_STEP_S * rules.tickHz;
      this.base = frame.base;
      this.baseTick = frame.base.tick;
      // A dev scene may show a capture under way (#819): the owners before it come first.
      const before = first ? this.source.floodFrom : undefined;
      if (before !== undefined) this.view.setOwners(before);
      this.view.holdFloods(this.source.floodHoldMs ?? null);
      // A change of owners floods the area of the node into the new owner's colour (#819).
      this.view.setOwners(
        frame.base.view.nodes.map((node) => node.owner),
        (!first && flowing) || before !== undefined,
      );
      // The Ruled veil over the areas the snapshot hides (#842).
      this.view.setHidden(veilCities(frame.base.view.nodes));
      this.view.setRoads(frame.base.view.edges);
      this.cities.update(frame.base, rules.buildings, rules.provinceWarehouse, rules, staged);
      this.names.refresh();
    }
    const gate = this.source.gate?.() ?? null;
    const coachMarks = this.source.coachMarks?.() ?? null;
    this.showSigns(overlay, coachMarks, gate !== null, announce);
    this.entities.setTickHz(tickHz);
    this.overlay.setTickHz(tickHz);
    const delays = rules.orderDelays;
    this.intents.setDelays(delays);
    this.intents.setTickHz(tickHz);
    this.stacks.update(
      drawn,
      this.recruits.stacks,
      this.recruits.made,
      this.layers.world.scale.x,
      reduced,
      { unit: rules.recruitTicks, cost: rules.rallyCost },
    );
    this.lines.update(stories, now, tickHz, reduced);
    this.fallen.update(stories, lying, now, reduced);
    this.entities.setLineUps({ ...staged, spots: this.lines.groupSpots(), held });
    this.entities.update(frame);
    this.entities.advance(this.frameMs);
    this.view.advance(this.frameMs);
    // A build's hammer strikes by the render tick (#1078).
    this.cities.setTick(frame.tick);
    // A charge a build takes flies in from the warehouse or the group standing there (#872).
    const spots = this.entities.groupPoints();
    const standing = frame.base.view.groups;
    this.cities.setPayments(events, tickHz, (node) => {
      for (const group of standing) {
        if (group.location.kind !== 'node' || group.location.node !== node) continue;
        const spot = spots.get(group.id);
        if (spot !== undefined) return spot;
      }
      return null;
    });
    this.cities.setWorking(this.recruits.working);
    this.cities.advance(this.frameMs);
    // A tutorial card's marks (#1053): what the map draws round a place it rings (the threat of a
    // plan, the bonus counter over a target) stands clear of its Compass.
    if (coachMarks !== this.compassFor) {
      this.compassFor = coachMarks;
      const reach = new Map(
        coachMarks === null || coachMarks.focus
          ? []
          : coachMarks.nodes.map(({ id, ring }) => [
              id,
              compassReach(ringRadius(this.cities.radiusOf(id)), ring) + COMPASS_CASING,
            ]),
      );
      this.intents.setCompassReach(reach);
      this.overlay.setCompassReach(reach);
    }
    this.intents.update(frame, this.entities.groupPoints());
    this.effects.update(this.view.captures);
    // The toll of the road fortifications (#707), on both maps; its hits swell the tokens.
    this.entities.punch(
      this.tolls.update(
        events,
        frame.tick,
        this.entities.groupPoints(),
        this.entities,
        tickHz,
        Math.max(1, 1 / this.layers.world.scale.x),
      ),
    );
    this.fog.setTickHz(tickHz);
    this.fog.update(frame.base);
    // Every helmet stands where and as large as this frame draws it: now the numbers in them.
    this.entities.kit.fit();
    this.bounces.update(
      this.teller.bounces,
      now,
      this.layers.world.scale.x,
      this.app.renderer.resolution,
      reduced,
    );
    this.overlay.setBox(this.box ?? overlay.box ?? null);
    this.overlay.update(overlay, (id) => this.entities.groupPoints().get(id));
    this.groupOrders.update(frame, overlay, this.entities.groupPoints(), tickHz);
    this.undo.update(overlay.undo ?? [], (id) => this.entities.groupPoints().get(id));
    // The road fortifications; the road pick adds a ghost of the line on every road it reaches.
    this.forts.setBuildTicks(rules.fortBuildTicks);
    this.forts.update(frame.base.view, frame.tick, overlay.fortPick ?? null);
    this.forts.advance(this.frameMs);
    this.sight.update(this.terrainOn, frame.base.view.nodes, this.layers.world.scale.x);
    this.alerts.update(overlay.beacon, performance.now());
    this.showCapital(drawn, fresh, gate === null || gate.has('alerts'), reduced);
    // A tutorial chapter (#806): the victory points by its gate, and the goal marks of its card.
    this.cities.setPoints(gate === null || gate.has('vp'));
    const points = this.entities.groupPoints();
    this.coach.update(
      coachMarks,
      {
        groupAt: (node) => {
          for (const group of frame.base.view.groups) {
            if (group.location.kind !== 'node' || group.location.node !== node) continue;
            return points.get(group.id) ?? null;
          }
          return null;
        },
        figureBox: (node) => this.cities.figureBox(node),
        warehouseRow: (node) => this.cities.warehouseRow(node),
        countBox: (node) => this.entities.enemyCountBox(node) ?? this.cities.figureBox(node),
        enemyNear: (node) =>
          this.entities.enemyFigureOn(
            this.map.edges.filter((e) => e.a === node || e.b === node).map((e) => e.id),
          ),
        cell: (node) => this.view.cells[node] ?? null,
        charges: (a, b) => this.entities.chargesOn(a, b),
        bonusBox: () => this.overlay.bonusBox(),
        fights: () => this.lines.boxes(stories, now),
      },
      performance.now(),
    );
    if (fresh) this.onsnapshot?.(frame.base.tick);
  };

  /**
   * The names and the figures of the places (ui-style 93, #1107): shown by the two settings, or where a
   * place has a reason of its own. A chapter is played with the signs its texts speak of: every name,
   * a figure only where it shows by itself.
   */
  private showSigns(
    overlay: OverlayState,
    coach: CoachMarks | null,
    chapter: boolean,
    announce: boolean,
  ): void {
    const selected = overlay.selection?.kind === 'node' ? overlay.selection.id : null;
    const fresh = this.targetsOf?.overlay !== overlay || this.targetsOf.coach !== coach;
    if (fresh) {
      this.targetsOf = { overlay, coach };
      this.targets = new Set([
        ...overlay.reach,
        ...overlay.split,
        ...(overlay.pickTargets ?? []),
        ...(coach?.capacities ?? []),
      ]);
    }
    if (fresh || announce) {
      this.cities.setMarked(new Set([...this.targets, ...(selected === null ? [] : [selected])]));
    }
    const signs = chapter ? DEFAULT_SIGNS : mapSigns();
    const why: SignReasons = {
      hover: this.pointed,
      selected,
      targets: this.targets,
      full: this.cities.fullPlaces,
      ranges: this.cities.rangedPlaces,
      spoken: overlay.spoken ?? [],
    };
    const first = !this.signsShown;
    this.signsShown = true;
    const ms = first || reducedMotion() ? Infinity : this.frameMs;
    const moved = this.nameFade.step((id) => nameDue(id, signs, why), ms);
    // The names are built visible: the first frame sets every one of them.
    const names = first ? this.places : moved;
    this.cities.setRooms((id) => roomDue(id, signs, why));
    const figures = this.figureFade.step((id) => figureDue(id, signs, why), ms);
    if (figures.length > 0) this.cities.showFigures(this.figureFade, figures);
    if (names.length > 0) this.cities.showNames(this.nameFade, names);
    if (names.length + figures.length > 0) this.names.show(this.nameFade, names, figures);
  }

  /** The land of the own capital: the lines of its sign run inside it. */
  private readonly landOfCapital = (): CapitalLand =>
    capitalLandOf(this.map, this.capitalId ?? 0, {
      cells: this.view.cells,
      edges: this.view.territoryEdges,
    });

  /** The sign of the own capital in danger (#1089), by the snapshot on the picture. */
  private showCapital(drawn: RenderFrame, fresh: boolean, on: boolean, reduced: boolean): void {
    const { capital, capitalId: id, source } = this;
    if (capital === null || id === null || source === null) return;
    const { base, owners } = drawn;
    if (fresh) {
      this.danger = capitalDanger(base.view, this.map, this.me, owners);
      if (this.danger !== 'none') this.dangerWays = this.waysTo(id, drawn);
      this.capitalSigns = null;
    }
    const { tickHz } = source.rules;
    const tick = drawn.tick + (drawn.over ?? 0);
    const step = this.shownTick === null ? Infinity : tick - this.shownTick;
    this.shownTick = tick;
    const { x: zoom } = this.layers.world.scale;
    const danger = on ? this.danger : 'none';
    if (danger !== 'none' && this.capitalSigns?.zoom !== zoom)
      this.capitalSigns = { zoom, ...this.boxesRound(id, base.view, zoom) };
    const { position } = this.layers.world;
    const { width, height } = this.app.screen;
    const { left, top, right, bottom, scale: hudScale = 1 } = this.insets;
    const beat = source.dangerBeat;
    capital.update({
      danger,
      now: (tick * 1000) / tickHz,
      frameMs: this.frameMs,
      jump: step < 0 || step > JUMP_STEP_S * tickHz,
      reduced,
      ...(beat === undefined ? {} : { heldBeat: beat }),
      ...this.dangerWays,
      signs: this.capitalSigns?.signs ?? [],
      places: this.capitalSigns?.places ?? [],
      eye: { x: position.x, y: position.y, zoom },
      screen: { x0: left, y0: top, x1: width - right, y1: height - bottom },
      hudScale,
      resolution: this.app.renderer.resolution,
    });
  }

  /** The ways the enemy comes to the capital by, and those from its cities next to it (radians). */
  private waysTo(id: number, { base, owners }: RenderFrame): typeof this.dangerWays {
    const { nodes, edges } = this.map;
    const city = nodes[id] ?? { x: 0, y: 0 };
    const way = (n: number): number =>
      Math.atan2((nodes[n]?.y ?? 0) - city.y, (nodes[n]?.x ?? 0) - city.x);
    const next = edges.flatMap(({ a, b }) => (a === id ? [b] : b === id ? [a] : []));
    const foes = next.filter((n) => (base.view.nodes[n]?.owner ?? this.me) !== this.me);
    return {
      ways: dangerFrom(base.view, this.map, this.me, owners).map(way),
      guess: foes.map(way),
    };
  }

  /**
   * What the seal of the capital keeps clear of, px of the map at `zoom`: on the map the line-ups with who
   * waits beside them, the fallen, the signs, the names and the recruit stacks, with the room of a full
   * stack over the capital; at the edge of the screen (`places`) the places and their names.
   */
  private boxesRound(
    id: number,
    view: RenderFrame['base']['view'],
    zoom: number,
  ): { signs: readonly Box[]; places: readonly Box[] } {
    const places: Box[] = [];
    const signs: Box[] = [];
    for (const { id: at, x, y } of this.map.nodes) {
      const put = (list: Box[], b: Box): void => {
        list.push({
          x0: x * zoom + b.x0,
          y0: y * zoom + b.y0,
          x1: x * zoom + b.x1,
          y1: y * zoom + b.y1,
        });
      };
      const r = this.cities.radiusOf(at) * zoom;
      for (const b of [{ x0: -r, y0: -r, x1: r, y1: r }, ...this.cities.signBoxes(at)])
        put(places, b);
      for (const b of this.stacks.boxesOf(at)) put(signs, b);
    }
    const node = view.nodes[id];
    const home = this.map.nodes[id];
    if (node !== undefined && home !== undefined) {
      const stack = this.stacks.fixedBoxes({ ...node, recruit_queue: 4 }, zoom, null);
      for (const b of stack?.full ?? [])
        signs.push({
          x0: home.x * zoom + b.x0,
          y0: home.y * zoom + b.y0,
          x1: home.x * zoom + b.x1,
          y1: home.y * zoom + b.y1,
        });
    }
    for (const { x, y, w, h } of this.lines.boxes(this.teller.stories, this.teller.now))
      signs.push({ x0: x * zoom, y0: y * zoom, x1: (x + w) * zoom, y1: (y + h) * zoom });
    for (const { x, y } of [...this.held.values(), ...this.fallen.spots()])
      signs.push({
        x0: x * zoom - HELMET_ROOM,
        y0: y * zoom - HELMET_ROOM,
        x1: x * zoom + HELMET_ROOM,
        y1: y * zoom + HELMET_ROOM,
      });
    return { signs: [...signs, ...places], places };
  }

  /** The band of the capital at the edge of the screen (page px): the signs of the cities stand beside it. */
  capitalBand(): ScreenBox[] {
    const boxes = this.capital?.bandBoxes ?? [];
    if (boxes.length === 0) return [];
    const { left, top } = this.app.canvas.getBoundingClientRect();
    return boxes.map((b): ScreenBox => [left + b.x0, top + b.y0, left + b.x1, top + b.y1]);
  }

  /** The signs of the first frame are there at once. */
  private signsShown = false;

  /**
   * The terrain map mode (#429): the ground becomes flat colours with a pattern per terrain and a
   * sight sign stands beside the places you see. Everything else stays drawn.
   */
  private setTerrainMode(on: boolean): void {
    if (on === this.terrainOn) return;
    this.terrainOn = on;
    this.view.setTerrainMode(on);
  }

  /** The hit under a point of the canvas, in CSS px. */
  private hitAt(at: Point): PickHit | null {
    const world = this.layers.world;
    const hit = pickAt(
      this.map,
      {
        x: (at.x - world.position.x) / world.scale.x,
        y: (at.y - world.position.y) / world.scale.y,
      },
      {
        fighters: this.lines.fighters(),
        groups: this.entities.roadGroupPoints(),
        icons: this.entities.cityIcons(),
        cells: this.view.cells,
        geo: this.view.geography,
        forts: this.forts.pickTargets(),
      },
      world.scale.x,
    );
    const places = this.interaction?.stepPlaces?.() ?? [];
    if (places.length === 0) return hit;
    const box = this.app.canvas.getBoundingClientRect();
    return onPlace(
      hit,
      { x: box.left + at.x, y: box.top + at.y },
      places.map((node) => ({ node, boxes: this.signsOf(node) })),
    );
  }

  private readonly onClick = (at: Point, shift: boolean): void => {
    this.interaction?.click(this.hitAt(at), shift);
  };

  /**
   * A Shift+drag box (DEC-48, item K1): drawn while it is dragged; on release the groups whose
   * token stands inside it go to the match input, left to right (it keeps the own ones). Only a
   * match input that selects groups (`selectBox`) gets a box at all.
   */
  private readonly onBox = (
    box: { readonly from: Point; readonly to: Point } | null,
    done: boolean,
  ): void => {
    const interaction = this.interaction;
    if (box === null || interaction?.selectBox === undefined) {
      this.box = null;
      return;
    }
    const a = this.toWorld(box.from);
    const b = this.toWorld(box.to);
    const rect: WorldRect = { x0: a.x, y0: a.y, x1: b.x, y1: b.y };
    this.box = done ? null : rect;
    if (!done) return;
    const inside = [...this.entities.groupPoints()]
      .filter(([, spot]) => spot.enemy !== true && insideRect(rect, spot))
      .sort(([, p], [, q]) => p.x - q.x || p.y - q.y)
      .map(([id]) => id);
    interaction.selectBox(inside);
  };

  /** A point of the canvas (CSS px) in world units. */
  private toWorld(at: Point): Point {
    const world = this.layers.world;
    return {
      x: (at.x - world.position.x) / world.scale.x,
      y: (at.y - world.position.y) / world.scale.y,
    };
  }

  /** The wheel goes to the match input first (E + wheel: the plan bonus, #793), else it zooms. */
  private readonly onWheel = (input: WheelInput): boolean =>
    this.interaction?.wheel?.(input) ?? false;

  private readonly onHover = (at: Point | null): void => {
    const hit = at === null ? null : this.hitAt(at);
    this.pointed = placeOf(hit);
    // The pointer cursor (CSSOM, allowed by the CSP) tells that a click does something here.
    const pointer = hit !== null && this.interaction !== null;
    if (pointer !== this.hovering) {
      this.hovering = pointer;
      this.app.canvas.style.cursor = pointer ? 'pointer' : '';
    }
    this.interaction?.hover(hit);
  };

  private readonly onResize = (width: number, height: number): void => {
    this.controller.resize({ width, height });
  };

  private readonly onCamera = (camera: Camera): void => {
    // Also runs on resize, so a new device pixel ratio (window moved to another screen) applies.
    const resolution = labelResolution(camera.scale, this.app.renderer.resolution);
    // The hatches of the map keep their screen pitch, the hairlines one device pixel at least (#842).
    this.view.setCamera(camera.scale, this.app.renderer.resolution);
    this.sprites.setResolution(resolution);
    this.overlay.setLabelResolution(resolution);
    this.overlay.setCameraScale(camera.scale);
    this.groupOrders.setLabelResolution(resolution);
    this.groupOrders.setCameraScale(camera.scale);
    // The order arrows, ribbons and cues of #851: hairlines keep one device pixel.
    this.overlay.setDeviceResolution(this.app.renderer.resolution);
    this.intents.setDeviceResolution(this.app.renderer.resolution);
    this.undo.setCamera(camera.scale, this.app.renderer.resolution);
    this.entities.setLabelResolution(resolution);
    this.coach.setLabelResolution(resolution);
    this.forts.setLabelResolution(resolution);
    this.forts.setCameraScale(camera.scale);
    this.forts.setDeviceResolution(this.app.renderer.resolution);
    // What is drawn at one unit a CSS px (the line-ups of fights, the bonus of plans) needs the device pixel ratio only.
    const screen = labelResolution(1, this.app.renderer.resolution);
    this.names.setCameraScale(camera.scale);
    this.names.setLabelResolution(screen);
    this.screenSprites.setResolution(screen);
    this.lines.setScreenResolution(this.app.renderer.resolution);
    this.lines.setLabelResolution(resolution);
    this.tolls.setScreenResolution(screen);
    this.tolls.setHairFloor(hairFloor(camera.scale, this.app.renderer.resolution));
    this.intents.setScreenResolution(screen);
    this.effects.setCameraScale(camera.scale);
    this.entities.setCameraScale(camera.scale);
    this.intents.setCameraScale(camera.scale);
    this.cities.setCameraScale(camera.scale);
    // The names stand under what the cities have just laid out for this zoom.
    this.names.refresh();
    this.coach.setCameraScale(camera.scale);
    this.fog.setCameraScale(camera.scale);
    this.fog.setLabelResolution(resolution);
  };
}

/** The place a hit of the pointer belongs to: a road on its own belongs to the area it is in. */
function placeOf(hit: PickHit | null): number | null {
  if (hit === null) return null;
  if (hit.kind === 'node') return hit.id;
  return (hit.kind === 'edge' ? hit.cell : hit.node) ?? null;
}
