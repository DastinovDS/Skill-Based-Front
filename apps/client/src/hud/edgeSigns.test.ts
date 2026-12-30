import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { CityThreat, CityThreatKind } from '../match/cityThreats.ts';
import type { Box } from './edgePiles.ts';
import { EdgeSigns } from './edgeSigns.ts';

// Expected values: `docs/design/ui-style.md`, section 94 (the movements, a click, the keyboard and the reader).

const VIEW: Box = { x0: 0, y0: 50, x1: 1280, y1: 800 };

const threat = (
  node: number,
  kind: CityThreatKind = 'plan',
  more: Partial<CityThreat> = {},
): CityThreat => ({
  node,
  kind,
  from: node,
  at: 0,
  since: node,
  before: null,
  plan: null,
  way: 0,
  ...more,
});

let root: HTMLElement;
let signs: EdgeSigns;
let went: number[];
let now: number;
/** City -> where its way leaves the right edge. */
let at: Map<number, number>;

/** One frame; the cities lie to the right of the screen. */
function frame(threats: readonly CityThreat[], ms = 16, still = false): void {
  now += ms;
  signs.update(
    {
      threats,
      view: VIEW,
      busy: [],
      soft: [],
      place: (node) => ({ x: 1600, y: 425 + ((at.get(node) ?? 425) - 425) * 1.5 }),
      moving: true,
      now,
      still,
      alarm: false,
    },
    ms,
  );
}

/** Frames of 16 ms for `ms`. */
function run(threats: readonly CityThreat[], ms: number): void {
  for (let t = 0; t < ms; t += 16) frame(threats);
}

const buttons = (): HTMLButtonElement[] => [...root.querySelectorAll('button')];
const reach = (): HTMLButtonElement[] => buttons().filter((b) => b.tabIndex === 0);
/** The button of the first pile (city 4 stands alone further down). */
const top = (): HTMLButtonElement => {
  const first = reach().find((b) => b.title !== 'plan 4');
  if (first === undefined) throw new Error('no sign');
  return first;
};
const place = (b: HTMLElement | undefined): [number, number] => {
  const [x = NaN, y = NaN] = (b?.style.transform ?? '').match(/-?[\d.]+(?=px)/g)?.map(Number) ?? [];
  return [x, y];
};
const press = (b: HTMLElement, key: string, repeat = false): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', { key, repeat, bubbles: true, cancelable: true });
  b.dispatchEvent(event);
  return event;
};

beforeEach(() => {
  root = document.createElement('div');
  document.body.append(root);
  went = [];
  now = 100_000;
  at = new Map([
    [1, 300],
    [2, 320],
    [3, 340],
    [4, 600],
  ]);
  signs = new EdgeSigns(
    root,
    (node) => went.push(node),
    (pile) => pile.map((t) => `${t.kind} ${String(t.node)}`).join(', '),
  );
});

afterEach(() => {
  signs.destroy();
  expect(root.childElementCount).toBe(0);
  root.remove();
});

describe('a pile is one button', () => {
  const pile = [threat(1, 'fight'), threat(2), threat(3), threat(4)];

  it('its top tab is in the tab order and names every city, the others are hidden', () => {
    frame(pile, 16, true);
    expect(buttons()).toHaveLength(4);
    expect(reach().map((b) => b.getAttribute('aria-label'))).toEqual([
      'fight 1, plan 2, plan 3',
      'plan 4',
    ]);
    expect(top().title).toBe('fight 1, plan 2, plan 3');
    for (const b of buttons())
      expect(b.getAttribute('aria-hidden')).toBe(b.tabIndex === 0 ? null : 'true');
  });

  it('up to two more tabs look out, a fourth one is only named', () => {
    at.set(4, 310);
    frame(pile, 16, true);
    expect(buttons().map((b) => Number(b.style.opacity))).toEqual([1, 1, 1, 0]);
    expect(top().title).toBe('fight 1, plan 2, plan 3, plan 4');
  });

  it('a click takes the camera to the top city, a second one on its way to the next at once', () => {
    frame(pile, 16, true);
    top().click();
    frame(pile);
    top().click();
    frame(pile);
    top().click();
    frame(pile);
    top().click();
    expect(went).toEqual([1, 2, 3, 1]);
  });

  it('a click later begins with the top city again', () => {
    frame(pile, 16, true);
    top().click();
    run(pile, 700);
    top().click();
    expect(went).toEqual([1, 1]);
  });

  it('the city the camera reached leaves the pile, the next click goes to what is on top now', () => {
    frame(pile, 16, true);
    top().click();
    run(pile.slice(1), 200);
    top().click();
    expect(went).toEqual([1, 2]);
  });

  it.each(['Enter', ' '])(
    '%j on the focused sign is a click and does not reach the match',
    (key) => {
      frame(pile, 16, true);
      let reached = 0;
      const listen = (): number => reached++;
      window.addEventListener('keydown', listen);
      top().focus();
      expect(press(top(), key).defaultPrevented).toBe(true);
      press(top(), key, true);
      expect(went).toEqual([1]);
      expect(reached).toBe(0);
      press(top(), 'q');
      expect(reached).toBe(1);
      window.removeEventListener('keydown', listen);
    },
  );

  it('the focus stays on what is left of the pile', () => {
    frame(pile, 16, true);
    top().focus();
    run(pile.slice(1), 400);
    expect(document.activeElement).toBe(top());
    expect(top().title).toBe('plan 2, plan 3');
    run([threat(4)], 400);
    expect(document.activeElement).toBe(document.body);
  });

  it('a new city on top takes the focus with the pile', () => {
    frame(pile.slice(1), 16, true);
    top().focus();
    run(pile, 400);
    expect(document.activeElement).toBe(top());
    expect(top().title).toBe('fight 1, plan 2, plan 3');
  });

  it('the mouse does not take the focus from the keys of the match', () => {
    frame(pile, 16, true);
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    top().dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
  });
});

