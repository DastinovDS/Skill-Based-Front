import { Container, Graphics } from 'pixi.js';
import type { EventMsg, MapFile, NodeView, PlayerId, SnapshotMsg } from '../protocol.gen.ts';
import { NO_RENDER_RULES, type BuildingRules } from './renderRules.ts';
import { cityRadius, showsBarracks } from './cityLayout.ts';
import type { Staged } from './lineStage.ts';
import {
  BUILD_PAY,
  BUILD_WORK,
  BUILDING,
  CAPITAL_RADIUS,
  CAPTURE,
  FOUNDATION,
  JUMP_STEP_S,
  NODE_RADIUS,
  PROVINCE,
  YOU,
  otherPlayer,
  sideColours,
  sideOf,
  type PlayerColours,
} from './style.ts';
import { reducedMotion } from './motion.ts';
import { capacityPulse, type CapacityPulse } from './capacityPulse.ts';
import { EaseTween } from './tween.ts';
import { beaconPulse } from './alertLayout.ts';
import { cityDues, rallyDues } from '../hud/rallyDue.ts';
import { buildProgress } from './pieceLayout.ts';
import {
  BUILDING_KINDS,
  buildingSeats,
  chargeRow,
  type StoreRow,
  chooseEnds,
  closedSeats,
  seatsBetween,
  standAt,
  type Ends,
  type BuildingKind,
  type BuildingSeat,
} from './buildingLayout.ts';
import {
  activeShare,
  alertAlpha,
  foundationAlert,
  foundationOn,
  foundationScale,
  pieceBoxes,
  socketCount,
  socketKinds,
  type Box,
} from './foundationLayout.ts';
import { FoundationView } from './foundationView.ts';
import { RecruitLog, eventAge, recruitShow, type Recruit } from './recruitDrop.ts';
import { CAPTION, captionKind, captionScale, captionVisible } from './nameLayout.ts';
import type { MapLayers } from './layers.ts';
import type { Point } from './camera.ts';
import type { BakedSprite, SpriteCache } from './bake.ts';
import { cityBodySpec, provinceBodySpec, stockColor, type CityKind } from './bakedShapes.ts';
import { buildingSpec } from './pieceShapes.ts';
import { easeEngrave } from '../theme/tokens.ts';
import { onPieceFont } from './pieceFont.ts';
import { PlaceView } from './placeView.ts';
import {
  edgeRadius,
  figureCounts,
  footOf,
  storeRow,
  storeSize,
  type PlaceLook,
} from './placeLayout.ts';
import { placeLook, type PlaceClocks, type PlaceUnits } from './placeLook.ts';
import { starvingNodes } from './flowLayout.ts';
import { isFull, type SignFade } from './mapSigns.ts';
import { PaymentLog, payShow, type Payment, type PayShow } from './buildPay.ts';
import { buildTicksShow, drawBuildTicks } from './buildTicks.ts';
import { dueAlpha, finishShow, stopShow, strikeShow, strokesOf } from './buildWork.ts';
import { BuildView, FLYING, flyingSpec } from './buildView.ts';

/** A build of a building (barracks, factory) in an own city, as the snapshot gives it. */
interface BuildingBuild {
  /** Charges still to pay (DEC-41, item 7). */
  readonly owed: number;
  /** The charges it costs in all (`ruleset_public`); `null`: not known. */
  readonly price: number | null;
  /** The tick it ends; `null` while charges are owed. */
  readonly doneTick: number | null;
  /** Ticks of its build time (`city_upgrades.barracks_ticks`, `factory.build_ticks`). */
  readonly total: number;
}

/** What a building of a city shows. */
interface BuildingState {
  readonly built: boolean;
  /** The charges it costs in this match (0: not known). */
  readonly cost: number;
  readonly build: BuildingBuild | null;
  /**
   * The view says whether the city has it (`false`/`true`), not `null` ("not adjacent", DEC-31):
   * only a building known to be off turns on with a quiet ink-in (#972).
   */
  readonly known: boolean;
}

/** What a city looks like; the city is redrawn only when this changes. */
interface CityState {
  readonly owner: PlayerId | null;
  /** `null`: the capacity is not known yet (a map without a snapshot). */
  readonly capacity: number | null;
  /** Units of the viewing player standing in the city. */
  readonly garrison: number;
  /** Units of either side seen standing in the city: the body is the dark plate under their helmet. */
  readonly occupied: boolean;
  readonly warehouse: number | null;
  /** Own city: units in the recruit queue (DEC-25); `null` for the rest. */
  readonly queue: number | null;
  /** Ticks of production of the current unit. */
  readonly progress: number;
  /** Ticks per unit (`ruleset_public.recruit.unit_ticks`); `null`: no queue mark. */
  readonly unitTicks: number | null;
  /** The current unit is ready and waits for a place (DEC-25, item 7). */
  readonly waiting: boolean;
  /** A fight is going on in the city: production stands (DEC-25, item 9). */
  readonly paused: boolean;
  /** Slots of the queue a selected city shows (`recruit.queue_max`); 0: the city cannot recruit. */
  readonly queueMax: number;
  /** Places of the warehouse: the warehouse capacity (DEC-26), or the charges only. */
  readonly warehouseCap: number | null;
  /** The barracks (DEC-26) and the factory (DEC-41, item 2). */
  readonly buildings: Readonly<Record<BuildingKind, BuildingState>>;
  /**
   * #930, W4: the queued recruits that will walk to the rally point, by slot: `true` where the CP
   * now do not pay the walk. Empty without a rally point.
   */
  readonly walks: readonly boolean[];
}

function buildingKey(t: BuildingState): string {
  const b = t.build;
  return `${t.built ? 'B' : ''}${t.known ? 'k' : ''}${b === null ? '' : `${String(b.owed)}/${String(b.price)}/${String(b.doneTick)}/${String(b.total)}`}`;
}

function stateKey(s: CityState): string {
  return [
    s.owner,
    s.capacity,
    s.garrison,
    s.occupied,
    s.warehouse,
    s.queue,
    s.progress,
    s.unitTicks,
    s.waiting,
    s.paused,
    s.queueMax,
    s.warehouseCap,
    buildingKey(s.buildings.barracks),
    buildingKey(s.buildings.factory),
    s.walks.map((short) => (short ? 'x' : 'w')).join(''),
  ]
    .map(String)
    .join('|');
}

/** The sprites of one building (barracks, factory) of a city, and its build. */
interface BuildingSlot {
  readonly kind: BuildingKind;
  /** The node of its city, and the owner of it in the snapshot drawn. */
  readonly node: number;
  owner: PlayerId | null;
  /** The building that stands, at the icon's seat. */
  readonly root: Container;
  readonly back: BakedSprite;
  /** The build at work (#1078), made with the first one. */
  work: BuildView | null;
  /** The middle of the building now (css px, in the yard of its city). */
  at: Point;
  /** Its charges over the roof, in payment order. */
  row: readonly Point[];
  /** The build under way (`null`: none), its colour and side. */
  build: BuildingBuild | null;
  color: number;
  /** The owner's look the icon was built with (`null`: not built), to cross-fade a capture. */
  builtKey: string | null;
  /** The corner ticks round a building just finished (#972). */
  readonly ticks: Graphics;
  tickKey: string;
  /** Ms since the last stroke of a build that ended (`null`: nothing of the finish is left). */
  doneMs: number | null;
  /** Ms since a capture stopped the build, negative while the winner walks in (`null`: none). */
  stopMs: number | null;
  /** The quiet ink-in of an enemy building the view just turned on (#972; `null`: none). */
  ink: EaseTween | null;
  /** The owner of the city when the view last said it has no such building (`null`: not so). */
  off: PlayerId | null;
  /** The payment in motion now (`null`: none). */
  pay: PayShow | null;
}

