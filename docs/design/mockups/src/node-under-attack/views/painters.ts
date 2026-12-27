/**
 * The variants. Each painter draws one fight from its facts, in css px round the place of the fight:
 * a city, a province or the meeting point on a road. Own is always left, the opponent right.
 */
import { selfShotSpec } from '@client/render/bakedShapes.ts';
import type { VariantId } from '../look.ts';
import type { Facts, Pen, SideFacts } from './fightView.ts';
import {
  CASING,
  cell,
  chevron,
  DARK_PLATE,
  FOE,
  INK,
  IVORY,
  lozenge,
  onArc,
  OWN,
  rule,
  unitLozenge,
  verdict,
  type Unit,
} from './marks.ts';

type Painter = (f: Facts, pen: Pen) => void;

const SIDES = ['own', 'enemy'] as const;
const colourOf = (enemy: boolean): number => (enemy ? FOE : OWN);

/** The terrain's own shot at a charge (DEC-45): the client's self-shot, flaring and fading. */
function burnMark(pen: Pen, x: number, y: number, phase: number, size = 0.8): void {
  pen.baked(selfShotSpec(), x, y, size * (0.7 + 0.7 * phase), 1 - phase * phase);
}

// --- A Battle ring ------------------------------------------------------------------------------

/**
 * The strength stands round the city itself: a ring of cells outside the capacity ring, one cell a
 * unit, own on the left, the opponent on the right. Both sides start at the VP lozenge, charges first,
 * so the longer solid arc is the side with more shots. No plate, no leader.
 */
/** Where the figures of A stand on the ring: across the lozenge, clear of the title. */
const COUNT = { own: Math.PI * 1.06, enemy: Math.PI * 0.19 };

