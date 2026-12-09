import { COURT_ZOOM, courtZoom, coverRadius, irisRadius, SCENE_FROM, sceneScale } from '../swoosh';

describe('the swoosh', () => {
  it('zooms the court from 1 to COURT_ZOOM with an even speed', () => {
    expect(courtZoom(0)).toBe(1);
    expect(courtZoom(1)).toBeCloseTo(COURT_ZOOM);
    expect(courtZoom(-1)).toBe(1);
    expect(courtZoom(2)).toBeCloseTo(COURT_ZOOM);
    // Equal steps of k multiply the scale by the same factor.
    expect(courtZoom(0.5) / courtZoom(0.25)).toBeCloseTo(courtZoom(0.25));
  });

  it('grows the catch scene to full size', () => {
    expect(sceneScale(0)).toBe(SCENE_FROM);
    expect(sceneScale(1)).toBe(1);
    expect(sceneScale(0.5)).toBeGreaterThan(SCENE_FROM);
  });

  it('opens the portal from the rim size until it covers the screen', () => {
    const cover = coverRadius(187, 206, 375, 812);
    expect(cover).toBeCloseTo(Math.hypot(188, 606));
    expect(irisRadius(0, 30, cover)).toBe(30);
    expect(irisRadius(0.4, 30, cover)).toBeGreaterThan(30);
    expect(irisRadius(0.4, 30, cover)).toBeLessThan(cover);
    expect(irisRadius(0.85, 30, cover)).toBeGreaterThan(cover);
    expect(irisRadius(1, 30, cover)).toBeGreaterThan(cover);
    // Bad input stays at the start size.
    expect(irisRadius(0.5, 30, 10)).toBe(30);
  });
});