/**
 * How far back a payment may still move, ms: longer than any flight, pop and run (`paymentSpan` of a
 * build of a dozen charges paid one by one).
 */
const PAY_HORIZON_MS = 4000;

/** The foundation under the barracks of a recruiting city (#1005, D2). */
interface Piece {
  readonly view: FoundationView;
  /** How much of it is there, 0 .. 1, linear in time, and where it heads. */
  on: number;
  target: number;
  /** A made unit is dropping into the city: the figure counts it once it lands. */
  held: boolean;
}

/**
 * The cities of the map (ui-style.md 9.4; Engraved, #847, part 2 of #829): a body whose size
 * follows the capacity class (the disc of the owner's colour on a dark cut, an ink ring, the
 * enemy's two inner rings, a neutral one hatched; the dark plate when units stand there), the
 * capital star, what stands round it (its edge, the figure of its room, its store, the points, the
 * ground and the warnings: `PlaceView`, G "Foot", #1107), the barracks and the
 * factory as the city menu's own icons at the two ends of the city's name (#1065, C "Title"; own, and
 * an enemy's next to an own node, DEC-31), a build at work as a dark building under its owed charges,
 * then under a hammer (#1078, C "Hammer", `buildView.ts`), the recruit queue as a foundation of
 * sockets under the barracks (#1005, D2 "Foundation": a made unit drops from it into the city).
 * The capacity is public and exact (DEC-22).
 *
 * A province (`kind = province`, DEC-23) is a small dot instead of a body, with a thinner edge.
 *
 * Every shape is a baked sprite (`bakedShapes.ts`, `pieceShapes.ts`, `SpriteCache`), one texture per
 * look with a bounded key; the wall of a building at work is a crop of one baked solid and the unit under
 * way a baked cell scaled from its left, so they grow continuously without new textures. `destroy()`
 * releases every object.
 */
/** How long a replaced city body takes to fade out, ms: the city flips at the start of a capture (#819). */
const BODY_FADE_MS = CAPTURE.cityMs;

export class CityView {
  private readonly cities: Container[];
  private readonly bodies: BakedSprite[];
  /** What stands round each place (ui-style 93). */
  private readonly places: PlaceView[];
  private readonly looks: (PlaceLook | null)[];
  /** The places as full as they may be, or over it, in the snapshot drawn. */
  private full: ReadonlySet<number> = new Set();
  /** The places in the fog: their signs stay under its veil. */
  private hidden: ReadonlySet<number> = new Set();
  /** The city whose edge swells now (`pulseFull`), `null`: none. */
  private swelling: number | null = null;
  /** The cities whose foundation's rim is amber now (it pulses every frame). */
  private readonly alerting = new Set<number>();
  private readonly buildings: Record<BuildingKind, BuildingSlot>[];
  /** The yards of the cities (#1065): the buildings by the names, over the haze like the names. */
  private readonly yardLayer = new Container({ label: 'city-buildings' });
  /** Per city, at the top of its caption and at one unit a css px, whatever the zoom. */
  private readonly yards: Container[];
  /** The ends of its name the buildings of each city take, and how much of the name shows. */
  private ends: Ends[];
  private readonly named: number[];
  /** The seats of the buildings of each city: at the ends of its name, or closed up under the city. */
  private seats: Readonly<Record<BuildingKind, BuildingSeat>>[];
  /** The foundation of the barracks, per city once it has recruited (`null`: never yet). */
  private readonly pieces: (Piece | null)[];
  /** The pieces whose foundation, fill or made unit moves: stepped every frame. */
  private readonly stirring = new Set<number>();
  /** The cities whose foundation is on the map now (on, or fading). */
  private readonly showing = new Set<number>();
  /** The own and, in a replay, every `recruited` of the events (#1005). */
  private readonly recruitLog = new RecruitLog();
  /** The newest recruit still moving per city this frame. */
  private recruits = new Map<number, Recruit>();
  /** The width of the name of each city, CSS px (0: none). */
  private nameWidths: readonly number[] = [];
  /** The camera scale, CSS px per world unit. */
  private cameraScale = 1;
  /** The victory points are shown (`setPoints`). */
  private pointsOn = true;
  private readonly keys: string[];
  /** The last state of every city: a change of the selection redraws from it. */
  private readonly states: (CityState | null)[];
  /** The selected city: it shows the free slots of its queue. */
  private selected: number | null = null;
  private readonly radii: number[];
  /** The render tick of the frame (fractional): the build time fills by it. */
  private tick = 0;
  /** The snapshot drawn did not follow the one before it (`JUMP_STEP_S`). */
  private jumped = false;
  /** Set after the first snapshot: a body that changes after it (a capture) cross-fades. */
  private warm = false;
  /** The bodies that were just replaced, fading out over the new ones (#508). */
  private readonly fading: { sprite: Container; tween: EaseTween }[] = [];
  /** The buildings with a build, or with the finish or the stop of one: stepped every frame. */
  private readonly moving = new Set<BuildingSlot>();
  /** The own `build_paid` of the events (#872). */
  private readonly payLog: PaymentLog;
  /** The builds with a payment in motion this frame, and its payments. */
  private readonly paying = new Map<BuildingSlot, Payment[]>();
  /** The charges flying into a build, over the groups (the effects layer), a pool of sprites. */
  private readonly flightLayer = new Container({ label: 'build-pay' });
  private readonly flightSprites: BakedSprite[] = [];
  /** Where each flight left from, fixed at its first frame (the warehouse row changes after). */
  private readonly flightFrom = new Map<string, Point>();
  /** Where the own group standing in a node is drawn (a charge it pays leaves from there). */
  private groupAt: (node: number) => Point | null = () => null;
  private tickHz = 10;
  /** The tick of the snapshot drawn: a payment newer than it is not in the picture yet. */
  private baseTick = 0;

  constructor(
    private readonly map: MapFile,
    layers: MapLayers,
    private readonly me: PlayerId,
    private readonly sprites: SpriteCache,
    /** Shapes drawn in css px: the buildings by the names. */
    private readonly screenSprites: SpriteCache,
    /** The colours of the players by id (DEC-49); today's look by default. */
    private readonly colours: PlayerColours = sideColours(me),
  ) {
    this.payLog = new PaymentLog(me);
    layers.layer.effects.addChild(this.flightLayer);
    this.keys = map.nodes.map(() => '');
    this.states = map.nodes.map(() => null);
    this.radii = map.nodes.map((node) =>
      node.kind === 'province'
        ? PROVINCE.radius
        : node.capital_of === null
          ? NODE_RADIUS
          : CAPITAL_RADIUS,
    );
    this.cities = [];
    this.bodies = [];
    this.places = [];
    this.looks = map.nodes.map(() => null);
    this.buildings = [];
    this.yards = [];
    this.ends = map.nodes.map(() => 'split');
    this.named = map.nodes.map(() => 1);
    this.seats = map.nodes.map(() => buildingSeats(0, 'split'));
    layers.layer.groups.addChildAt(this.yardLayer, 0);
    this.pieces = map.nodes.map(() => null);
    for (const node of map.nodes) {
      const city = new Container({ x: node.x, y: node.y, label: `node-${String(node.id)}` });
      this.bodies.push(city.addChild(sprites.sprite()));
      this.places.push(new PlaceView(city, layers.badges, screenSprites));
      const yard = this.yardLayer.addChild(new Container({ label: `yard-${String(node.id)}` }));
      this.yards.push(yard);
      const slots = {} as Record<BuildingKind, BuildingSlot>;
      for (const kind of BUILDING_KINDS) slots[kind] = this.buildingSlot(yard, kind, node.id);
      this.buildings.push(slots);
      this.cities.push(layers.layer.nodes.addChild(city));
    }
    this.setOwners(map.nodes.map((node) => node.start_owner));
    onPieceFont(() => {
      if (!this.yardLayer.destroyed) for (const place of this.places) place.refresh();
    });
  }