const battleRing: Painter = (f, pen) => {
  // On a road it lies over the ribbons that run along it.
  const g = f.place.node === null ? pen.over : pen.under;
  const small = Math.max(0.74, Math.min(1.25, f.zoom));
  const T = 8.5 * Math.max(0.86, small);
  const road = f.place.node === null;
  const r0 = road ? 28 * Math.max(0.74, f.zoom) : f.ring + 5.5 * small;
  const r1 = r0 + T;
  const rm = (r0 + r1) / 2;
  const TOP = -Math.PI / 4;
  const prize = f.lozenge ? Math.asin(Math.min(0.9, (13 * Math.max(f.zoom, 0.7) + 1.5) / rm)) : 5.5 / rm;
  const tail = 4 / rm;
  const span = Math.PI - prize - tail;
  const most = Math.max(f.own.units.length, f.enemy.units.length, 1);
  const pitch = Math.min(span / most, (23 * Math.max(1, small)) / rm);
  const gap = 1.1 / rm;
  // A dark bed behind the cells of each side, and an ink hairline that closes the ring. It opens at
  // the VP lozenge, which is what the two sides are fighting for.
  const band = (r: number, width: number, color: number, alpha: number, from: number, to: number): void => {
    const p = onArc(r, from);
    g.moveTo(p.x, p.y).arc(0, 0, r, from, to, to < from).stroke({ width, color, alpha });
  };
  const open = prize - 1.5 / rm;
  band(r1 + 1.5, 3.4, CASING, 0.7, TOP + open, TOP + 2 * Math.PI - open);
  band(r1 + 1.5, 0.9, INK, 0.6, TOP + open, TOP + 2 * Math.PI - open);
  for (const side of SIDES) {
    const way = side === 'enemy' ? 1 : -1;
    const to = TOP + way * (prize + f[side].units.length * pitch + 1.5 / rm);
    band(rm, T + 5, CASING, 0.92, TOP + way * open, to);
    band(rm, T, DARK_PLATE, 1, TOP + way * open, to);
  }
  for (const side of SIDES) {
    const enemy = side === 'enemy';
    const way = enemy ? 1 : -1;
    const color = colourOf(enemy);
    const s: SideFacts = f[side];
    const lostSide = f.end !== null && f.end.winner !== null && (f.end.winner === 0) === enemy;
    const dim = lostSide ? 0.45 : 1;
    s.units.forEach((unit, i) => {
      const a0 = TOP + way * (prize + i * pitch + gap);
      const a1 = TOP + way * (prize + (i + 1) * pitch - gap);
      const grow = (unit.pulse - 1) * 22;
      if (unit.state === 'killed') {
        const n = Math.max(3, Math.round(((pitch - 2 * gap) * rm) / 4));
        for (let k = 0; k < n; k++) {
          const p = onArc(rm, a0 + ((a1 - a0) * (k + 0.5)) / n);
          g.circle(p.x, p.y, 0.95 + grow * 0.1);
        }
        g.fill({ color: INK, alpha: 0.7 });
      } else if (unit.state === 'charged') {
        g.poly(cell(r0 + 0.4, r1 - 0.4 + grow, a0, a1)).fill({ color, alpha: dim });
        if (enemy) {
          const p = onArc(rm, a0 + way * 0.03);
          g.moveTo(p.x, p.y).arc(0, 0, rm, a0 + way * 0.03, a1 - way * 0.03, way < 0).stroke({ width: 1.8, color: CASING });
        }
      } else {
        g.poly(cell(r0 + 1, r1 - 1 + grow, a0, a1)).stroke({ width: 1.2, color, alpha: 0.95 * dim });
      }
    });
    if (s.burn !== null) {
      const p = onArc(rm, TOP + way * (prize + (s.burnAt + 0.5) * pitch));
      burnMark(pen, p.x, p.y, s.burn);
    }
    // The round: an ink line runs down both sides at once and closes at the tail as the shots go.
    if (f.end === null && f.progress > 0) {
      const from = TOP + way * prize;
      const to = from + way * span * f.progress;
      const p = onArc(r1 + 1.5, from);
      g.moveTo(p.x, p.y).arc(0, 0, r1 + 1.5, from, to, way < 0).stroke({ width: 1.8, color: IVORY });
    }
  }
  // The charges of each side in figures, on the sign of a charge: solid while there are any.
  for (const side of SIDES) {
    const enemy = side === 'enemy';
    const s: SideFacts = f[side];
    const p = onArc(r1 + 4, enemy ? COUNT.enemy : COUNT.own);
    const h = 10.5 * Math.max(1, small);
    lozenge(pen.over, p.x, p.y, h + 2.4).fill(CASING);
    if (s.charged > 0) lozenge(pen.over, p.x, p.y, h).fill(colourOf(enemy));
    else lozenge(pen.over, p.x, p.y, h - 0.7).fill(DARK_PLATE).stroke({ width: 1.4, color: colourOf(enemy) });
    pen.text(String(s.charged), p.x, p.y - 0.5, Math.round(14 * Math.max(1, small)));
    for (let i = 0; i < Math.min(3, Math.max(s.bonus, s.mute)); i++)
      chevron(pen.top, s.bonus > 0 ? 'up' : 'down', p.x + (enemy ? 1 : -1) * (h + 6.5 + 8.5 * i), p.y, 8);
  }
  if (!f.lozenge) {
    const p = onArc(rm, TOP);
    lozenge(g, p.x, p.y, 4.4).fill(CASING);
    lozenge(g, p.x, p.y, 3).fill(INK);
  }
  if (f.end !== null) {
    const p = onArc(r1 + 9, -TOP * 3);
    verdict(pen.top, p.x, p.y, f.end.result, 1.15);
  }
};

// --- B Face to face -----------------------------------------------------------------------------

/** Where the lozenges of a row stand: a step, and a wider gap after every third past four. */
function rowOf(n: number, pitch: number): number[] {
  const xs = Array.from({ length: n }, (_, i) => i * pitch + (n > 4 ? Math.floor(i / 3) * 3.5 : 0));
  const mid = ((xs[0] ?? 0) + (xs[n - 1] ?? 0)) / 2;
  return xs.map((x) => x - mid);
}

/** The belts give a little at the far zoom, where the places stand close. */
const beltScale = (f: Facts): number => (f.zoom < 0.8 ? 0.82 : 1);

/** Half the length of a belt of `n` units, without its points and marks. */
const beltHalf = (n: number, k: number): number => ((rowOf(n, 11.5)[n - 1] ?? 0) + 9.5) * k;

