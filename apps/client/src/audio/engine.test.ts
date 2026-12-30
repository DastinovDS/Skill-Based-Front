import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LATE_MS, MAX_VOICES, MERGE_S, SoundEngine } from './engine.ts';

function fakeContext() {
  const param = () => ({
    value: 0,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
  });
  const node = () => ({
    connect: vi.fn(),
    gain: param(),
    frequency: param(),
    start: vi.fn(),
    stop: vi.fn(),
    type: '',
  });
  const ctx = {
    currentTime: 0,
    state: 'running',
    destination: {},
    resume: vi.fn(() => Promise.resolve()),
    createOscillator: vi.fn(node),
    createGain: vi.fn(node),
  };
  return ctx;
}

describe('SoundEngine', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('makes no context until a sound is played, and survives a missing one', () => {
    const make = vi.fn(() => null);
    const engine = new SoundEngine(make);
    expect(make).not.toHaveBeenCalled();
    expect(() => {
      engine.play('capture');
    }).not.toThrow();
  });

  it('merges the same sound within 150 ms', () => {
    const ctx = fakeContext();
    const engine = new SoundEngine(() => ctx as unknown as AudioContext);
    engine.play('orderOk');
    ctx.currentTime = MERGE_S / 2;
    engine.play('orderOk');
    expect(ctx.createOscillator).toHaveBeenCalledTimes(1);
    ctx.currentTime = MERGE_S + 0.01;
    engine.play('orderOk');
    expect(ctx.createOscillator).toHaveBeenCalledTimes(2);
  });

  it('holds at most four sounds at once and frees a voice when it ends', () => {
    const ctx = fakeContext();
    const engine = new SoundEngine(() => ctx as unknown as AudioContext);
    const ids = ['capture', 'captureLost', 'unitLoss', 'fightRound', 'matchWin'] as const;
    for (const id of ids) engine.play(id);
    // matchWin has 3 tones, the others 1, 2 and 2 (the first four voices): the fifth was refused.
    const tones = ctx.createOscillator.mock.calls.length;
    expect(MAX_VOICES).toBe(4);
    expect(tones).toBe(2 + 2 + 1 + 2);
    vi.advanceTimersByTime(2000);
    ctx.currentTime = 5;
    engine.play('matchWin');
    expect(ctx.createOscillator.mock.calls.length).toBe(tones + 3);
  });

  it('applies the master volume, also set before the context exists', () => {
    const ctx = fakeContext();
    const engine = new SoundEngine(() => ctx as unknown as AudioContext);
    engine.setVolume(0.3);
    engine.play('orderOk');
    const master = ctx.createGain.mock.results[0]?.value as { gain: { value: number } };
    expect(master.gain.value).toBe(0.3);
    engine.setVolume(0.7);
    expect(master.gain.value).toBe(0.7);
  });
});

describe('SoundEngine and the clicks of the page', () => {
  const click = (): void => {
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  };
  const asleep = (state: string) => {
    const ctx = Object.assign(fakeContext(), { onstatechange: null as (() => void) | null });
    ctx.state = state;
    ctx.resume.mockImplementation(() => {
      ctx.state = 'running';
      return Promise.resolve();
    });
    return ctx;
  };

  it('makes and wakes the context on a click or a key, and plays nothing by itself', () => {
    const ctx = asleep('suspended');
    const make = vi.fn(() => ctx as unknown as AudioContext);
    const stop = new SoundEngine(make).listen(document);
    expect(make).not.toHaveBeenCalled();
    click();
    expect(ctx.resume).toHaveBeenCalledTimes(1);
    document.body.dispatchEvent(new Event('keydown', { bubbles: true }));
    expect(make).toHaveBeenCalledTimes(1);
    expect(ctx.resume).toHaveBeenCalledTimes(1);
    expect(ctx.createOscillator).not.toHaveBeenCalled();
    stop();
  });

  it('wakes an interrupted context: by its state, by a shown page, by a click', () => {
    const ctx = asleep('running');
    const stop = new SoundEngine(() => ctx as unknown as AudioContext).listen(document);
    click();
    for (const again of [
      () => ctx.onstatechange?.(),
      () => document.dispatchEvent(new Event('visibilitychange')),
      click,
    ]) {
      ctx.state = 'interrupted';
      again();
      expect(ctx.state).toBe('running');
    }
    expect(ctx.resume).toHaveBeenCalledTimes(3);
    stop();
    ctx.state = 'interrupted';
    click();
    expect(ctx.resume).toHaveBeenCalledTimes(3);
  });

  it('drops a sound that could not start in time, and plays one that could', async () => {
    let now = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
    const ctx = asleep('suspended');
    let wake = (): void => undefined;
    ctx.resume.mockImplementation(
      () =>
        new Promise<void>((done) => {
          wake = done;
        }),
    );
    const engine = new SoundEngine(() => ctx as unknown as AudioContext);
    engine.play('orderOk');
    now = LATE_MS + 1;
    wake();
    await Promise.resolve();
    expect(ctx.createOscillator).not.toHaveBeenCalled();
    engine.play('orderOk');
    wake();
    await Promise.resolve();
    expect(ctx.createOscillator).toHaveBeenCalledTimes(1);
    clock.mockRestore();
  });

  it('stays quiet where there is no AudioContext', () => {
    const stop = new SoundEngine(() => null).listen(document);
    expect(click).not.toThrow();
    stop();
  });
});