  private buildingSlot(yard: Container, kind: BuildingKind, node: number): BuildingSlot {
    const root = yard.addChild(new Container({ label: `building-${kind}`, visible: false }));
    const back = root.addChild(this.screenSprites.sprite());
    const ticks = yard.addChild(new Graphics({ label: `building-ticks-${kind}`, visible: false }));
    return {
      kind,
      node,
      owner: null,
      root,
      back,
      work: null,
      at: { x: 0, y: 0 },
      row: [],
      build: null,
      color: YOU,
      builtKey: null,
      ticks,
      tickKey: '',
      doneMs: null,
      stopMs: null,
      ink: null,
      off: null,
      pay: null,
    };
  }

  /** Radius of the city `id` now: by its capacity class, a default until the capacity is known. */
  radiusOf(id: number): number {
    return this.radii[id] ?? NODE_RADIUS;
  }

  /**
   * The centre of the lozenge `index` of the warehouse row of the city `id` in world units (where a
   * charge leaves for a gathering plan, #851); `null`: no row is drawn there.
   */
  warehouseSlot(id: number, index: number): Point | null {
    const at = this.map.nodes[id];
    const charge = this.places[id]?.charge(index) ?? null;
    if (at === undefined || charge === null) return null;
    const k = captionScale(this.cameraScale);
    return { x: at.x + charge.x * k, y: at.y + charge.y * k };
  }

  /**
   * The warehouse row under the city `id`, world units: the centres of its first and last lozenge,
   * their height and half a lozenge; `null`: no row is drawn there (the tutorial lights it, review 4, P3).
   */
  warehouseRow(id: number): { x0: number; x1: number; y: number; half: number } | null {
    const state = this.states[id];
    if (state === null || state === undefined || state.warehouse === null) return null;
    if (this.looks[id]?.fighting === true) return null;
    const count = state.warehouseCap ?? state.warehouse;
    if (count <= 0) return null;
    const first = this.warehouseSlot(id, 0);
    const last = this.warehouseSlot(id, count - 1);
    if (first === null || last === null) return null;
    const half = storeSize(this.cameraScale) * captionScale(this.cameraScale);
    return { x0: first.x, x1: last.x, y: first.y, half };
  }

  /** The radii of all cities (kept in step with the snapshots; read by other views). */
  get radiusTable(): readonly number[] {
    return this.radii;
  }

  /** The victory points of the cities are shown (a tutorial chapter hides them until VP are explained). */
  setPoints(visible: boolean): void {
    if (visible === this.pointsOn) return;
    this.pointsOn = visible;
    for (const place of this.places) place.setPoints(visible);
  }

  /** The places as full as they may be, or over it: they show their figure by themselves. */
  get fullPlaces(): ReadonlySet<number> {
    return this.full;
  }

  /** The figure at the foot of `id` says how many units stand there. */
  private figureCounts(id: number): boolean {
    const look = this.looks[id];
    return look !== null && look !== undefined && figureCounts(look);
  }

  /** How much of the number on the helmet in the middle of `id` shows: the figure takes it over. */
  numberShare(id: number): number {
    return this.figureCounts(id) ? 1 - (this.places[id]?.figureShare ?? 0) : 1;
  }

  /** The box of the figure at the foot of `id`, world units; `null`: it does not show. */
  figureBox(id: number): { x: number; y: number; w: number; h: number } | null {
    const at = this.map.nodes[id];
    const box = this.places[id]?.figureBox() ?? null;
    if (at === undefined || box === null) return null;
    const k = captionScale(this.cameraScale);
    return { x: at.x + box.x * k, y: at.y + box.y * k, w: box.w * k, h: box.h * k };
  }

  /** The figures of `moved` came or went a step: the store makes room, the name and the buildings follow. */
  showFigures(figures: SignFade, moved: readonly number[]): void {
    for (const id of moved) {
      this.places[id]?.setShown(figures.of(id));
      this.placeYard(id);
      const state = this.states[id];
      if (state !== null && state !== undefined) {
        for (const kind of BUILDING_KINDS) this.placeWork(id, state, kind);
      }
    }
  }

  /** The names of `moved` came or went a step: the buildings close up under the city without one. */
  showNames(names: SignFade, moved: readonly number[]): void {
    for (const id of moved) {
      this.named[id] = names.of(id);
      this.placeYard(id);
      this.seat(id);
    }
  }

  /** The places with a stroke round them now (selected, a target): their signs lie over it, in the fog too. */
  setMarked(marked: ReadonlySet<number>): void {
    this.places.forEach((place, id) => {
      place.setLift(marked.has(id) || !this.hidden.has(id));
    });
  }

  /** Where the caption of the place `id` begins, world units below its middle. */
  captionTop(id: number): number {
    return this.captionPx(id) * captionScale(this.cameraScale);
  }

  /** Owners before the first snapshot (the map's start owners); capacity is not known yet. */
  setOwners(owners: readonly (PlayerId | null)[]): void {
    const none: BuildingState = { built: false, cost: 0, build: null, known: false };
    owners.forEach((owner, id) => {
      this.set(id, {
        owner,
        capacity: null,
        garrison: 0,
        occupied: false,
        warehouse: null,
        queue: null,
        progress: 0,
        unitTicks: null,
        waiting: false,
        paused: false,
        queueMax: 0,
        warehouseCap: null,
        buildings: { barracks: none, factory: none },
        walks: [],
      });
    });
  }

