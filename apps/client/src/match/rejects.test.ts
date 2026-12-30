import { describe, expect, it } from 'vitest';
import { en } from '../i18n/en.ts';
import type { Command } from '../protocol.gen.ts';
import {
  droppedToastKey,
  isKnownReject,
  REJECT_CODES,
  refusalLine,
  refusalToast,
} from './rejects.ts';

// The Python source of the codes: a code added there without a message here fails this test.
const commandsPy = import.meta.glob<string>('../../../../packages/sim/src/gow_sim/commands.py', {
  eager: true,
  import: 'default',
  query: '?raw',
});

function pythonCodes(): string[] {
  const source = Object.values(commandsPy)[0] ?? '';
  const body = /class RejectCode\(StrEnum\):([\s\S]*?)\n@dataclass/.exec(source)?.[1] ?? '';
  return [...body.matchAll(/^ {4}([A-Z_]+) = "\1"/gm)].map((m) => m[1] as string);
}

describe('reject codes', () => {
  it('cover every RejectCode of the simulation', () => {
    const codes = pythonCodes();
    expect(codes.length).toBeGreaterThan(10);
    expect([...REJECT_CODES].sort()).toEqual([...codes].sort());
    for (const code of codes) expect(isKnownReject(code), code).toBe(true);
    expect(isKnownReject('SOMETHING_NEW')).toBe(false);
    expect(isKnownReject('constructor')).toBe(false);
  });
});

const cmd: Command = { type: 'recruit', node: 2 };

describe('the answer to a refused command (#765)', () => {
  it('is no toast for a known code, the reason alone for an unknown one', () => {
    for (const code of REJECT_CODES) {
      expect(refusalToast({ kind: 'rejected', code, cmd }), code).toBeNull();
    }
    expect(refusalToast({ kind: 'rejected', code: 'SOMETHING_NEW', cmd })).toBe('reject.unknown');
    // B2: a lost answer is told by the status bar, not a toast.
    expect(refusalToast({ kind: 'lost', cmd })).toBeNull();
    expect(refusalToast({ kind: 'accepted', cmd })).toBeNull();
  });

  it('is always a console line for the developers', () => {
    expect(refusalLine({ kind: 'rejected', code: 'CITY_FULL', cmd })).toBe(
      '[client] command refused: recruit CITY_FULL',
    );
    expect(refusalLine({ kind: 'lost', cmd })).toBe('[client] command lost: recruit');
    expect(refusalLine({ kind: 'accepted', cmd })).toBeNull();
  });
});

describe('the toast of the groups a group order dropped (DEC-48, B3; #1100)', () => {
  // The wordings of the table of #1100.
  it.each([
    ['GROUP_BUSY', false, 'It is waiting to depart.', 'They are waiting to depart.'],
    ['STACK_LIMIT', false, 'It is too big for the road.', 'They are too big for the road.'],
    ['STACK_LIMIT', true, 'Too big for a planned order.', 'Too big for a planned order.'],
    ['IN_FIGHT', false, 'It is in a fight.', 'They are in a fight.'],
    ['GROUP_ON_EDGE', false, 'It is on a road.', 'They are on a road.'],
    ['NO_PATH', false, 'It has no path there.', 'They have no path there.'],
    ['INVALID_ARGUMENT', false, 'It is already there.', 'They are already there.'],
    ['NOT_OWNER', false, 'It is not yours.', 'They are not yours.'],
    ['NOT_FOUND_OR_HIDDEN', false, 'It is out of sight.', 'They are out of sight.'],
    ['CITY_FULL', false, 'The server refused it.', 'The server refused them.'],
    ['constructor', false, 'The server refused it.', 'The server refused them.'],
  ])('%s, planned %s', (code, planned, one, many) => {
    expect(en[droppedToastKey(code, 1, planned)]).toBe(`1 group stays. ${one}`);
    expect(en[droppedToastKey(code, 2, planned)]).toBe(`{count} groups stay. ${many}`);
  });

  it('keeps every toast short: at most 10 words, no colon, no key name', () => {
    const toasts = Object.entries(en).filter(([key]) => /^orders\.(dropped|split)(\.|$)/.test(key));
    expect(toasts.length).toBeGreaterThan(20);
    for (const [key, text] of toasts) {
      expect(text.split(' ').length, key).toBeLessThanOrEqual(10);
      expect(text, key).not.toMatch(/[:(]|Key\}/);
    }
  });
});
