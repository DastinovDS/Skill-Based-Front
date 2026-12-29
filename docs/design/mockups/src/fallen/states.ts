/** The fights of the page: a film, the middle of the view, from which tick to which. */
export interface Moment {
  readonly id: string;
  readonly name: string;
  readonly film: string;
  readonly x: number;
  readonly y: number;
  readonly from: number;
  readonly to: number;
}

const at = (id: string, name: string, film: string, x: number, y: number, from: number, to: number): Moment => ({ id, name, film, x, y, from, to });

export const STORY: readonly Moment[] = [
  at('both', 'Both sides lose', 'both', 680, 330, 48, 258),
  at('taken', 'City taken', 'taken', 760, 380, 24, 240),
  at('lost', 'City lost', 'lost', 680, 330, 48, 228),
  at('front', 'Three fights', 'front', 760, 380, 0, 256),
];
export const OTHERS: readonly Moment[] = [
  at('ten', 'Ten against ten', 'ten', 330, 600, 0, 300),
  at('beaten', 'Own attack destroyed', 'beaten', 760, 380, 24, 220),
  at('again', 'A second fight', 'again', 680, 330, 48, 288),
  at('road', 'On a road, then in a province', 'road', 560, 700, 0, 262),
];
export const MOMENTS: readonly Moment[] = [...STORY, ...OTHERS];
