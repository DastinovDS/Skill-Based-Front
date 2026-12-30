// The progress of the account on the client (#806, docs/design/tutorial.md section 7.8): loaded
// from the server, the flags sent in order.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  type Api,
  type TutorialFlagsWire,
  type TutorialProgressWire,
} from '../api/http.ts';
import { TutorialProgressState } from './progressState.svelte.ts';

const WIRE: TutorialProgressWire = {
  done: [],
  offer_off: false,
  first_match: false,
  first_match_id: null,
  hints: [],
  hints_off: false,
};

function server(stored: TutorialProgressWire = WIRE) {
  const saved: TutorialFlagsWire[] = [];
  const api = {
    tutorialProgress: vi.fn(() => Promise.resolve(stored)),
    saveTutorialFlags: vi.fn((_token: string, flags: TutorialFlagsWire) => {
      saved.push(flags);
      return Promise.resolve(stored);
    }),
  };
  return { api: api as unknown as Api, saved, spy: api };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('TutorialProgressState', () => {
  it('shows what the server has and writes only the flags, in order', async () => {
    const { api, saved } = server({ ...WIRE, done: ['units'], hints: ['H1'] });
    const state = new TutorialProgressState(api);
    await state.load('t');
    expect(state.current.done).toEqual(['units']);
    state.hintShown('H2');
    state.turnHintsOff();
    state.complete('economy'); // shown at once, the server records it itself
    await flush();
    expect(state.current.done).toEqual(['units', 'economy']);
    expect(saved.map((f) => [f.hints, f.hints_off])).toEqual([
      [['H1', 'H2'], false],
      [['H1', 'H2'], true],
    ]);
  });

  it('survives a server that cannot be reached', async () => {
    const api = {
      tutorialProgress: () => Promise.reject(new Error('down')),
      saveTutorialFlags: () => Promise.reject(new Error('down')),
    } as unknown as Api;
    const state = new TutorialProgressState(api);
    await state.load('t');
    expect(state.current.done).toEqual([]);
    state.turnOfferOff();
    await flush();
    expect(state.current.offerOff).toBe(true);
  });

  it('starts empty for the next account after clear', async () => {
    const { api } = server({ ...WIRE, done: ['units'] });
    const state = new TutorialProgressState(api);
    await state.load('t');
    state.clear();
    expect(state.current.done).toEqual([]);
  });

  it('asks again for a progress that did not load, and keeps what was reached meanwhile', async () => {
    const { api, spy } = server({ ...WIRE, done: ['units'], hints: ['H1'] });
    spy.tutorialProgress.mockRejectedValueOnce(new Error('down'));
    const state = new TutorialProgressState(api);
    await state.load('t');
    expect(state.current.done).toEqual([]);
    state.complete('economy');
    state.hintShown('H2');
    await state.retry('t');
    expect(state.current.done).toEqual(['units', 'economy']);
    expect(state.current.hints).toEqual(['H1', 'H2']);
    // Loaded: no other question.
    await state.retry('t');
    expect(spy.tutorialProgress).toHaveBeenCalledTimes(2);
  });

  it('does not ask again for another account', async () => {
    const { api, spy } = server();
    spy.tutorialProgress.mockRejectedValueOnce(new Error('down'));
    const state = new TutorialProgressState(api);
    await state.load('t');
    await state.retry('other');
    expect(spy.tutorialProgress).toHaveBeenCalledTimes(1);
  });

  describe('when the server puts a save off (#1215)', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it('sends the flags again after the wait, without another change', async () => {
      const { api, saved, spy } = server();
      spy.saveTutorialFlags.mockRejectedValueOnce(new ApiError('rate_limited', 429, 20));
      spy.saveTutorialFlags.mockRejectedValueOnce(new ApiError('full', 503, 1));
      const state = new TutorialProgressState(api);
      await state.load('t');
      state.hintShown('H1');
      await vi.advanceTimersByTimeAsync(19_000);
      expect(spy.saveTutorialFlags).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(saved.map((f) => f.hints)).toEqual([['H1']]);
    });

    it('sends only the newest flags when more changed meanwhile', async () => {
      const { api, saved, spy } = server();
      spy.saveTutorialFlags.mockRejectedValueOnce(new ApiError('rate_limited', 429, 20));
      const state = new TutorialProgressState(api);
      await state.load('t');
      state.hintShown('H1');
      await vi.advanceTimersByTimeAsync(1_000);
      state.hintShown('H2');
      await vi.advanceTimersByTimeAsync(20_000);
      expect(saved.map((f) => f.hints)).toEqual([['H1', 'H2']]);
    });

    it('gives up after a few tries', async () => {
      const { api, spy } = server();
      spy.saveTutorialFlags.mockRejectedValue(new ApiError('rate_limited', 429, 1));
      const state = new TutorialProgressState(api);
      await state.load('t');
      state.hintShown('H1');
      await vi.advanceTimersByTimeAsync(60_000);
      expect(spy.saveTutorialFlags).toHaveBeenCalledTimes(6); // the first and five again
    });
  });
});