  /**
   * A new snapshot: owners, capacity classes, garrisons, warehouses, recruit queues and builds;
   * `unitTicks`: ticks per recruit (`null`: no queue marks); `queueMax`: the slots of a queue
   * (`null`: the selected city shows no free ones).
   */
  update(
    base: SnapshotMsg,
    unitTicks: number | null = null,
    buildings: BuildingRules | null = null,
    queueMax: number | null = null,
    provinceWarehouse = 0,
    /** `recruit.rally_cost`, hundredths (#930); 0: no walk marks. */
    rallyCost = 0,
    clocks: PlaceClocks = NO_RENDER_RULES,
    /** The places of the line-ups (#1077), also while the end of a fight is played out. */
    lineUps: Pick<Staged, 'busy' | 'inside'> = NO_LINE_UPS,
  ): void {
    const garrison = new Map<number, number>();
    const occupied = new Set<number>();
    for (const group of base.view.groups) {
      if (group.location.kind === 'node') {
        garrison.set(group.location.node, (garrison.get(group.location.node) ?? 0) + group.units);
        occupied.add(group.location.node);
      }
    }
    // The opponent's units seen standing in a node (`seen`, as the map draws their helmet there).
    for (const node of base.view.nodes) {
      const seen = node.seen;
      if (
        seen !== null &&
        node.detail !== 'fog' &&
        seen.level !== 'fog' &&
        seen.enemy_modes.length > 0
      )
        occupied.add(node.id);
    }
    // A city with a fight in it: its production stands (DEC-25, item 9). Its units stand in the
    // line-up, not as a helmet in the city, so the city keeps its owner's disc.
    const paused = new Set(base.view.fights.flatMap((f) => (f.node === null ? [] : [f.node])));
    const fighting = new Set([...paused, ...lineUps.busy]);
    for (const id of fighting) occupied.delete(id);
    // At the end of a fight a helmet walks in (or back in).
    for (const id of lineUps.inside) occupied.add(id);
    const sizes = this.radii.join();
    if (this.tick < base.tick - 1) this.tick = base.tick;
    // A replay scrubbed or a reconnect: no build is seen to end or to stop, what was ending is over.
    const step = base.tick - this.baseTick;
    this.jumped = step < 0 || step > JUMP_STEP_S * this.tickHz;
    this.baseTick = base.tick;
    if (this.jumped) for (const slot of this.moving) this.settleSlot(slot);
    // #930, W4: the walks the CP will pay, the nearest first, as the CP gauge earmarks them.
    const dues =
      unitTicks === null
        ? []
        : rallyDues(base.view.nodes, this.me, base.view.me.cp, unitTicks, rallyCost);
    const short = new Set(starvingNodes(base.view, this.me));
    this.hidden = new Set(base.view.nodes.filter((n) => n.detail === 'fog').map((n) => n.id));
    const full = new Set<number>();
    for (const node of base.view.nodes) {
      const at: PlaceUnits = {
        own: garrison.get(node.id) ?? 0,
        helmet: occupied.has(node.id),
        fighting: fighting.has(node.id),
      };
      const place = this.map.nodes[node.id];
      this.set(
        node.id,
        this.stateOf(
          node,
          {
            garrison: garrison.get(node.id) ?? 0,
            paused: paused.has(node.id),
            occupied: occupied.has(node.id),
          },
          { unitTicks, buildings, queueMax, provinceWarehouse },
          cityDues(dues, node.id).map((d) => d.short),
        ),
      );
      const state = this.states[node.id];
      if (place === undefined || state === null || state === undefined) continue;
      const look = placeLook(
        place,
        node,
        this.me,
        at,
        {
          radius: this.radiusOf(node.id),
          color: stockColor(this.kindOf(node.owner), this.colorOf(node.owner)),
          stock: state.warehouse,
          room: state.warehouseCap ?? state.warehouse ?? 0,
          short: short.has(node.id),
        },
        clocks,
      );
      this.looks[node.id] = look;
      if (isFull(look.units, look.capacity)) full.add(node.id);
      this.showPlace(node.id);
    }
    this.full = full;
    // The first snapshot sets the sizes of the cities: the lines of the names move with them.
    if (sizes !== this.radii.join()) this.reseat();
    this.warm = true;
  }

  /**
   * The selected city (`null`: none) shows the free slots of its recruit queue. The server decides
   * what the city can queue; this only draws the room that is left.
   */
  setSelected(node: number | null): void {
    if (node === this.selected) return;
    const before = this.selected;
    this.selected = node;
    for (const id of [before, node]) {
      const state = id === null ? undefined : this.states[id];
      if (id !== null && state !== undefined && state !== null) this.set(id, state);
    }
  }

  /** Draws what stands round the place `id`; the caption under it moves with its store. */
  private showPlace(id: number): void {
    const place = this.places[id];
    const look = this.looks[id];
    if (place === undefined || look === undefined || look === null) return;
    const held = this.pieces[id]?.held === true;
    const before = place.bottom;
    place.set(held && look.units !== null ? { ...look, units: Math.max(0, look.units - 1) } : look);
    if (place.bottom === before) return;
    this.placeYard(id);
    const state = this.states[id];
    if (state !== null && state !== undefined) {
      for (const kind of BUILDING_KINDS) this.placeWork(id, state, kind);
    }
  }

  /**
   * Every frame: the edge of the city a recruit was refused for want of room swells (#765, B21; until
   * #1106 takes the refusal away); `pulse` is the newest refusal, `null`: none.
   */
  pulseFull(pulse: CapacityPulse | null, nowMs: number): void {
    const look = pulse === null ? null : capacityPulse(nowMs - pulse.at, reducedMotion());
    const id = look === null || pulse === null ? null : pulse.node;
    if (this.swelling !== null && this.swelling !== id) this.places[this.swelling]?.swell(1, 1);
    this.swelling = id;
    if (id !== null && look !== null) this.places[id]?.swell(look.scale, look.alpha);
  }

  /**
   * Every frame: the amber rims that ask for a look pulse, and the head of a unit under way glows
   * softly (both steady with "less motion").
   */
  pulse(nowMs: number): void {
    if (this.showing.size === 0) return;
    const reduced = reducedMotion();
    const alert = alertAlpha(beaconPulse(nowMs, false), reduced);
    const { glowAlpha } = FOUNDATION.head;
    const glow = reduced ? glowAlpha : glowAlpha + 0.05 * Math.sin(nowMs / 170);
    for (const id of this.showing) {
      this.pieces[id]?.view.pulse(this.alerting.has(id) ? alert : 0, glow);
    }
  }

  /** The camera scale (CSS px per world unit): the buildings keep their size on screen, like the names. */
  setCameraScale(scale: number): void {
    if (scale === this.cameraScale) return;
    this.cameraScale = scale;
    for (const place of this.places) place.setZoom(scale);
    this.reseat();
  }

  /** The width on screen (CSS px) of the name of each city: its buildings stand at the ends. */
  setNames(nameWidth: (node: number) => number): void {
    this.nameWidths = this.map.nodes.map((node) => nameWidth(node.id));
    this.reseat();
  }

  /**
   * The seats of the buildings of every city for the zoom, the names and the sizes of the cities now
   * (#1065); the buildings show as long as the names of the cities do. Not per frame.
   */
  private reseat(): void {
    const scale = this.cameraScale;
    this.yardLayer.visible = captionVisible('city', scale);
    if (!this.yardLayer.visible) return;
    this.yards.forEach((_, id) => {
      this.placeYard(id);
    });
    const ends = chooseEnds(
      this.map.nodes.map((node, id) =>
        node.kind === 'province'
          ? null
          : {
              x: node.x * scale,
              y: node.y * scale + this.nominalPx(id),
              width: this.nameWidths[id] ?? 0,
            },
      ),
    );
    this.ends = ends;
    this.map.nodes.forEach((_, id) => {
      this.seat(id);
    });
  }

  /** Puts the buildings of city `id` on their seats for as much of its name as shows now. */
  private seat(id: number): void {
    const state = this.states[id];
    if (state === null || state === undefined) return;
    if (this.sitDown(id, this.kindsOf(id, state))) {
      this.placeBuildings(id, state);
      this.drawRecruits(id, state, this.selected === id);
      return;
    }
    // The store row of the city grew or shrank with the zoom: the charges over a roof keep off it.
    for (const kind of BUILDING_KINDS) this.placeWork(id, state, kind);
  }

  /** The seats of the buildings `kinds` of city `id` now; `true`: one of them moved. */
  private sitDown(id: number, kinds: readonly BuildingKind[]): boolean {
    const was = this.seats[id];
    const now = seatsBetween(
      closedSeats(kinds),
      buildingSeats(this.nameWidths[id] ?? 0, this.ends[id] ?? 'split'),
      this.named[id] ?? 1,
    );
    this.seats[id] = now;
    return BUILDING_KINDS.some(
      (kind) => was?.[kind].inner !== now[kind].inner || was[kind].dir !== now[kind].dir,
    );
  }

  /** The top of the caption of place `id` as it is drawn now, CSS px below its middle. */
  private captionPx(id: number): number {
    const bottom = this.places[id]?.bottom ?? 0;
    // A hammer strikes over its building: without the name beside it the store is right above.
    const slots = this.buildings[id];
    const works = slots !== undefined && BUILDING_KINDS.some((kind) => slots[kind].build !== null);
    const lift = works ? CAPTION.hammer * (1 - (this.named[id] ?? 1)) : 0;
    return (bottom === 0 ? this.nominalPx(id) : bottom) - 1 + lift;
  }

