import { FightView as Base } from '../../recruit-at-city/views/fightView.ts';
import { here } from '../now.ts';
import { signs } from '../signs.ts';

export * from '../../recruit-at-city/views/fightView.ts';

type Stack = (pen: unknown, s: unknown, seat: unknown, at: unknown, ring: number, ...rest: unknown[]) => void;

/** The fights with the recruit stacks, as far as the sign is shown; a stack keeps its way from the ring as it is drawn now. */
export class FightView extends Base {
  constructor(...args: ConstructorParameters<typeof Base>) {
    super(...args);
    const stacks = (this as unknown as { stacks: { stack: Stack } }).stacks;
    const base = stacks.stack.bind(stacks);
    stacks.stack = (pen, s, seat, at, ring, ...rest) => {
      const id = rest[3] as number;
      if (signs.show('recruits', id) >= 0.5) base(pen, s, seat, at, ring + (here.steps.get(id) ?? 0), ...rest);
    };
  }
}