function belt(pen: Pen, s: SideFacts, enemy: boolean, x: number, y: number, f: Facts): void {
  const g = pen.over;
  const k = beltScale(f);
  const xs = rowOf(s.units.length, 11.5).map((v) => v * k);
  const w = (xs[xs.length - 1] ?? 0) + 9.5 * k;
  const signs = Math.min(4, Math.max(s.bonus, s.mute));
  const mark = signs > 0 ? 5 + 8 * signs : 0;
  // The belt: a dark strip with pointed ends, an ink line round it, the bonus at its outer end.
  const left = -w - (enemy ? 0 : mark);
  const right = w + (enemy ? mark : 0);
  const h = 8.2 * k;
  const shape = [x + left - 5, y, x + left, y - h, x + right, y - h, x + right + 5, y, x + right, y + h, x + left, y + h];
  const wins = f.end !== null && f.end.winner === (enemy ? 1 : 0);
  g.poly(shape).stroke({ width: 3.4, color: CASING, join: 'miter' });
  g.poly(shape).fill({ color: DARK_PLATE, alpha: 0.95 });
  g.poly(shape).stroke({ width: wins ? 2 : 1, color: wins ? IVORY : INK, alpha: wins ? 1 : 0.75, join: 'miter' });
  s.units.forEach((unit, i) => {
    unitLozenge(g, x + (enemy ? 1 : -1) * (xs[i] ?? 0), y, 5.2 * k, unit, enemy);
  });
  if (mark > 0) {
    for (let i = 0; i < signs; i++)
      chevron(pen.top, s.bonus > 0 ? 'up' : 'down', x + (enemy ? 1 : -1) * (w + 5 + 8 * i), y, 7);
  }
  if (s.burn !== null) burnMark(pen, x + (enemy ? 1 : -1) * (xs[s.burnAt] ?? 0), y, s.burn);
  if (wins && f.end !== null) verdict(pen.top, enemy ? x + right + 14 : x + left - 14, y, f.end.result, 1.1);
}

/**
 * The helmets are the sign: a third larger while they fight, each with a belt of its units in the
 * lozenges of the store row. The own belt stands where the store row was.
 */
const faceToFace: Painter = (f, pen) => {
  const z = Math.max(1, f.zoom);
  const road = f.place.node === null;
  const e = f.at.enemy;
  const o = f.at.own;
  const k = beltScale(f);
  // Each belt takes the side of its piece where it covers the least: the own one the store row's place.
  const taken: { x: number; y: number; w: number }[] = [];
  const place = (what: string, n: number, spots: readonly { x: number; y: number }[]): { x: number; y: number } => {
    const w = beltHalf(n, k) + 12;
    const costs = spots.map((p, i) => {
      const clash = taken.some((t) => Math.abs(t.x - p.x) < t.w + w && Math.abs(t.y - p.y) < 18);
      return f.cover({ x0: p.x - w, y0: p.y - 9, x1: p.x + w, y1: p.y + 9 }) + i * 90 + (clash ? 20000 : 0);
    });
    const at = spots[f.pick(what, costs)] as { x: number; y: number };
    taken.push({ ...at, w });
    f.claim({ x0: at.x - w, y0: at.y - 9, x1: at.x + w, y1: at.y + 9 });
    return at;
  };
  const oy = 18 * z + 9 * k;
  const wide = beltHalf(f.enemy.units.length, k) + 12 + 17 * z;
  const own = road
    ? place('own', f.own.units.length, [
        { x: o.x, y: o.y + oy },
        { x: o.x, y: o.y - oy },
      ])
    : { x: 0, y: f.ring + 2 + 8.5 * k };
  if (!road) taken.push({ ...own, w: beltHalf(f.own.units.length, k) + 12 });
  const way = e.x < 0 ? -1 : 1;
  const enemy = place('enemy', f.enemy.units.length, [
    { x: e.x, y: e.y - oy },
    { x: e.x, y: e.y + oy },
    { x: e.x + way * wide, y: e.y },
    { x: e.x + way * wide, y: e.y + oy },
    ...(road ? [{ x: e.x - way * wide, y: e.y - oy }] : []),
  ]);
  // The line of the round between the two pieces: it closes from both ends as the shots come.
  if (f.end === null) {
    const dx = e.x - o.x;
    const dy = e.y - o.y;
    const d = Math.hypot(dx, dy) || 1;
    const a = 17 * z;
    if (d > 2 * a) {
      const ux = dx / d;
      const uy = dy / d;
      const p = { x: o.x + ux * a, y: o.y + uy * a };
      const q = { x: e.x - ux * a, y: e.y - uy * a };
      rule(pen.over, p.x, p.y, q.x, q.y, 0.55);
      const half = (d - 2 * a) / 2;
      for (const [s, dir] of [
        [p, 1],
        [q, -1],
      ] as const)
        rule(pen.over, s.x, s.y, s.x + dir * ux * half * f.progress, s.y + dir * uy * half * f.progress, 1, 2.6);
    }
  }
  belt(pen, f.own, false, own.x, own.y, f);
  belt(pen, f.enemy, true, enemy.x, enemy.y, f);
};

