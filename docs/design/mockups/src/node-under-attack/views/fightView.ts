/**
 * The strength of a fight. T0 is the client's own arena; a variant hides it and draws its own sign
 * from the same facts of the view (`FightView`: units, charges, losses, `virtual_left`, `mute`, the
 * last round, the tick of the next one). Nothing is estimated.
 */
import { Container, Graphics, Text, TextStyle } from 'pixi.js';
import type { RenderFrame } from '@client/net/interpolate.ts';
import type { EventMsg, MapFile, PlayerId } from '@client/protocol.gen.ts';
import type { BakedSprite, BakeSpec, SpriteCache } from '@client/render/bake.ts';
import { helmetChipSpec } from '@client/render/bakedShapes.ts';
import { captionKind, captionTop, captionVisible } from '@client/render/nameLayout.ts';
import { ringRadius } from '@client/render/cityLayout.ts';
import {
  arenaSides,
  changedChips,
  chipPulse,
  chipsOf,
  fightFx,
  fightPlace,
  fightResult,
  pinnedPenalty,
  placeKey,
  roundEffect,
  roundProgress,
  type ArenaSides,
  type FightPlace,
  type FightResult,
} from '@client/render/fightFx.ts';
import type { MapLayers } from '@client/render/layers.ts';
import { pieceFamily, usePieceFont } from '@client/render/pieceFont.ts';
import type { PlayerColours } from '@client/render/style.ts';
import { FightView as Client } from 'real:fightView';
import { look } from '../look.ts';
import type { Unit } from './marks.ts';
import { CUT, FOE, IVORY, OWN } from './marks.ts';
import { PAINTERS } from './painters.ts';

/** The result of a fight stays this share of a round and fades over its last third. */
const END = 1.5;

export interface SideFacts {
  readonly units: readonly Unit[];
  readonly alive: number;
  readonly charged: number;
  readonly lost: number;
  /** Bonus shots left. */
  readonly bonus: number;
  /** The chip of the terrain's burn still to come. */
  readonly mute: number;
  /** 0..1 while the terrain's burn of this round shows; `null`: none. */
  readonly burn: number | null;
  /** The unit the terrain's shot hit. */
  readonly burnAt: number;
}

/** Everything a painter may use. All lengths it draws are css px round the place of the fight. */
export interface Facts {
  readonly place: FightPlace;
  readonly own: SideFacts;
  readonly enemy: SideFacts;
  /** Share of the round passed. */
  readonly progress: number;
  /** The radius of the city's ring, css px; 0 on a road. */
  readonly ring: number;
  /** Has the place a VP lozenge at its upper right? */
  readonly lozenge: boolean;
  readonly province: boolean;
  /** css px per world unit. */
  readonly zoom: number;
  readonly reduced: boolean;
  /** The end: what happened and how far it has faded (0..1); `null`: the fight goes on. */
  readonly end: { readonly result: FightResult; readonly winner: PlayerId | null; readonly phase: number } | null;
  readonly focus: boolean;
  /** Where the tokens of the two sides stand, css px from the place. */
  readonly at: { readonly own: { x: number; y: number }; readonly enemy: { x: number; y: number } };
  /** Where the place's name ends below it, css px from the place (a road: under the pieces). */
  readonly under: number;
  /** What a box (css px round the place) would cover: neighbours, names, other fights, px². */
  cover(box: Box): number;
  /** Says where its sign stands, so that the next fights keep off it. */
  claim(box: Box): void;
  /** The index of the cheapest place for a sign, kept from frame to frame. */
  readonly pick: (what: string, costs: readonly number[]) => number;
}

