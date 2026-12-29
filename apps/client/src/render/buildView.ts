import { Container } from 'pixi.js';
import { LOZENGE, BUILD_PAY, BUILD_WORK } from './style.ts';
import type { BakeSpec, BakedSprite, SpriteCache } from './bake.ts';
import type { Point } from './camera.ts';
import { strikeAt, type BuildingKind, type BuildingSeat } from './buildingLayout.ts';
import {
  buildFrontSpec,
  dueSpec,
  finishBurstSpec,
  HAMMER_BAKED,
  hammerSpec,
  risingSpec,
  SPARKS,
  strikeSparksSpec,
  waitingSpec,
  wallSpec,
} from './buildShapes.ts';
import { hammerAngle, wallHeight, type FinishShow, type StrikeShow } from './buildWork.ts';
import { chargeSpec, owedSpec } from './pieceShapes.ts';
import { easeSettle, ENGRAVED } from '../theme/tokens.ts';
import { BUILDING } from './style.ts';

/** A charge over the roof as a share of one of the store row, and the size it is baked at: the largest it is drawn. */
const CHARGE = BUILD_WORK.charges.side / LOZENGE.fill;
const BAKED = CHARGE * (1 + BUILD_PAY.pop);

/** The scale of a charge flying to a build, at `k` of a store lozenge: baked at the size it pops to. */
export const flyingSpec = (color: number): BakeSpec => chargeSpec(color, BAKED);
export const FLYING = { baked: BAKED, landed: CHARGE } as const;

/** What a build shows at a moment. */
export interface BuildLook {
  /** The owner's colour. */
  readonly color: number;
  /** The charges paid that have landed, and the one due next (`null`: none is waited for). */
  readonly paid: number;
  readonly due: number | null;
  readonly dueAlpha: number;
  /** The scale of the lozenges that just landed, by index. */
  readonly pops: ReadonlyMap<number, number> | null;
  /** The hammer at work; `null`: charges are owed. */
  readonly strike: StrikeShow | null;
  /** 0..1 of the run of the paid charges into the building (1: over). */
  readonly run: number;
}

/** The specs of one building in one colour, made when the colour changes. */
interface Specs {
  readonly color: number;
  readonly rising: BakeSpec;
  readonly wall: BakeSpec;
  readonly paid: BakeSpec;
  readonly owed: BakeSpec;
}

/**
 * The sprites of one build (#1078, C "Hammer"): the building with its wall, the charges over its roof,
 * the hammer and the sparks. Made for the first build of a building of a city and kept: every frame
 * only moves, turns, crops and fades baked sprites. It lives in the yard of its city (css px).
 */
export class BuildView {
  readonly root: Container;
  /** The building at work, at the middle of its box. */
  private readonly house = new Container({ label: 'house' });
  private readonly ground: BakedSprite;
  /** The ivory line at the top of the wall: the solid in ivory a little higher than the wall over it. */
  private readonly head: BakedSprite;
  private readonly wall: BakedSprite;
  private readonly front: BakedSprite;
  private readonly charges = new Container({ label: 'charges' });
  private readonly dot: BakedSprite;
  private readonly sparks: BakedSprite;
  private readonly hammer: BakedSprite;
  private readonly burst: BakedSprite;
  private specs: Specs | null = null;
  private last: BuildLook | null = null;
  private row: readonly Point[] = [];
  private dir: -1 | 1 = 1;

  constructor(
    yard: Container,
    private readonly kind: BuildingKind,
    private readonly sprites: SpriteCache,
  ) {
    this.root = yard.addChild(new Container({ label: `build-${kind}`, visible: false }));
    this.root.addChild(this.house);
    this.ground = this.house.addChild(sprites.sprite());
    this.head = this.house.addChild(sprites.sprite(wallSpec(kind, ENGRAVED.ink)));
    this.wall = this.house.addChild(sprites.sprite());
    this.front = this.house.addChild(sprites.sprite(buildFrontSpec(kind)));
    this.root.addChild(this.charges);
    this.dot = this.root.addChild(sprites.sprite(dueSpec(BAKED)));
    this.sparks = this.root.addChild(sprites.sprite(strikeSparksSpec()));
    this.hammer = this.root.addChild(sprites.sprite(hammerSpec()));
    this.hammer.label = 'hammer';
    this.sparks.label = 'sparks';
    this.dot.label = 'due';
    this.burst = this.root.addChild(sprites.sprite(finishBurstSpec()));
    this.burst.label = 'burst';
  }

  /** Puts the build in its seat: the middle of the building and its row of charges. */
  place(seat: BuildingSeat, at: Point, row: readonly Point[]): void {
    this.dir = seat.dir;
    this.row = row;
    this.house.position.set(at.x, at.y);
    const hit = strikeAt(this.kind, seat, at);
    this.sparks.position.set(hit.x, hit.y);
    const { hand } = BUILD_WORK.hammer;
    this.hammer.position.set(hit.x + seat.dir * hand.x, hit.y - hand.y);
    this.hammer.scale.set(seat.dir / HAMMER_BAKED, 1 / HAMMER_BAKED);
  }

