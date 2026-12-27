import { Token as Client, type TokenSpec } from 'real:shapes';
import { look } from '../look.ts';

export * from 'real:shapes';

/** The client's helmet with its number; it tells the baked shapes whether any charge is left in it. */
export class Token extends Client {
  override set(spec: TokenSpec): void {
    look.spent = spec.counts !== null && spec.counts.units > 0 && spec.counts.charged === 0;
    super.set(spec);
    look.spent = false;
  }
}