describe('the movements', () => {
  it('a sign slides in 24 px from the edge and is there after 320 ms', () => {
    frame([threat(1)], 1);
    const [x0] = place(buttons()[0]);
    expect(x0).toBeGreaterThan(1259 + 22);
    expect(Number(buttons()[0]?.style.opacity)).toBeLessThan(0.1);
    run([threat(1)], 320);
    expect(place(buttons()[0])).toEqual([1259, 300]);
    expect(buttons()[0]?.style.opacity).toBe('1');
  });

  it('a sign fades in 160 ms when its city is in view or safe', () => {
    run([threat(1)], 400);
    run([], 80);
    expect(Number(buttons()[0]?.style.opacity)).toBeCloseTo(0.5, 1);
    expect(place(buttons()[0])).toEqual([1259, 300]);
    expect(reach()).toHaveLength(0);
    run([], 96);
    expect(buttons()).toHaveLength(0);
  });

  it('a city joins a pile in 220 ms: its tab goes behind', () => {
    at.set(2, 380);
    const both = [threat(1, 'fight'), threat(2)];
    run(both, 400);
    expect(place(buttons()[1])).toEqual([1259, 380]);
    at.set(2, 350);
    frame(both);
    const [, y] = place(buttons()[1]);
    expect(y).toBeLessThanOrEqual(380);
    expect(y).toBeGreaterThan(300);
    run(both, 240);
    // 16 px further in: the part that looks out.
    expect(place(buttons()[1])).toEqual([1243, 300]);
    expect(Number(buttons()[1]?.style.zIndex)).toBeLessThan(Number(buttons()[0]?.style.zIndex));
  });

  it('a way of more than 150 px is not played: the tab comes anew at its place', () => {
    run([threat(4)], 400);
    at.set(5, 650);
    // 4 is the anchor of the pile; it ends, 5 goes to its own place on another side of the screen.
    at.set(4, 100);
    run([threat(4)], 32);
    expect(place(buttons()[0])[1]).toBeCloseTo(100);
    expect(buttons()[0]?.style.opacity).toBe('1');
  });

  it('with the camera a sign moves at once', () => {
    run([threat(1)], 400);
    at.set(1, 303);
    frame([threat(1)]);
    expect(place(buttons()[0])).toEqual([1259, 303]);
  });

  it('a plan that becomes a fight closes its rim in 320 ms', () => {
    run([threat(1)], 400);
    const rim = (): string => root.querySelector('.rim')?.getAttribute('stroke-dasharray') ?? '';
    expect(rim()).toBe('6.4 3.6');
    const fight = threat(1, 'fight', { at: now, before: 'plan' });
    run([fight], 80);
    expect(parseFloat(rim())).toBeGreaterThan(6.4);
    expect(parseFloat(rim())).toBeLessThan(10);
    run([fight], 260);
    expect(rim()).toBe('none');
  });

  it('less motion: everything at once, no pulse', () => {
    const fresh = threat(1, 'fight', { at: now });
    frame([fresh], 16, true);
    expect(place(buttons()[0])).toEqual([1259, 300]);
    expect(buttons()[0]?.style.opacity).toBe('1');
    for (let i = 0; i < 100; i++) {
      frame([fresh], 16, true);
      expect(buttons()[0]?.querySelector('svg')?.style.transform).toContain('scale(1.000)');
    }
    frame([], 16, true);
    expect(buttons()).toHaveLength(0);
  });

  it('a call grows the sign by 8 % and lightens its rim, then it rests', () => {
    const fresh = threat(1, 'fight', { at: now });
    let most = 0;
    const scale = (): number =>
      Number(
        /scale\(([\d.]+)\)/.exec(buttons()[0]?.querySelector('svg')?.style.transform ?? '')?.[1],
      );
    for (let t = 0; t < 2700; t += 16) {
      frame([fresh]);
      most = Math.max(most, scale());
    }
    expect(most).toBeCloseTo(1.08, 3);
    run([fresh], 100);
    expect(scale()).toBe(1);
    expect(buttons()[0]?.style.getPropertyValue('--rim')).toBe('');
  });

  it('writes nothing while nothing changes', async () => {
    const calm = [threat(1, 'fight'), threat(2), threat(4)];
    run(calm, 400);
    let changes = 0;
    const watch = new MutationObserver((list) => (changes += list.length));
    watch.observe(root, { subtree: true, childList: true, attributes: true });
    run(calm, 320);
    await Promise.resolve();
    expect(changes).toBe(0);
    watch.disconnect();
  });
});