export interface Box {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export interface Pen {
  readonly under: Graphics;
  readonly over: Graphics;
  /** Over the chips and the numerals. */
  readonly top: Graphics;
  /** One of the client's baked shapes, over the chips. */
  baked(spec: BakeSpec, x: number, y: number, scale: number, alpha: number): void;
  chip(state: Unit['state'], enemy: boolean, x: number, y: number, scale: number): void;
  text(value: string, x: number, y: number, size: number, color?: number, anchor?: number): void;
}

interface Slot {
  readonly under: Container;
  readonly over: Container;
  readonly pen: { under: Graphics; over: Graphics };
  readonly texts: Text[];
  used: number;
  readonly chips: BakedSprite[];
  chipsUsed: number;
  /** What lies over the chips (their chevrons). */
  readonly top: Graphics;
}

/**
 * Charges first, then what was just spent, then the spent, then the lost: the solid part of a side is
 * always one run from the middle, and it shortens from its far end. The client's chips keep the place
 * of a burned one in front instead. A charge the terrain will burn is the last one of the run.
 */
function inOrder(units: readonly (Unit & { fresh: boolean })[]): Unit[] {
  const rank = (u: Unit & { fresh: boolean }): number =>
    (u.state === 'charged' ? 0 : u.state === 'empty' ? 2 : 4) + (u.fresh ? 0 : 1);
  const list = [...units].sort((a, b) => rank(a) - rank(b));
  const up = units.map((u) => u.up);
  const down = units.reduce((sum, u) => sum + u.down, 0);
  const last = Math.max(0, list.filter((u) => u.state === 'charged').length - 1);
  return list.map((u, n) => ({ state: u.state, pulse: u.pulse, up: up[n] ?? 0, down: n === last ? down : 0 }));
}

/** A sign that found its place stays there: it moves only when another one is far better. */
function picker(spots: Map<string, number>): Facts['pick'] {
  return (what, costs) => {
    const kept = spots.get(what);
    let best = 0;
    costs.forEach((c, i) => {
      if (c < (costs[best] ?? Infinity)) best = i;
    });
    if (kept !== undefined && kept < costs.length && (costs[kept] ?? Infinity) < (costs[best] ?? 0) + 600) best = kept;
    spots.set(what, best);
    return best;
  };
}

interface Memory {
  /** Where its signs stand (`Facts.pick`). */
  spots: Map<string, number>;
  facts: Facts;
  pinned: [number, number];
  sides: ArenaSides;
}

export class FightView extends Client {
  private readonly undersides = new Container({ label: 'strength-under' });
  private readonly oversides = new Container({ label: 'strength-over' });
  private readonly slots: Slot[] = [];
  /** The signs of this frame, css px of the map. */
  private readonly claimed: Box[] = [];
  private readonly memory = new Map<string, Memory>();
  private readonly styles2 = new Map<string, TextStyle>();
  private readonly file: MapFile;
  private readonly player: PlayerId;
  private readonly radius: (node: number) => number;
  private readonly shapes: SpriteCache;

  constructor(
    map: MapFile,
    layers: MapLayers,
    me: PlayerId,
    resolution: number,
    radiusOf: (node: number) => number,
    sprites: SpriteCache,
    colours: PlayerColours,
  ) {
    super(map, layers, me, resolution, radiusOf, sprites, colours);
    this.file = map;
    this.player = me;
    this.radius = radiusOf;
    this.shapes = sprites;
    if (look.variant === 'T0') return;
    // Under the pieces and over the names: the helmets of the fight stand on their strength.
    layers.layer.groups.addChildAt(this.undersides, 1);
    layers.layer.effects.addChild(this.oversides);
    const own = this as unknown as { arenaLayer: Container; endLayer: Container };
    own.arenaLayer.visible = false;
    own.endLayer.visible = false;
  }