  /** The same with a store and no figure, whatever is known of the place: what the ends are chosen by. */
  private nominalPx(id: number): number {
    const radius = this.radiusOf(id);
    return footOf({ ...NOMINAL_PLACE, radius }, this.cameraScale, 0).bottom;
  }

  /** The top of the caption of city `id`, world units: where its yard is. */
  private yardTop(id: number): number {
    return (this.map.nodes[id]?.y ?? 0) + this.captionTop(id);
  }

  private placeYard(id: number): void {
    const yard = this.yards[id];
    yard?.position.set(this.map.nodes[id]?.x ?? 0, this.yardTop(id));
    yard?.scale.set(captionScale(this.cameraScale));
  }

  /** A point of the yard of city `id` (css px) in world units. */
  private yardPoint(id: number, p: Point): Point {
    const k = captionScale(this.cameraScale);
    return { x: (this.map.nodes[id]?.x ?? 0) + p.x * k, y: this.yardTop(id) + p.y * k };
  }

  /**
   * Every frame, after `setTick` (#1005): the `recruited` among `events` move their city's queue (a
   * made unit leaves its socket and drops into the city, or walks to the rally point; the
   * queue slides one socket on), by their age at the render tick. Nothing moves with "less motion".
   */
  setRecruits(events: readonly EventMsg[], tickHz: number): void {
    this.recruitLog.read(events);
    const before = this.recruits;
    this.recruits = new Map();
    if (!reducedMotion()) {
      for (const r of this.recruitLog.recent(this.tick, this.baseTick, tickHz)) {
        if (!this.recruits.has(r.node) && this.pieces[r.node] !== null)
          this.recruits.set(r.node, r);
      }
    }
    for (const id of before.keys()) this.stirring.add(id);
    for (const id of this.recruits.keys()) this.stirring.add(id);
  }

  /**
   * The name of the place `id` with the buildings at its ends (and the figure of its room over it), CSS
   * px of the map at this zoom; `null`: nothing of it shows.
   */
  nameBox(id: number): Box | null {
    const node = this.map.nodes[id];
    if (node === undefined || !captionVisible(captionKind(node.kind), this.cameraScale))
      return null;
    const half = (this.named[id] ?? 1) > 0 ? (this.nameWidths[id] ?? 0) / 2 : 0;
    let [left, right] = [-half, half];
    const slots = this.buildings[id];
    for (const kind of BUILDING_KINDS) {
      const seat = this.seats[id]?.[kind];
      const slot = slots?.[kind];
      if (seat === undefined || slot === undefined) continue;
      if (!slot.root.visible && slot.build === null) continue;
      const size = slot.build === null ? BUILDING.size : BUILD_WORK.size;
      if (seat.dir < 0) left = Math.min(left, seat.inner - size);
      else right = Math.max(right, seat.inner + size);
    }
    if (left === right) return null;
    const figure = this.places[id]?.figureBox() ?? null;
    const top = this.captionPx(id);
    const [x, y] = [node.x * this.cameraScale, node.y * this.cameraScale];
    return {
      x0: x + left,
      y0: y + (figure === null ? top : Math.min(top, figure.y)),
      x1: x + right,
      y1: y + top + CAPTION.gapPx + 1.3 * CAPTION[captionKind(node.kind)].fontSize,
    };
  }

  /**
   * The boxes the barracks on its foundation covers now, in world units: the line-ups of fights keep
   * clear of them (#1005, #1077).
   */
  pieceBoxes(): Box[] {
    const out: Box[] = [];
    if (!this.yardLayer.visible) return out;
    for (const id of this.showing) {
      const state = this.states[id];
      const barracks = this.buildings[id]?.barracks;
      if (state === null || state === undefined || barracks === undefined) continue;
      const sockets = socketCount({ count: state.queue ?? 0, sockets: state.queueMax });
      for (const b of pieceBoxes(barracks.at, BUILDING.size, sockets, state.walks.length)) {
        const from = this.yardPoint(id, { x: b.x0, y: b.y0 });
        const to = this.yardPoint(id, { x: b.x1, y: b.y1 });
        out.push({ x0: from.x, y0: from.y, x1: to.x, y1: to.y });
      }
    }
    return out;
  }

  /** The render tick of the frame (fractional): a build's time fills by it, between two snapshots. */
  setTick(tick: number): void {
    this.tick = tick;
  }

  /**
   * Every frame, after `setTick` (#872): the own `build_paid` among `events` move the builds they
   * paid (the charges fly in, pop, run into the icon) by their age at the render tick; `groupAt`:
   * where the own group standing in a node is drawn. Nothing moves with "less motion".
   */
  setPayments(
    events: readonly EventMsg[],
    tickHz: number,
    groupAt: (node: number) => Point | null,
  ): void {
    this.tickHz = tickHz;
    this.groupAt = groupAt;
    this.payLog.read(events);
    this.paying.clear();
    if (reducedMotion()) return;
    for (const payment of this.payLog.recent(this.tick, tickHz, PAY_HORIZON_MS)) {
      const slot = this.buildings[payment.node]?.[payment.kind];
      if (slot === undefined || slot.build === null) continue;
      const list = this.paying.get(slot);
      if (list === undefined) this.paying.set(slot, [payment]);
      else list.push(payment);
    }
  }

  destroy(): void {
    for (const place of this.places) place.destroy();
    for (const city of this.cities) city.destroy({ children: true });
    this.yardLayer.destroy({ children: true });
    this.flightLayer.destroy({ children: true });
  }

  // --- Drawing ------------------------------------------------------------------------------

  private stateOf(
    node: NodeView,
    city: { garrison: number; paused: boolean; occupied: boolean },
    rules: {
      unitTicks: number | null;
      buildings: BuildingRules | null;
      queueMax: number | null;
      provinceWarehouse: number;
    },
    walks: readonly boolean[] = [],
  ): CityState {
    const { unitTicks, buildings, provinceWarehouse } = rules;
    // DEC-41, item 13: an own province has a warehouse of `provinceWarehouse` places (0: none). Any
    // other province shows no stock.
    const province = this.map.nodes[node.id]?.kind === 'province';
    const provinceStock = province && node.owner === this.me && provinceWarehouse > 0;
    const building = node.building;
    const own = node.owner === this.me;
    // The builds are drawn wherever the snapshot carries them: a live view carries only the own
    // ones (AGENTS.md 4.4), the full view of a replay those of both players (#905).
    const barracksBuild: BuildingBuild | null =
      building?.kind === 'barracks' && buildings !== null
        ? {
            owed: building.owed,
            price: buildings.barracks.charges,
            doneTick: building.done_tick,
            total: buildings.barracks.ticks,
          }
        : null;
    const factoryBuild: BuildingBuild | null =
      node.factory_build !== null
        ? {
            owed: node.factory_build.owed,
            price: buildings?.factory.charges ?? null,
            doneTick: node.factory_build.done_tick,
            total: buildings?.factory.ticks ?? 0,
          }
        : null;
    // Free slots are shown where a unit can be queued: an own city (the view carries its queue), with
    // the barracks when the city development is on (DEC-26, the same test as the city menu).
    const recruits =
      own && node.recruit_queue !== null && (buildings === null || node.has_barracks === true);
    return {
      owner: node.owner,
      capacity: node.capacity,
      garrison: own ? city.garrison : 0,
      occupied: city.occupied,
      // The server sends a warehouse only where it may be seen: an own node at any `detail`
      // (DEC-35, detail 3) or a node where an own group stands.
      warehouse: province && !provinceStock ? null : node.warehouse,
      queue: node.recruit_queue,
      progress: node.recruit_progress ?? 0,
      unitTicks,
      waiting: node.recruit_waiting === true,
      paused: city.paused,
      queueMax: recruits ? (rules.queueMax ?? 0) : 0,
      // An own city knows its warehouse capacity (the capacity of the node, DEC-22); a foreign one
      // shows only its charges.
      warehouseCap: provinceStock
        ? provinceWarehouse
        : (node.warehouse_cap ?? (buildings === null ? node.capacity : null)),
      buildings: {
        // The server sends these only where they may be seen (DEC-31: an enemy's next to an own node).
        barracks: {
          built: showsBarracks(node.has_barracks, buildings !== null),
          cost: buildings?.barracks.charges ?? 0,
          build: barracksBuild,
          known: node.has_barracks !== null && buildings !== null,
        },
        factory: {
          built: node.factory === true,
          cost: buildings?.factory.charges ?? 0,
          build: factoryBuild,
          known: node.factory !== null,
        },
      },
      walks,
    };
  }