// --- The plate of C and E -----------------------------------------------------------------------

/** The size of the plate of chips of a fight: one row of chips a side, two when more than `cols`. */
function plateSize(f: Facts, size: number, cols: number): { w: number; h: number } {
  const p = 20 * size;
  const most = Math.max(f.own.units.length, f.enemy.units.length);
  const rows = most > cols ? 2 : 1;
  return { w: 2 * (Math.max(rows === 1 ? most : Math.ceil(most / 2), 2) * p + 9) + 6, h: rows * p + 13 };
}

function chipsPlate(pen: Pen, f: Facts, cx: number, top: number, size: number, cols: number): void {
  const g = pen.over;
  const p = 20 * size;
  const rows = Math.max(f.own.units.length, f.enemy.units.length) > cols ? 2 : 1;
  const { w, h } = plateSize(f, size, cols);
  f.claim({ x0: cx - w / 2, y0: top, x1: cx + w / 2, y1: top + h });
  g.rect(cx - w / 2 - 1.5, top - 1.5, w + 3, h + 3).fill({ color: CASING, alpha: 0.85 });
  g.rect(cx - w / 2, top, w, h).fill({ color: DARK_PLATE, alpha: 0.96 });
  g.rect(cx - w / 2 + 0.5, top + 0.5, w - 1, h - 1).stroke({ width: 1, color: INK, alpha: 0.6 });
  for (const side of SIDES) {
    const enemy = side === 'enemy';
    const way = enemy ? 1 : -1;
    const s = f[side];
    s.units.forEach((unit, i) => {
      const col = rows === 1 ? i : Math.floor(i / 2);
      const row = rows === 1 ? 0 : i % 2;
      const x = cx + way * (8 + p / 2 + col * p);
      const y = top + 8 + p / 2 + row * p;
      pen.chip(unit.state, enemy, x, y, size * unit.pulse);
      if (unit.up > 0) chevron(pen.top, 'up', x + 7 * size, y - 6 * size, 9, unit.up);
      if (unit.down > 0) chevron(pen.top, 'down', x + 7 * size, y - 6 * size, 9, unit.down);
    });
    if (s.burn !== null) {
      const col = rows === 1 ? s.burnAt : Math.floor(s.burnAt / 2);
      const row = rows === 1 ? 0 : s.burnAt % 2;
      burnMark(pen, cx + way * (8 + p / 2 + col * p), top + 8 + p / 2 + row * p, s.burn);
    }
    if (f.end !== null && f.end.winner === (enemy ? 1 : 0)) {
      const x0 = enemy ? cx + 4 : cx - w / 2 + 2.5;
      g.rect(x0, top + 4.5, w / 2 - 6.5, h - 7).stroke({ width: 1.8, color: IVORY });
    }
  }
  if (f.end === null) {
    g.moveTo(cx, top + 6).lineTo(cx, top + h - 4).stroke({ width: 1, color: INK, alpha: 0.5 });
    // The round: the top rule turns ivory from the middle outwards.
    const run = (w / 2 - 1) * f.progress;
    g.rect(cx - w / 2 + 1, top + 1.6, w - 2, 2).fill({ color: INK, alpha: 0.22 });
    g.rect(cx - run, top + 1.6, 2 * run, 2).fill(IVORY);
  } else verdict(pen.top, cx, top + h / 2, f.end.result, 1.1);
}