  override update(frame: RenderFrame, events: readonly EventMsg[], roundTicks: number, reduced: boolean): void {
    super.update(frame, events, roundTicks, reduced);
    if (look.variant === 'T0') return;
    const zoom = (this as unknown as { cameraScale: number }).cameraScale;
    const shown: Facts[] = [];
    const live = new Set<string>();
    for (const fight of frame.base.view.fights) {
      const place = fightPlace(this.file, fight.node, fight.edge, fight.point, this.radius);
      if (place === undefined) continue;
      const key = placeKey(place);
      live.add(key);
      const sides = arenaSides(fight, frame.groups, this.player);
      const round = fight.last_round;
      const burned = round === null ? [0, 0] : round.burned;
      const known = this.memory.get(key);
      const before = known?.pinned ?? [0, 0];
      const spots = known?.spots ?? new Map<string, number>();
      const pinned: [number, number] = [
        pinnedPenalty(before[0], sides.own, burned[0] ?? 0),
        pinnedPenalty(before[1], sides.enemy, burned[1] ?? 0),
      ];
      const age = round === null ? Infinity : frame.tick - round.tick;
      const side = (i: 0 | 1): SideFacts => {
        const count = i === 0 ? sides.own : sides.enemy;
        const chips = chipsOf(count, pinned[i], 24);
        const changed = new Set(
          round === null
            ? []
            : changedChips(count, { spent: round.spent[i], burned: round.burned[i], losses: round.losses[i] }, pinned[i]),
        );
        const pulse = chipPulse(age, roundTicks, reduced);
        const units = inOrder(
          chips.shown.map((state, n) => ({
            state,
            up: chips.badges[n]?.up ?? 0,
            down: chips.badges[n]?.down ?? 0,
            pulse: changed.has(n) ? pulse : 1,
            fresh: changed.has(n),
          })),
        );
        return {
          units,
          burnAt: Math.max(
            0,
            units.findIndex((u) => u.state !== 'charged'),
          ),
          alive: count.units,
          charged: Math.min(count.units, count.charged),
          lost: count.losses,
          bonus: count.bonus,
          mute: count.mute,
          burn: (burned[i] ?? 0) > 0 ? roundEffect(age, 0.6, roundTicks) : null,
        };
      };
      const node = place.node === null ? undefined : this.file.nodes[place.node];
      const contacts = (this as unknown as { contactsOf: (p: FightPlace) => { own: { x: number; y: number }; enemy: { x: number; y: number } } }).contactsOf(place);
      const rel = (p: { x: number; y: number }) => ({ x: (p.x - place.at.x) * zoom, y: (p.y - place.at.y) * zoom });
      const facts: Facts = {
        place,
        own: side(0),
        enemy: side(1),
        progress: roundProgress(fight.next_round_tick, frame.tick, roundTicks),
        ring: place.ring * zoom,
        lozenge: node !== undefined && node.vp > 0 && node.kind !== 'province',
        province: node?.kind === 'province',
        zoom,
        reduced,
        end: null,
        focus: false,
        at: { own: rel(contacts.own), enemy: rel(contacts.enemy) },
        under: this.underOf(place, zoom),
        cover: () => 0,
        claim: () => undefined,
        pick: picker(spots),
      };
      this.memory.set(key, { facts, pinned, sides, spots });
      shown.push(facts);
    }
    // A fight that has just ended keeps its sign with the verdict.
    for (const event of events) {
      if (event.kind !== 'fight_ended') continue;
      const fx = fightFx(event, this.file, this.radius);
      if (fx?.kind !== 'end') continue;
      const phase = roundEffect(frame.tick - fx.tick, END, roundTicks);
      const key = placeKey(fx.place);
      if (phase === null || live.has(key)) continue;
      live.add(key);
      const last = this.memory.get(key);
      if (last === undefined) continue;
      const tally = (s: SideFacts, i: 0 | 1): SideFacts => {
        const lost = fx.losses[i];
        const alive = Math.max(0, s.alive + s.lost - lost);
        const charged = Math.min(alive, s.charged);
        const units: Unit[] = [
          ...Array<Unit>(charged).fill({ state: 'charged', up: 0, down: 0, pulse: 1 }),
          ...Array<Unit>(alive - charged).fill({ state: 'empty', up: 0, down: 0, pulse: 1 }),
          ...Array<Unit>(lost).fill({ state: 'killed', up: 0, down: 0, pulse: 1 }),
        ];
        return { ...s, units, alive, charged, lost, bonus: 0, mute: 0, burn: null };
      };
      shown.push({
        ...last.facts,
        zoom,
        ring: fx.place.ring * zoom,
        own: tally(last.facts.own, 0),
        enemy: tally(last.facts.enemy, 1),
        progress: 0,
        end: { result: fightResult(fx), winner: fx.winner, phase },
      });
    }
    for (const key of [...this.memory.keys()]) if (!live.has(key)) this.memory.delete(key);
    look.larger =
      look.variant === 'B'
        ? shown
            .filter((f) => f.end === null)
            .flatMap((f) => [f.at.own, f.at.enemy].map((p) => ({ x: f.place.at.x + p.x / zoom, y: f.place.at.y + p.y / zoom })))
        : [];
    const focus = this.focusOf(shown);
    const paint = PAINTERS[look.variant];
    this.claimed.length = 0;
    shown.forEach((facts, i) => {
      const slot = this.slot(i);
      const k = 1 / zoom;
      const alpha = facts.end === null ? 1 : Math.min(1, (1 - facts.end.phase) / 0.3);
      for (const part of [slot.under, slot.over]) {
        part.visible = true;
        part.position.set(facts.place.at.x, facts.place.at.y);
        part.scale.set(k);
        part.alpha = alpha;
      }
      slot.pen.under.clear();
      slot.pen.over.clear();
      slot.top.clear();
      slot.used = 0;
      slot.chipsUsed = 0;
      const cover = (box: Box): number => this.coverOf(box, facts, shown, zoom);
      const claim = (box: Box): void => {
        const x = facts.place.at.x * zoom;
        const y = facts.place.at.y * zoom;
        this.claimed.push({ x0: box.x0 + x, y0: box.y0 + y, x1: box.x1 + x, y1: box.y1 + y });
      };
      paint?.({ ...facts, focus: i === focus, cover, claim }, this.penOf(slot));
      for (let n = slot.chipsUsed; n < slot.chips.length; n++) (slot.chips[n] as BakedSprite).visible = false;
      for (let n = slot.used; n < slot.texts.length; n++) (slot.texts[n] as Text).visible = false;
    });
    for (let i = shown.length; i < this.slots.length; i++) {
      const slot = this.slots[i] as Slot;
      slot.under.visible = false;
      slot.over.visible = false;
    }
  }