  private kindOf(owner: PlayerId | null): CityKind {
    return owner === null ? 'neutral' : sideOf(this.me, owner);
  }

  /** The colour of a city of `owner` (DEC-49); nobody's has no colour of a player. */
  private colorOf(owner: PlayerId | null): number | undefined {
    return owner === null ? undefined : this.colours[owner];
  }

  /** The body of city `id`. */
  private drawBody(id: number, state: CityState): void {
    const node = this.map.nodes[id];
    const body = this.bodies[id];
    if (node === undefined || body === undefined) return;
    const kind = this.kindOf(state.owner);
    const spec =
      node.kind === 'province'
        ? provinceBodySpec(kind, state.occupied, this.colorOf(state.owner))
        : cityBodySpec(
            kind,
            this.radii[id] ?? NODE_RADIUS,
            node.capital_of !== null,
            state.occupied,
            this.colorOf(state.owner),
          );
    const old = body.spec;
    // A capture cross-fades the colour; units coming or going swap the plate at once.
    if (
      this.warm &&
      old !== null &&
      old.key !== spec.key &&
      !reducedMotion() &&
      ownerPart(old.key) !== ownerPart(spec.key)
    ) {
      this.crossFade(id, body, old);
    }
    body.set(spec);
  }

  /**
   * A captured city: its old body stays on top of the new one and fades out, so the colour flows
   * from one owner to the other instead of flipping (#508).
   */
  private crossFade(id: number, body: BakedSprite, old: NonNullable<BakedSprite['spec']>): void {
    const city = this.cities[id];
    if (city === undefined) return;
    const ghost = this.sprites.sprite(old);
    ghost.position.set(body.x, body.y);
    city.addChildAt(ghost, city.getChildIndex(body) + 1);
    const tween = new EaseTween(1, BODY_FADE_MS);
    tween.setTarget(0);
    this.fading.push({ sprite: ghost, tween });
  }

  /**
   * Once per frame, by `dtMs` of real time: fades the replaced bodies out, moves the
   * builds by the render tick, plays the end of a build and eases the recruits' fill.
   */
  advance(dtMs: number): void {
    for (let i = this.fading.length - 1; i >= 0; i--) {
      const item = this.fading[i];
      if (item === undefined) continue;
      if (item.sprite.destroyed) {
        this.fading.splice(i, 1);
        continue;
      }
      item.sprite.alpha = item.tween.step(dtMs);
      if (!item.tween.active) {
        item.sprite.destroy({ children: true });
        this.fading.splice(i, 1);
      }
    }
    for (const slot of this.moving) {
      if (slot.root.destroyed) {
        this.moving.delete(slot);
        continue;
      }
      this.stepInk(slot, dtMs);
      this.stepDone(slot, dtMs);
      this.stepStop(slot, dtMs);
      if (slot.build !== null) this.showBuild(slot, slot.build);
      else if (!this.lingers(slot)) this.moving.delete(slot);
    }
    this.drawFlights();
    for (const id of this.stirring) {
      if (!this.stepPiece(id, dtMs)) this.stirring.delete(id);
    }
  }

  /**
   * One frame of the barracks' foundation (#1005): it comes or goes, the fill of the
   * unit under way, a made unit leaving its socket. Returns whether anything still moves.
   */
  private stepPiece(id: number, dtMs: number): boolean {
    const piece = this.pieces[id];
    const state = this.states[id];
    if (piece === null || piece === undefined || state === null || state === undefined) {
      return false;
    }
    if (piece.view.root.destroyed) return false;
    let moving = false;
    if (piece.on !== piece.target) {
      const step = dtMs / FOUNDATION.fadeMs;
      piece.on =
        piece.target > piece.on
          ? Math.min(piece.target, piece.on + step)
          : Math.max(piece.target, piece.on - step);
      moving = piece.on !== piece.target;
    }
    this.seatPiece(id, piece);
    if (piece.view.stepShare(dtMs)) moving = true;
    const recruit = this.recruits.get(id) ?? null;
    const show =
      recruit === null
        ? null
        : recruitShow(eventAge(recruit.tick, this.tick, this.tickHz), recruit.walks);
    piece.view.setSlide(show?.slide ?? 0);
    // The made unit drops into the viewer's own garrison: the figure counts it when it lands.
    const own = this.kindOf(state.owner) === 'you' && state.capacity !== null;
    const held = show !== null && show.drop !== null && own;
    if (held !== piece.held) {
      piece.held = held;
      this.showPlace(id);
    }
    const k = captionScale(this.cameraScale);
    const at = this.yardPoint(id, this.buildings[id]?.barracks.at ?? { x: 0, y: 0 });
    const node = this.map.nodes[id] ?? at;
    piece.view.showDrop(
      this.yardLayer.visible ? show : null,
      { x: at.x - node.x, y: at.y - node.y },
      foundationScale(BUILDING.size) * k,
      own ? edgeRadius(this.radiusOf(id), this.cameraScale) * k : null,
    );
    return moving || recruit !== null;
  }

  /** Puts the foundation under the barracks, as much of it as is there now. */
  private seatPiece(id: number, piece: Piece): void {
    const at = this.buildings[id]?.barracks.at;
    const root = piece.view.root;
    if (at !== undefined) root.position.set(at.x, at.y);
    root.scale.set(foundationScale(BUILDING.size));
    root.alpha = easeEngrave(piece.on);
    root.visible = piece.on > 0;
    if (piece.on > 0) this.showing.add(id);
    else this.showing.delete(id);
  }

  private set(id: number, state: CityState): void {
    this.states[id] = state;
    const selected = this.selected === id;
    const key = `${stateKey(state)}|${String(selected)}`;
    if (this.keys[id] === key) return;
    this.keys[id] = key;
    const node = this.map.nodes[id];
    if (node === undefined) return;

    const capital = node.capital_of !== null;
    const province = node.kind === 'province';
    const radius = province
      ? PROVINCE.radius
      : state.capacity === null
        ? capital
          ? CAPITAL_RADIUS
          : NODE_RADIUS
        : cityRadius(state.capacity);
    if (this.radii[id] !== radius) {
      this.radii[id] = radius;
      this.placeYard(id);
    }
    this.drawBody(id, state);

    this.placeBuildings(id, state);
    this.drawRecruits(id, state, selected);
  }

  /** Units in the recruit queue the map shows (none without the recruit rules). */
  private queueOf(state: CityState): number {
    return state.unitTicks === null ? 0 : Math.max(0, state.queue ?? 0);
  }

  /** The barracks stands on its foundation: the city recruits, or it is selected and may recruit. */
  private recruiting(id: number, state: CityState): boolean {
    return foundationOn(this.queueOf(state), this.selected === id, state.queueMax);
  }