  show(look: BuildLook): void {
    this.last = look;
    const { strike, run } = look;
    const specs = this.specsOf(look.color);
    this.root.visible = true;
    this.root.alpha = 1;
    this.root.y = 0;
    this.house.scale.set(1);
    this.ground.visible = true;
    this.ground.set(strike === null ? waitingSpecs[this.kind] : specs.rising);
    this.front.visible = strike !== null;
    this.wall.set(specs.wall);
    this.raise(strike?.laid ?? 0);
    this.hammer.visible = strike !== null;
    this.sparks.visible = strike !== null && strike.sparks !== null;
    this.burst.visible = false;
    if (strike !== null) {
      this.hammer.rotation = this.dir * hammerAngle(strike.lift);
      this.hammer.alpha = run;
      if (strike.sparks !== null) {
        this.sparks.scale.set(SPARKS.from + (SPARKS.to - SPARKS.from) * strike.sparks);
        this.sparks.alpha = 1 - strike.sparks;
      }
    }
    this.showCharges(look, specs);
  }

  /** The wall up to the share `laid` of the building and the ivory line at its top. */
  private raise(laid: number): void {
    const k = BUILD_WORK.size / BUILDING.box;
    const height = wallHeight(this.kind, laid) * k;
    const line = (BUILD_WORK.head * k) / 2;
    this.wall.visible = laid > 0;
    this.head.visible = laid > 0 && laid < 1;
    this.head.alpha = 1;
    this.wall.cropBottom(laid < 1 ? Math.max(0, height - line) : null);
    this.head.cropBottom(height + line);
  }

  private showCharges(look: BuildLook, specs: Specs): void {
    const { strike, run, paid, due } = look;
    const on = strike === null || run < 1;
    this.charges.visible = on;
    const at = due === null ? undefined : this.row[due];
    this.dot.visible = strike === null && at !== undefined;
    if (at !== undefined) {
      this.dot.position.set(at.x, at.y);
      this.dot.scale.set(CHARGE / BAKED);
      this.dot.alpha = look.dueAlpha;
    }
    if (!on) return;
    while (this.charges.children.length < this.row.length)
      this.charges.addChild(this.sprites.sprite());
    const into = strike === null ? 0 : run;
    this.charges.alpha = 1 - into;
    this.charges.children.forEach((child, j) => {
      const sprite = child as BakedSprite;
      const p = this.row[j];
      sprite.visible = p !== undefined;
      if (p === undefined) return;
      sprite.set(strike !== null || j < paid ? specs.paid : specs.owed);
      sprite.position.set(p.x + (this.house.x - p.x) * into, p.y + (this.house.y - p.y) * into);
      const pop = look.pops?.get(j) ?? 1;
      sprite.scale.set((pop * (1 - BUILD_PAY.run.shrink * into) * CHARGE) / BAKED);
    });
  }

  /** The finish over the building that stands at `at` now: the ivory flash and the burst of the last stroke. */
  finish(at: Point, show: FinishShow): void {
    this.root.visible = true;
    this.root.alpha = 1;
    this.root.y = 0;
    for (const part of [this.ground, this.wall, this.front, this.charges, this.dot])
      part.visible = false;
    this.hammer.visible = false;
    this.sparks.visible = false;
    this.house.position.set(at.x, at.y);
    this.house.scale.set(show.size / BUILD_WORK.size);
    this.head.visible = show.flash > 0;
    this.head.cropBottom(null);
    this.head.alpha = show.flash;
    this.burst.visible = show.burst !== null;
    if (show.burst !== null) {
      this.burst.position.set(at.x, at.y);
      this.burst.scale.set(SPARKS.from + (SPARKS.to - SPARKS.from) * easeSettle(show.burst));
      this.burst.alpha = 1 - show.burst;
    }
  }

  /** A stopped build as it was, without its colour, `alpha` of it left and `sink` px lower. */
  stop(alpha: number, sink: number): void {
    const { color } = BUILD_WORK.stop;
    if (this.last !== null && this.last.color !== color) this.show({ ...this.last, color });
    this.root.alpha = alpha;
    this.root.y = sink;
  }

  hide(): void {
    this.root.visible = false;
  }

  private specsOf(color: number): Specs {
    if (this.specs?.color === color) return this.specs;
    this.specs = {
      color,
      rising: risingSpec(this.kind, color),
      wall: wallSpec(this.kind, color),
      paid: owedSpec(true, color, BAKED),
      owed: owedSpec(false, color, BAKED),
    };
    return this.specs;
  }
}

const waitingSpecs: Readonly<Record<BuildingKind, BakeSpec>> = {
  barracks: waitingSpec('barracks'),
  factory: waitingSpec('factory'),
};
