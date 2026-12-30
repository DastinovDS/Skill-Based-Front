/** The moments of the page: a film (`<map>.<name>`), the place in the middle, from which tick to which. */
export interface Moment {
  readonly id: string;
  readonly name: string;
  readonly film: string;
  readonly node: number;
  readonly from: number;
  readonly to: number;
}
const at = (id: string, name: string, film: string, node: number, from: number, to: number): Moment => ({ id, name, film, node, from, to });

export const STORY: readonly Moment[] = [
  at('quiet', 'Nobody falls', 'ridge.quiet', 33, 4925, 5080),
  at('losses', 'Two fall', 'highway.losses', 6, 5130, 5320),
  at('three', 'Three groups', 'narrows.roads', 28, 4880, 5085),
  at('many', 'Four at once', 'ridge.many', 21, 4940, 5125),
];
/** What a bounce must not be taken for. */
export const OTHERS: readonly Moment[] = [
  at('taken', 'City taken', 'ridge.taken', 31, 3455, 3598),
  at('unpaid', 'No charge to pay', 'ridge.unpaid', 24, 5925, 6100),
  at('dead', 'Attack destroyed', 'highway.dead', 21, 4806, 4958),
];
/** The roads: a whole network with charges on the way. */
export const MAPS: readonly Moment[] = [
  at('ridge', 'Ridge', 'ridge.unpaid', 13, 5960, 6109),
  at('highway', 'Highway', 'highway.losses', 6, 5130, 5339),
  at('narrows', 'Narrows', 'narrows.roads', 28, 4880, 5085),
];
export const MOMENTS: readonly Moment[] = [...STORY, ...OTHERS, ...MAPS];