  /**
   * The buildings the snapshot gives a city: built, or being built (nobody's city has any); a city
   * that recruits shows its barracks (it stands on its foundation) even where the rules draw none.
   */
  private kindsOf(id: number, state: CityState): BuildingKind[] {
    if (state.owner === null) return [];
    return BUILDING_KINDS.filter((kind) => {
      const b = state.buildings[kind];
      return b.built || b.build !== null || (kind === 'barracks' && this.recruiting(id, state));
    });
  }

  /**
   * The buildings of a city: the barracks and the factory as the menu's icons at the ends of its
   * name, standing (the side's colour) or being built (`BuildView`). A captured city's icons
   * cross-fade to the new owner with its body; a build a capture stops goes grey and sinks.
   */
  private placeBuildings(id: number, state: CityState): void {
    const slots = this.buildings[id];
    if (slots === undefined) return;
    const kinds = this.kindsOf(id, state);
    // Without a name one building alone stands in the middle: the seats follow what is there.
    this.sitDown(id, kinds);
    const seats = this.seats[id];
    if (seats === undefined) return;
    const enemy = this.kindOf(state.owner) === 'enemy';
    const color = this.colours[enemy ? otherPlayer(this.me) : this.me];
    // What changes before the eyes of the player; the first picture and a jump show the state at once.
    const live = this.warm && !this.jumped;
    for (const kind of BUILDING_KINDS) {
      const slot = slots[kind];
      const { build, known } = state.buildings[kind];
      const wasBuilding = slot.build !== null;
      const captured = slot.owner !== state.owner;
      slot.owner = state.owner;
      const shown = kinds.includes(kind);
      slot.root.visible = shown && build === null;
      if (!shown) {
        slot.build = null;
        // Only a capture stops a build: it goes with its city.
        const stops = wasBuilding && captured && live;
        if (captured || slot.stopMs === null) this.settleSlot(slot);
        if (stops && slot.work !== null) {
          slot.stopMs = 0;
          slot.work.root.visible = true;
          this.moving.add(slot);
        }
        slot.builtKey = null;
        // The view says there is none (not "unknown"): when it turns on, the icon inks in (#972).
        slot.off = known && state.owner !== null ? state.owner : null;
        if (!this.lingers(slot)) this.moving.delete(slot);
        continue;
      }
      slot.color = color;
      if (build !== null) {
        this.settleSlot(slot);
        slot.build = build;
        slot.builtKey = null;
        slot.off = null;
        this.placeWork(id, state, kind);
        this.moving.add(slot);
        continue;
      }
      slot.build = null;
      slot.at = standAt(kind, seats[kind], BUILDING.size);
      slot.root.position.set(slot.at.x, slot.at.y);
      const key = `${String(color)}:${enemy ? 'e' : 'o'}`;
      if (slot.builtKey !== null && slot.builtKey !== key && this.warm && !reducedMotion()) {
        this.ghostIcon(id, slot);
      }
      slot.builtKey = key;
      slot.back.set(buildingSpec(kind, color, enemy));
      if (wasBuilding && !captured && live) {
        // The last stroke (#1078): the flash and the burst, and four corner ticks for 3 s (#972, V12);
        // under "less motion" the building stands at once and the ticks stand still.
        this.settleSlot(slot);
        slot.doneMs = 0;
        slot.tickKey = '';
        this.moving.add(slot);
      } else if (wasBuilding || captured || slot.stopMs !== null) {
        this.settleSlot(slot);
      } else if (enemy && slot.off === state.owner && live && !reducedMotion()) {
        // The view turned an enemy building on (DEC-31): a quiet ink-in, nothing else (#972).
        slot.ink = new EaseTween(0, BUILD_WORK.inkInMs);
        slot.ink.setTarget(1);
        slot.root.alpha = 0;
        this.moving.add(slot);
      }
      slot.off = null;
      this.stepDone(slot, 0);
      if (!this.lingers(slot)) this.moving.delete(slot);
    }
  }

  /** Where the build of a building of city `id` stands and its charges hang (nothing without a build). */
  private placeWork(id: number, state: CityState, kind: BuildingKind): void {
    const slot = this.buildings[id]?.[kind];
    const seats = this.seats[id];
    const yard = this.yards[id];
    if (slot === undefined || seats === undefined || yard === undefined) return;
    const { build } = slot;
    if (build === null) return;
    slot.at = standAt(kind, seats[kind], BUILD_WORK.size);
    const costs = {
      barracks: state.buildings.barracks.cost,
      factory: state.buildings.factory.cost,
    };
    costs[kind] = buildProgress(build.owed, build.price, null, 0, 0).cost;
    slot.row = chargeRow(kind, seats, costs, this.storeRow(id, state));
    slot.work ??= new BuildView(yard, kind, this.screenSprites);
    slot.work.place(seats[kind], slot.at, slot.row);
    this.showBuild(slot, build);
  }

  /** The store row of a city in the px of its yard. */
  private storeRow(id: number, state: CityState): StoreRow {
    if (state.warehouse === null) return { reach: 0, foot: Number.NEGATIVE_INFINITY };
    const h = storeSize(this.cameraScale);
    const last = storeRow(state.warehouseCap ?? state.warehouse, h).pop();
    const row = this.places[id]?.charge(0) ?? null;
    if (last === undefined || row === null) return { reach: 0, foot: Number.NEGATIVE_INFINITY };
    return { reach: last + h, foot: row.y + h - this.captionPx(id) };
  }

  /** The old look of an icon whose city changed hands stays over the new one, then fades with the body. */
  private ghostIcon(id: number, slot: BuildingSlot): void {
    const yard = this.yards[id];
    const back = slot.back.spec;
    if (yard === undefined || back === null) return;
    const ghost = new Container({ label: `building-ghost-${slot.kind}` });
    ghost.position.copyFrom(slot.root.position);
    ghost.scale.copyFrom(slot.root.scale);
    ghost.addChild(this.screenSprites.sprite(back));
    yard.addChildAt(ghost, yard.getChildIndex(slot.root) + 1);
    const tween = new EaseTween(1, BODY_FADE_MS);
    tween.setTarget(0);
    this.fading.push({ sprite: ghost, tween });
  }

  /**
   * A build at the render tick: its charges over the roof while any is owed, then the hammer. While a
   * payment moves (#872), the charges still in the air stay owed, the landed ones pop and, paid in
   * full, run into the building as the hammer comes.
   */
  private showBuild(slot: BuildingSlot, build: BuildingBuild): void {
    const told = buildProgress(build.owed, build.price, build.doneTick, build.total, this.tick);
    const payments = this.paying.get(slot);
    const pay =
      payments === undefined
        ? null
        : payShow(payments, told.cost, this.tick, this.baseTick, this.tickHz);
    slot.pay = pay;
    const hidden = pay?.hidden ?? 0;
    const reduced = reducedMotion();
    const working = told.running && hidden === 0;
    slot.work?.show({
      color: slot.color,
      paid: Math.max(0, told.paid - hidden),
      due: told.paid < told.cost ? told.paid : null,
      dueAlpha: dueAlpha(this.tick, this.tickHz, reduced),
      pops: pay?.pops ?? null,
      strike: working ? strikeShow(told.time, strokesOf(build.total, this.tickHz), reduced) : null,
      run: pay?.run ?? 1,
    });
  }

