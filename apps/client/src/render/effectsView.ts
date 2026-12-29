import { Container, Graphics, GraphicsContext } from 'pixi.js';
import type { EventMsg, MapFile, PlayerId } from '../protocol.gen.ts';
import type { RenderFrame } from '../net/interpolate.ts';
import { cityLight } from './captureLayout.ts';
import type { Flood } from './mapView.ts';
import {
  bounceInfo,
  homeChevronShape,
  homeChevrons,
  captureInfo,
  FLAG_MS,
  effectProgress,
  flagLook,
  type BounceInfo,
  type CaptureInfo,
} from './effectsLayout.ts';
import type { MapLayers } from './layers.ts';
import type { Story } from './lineStory.ts';
import { nodePoint, type TokenSpot } from './layout.ts';
import { ringRadius } from './cityLayout.ts';
import { reducedMotion } from './motion.ts';
import {
  BOUNCE_HOME,
  CAPTURE,
  CASING,
  INK,
  WARN,
  ownerColor,
  sideColours,
  type PlayerColours,
} from './style.ts';

/** Flags of captures drawn at once. */
const MAX_FLAGS = 4;

/**
 * Effects of events on the map (ui-style 9.9, U8): the amber chevrons running ahead of an own group
 * bounced home (Chevrons home, #851), and the ring and the flag of a captured city (#819; the new owner's
 * band floods the area in `MapView`), Engraved: no glow, every coloured line on a dark casing. The fights
 * are `LineView`'s. With "less motion" the ring is left out and the chevrons stand. Events come from the
 * server (`fight_group`, `node_captured`); nothing is guessed: the enemy's bounces are not sent, so
 * none is drawn.
 *
 * `update` runs every frame with the render tick; the effects are a function of the tick, so a
 * paused or frozen scene shows them in the state of that tick. `destroy()` releases everything.
 */
export class EffectsView {
  private readonly layer = new Container({ label: 'effects' });
  /** The ring leaving a captured city (#819, Engraved #856). */
  private readonly rings = new Graphics({ label: 'capture-rings' });
  private ringsDrawn = false;
  private cameraScale = 1;
  /** The chevrons of bounces going home (Chevrons home, #851). */
  private readonly arrows = new Graphics({ label: 'bounce-home' });
  /** The flag over a captured city, one drawing per owner, pooled. */
  private readonly flags: Graphics[] = [];
  private readonly flagContext: readonly [GraphicsContext, GraphicsContext];
  private captures: CaptureInfo[] = [];
  /** The captures whose winner had to walk in first (#1077): when the city changed hands on the picture. */
  private readonly flips = new Map<string, number>();
  private bounces: BounceInfo[] = [];
  /** Where each bounced group goes home to (the node it left), found on its first frame on the road. */
  private readonly homeOf = new Map<string, number>();
  /** Bounces whose group got home (or was lost): their chevrons are over. */
  private readonly homeDone = new Set<string>();
  private eventsSeen: readonly EventMsg[] | null = null;
  private eventCount = -1;

  constructor(
    private readonly map: MapFile,
    layers: MapLayers,
    me: PlayerId,
    /** Radius of a city now (`CityView.radiusOf`). */
    private readonly radiusOf: (node: number) => number,
    /** The colours of the players by id (DEC-49); today's look by default. */
    private readonly colours: PlayerColours = sideColours(me),
  ) {
    this.layer.addChild(this.rings, this.arrows);
    this.flagContext = [
      flagContext(ownerColor(this.colours, 0)),
      flagContext(ownerColor(this.colours, 1)),
    ];
    layers.layer.effects.addChild(this.layer);
  }

  /** Camera scale (CSS px per world unit): the marks keep their size on screen from far out. */
  setCameraScale(scale: number): void {
    if (scale > 0) this.cameraScale = scale;
  }

