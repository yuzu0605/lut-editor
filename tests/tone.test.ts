import { describe, expect, it } from 'vitest';
import { Lut } from '../src/core/lut';
import { rgbToWorld } from '../src/core/space';
import { applyToneWarp, buildToneWarp, neutralCurve, readWarp, sampleCurve } from '../src/core/tone';

describe('トーンカーブ', () => {
  it('何もしないLUTでは斜めの直線', () => {
    const c = neutralCurve(Lut.identity(17));
    for (const x of [0, 0.13, 0.5, 0.9, 1]) expect(sampleCurve(c, x)).toBeCloseTo(x);
  });
  it('つかんだ所が、動かした所へ正確に来る', () => {
    for (const [a, b] of [[0.5, 0.7], [0.25, 0.1], [0.8, 0.95], [0, 0.2], [1, 0.8], [0.1, 0.5]])
      expect(readWarp(buildToneWarp(a, b), a)).toBeCloseTo(b, 2);
  });
  it('大きく動かしても明暗の順番は逆転しない。中間を動かす間、黒と白は動かない', () => {
    for (const [a, b] of [[0.5, 1], [0.5, 0], [0.2, 0.9], [0.8, 0.1]]) {
      const t = buildToneWarp(a, b);
      for (let i = 1; i < t.length; i++) expect(t[i]).toBeGreaterThanOrEqual(t[i - 1]);
      expect(t[0]).toBeCloseTo(0);
      expect(t[t.length - 1]).toBeCloseTo(1);
    }
  });
  it('カーブを動かすとLUTが上下だけに動き、LUTから読み直したカーブも同じ形になる', () => {
    const lut = Lut.identity(17);
    const next = lut.clone();
    const warp = buildToneWarp(0.5, 0.65);
    applyToneWarp(lut.data, next.data, warp);
    expect(sampleCurve(neutralCurve(next), 0.5)).toBeCloseTo(0.65, 2);
    const i = lut.indexOf(10, 7, 6);
    const [a, b] = [rgbToWorld(lut.output(i)), rgbToWorld(next.output(i))];
    expect(b[0]).toBeCloseTo(a[0]);
    expect(b[2]).toBeCloseTo(a[2]);
    expect(b[1]).toBeGreaterThan(a[1] + 0.1);
  });
  it('軸の点が密な所では、カーブの広い範囲が一緒に動く', () => {
    const flat = Lut.identity(17);
    for (let i = 0; i < flat.data.length; i++) flat.data[i] = 0.4 + flat.data[i] * 0.2; // 0.4〜0.6に密集
    const moved = (lut: Lut) => {
      const next = lut.clone();
      applyToneWarp(lut.data, next.data, buildToneWarp(0.5, 0.55));
      const [a, b] = [neutralCurve(lut), neutralCurve(next)];
      return b.filter((v, i) => v - a[i] > 0.03).length;
    };
    expect(moved(flat)).toBeGreaterThan(moved(Lut.identity(17)));
  });
});