  /**
   * The charges in the air (#872): each from its place in the warehouse row, or from the own group
   * standing in the city, to its lozenge over the roof, along an arc up (the plan ribbon's
   * flight language, #851), going from the warehouse size to the row's.
   */
  private drawFlights(): void {
    let used = 0;
    const live = new Set<string>();
    const k = captionScale(this.cameraScale);
    for (const slot of this.yardLayer.visible ? this.paying.keys() : []) {
      const pay = slot.pay;
      const city = this.map.nodes[slot.node];
      if (pay === null || city === undefined || pay.flights.length === 0) continue;
      for (const flight of pay.flights) {
        const key = `${String(flight.payment.tick)}:${String(slot.node)}:${slot.kind}:${String(flight.k)}`;
        live.add(key);
        let from = this.flightFrom.get(key);
        if (from === undefined) {
          const stock = this.states[slot.node]?.warehouse ?? 0;
          const at =
            (flight.from === 'warehouse'
              ? this.warehouseSlot(slot.node, stock + flight.behind)
              : this.groupAt(slot.node)) ?? city;
          from = { x: at.x, y: at.y };
          this.flightFrom.set(key, from);
        }
        const slotAt = slot.row[flight.j];
        if (slotAt === undefined) continue;
        const p = this.yardPoint(slot.node, slotAt);
        const q = flight.q;
        const x = from.x + (p.x - from.x) * q;
        const y = from.y + (p.y - from.y) * q - Math.sin(q * Math.PI) * BUILD_PAY.lift;
        let sprite = this.flightSprites[used];
        if (sprite === undefined) {
          sprite = this.flightLayer.addChild(this.sprites.sprite());
          this.flightSprites.push(sprite);
        }
        used++;
        sprite.set(flyingSpec(slot.color));
        sprite.position.set(x, y);
        sprite.scale.set((1 + (FLYING.landed * k - 1) * q) / FLYING.baked);
        sprite.visible = true;
      }
    }
    for (let i = used; i < this.flightSprites.length; i++) {
      const sprite = this.flightSprites[i];
      if (sprite !== undefined) sprite.visible = false;
    }
    for (const key of this.flightFrom.keys()) if (!live.has(key)) this.flightFrom.delete(key);
  }

  /** Something of a finish, a stop or an ink-in still moves. */
  private lingers(slot: BuildingSlot): boolean {
    return slot.doneMs !== null || slot.stopMs !== null || slot.ink !== null;
  }

  /** Whatever of a building was ending is over: it shows the state of the snapshot. */
  private settleSlot(slot: BuildingSlot): void {
    slot.doneMs = null;
    slot.stopMs = null;
    slot.ink = null;
    slot.root.alpha = 1;
    slot.root.scale.set(1);
    slot.ticks.visible = false;
    if (slot.build === null) {
      slot.root.position.set(slot.at.x, slot.at.y);
      slot.work?.hide();
    }
  }

  /**
   * The finish of a build, `dtMs` further on: the building goes back to its size under the flash and
   * the burst of the last stroke, the corner ticks (#972) stand round it and fade.
   */
  private stepDone(slot: BuildingSlot, dtMs: number): void {
    if (slot.doneMs === null) return;
    slot.doneMs += dtMs;
    const reduced = reducedMotion();
    const show = finishShow(slot.doneMs, reduced);
    const size = show?.size ?? BUILDING.size;
    const seat = this.seats[slot.node]?.[slot.kind];
    const at = seat === undefined ? slot.at : standAt(slot.kind, seat, size);
    slot.root.position.set(at.x, at.y);
    slot.root.scale.set(size / BUILDING.size);
    if (show === null) slot.work?.hide();
    else slot.work?.finish(at, show);
    const ticks = buildTicksShow(slot.doneMs, reduced);
    slot.ticks.visible = ticks !== null;
    if (ticks === null) {
      slot.doneMs = null;
      return;
    }
    // The ticks stand round the building at its usual size: they never reach further over the name.
    slot.ticks.position.set(slot.at.x, slot.at.y);
    const key = `${ticks.alpha.toFixed(3)}:${ticks.grow.toFixed(3)}`;
    if (key === slot.tickKey) return;
    slot.tickKey = key;
    drawBuildTicks(slot.ticks, BUILDING.size, ticks);
  }

  /** A build a capture stopped, `dtMs` further on: without its colour it sinks and fades. */
  private stepStop(slot: BuildingSlot, dtMs: number): void {
    if (slot.stopMs === null) return;
    slot.stopMs += dtMs;
    const show = stopShow(slot.stopMs, reducedMotion());
    if (show === null) {
      slot.stopMs = null;
      slot.work?.hide();
      return;
    }
    slot.work?.stop(show.alpha, show.sink);
  }

  /** The quiet ink-in of an enemy building the view turned on (#972), `dtMs` further on. */
  private stepInk(slot: BuildingSlot, dtMs: number): void {
    const ink = slot.ink;
    if (ink === null) return;
    slot.root.alpha = ink.step(dtMs);
    if (!ink.active) {
      slot.ink = null;
      slot.root.alpha = 1;
    }
  }

  /**
   * The recruit queue of a city (#1005, D2 "Foundation"): while the city recruits (or, selected,
   * may recruit) its barracks stands on a foundation of `queue_max` sockets, the unit under way
   * sweeping its socket in the owner's colour, the units ordered hatched, the rest dark recesses
   * (dashed free slots when selected); with no room, or a fight in the city, the rim turns amber and
   * pulses. The CP marks of the queued walks to the rally point stand in a row under it (#930, W4).
   * All from the snapshot and the rules.
   */
  private drawRecruits(id: number, state: CityState, selected: boolean): void {
    const on = this.recruiting(id, state);
    const [city, yard] = [this.cities[id], this.yards[id]];
    const barracks = this.buildings[id]?.barracks;
    let piece = this.pieces[id] ?? null;
    if (!on && piece === null) return;
    if (city === undefined || yard === undefined || barracks === undefined) return;
    const count = this.queueOf(state);
    const sockets = socketCount({ count, sockets: state.queueMax });
    if (piece === null) {
      const view = new FoundationView(
        yard,
        yard.getChildIndex(barracks.root),
        city,
        this.screenSprites,
      );
      piece = { view, on: 0, target: 0, held: false };
      this.pieces[id] = piece;
    }
    if (on) {
      piece.view.show(
        {
          kinds: socketKinds({
            count,
            progress: state.progress,
            unitTicks: state.unitTicks ?? 0,
            waiting: state.waiting,
            sockets,
            selected,
          }),
          share: activeShare({
            progress: state.progress,
            unitTicks: state.unitTicks ?? 0,
            waiting: state.waiting,
          }),
          alert: foundationAlert(count, state.waiting, state.paused),
          color: this.colorOf(state.owner) ?? YOU,
          walks: state.walks,
        },
        !this.warm || reducedMotion(),
      );
    }
    if (foundationAlert(count, state.waiting, state.paused)) this.alerting.add(id);
    else this.alerting.delete(id);
    piece.target = on ? 1 : 0;
    // The first snapshot and "less motion" show it at once.
    if (!this.warm || reducedMotion()) piece.on = piece.target;
    this.seatPiece(id, piece);
    this.stirring.add(id);
  }
}

/** A city with a store in it, for what must not move with the snapshot. */
const NOMINAL_PLACE: PlaceLook = {
  kind: 'city',
  side: 'own',
  radius: NODE_RADIUS,
  capacity: 0,
  units: null,
  span: null,
  helmet: false,
  color: 0,
  stock: 0,
  room: 1,
  short: false,
  vp: 0,
  ground: 0,
  over: null,
  hunger: null,
  fighting: false,
};

const NO_LINE_UPS: Pick<Staged, 'busy' | 'inside'> = { busy: new Set(), inside: new Set() };

/** The part of a body's key that names its owner and look, without the plate of units standing there. */
function ownerPart(key: string): string {
  return key.replace(/:o$/, ':');
}