  update(
    frame: RenderFrame,
    events: readonly EventMsg[],
    spots: ReadonlyMap<string, TokenSpot>,
    tickHz: number,
    /** The captures under way (`MapView.captures`): their light at the city. */
    floods: readonly Flood[] = [],
    /** The fights being told (`LineTeller.stories`): the end of one may still be played out. */
    stories: readonly Story[] = [],
  ): void {
    this.readEvents(events);
    for (const story of stories)
      if (story.flip !== null) this.flips.set(flipKey(story.node, story.endTick), story.flip);
    // Effects keep their size on the screen when the map is zoomed out; zoomed in they grow with it.
    const scale = Math.max(1, 1 / this.cameraScale);
    this.captureRings(floods, scale);
    this.drawFlags(frame.tick + (frame.over ?? 0), tickHz, scale);
    this.drawBounces(frame, spots, tickHz, reducedMotion());
  }

  destroy(): void {
    this.arrows.destroy();
    this.layer.destroy({ children: true });
    for (const context of this.flagContext) context.destroy();
  }

  private readEvents(events: readonly EventMsg[]): void {
    if (events === this.eventsSeen && events.length === this.eventCount) return;
    this.eventsSeen = events;
    this.eventCount = events.length;
    this.captures = [];
    this.bounces = [];
    for (const event of events) {
      const capture = captureInfo(event, this.map);
      if (capture !== null) this.captures.push(capture);
      const bounce = bounceInfo(event);
      if (bounce !== null) this.bounces.push(bounce);
    }
    const known = new Set(this.captures.map((c) => flipKey(c.node, c.tick)));
    for (const key of this.flips.keys()) if (!known.has(key)) this.flips.delete(key);
    // Forget the homes of bounces that left the event list.
    const live = new Set(this.bounces.map(bounceKey));
    for (const key of this.homeOf.keys()) {
      if (!live.has(key)) this.homeOf.delete(key);
    }
    for (const key of this.homeDone) {
      if (!live.has(key)) this.homeDone.delete(key);
    }
  }

  // --- Capture: the light at the city and the flag over it (#819, ui-style 49) ------------------

  /**
   * The ring that leaves a captured city (#819; Engraved, #856, mockup `captureRing`): a line of the
   * new owner's colour on a dark casing, growing out from the ring of the city and fading; half as
   * strong for the opponent's capture. It runs on the flood's own clock, so it starts with the flood.
   */
  private captureRings(floods: readonly Flood[], scale: number): void {
    // Redrawn only while a ring leaves a city; an idle frame does not touch the Graphics.
    if (floods.length === 0 && !this.ringsDrawn) return;
    const g = this.rings.clear();
    this.ringsDrawn = false;
    for (const flood of floods) {
      if (flood.to === null) continue;
      const light = cityLight(flood.ms, flood.calm, flood.reduced);
      if (light === null) continue;
      const r = ringRadius(this.radiusOf(flood.node)) + light.ringRadius * scale;
      g.circle(flood.at.x, flood.at.y, r)
        .stroke({ width: CAPTURE.ring.casing * scale, color: CASING, alpha: light.ring })
        .stroke({
          width: CAPTURE.ring.line * scale,
          color: ownerColor(this.colours, flood.to),
          alpha: light.ring,
        });
      this.ringsDrawn = true;
    }
  }

  private drawFlags(clock: number, tickHz: number, scale: number): void {
    let used = 0;
    for (const capture of this.captures) {
      // A city that was fought for gets its flag as it changes hands on the picture.
      const from = this.flips.get(flipKey(capture.node, capture.tick)) ?? capture.tick;
      const t = effectProgress(clock - from, FLAG_MS, tickHz);
      if (t === null || used >= MAX_FLAGS) continue;
      const flag = this.flag(used++);
      // The foot of the pole just outside the ring, upper right (mockup `flagMark`, mirrored: the
      // left of a city may hold its buildings).
      const ring = ringRadius(this.radiusOf(capture.node));
      flag.context = this.flagContext[capture.player];
      flag.position.set(capture.at.x + (ring + 4) * scale, capture.at.y - (ring - 4) * scale);
      flag.scale.set(scale);
      flag.alpha = flagLook(t).alpha;
      flag.visible = true;
    }
    for (let i = used; i < this.flags.length; i++) {
      const flag = this.flags[i];
      if (flag !== undefined) flag.visible = false;
    }
  }

  private flag(index: number): Graphics {
    let flag = this.flags[index];
    if (flag === undefined) {
      flag = this.layer.addChild(new Graphics(this.flagContext[0]));
      flag.label = 'capture-flag';
      this.flags.push(flag);
    }
    return flag;
  }

