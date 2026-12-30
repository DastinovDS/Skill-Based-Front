import { expect, test } from '@playwright/test';

test('proof: a failing test makes the job red', () => {
  expect(1).toBe(2);
});