  /** E: the hovered or selected fight, else the one with the most at stake, else the oldest. */
  private focusOf(shown: readonly Facts[]): number {
    const picked = shown.findIndex((f) => f.place.node !== null && f.place.node === look.focus);
    if (picked >= 0) return picked;
    let best = -1;
    let stake = -1;
    shown.forEach((f, i) => {
      const vp = f.place.node === null ? 0 : (this.file.nodes[f.place.node]?.vp ?? 0);
      const worth = (f.end === null ? 100 : 0) + vp * 10 + (f.place.node === null ? 0 : 1);
      if (worth > stake) {
        stake = worth;
        best = i;
      }
    });
    return best;
  }

  private slot(i: number): Slot {
    let slot = this.slots[i];
    if (slot === undefined) {
      const under = this.undersides.addChild(new Container());
      const over = this.oversides.addChild(new Container());
      slot = {
        under,
        over,
        pen: { under: under.addChild(new Graphics()), over: over.addChild(new Graphics()) },
        texts: [],
        used: 0,
        chips: [],
        chipsUsed: 0,
        top: new Graphics(),
      };
      over.addChild(slot.top);
      this.slots.push(slot);
    }
    return slot;
  }

  /** The bottom of the caption of a node (13 px of text), or of the pieces on a road. */
  private underOf(place: FightPlace, zoom: number): number {
    const node = place.node === null ? undefined : this.file.nodes[place.node];
    if (node === undefined) return 15 * Math.max(1, zoom) + 4;
    const kind = captionKind(node.kind);
    const bar = kind === 'province' && look.nodes[node.id]?.owner === this.player;
    const top = captionTop(kind, this.radius(node.id), bar) * zoom;
    return captionVisible(kind, zoom) ? top + 19 : top;
  }

  /** How far the title of a node reaches to each side of its middle, css px: the name and the buildings. */
  private titleOf(id: number): { left: number; right: number } {
    const node = this.file.nodes[id];
    const seen = look.nodes[id];
    const half = (node?.name.length ?? 0) * 3.8 + 3;
    return {
      left: half + (seen?.has_barracks === true ? 23 : 0),
      right: half + (seen?.factory === true ? 23 : 0),
    };
  }