  // --- Bounce: Chevrons home (#851, ui-style 54m) ------------------------------------------------

  /**
   * Three amber chevrons run ahead of an own bounced group to the node it came from, while it walks
   * the road home (the server puts it back on its edge going to `from_node`, DEC-38 item 4). They
   * end when it stands in a node again, is gone, or after `BOUNCE_HOME.maxMs`.
   */
  private drawBounces(
    frame: RenderFrame,
    spots: ReadonlyMap<string, TokenSpot>,
    tickHz: number,
    reduced: boolean,
  ): void {
    const g = this.arrows;
    g.clear();
    if (tickHz <= 0) return;
    const seconds = reduced ? 0 : frame.tick / tickHz;
    for (const bounce of this.bounces) {
      const key = bounceKey(bounce);
      const ageMs = ((frame.tick - bounce.tick) * 1000) / tickHz;
      if (ageMs < 0 || ageMs > BOUNCE_HOME.maxMs || this.homeDone.has(key)) continue;
      const item = frame.groups.find((entry) => entry.group.id === bounce.group);
      const spot = spots.get(bounce.group);
      if (item === undefined || spot === undefined) {
        if (this.homeOf.has(key)) this.homeDone.add(key);
        continue;
      }
      const location = item.location;
      if (location.kind !== 'edge') {
        // Home (or not yet on the road in the frames behind the event).
        if (this.homeOf.has(key)) this.homeDone.add(key);
        continue;
      }
      let home = this.homeOf.get(key);
      if (home === undefined) {
        home = location.from_node;
        this.homeOf.set(key, home);
      }
      const centre = nodePoint(this.map, home);
      if (centre === undefined) continue;
      // The way ends at the home ring.
      const far = Math.hypot(centre.x - spot.x, centre.y - spot.y);
      if (far === 0) continue;
      const rim = Math.min(far, ringRadius(this.radiusOf(home)) + BOUNCE_HOME.endGap);
      const end = {
        x: centre.x - ((centre.x - spot.x) / far) * rim,
        y: centre.y - ((centre.y - spot.y) / far) * rim,
      };
      const width = spot.width * spot.scale;
      for (const chevron of homeChevrons(spot, end, width, seconds, ageMs, spot.scale)) {
        if (chevron.alpha <= 0) continue;
        g.poly(homeChevronShape(chevron, spot.scale))
          .stroke({
            width: BOUNCE_HOME.casing * spot.scale,
            color: CASING,
            alpha: chevron.alpha,
            join: 'round',
          })
          .fill({ color: WARN, alpha: chevron.alpha });
      }
    }
  }
}

const flipKey = (node: number | null, tick: number): string => `${String(node)}@${String(tick)}`;

function bounceKey(bounce: BounceInfo): string {
  return `${String(bounce.tick)}:${bounce.group}`;
}

/**
 * The flag over a captured city, Engraved (#856; mockup `flagMark`): a pole in ink on a dark casing, the
 * pennant on its casing hatched in the owner's colour (the owner's horizontal lines) with an ink edge.
 * The origin is the foot of the pole.
 */
function flagContext(color: number): GraphicsContext {
  const g = new GraphicsContext();
  const pennant = [0, -16, 11, -12.5, 0, -9];
  g.moveTo(0, 0).lineTo(0, -16).stroke({ width: 4, color: CASING, cap: 'round' });
  g.poly(pennant).fill(CASING).stroke({ width: 4, color: CASING, join: 'round' });
  // The hatch: horizontal lines of the owner's colour across the pennant, 1.8 apart.
  for (let y = -15.2; y < -9.4; y += 1.8) {
    // The pennant narrows from the pole (11 wide at -12.5) to its two tips.
    const half = y < -12.5 ? (y + 16) / 3.5 : (-9 - y) / 3.5;
    g.moveTo(0.8, y).lineTo(Math.max(0.8, 11 * half), y);
  }
  g.stroke({ width: 0.9, color });
  g.poly(pennant).stroke({ width: 0.8, color: INK, join: 'round' });
  g.moveTo(0, 0).lineTo(0, -16).stroke({ width: 1.5, color: INK, cap: 'round' });
  return g;
}