/** The strength hangs under the title, always in the same place: the name is the head of the plate. */
const titleBlock: Painter = (f, pen) => {
  const road = f.place.node === null;
  const size = f.zoom < 0.8 ? 0.68 : 0.78;
  const z = Math.max(1, f.zoom);
  const { w, h } = plateSize(f, size, 4);
  // Under the name; over the place only when a neighbour is in the way. A road has no name to hang
  // under, so there it also takes a side.
  const rise = road ? 17 * z : Math.max(f.ring, f.at.enemy.y < -12 ? 14 * z - f.at.enemy.y : 0);
  const spots = [
    { x: 0, y: f.under + 1 },
    { x: 0, y: -rise - 9 - h },
    ...(road
      ? [
          { x: -34 * z - w / 2, y: -h / 2 },
          { x: 34 * z + w / 2, y: -h / 2 },
          { x: 0, y: f.under + 40 },
          { x: w / 2 - 12, y: f.under + 1 },
          { x: 12 - w / 2, y: f.under + 1 },
        ]
      : []),
  ];
  const costs = spots.map(
    (s, i) => f.cover({ x0: s.x - w / 2, y0: s.y, x1: s.x + w / 2, y1: s.y + h }) + (i === 0 ? 0 : 500),
  );
  const at = spots[f.pick('block', costs)] as { x: number; y: number };
  chipsPlate(pen, f, at.x, at.y, size, 4);
  if (at.x !== 0 && at.y < 0 && road) rule(pen.under, 0, 0, at.x - Math.sign(at.x) * (w / 2), 0, 0.9, 1.2);
  else if (at.y < 0) rule(pen.over, 0, at.y + h, 0, road ? -4 : -f.ring, 0.9, 1.2);
  else if (road) rule(pen.under, 0, 0, 0, at.y, 0.9);
  if (road) {
    lozenge(pen.top, 0, 0, 5).fill(CASING);
    lozenge(pen.top, 0, 0, 3.4).fill(IVORY);
  }
};

// --- D Tug --------------------------------------------------------------------------------------

/**
 * The top bar's tug at the city: the shots each side has left, as segments out from the middle, and
 * their number at each end. Units are read from the helmets.
 */
const tug: Painter = (f, pen) => {
  const g = pen.over;
  const z = Math.max(1, f.zoom);
  const road = f.place.node === null;
  const base = road ? -(16 * z + 13) : -(f.ring + (f.lozenge ? 20 : 15));
  const e = f.at.enemy;
  const high = !road && e.y < 0 && Math.abs(e.x) < 90 ? Math.min(base, e.y - 14 * z - 14) : base;
  const L = 7;
  const n = { own: f.own.charged + f.own.bonus, enemy: f.enemy.charged + f.enemy.bonus };
  const half = Math.max(4, n.own, n.enemy) * L + 5;
  const end = half + 17;
  // Over its place; under the name when the point of a plan or a neighbour stands there.
  const box = (at: number): number => f.cover({ x0: -end, y0: at - 11, x1: end, y1: at + 11 });
  const low = f.under + 14;
  const rows = road ? [high, low, low + 40] : [high, low];
  const y = rows[f.pick('tug', rows.map((at, i) => box(at) + 150 * i))] as number;
  f.claim({ x0: -end - 7, y0: y - 11, x1: end + 7, y1: y + 11 });
  const wins = f.end === null ? null : f.end.winner;
  const shape = [-end - 7, y, -end, y - 11, end, y - 11, end + 7, y, end, y + 11, -end, y + 11];
  g.poly(shape).stroke({ width: 3.6, color: CASING, alpha: 0.9, join: 'miter' });
  g.poly(shape).fill({ color: DARK_PLATE, alpha: 0.95 });
  g.poly(shape).stroke({ width: 1, color: INK, alpha: 0.7, join: 'miter' });
  for (const side of SIDES) {
    const enemy = side === 'enemy';
    const way = enemy ? 1 : -1;
    const s = f[side];
    for (let i = 0; i < n[side]; i++) {
      const x = way * (3 + i * L);
      const x0 = Math.min(x, x + way * (L - 1.4));
      const bonus = i >= s.charged;
      if (bonus) {
        chevron(pen.top, 'up', x0 + (L - 1.4) / 2, y - 0.5, 7, 1);
        continue;
      }
      g.rect(x0, y - 4.5, L - 1.4, 9).fill(colourOf(enemy));
      // The opponent's shot has a dark core, as its packets and lozenges have.
      if (enemy) g.rect(x0 + 1.4, y - 1, L - 4.2, 2).fill(CASING);
    }
    pen.text(String(n[side]), way * (half + 9), y - 0.5, 17, wins === (enemy ? 1 : 0) || wins === null ? IVORY : 0x8d8471);
    if (s.mute > 0) chevron(pen.top, 'down', way * (3 + L * 0.4), y - 10, 8, s.mute);
    if (s.burn !== null) burnMark(pen, way * (3 + n[side] * L), y, s.burn);
  }
  if (f.end === null) {
    g.moveTo(0, y - 8).lineTo(0, y + 8).stroke({ width: 1.4, color: IVORY });
    const run = (end - 2) * f.progress;
    g.rect(-end, y + 8, 2 * end, 1.6).fill({ color: INK, alpha: 0.22 });
    g.rect(-run, y + 8, 2 * run, 1.6).fill(IVORY);
  } else {
    g.rect(-8, y - 9, 16, 18).fill(DARK_PLATE);
    verdict(pen.top, 0, y, f.end.result, 1.15);
  }
  // Its foot on the ring: whose tug it is.
  const foot = road ? -4 : -f.ring - 1;
  if (y < 0 && foot - (y + 11) > 3) {
    rule(pen.over, 0, y + 11, 0, foot, 0.8);
    lozenge(g, 0, foot, 3.6).fill(CASING);
    lozenge(g, 0, foot, 2.4).fill(INK);
  }
};

