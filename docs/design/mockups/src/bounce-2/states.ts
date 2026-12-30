/** The moments of the page: a film (`<map>.<name>`), the place in the middle, from which tick to which. */
export interface Moment {
  readonly id: string;
  readonly name: string;
  readonly film: string;
  readonly node: number;
  readonly from: number;
  readonly to: number;
  /** Which player attacks. */
  readonly attacker: 0 | 1;
}
const at = (id: string, name: string, film: string, node: number, from: number, to: number, attacker: 0 | 1): Moment => ({
  id,
  name,
  film,
  node,
  from,
  to,
  attacker,
});

export const STORY: readonly Moment[] = [
  at('one', 'One group', 'ridge.quiet', 33, 4968, 5050, 0),
  at('fallen', 'Two fallen', 'highway.losses', 6, 5212, 5264, 1),
  at('many', 'Four at once', 'ridge.many', 21, 5018, 5090, 0),
  at('again', 'Attacked again', 'ridge.again', 33, 5008, 5075, 0),
  at('orders', 'Beside orders', 'ridge.orders', 33, 5008, 5080, 0),
];
/** What a bounce must not be taken for. */
export const OTHERS: readonly Moment[] = [
  at('taken', 'City taken', 'ridge.taken', 31, 3490, 3598, 1),
  at('unpaid', 'No charge to pay', 'ridge.unpaid', 24, 5980, 6100, 1),
  at('dead', 'Attack destroyed', 'highway.dead', 21, 4840, 4958, 1),
];
export const MOMENTS: readonly Moment[] = [...STORY, ...OTHERS];
