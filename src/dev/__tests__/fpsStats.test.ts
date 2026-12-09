import { frameStats, makeRing, recordFrame, RING } from '../fpsStats';

describe('fps stats', () => {
  it('reads zeros with no frame', () => {
    const out = { fps: 1, worst: 1 };
    frameStats(makeRing(), 1000, 2000, out);
    expect(out).toEqual({ fps: 0, worst: 0 });
  });

  it('averages the frames of the window and finds the worst', () => {
    const r = makeRing();
    let t = 0;
    for (let i = 0; i < 120; i++) {
      const dt = i === 100 ? 50 : 1000 / 60;
      t += dt;
      recordFrame(r, t, dt);
    }
    const out = { fps: 0, worst: 0 };
    frameStats(r, t, 2000, out);
    expect(out.worst).toBe(50);
    expect(out.fps).toBeGreaterThan(55);
    expect(out.fps).toBeLessThan(60);
  });

  it('leaves out frames older than the window and wraps the ring', () => {
    const r = makeRing();
    let t = 0;
    // A slow stretch long ago, then RING + 10 smooth frames.
    for (let i = 0; i < 10; i++) recordFrame(r, (t += 100), 100);
    for (let i = 0; i < RING + 10; i++) recordFrame(r, (t += 10), 10);
    const out = { fps: 0, worst: 0 };
    frameStats(r, t, 2000, out);
    expect(out.worst).toBe(10);
    expect(out.fps).toBeCloseTo(100);
  });
});
