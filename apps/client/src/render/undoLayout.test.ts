import { describe, expect, it } from 'vitest';
import { REWIND } from './style.ts';
import { rewindLook, rewindRing } from './undoLayout.ts';

describe('rewindLook (Rewind, #851)', () => {
  it('winds the ring from its start, holds it and fades it; the cue ends', () => {
    const R = REWIND.ring;
    expect(rewindLook(R.from - 1, false)?.ring).toBe(0);
    expect(rewindLook(R.from + R.ms, false)).toMatchObject({ ring: 1, ringAlpha: 1 });
    expect(rewindLook(R.fadeFrom + R.fadeMs / 2, false)?.ringAlpha).toBeCloseTo(0.5);
    expect(rewindLook(REWIND.ms, false)).toBeNull();
    expect(rewindLook(-1, false)).toBeNull();
  });

  it('runs nothing with less motion: the ring stands wound and fades', () => {
    expect(rewindLook(10, true)).toEqual({ ring: 1, ringAlpha: 1 });
    expect(rewindLook(REWIND.ring.fadeFrom + REWIND.ring.fadeMs / 2, true)?.ringAlpha).toBeCloseTo(
      0.5,
    );
  });
});

describe('rewindRing', () => {
  it('turns anticlockwise from the top, three quarters at full, its head leading the turn', () => {
    const ring = rewindRing({ x: 0, y: 0 }, 10, 1);
    if (ring === null) throw new Error('no ring');
    expect(ring.arc[0]?.x).toBeCloseTo(0);
    expect(ring.arc[0]?.y).toBeCloseTo(-10);
    // Three quarters anticlockwise on the screen (y down) from the top ends on the right.
    const end = ring.arc[ring.arc.length - 1];
    expect(end?.x).toBeCloseTo(10);
    expect(end?.y).toBeCloseTo(0);
    // The head leads on, turning down there.
    expect(ring.dir.y).toBeCloseTo(-1);
    expect(ring.tip.y).toBeCloseTo(-REWIND.ringHead.ahead);
    expect(rewindRing({ x: 0, y: 0 }, 10, 0)).toBeNull();
  });
});