  private coverOf(box: Box, self: Facts, shown: readonly Facts[], zoom: number): number {
    const ox = self.place.at.x * zoom;
    const oy = self.place.at.y * zoom;
    const hit = (x0: number, y0: number, x1: number, y1: number): number => {
      const w = Math.min(box.x1 + ox, x1) - Math.max(box.x0 + ox, x0);
      const h = Math.min(box.y1 + oy, y1) - Math.max(box.y0 + oy, y0);
      return w > 0 && h > 0 ? w * h : 0;
    };
    let cost = 0;
    for (const node of this.file.nodes) {
      const r = ringRadius(this.radius(node.id)) * zoom + 4;
      const x = node.x * zoom;
      const y = node.y * zoom;
      cost += 3 * hit(x - r, y - r, x + r, y + r);
      const top = y + captionTop(captionKind(node.kind), this.radius(node.id)) * zoom;
      const title = this.titleOf(node.id);
      cost += 8 * hit(x - title.left, top, x + title.right, top + 19);
    }
    for (const p of look.threats) {
      const x = p.x * zoom;
      const y = p.y * zoom;
      cost += 2 * hit(x - 9, y - 9, x + 9, y + 9);
    }
    const h = 14 * Math.max(1, zoom * 0.8);
    for (const p of look.pieces) cost += 4 * hit(p.x * zoom - h, p.y * zoom - h, p.x * zoom + h, p.y * zoom + h);
    for (const other of shown) {
      if (other === self) continue;
      const x = other.place.at.x * zoom;
      const y = other.place.at.y * zoom;
      cost += 4 * hit(x - 32, y - other.ring - 34, x + 32, y - other.ring - 4);
      // B: the own belt of the other city.
      if (look.variant === 'B' && other.place.node !== null)
        cost += 8 * hit(x - 34, y + other.ring, x + 34, y + other.ring + 20);
    }
    for (const b of this.claimed) cost += 12 * hit(b.x0, b.y0, b.x1, b.y1);
    return cost;
  }

  private sprite(slot: Slot): BakedSprite {
    let sprite = slot.chips[slot.chipsUsed];
    if (sprite === undefined) {
      sprite = this.shapes.sprite();
      slot.over.addChildAt(sprite, slot.over.getChildIndex(slot.top));
      slot.chips.push(sprite);
    }
    slot.chipsUsed++;
    sprite.visible = true;
    return sprite;
  }

  private penOf(slot: Slot): Pen {
    return {
      under: slot.pen.under,
      over: slot.pen.over,
      top: slot.top,
      baked: (spec, x, y, scale, alpha) => {
        const sprite = this.sprite(slot);
        sprite.set(spec);
        sprite.position.set(x, y);
        sprite.scale.set(scale);
        sprite.alpha = alpha;
      },
      chip: (state, enemy, x, y, scale) => {
        const chip = this.sprite(slot);
        chip.set(helmetChipSpec(state, enemy, enemy ? FOE : OWN));
        chip.position.set(x, y);
        chip.scale.set(enemy ? -scale : scale, scale);
        chip.alpha = 1;
      },
      text: (value, x, y, size, color = IVORY, anchor = 0.5) => {
        let text = slot.texts[slot.used];
        if (text === undefined) {
          text = slot.over.addChild(new Text({ text: '', style: this.style(size, color), resolution: 3 }));
          slot.texts.push(text);
        }
        slot.used++;
        text.style = this.style(size, color);
        if (text.text !== value) text.text = value;
        text.anchor.set(anchor, 0.5);
        text.position.set(x, y);
        text.visible = true;
      },
    };
  }

  private style(size: number, color: number): TextStyle {
    const key = `${String(size)}:${String(color)}`;
    let style = this.styles2.get(key);
    if (style === undefined) {
      style = new TextStyle({
        fontFamily: pieceFamily(),
        fontSize: size,
        fontWeight: '700',
        fill: color,
        stroke: { color: CUT, width: 3.4, join: 'round' },
      });
      usePieceFont([style]);
      this.styles2.set(key, style);
    }
    return style;
  }

  override destroy(): void {
    super.destroy();
    if (look.variant === 'T0') return;
    this.undersides.destroy({ children: true });
    this.oversides.destroy({ children: true });
  }
}
