/** Which version of each part is drawn now. The views read it when they are built, so a switch builds the screen anew. */
export type Look = 'now' | 'A' | 'B';
export const ROWS = ['pointer', 'plate', 'entry', 'names', 'counters', 'time', 'split', 'terrain'] as const;
export type Row = (typeof ROWS)[number];
export type Hand = Record<Row, Look>;

export const TODAY: Hand = { pointer: 'now', plate: 'now', entry: 'now', names: 'now', counters: 'now', time: 'now', split: 'now', terrain: 'now' };
/** The recommended version of every row. */
export const BEST: Hand = { pointer: 'A', plate: 'B', entry: 'A', names: 'A', counters: 'A', time: 'A', split: 'A', terrain: 'A' };

export const hand: Hand = { ...TODAY };
