import { FightView as Base } from '../../recruit-at-city/views/fightView.ts';
import { here } from '../now.ts';

export * from '../../recruit-at-city/views/fightView.ts';

type Stack = (pen: unknown, s: unknown, seat: unknown, at: unknown, ring: number, ...rest: unknown[]) => void;

/** The fights with the recruit stacks; a stack keeps its way from the edge as it is drawn now. */
export class FightView extends Base {
  constructor(...args: ConstructorParameters<typeof Base>) {
    super(...args);
    const stacks = (this as unknown as { stacks: { stack: Stack } }).stacks;
    const base = stacks.stack.bind(stacks);
    stacks.stack = (pen, s, seat, at, ring, ...rest) => {
      base(pen, s, seat, at, ring + (here.steps.get(rest[3] as number) ?? 0), ...rest);
    };
  }
}