// --- E Focus ------------------------------------------------------------------------------------

/** One fight is open, the others are folded into a seal with the two numbers of charges. */
const focus: Painter = (f, pen) => {
  const road = f.place.node === null;
  const z = Math.max(1, f.zoom);
  const rise = road ? 16 * z : f.ring + 3;
  if (!f.focus) {
    const y = -rise - 13;
    const g = pen.over;
    const w = 27;
    for (const side of SIDES)
      for (let i = 0; i < Math.min(3, f[side].bonus); i++)
        chevron(pen.top, 'up', (side === 'enemy' ? 1 : -1) * (w + 11 + 8 * i), y, 7);
    const shape = [-w - 5, y, -w, y - 9.5, w, y - 9.5, w + 5, y, w, y + 9.5, -w, y + 9.5];
    g.poly(shape).stroke({ width: 3.4, color: CASING, alpha: 0.9, join: 'miter' });
    g.poly(shape).fill({ color: DARK_PLATE, alpha: 0.95 });
    g.poly(shape).stroke({ width: 1, color: INK, alpha: 0.7, join: 'miter' });
    const wins = f.end === null ? null : f.end.winner;
    unitLozenge(g, -20, y, 4.2, { state: f.own.charged > 0 ? 'charged' : 'empty', up: 0, down: 0, pulse: 1 }, false);
    unitLozenge(g, 20, y, 4.2, { state: f.enemy.charged > 0 ? 'charged' : 'empty', up: 0, down: 0, pulse: 1 }, true);
    pen.text(String(f.own.charged), -8.5, y - 0.5, 15.5, wins === 1 ? 0x8d8471 : IVORY);
    pen.text(String(f.enemy.charged), 8.5, y - 0.5, 15.5, wins === 0 ? 0x8d8471 : IVORY);
    if (f.end === null) {
      g.moveTo(0, y - 6).lineTo(0, y + 6).stroke({ width: 1, color: INK, alpha: 0.6 });
      const run = w * f.progress;
      g.rect(-run, y + 6.6, 2 * run, 1.6).fill(IVORY);
    } else verdict(pen.top, 0, y - 17, f.end.result, 1);
    return;
  }
  const { w, h } = plateSize(f, 1, 4);
  // Beside its place, where it covers the least: over it, left, right, under the name.
  const spots = [
    { x: 0, y: -rise - 12 - h },
    { x: -(w / 2 - 14), y: -rise - 12 - h },
    { x: w / 2 - 14, y: -rise - 12 - h },
    { x: -(rise + 14 + w / 2), y: -h / 2 },
    { x: rise + 14 + w / 2, y: -h / 2 },
    { x: 0, y: f.under + 6 },
  ];
  const costs = spots.map((s, i) => f.cover({ x0: s.x - w / 2, y0: s.y, x1: s.x + w / 2, y1: s.y + h }) + i * 60);
  const best = spots[f.pick('plate', costs)] as { x: number; y: number };
  chipsPlate(pen, f, best.x, best.y, 1, 4);
  const side = Math.abs(best.y + h / 2) < 8;
  if (side) {
    const way = best.x < 0 ? -1 : 1;
    rule(pen.under, way * rise, 0, best.x - way * (w / 2), 0, 0.9, 1.4);
  } else {
    const down = best.y > 0;
    const x = Math.max(best.x - w / 2 + 8, Math.min(best.x + w / 2 - 8, 0));
    rule(pen.over, x, down ? best.y : best.y + h, x, down ? f.under : -rise, 0.9, 1.4);
  }
};

export const PAINTERS: Partial<Record<VariantId, Painter>> = {
  A: battleRing,
  B: faceToFace,
  C: titleBlock,
  D: tug,
  E: focus,
};
