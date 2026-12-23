import { describe, expect, it } from 'vitest';
import { applyMove, smoothStep } from '../src/core/deform';
import { History } from '../src/core/history';
import { computeInfluence } from '../src/core/influence';
import { Lut } from '../src/core/lut';
import { rgbToWorld, rgbToWorldDelta, worldToRgb, worldToRgbDelta, type Vec3 } from '../src/core/space';
import { warperCorners, warperOutline } from '../src/core/warper';

const close = (a: ArrayLike<number>, b: ArrayLike<number>, eps = 1e-5) => {
  expect(a.length).toBe(b.length);
  for (let i = 0; i < a.length; i++) expect(Math.abs(a[i] - b[i])).toBeLessThan(eps);
};

describe('立方体の傾き', () => {
  it('黒が下、白が上で、無彩色は垂直な線に並ぶ', () => {
    const black = rgbToWorld([0, 0, 0]);
    const white = rgbToWorld([1, 1, 1]);
    expect(white[1]).toBeGreaterThan(0.8);
    expect(black[1]).toBeCloseTo(-white[1]);
    for (const v of [0, 0.3, 0.7, 1]) close([rgbToWorld([v, v, v])[0], rgbToWorld([v, v, v])[2]], [0, 0]);
  });
  it('行って戻ると元に戻り、長さも変わらない', () => {
    close(worldToRgb(rgbToWorld([0.2, 0.7, 0.4])), [0.2, 0.7, 0.4]);
    const d: Vec3 = [0.3, -0.2, 0.5];
    close(worldToRgbDelta(rgbToWorldDelta(d)), d);
    expect(Math.hypot(...rgbToWorldDelta(d))).toBeCloseTo(Math.hypot(...d));
  });
});

describe('LUT', () => {
  it.each([2, 17, 33, 65])('何もしないLUTは色を変えない（%i）', (n) => {
    const lut = Lut.identity(n);
    for (const c of [[0, 0, 0], [1, 1, 1], [0.123, 0.9, 0.51], [1, 0, 0.33]] as Vec3[]) close(lut.sample(c), c);
  });
  it('サイズ変換しても、なめらかな変形はほぼ保たれる', () => {
    const lut = Lut.identity(33);
    for (let i = 0; i < lut.data.length; i++) lut.data[i] = lut.data[i] ** 1.4;
    const small = lut.resample(17);
    expect(small.size).toBe(17);
    close(small.sample([0.31, 0.62, 0.87]), lut.sample([0.31, 0.62, 0.87]), 0.004);
  });
});

describe('影響範囲', () => {
  const lut = Lut.identity(17);
  it('最小なら1点だけ動く', () => {
    expect(computeInfluence(17, lut.indexOf(8, 8, 8), 0).active.length).toBe(1);
  });
  it('範囲を広げるほど、動く点が増える', () => {
    const counts = [0, 0.25, 0.5, 0.75, 1].map((v) => computeInfluence(17, lut.indexOf(8, 8, 8), v).active.length);
    for (let i = 1; i < counts.length; i++) expect(counts[i]).toBeGreaterThan(counts[i - 1]);
  });
  it('重みはつかんだ点で1、どこでも0〜1に収まる', () => {
    for (const c of [0, 16, lut.indexOf(8, 8, 8), lut.indexOf(12, 3, 5)])
      for (const v of [0, 0.4, 0.8, 1]) {
        const { weights } = computeInfluence(17, c, v);
        expect(weights[c]).toBe(1);
        for (const w of weights) expect(w >= 0 && w <= 1 + 1e-6).toBe(true);
      }
  });
  it('最大で鮮やかな点は、となりの頂点と無彩色の軸を動かさないパイ状になる', () => {
    const corners = warperCorners(lut);
    const { weights } = computeInfluence(17, corners[0].index, 1);
    corners.slice(1).forEach((c) => expect(weights[c.index]).toBe(0));
    for (let i = 0; i < 17; i++) expect(weights[lut.indexOf(i, i, i)]).toBe(0);
    // 赤の彩度を半分にした色は、およそ半分ついてくる
    const half = weights[lut.indexOf(8, 0, 0)];
    expect(half).toBeGreaterThan(0.4);
    expect(half).toBeLessThan(0.5);
  });
  it('最大でも中心の点は、向きによらず丸く広がる', () => {
    const { weights } = computeInfluence(17, lut.indexOf(8, 8, 8), 1);
    const w = [[14, 8, 8], [8, 14, 8], [8, 8, 14], [2, 8, 8], [8, 2, 8]].map(([r, g, b]) => weights[lut.indexOf(r, g, b)]);
    w.forEach((v) => expect(v).toBeCloseTo(w[0], 5));
    expect(w[0]).toBeGreaterThan(0.3);
  });
});

describe('点を動かす', () => {
  it('つかんだ点は動かした分だけ正確に動き、色の範囲から出ない', () => {
    const lut = Lut.identity(17);
    const c = lut.indexOf(8, 8, 8);
    const out = lut.data.slice();
    applyMove(lut.data, out, computeInfluence(17, c, 0.6), [0.1, -0.2, 0.05]);
    close(new Lut(17, out).output(c), [0.6, 0.3, 0.55]);
    applyMove(lut.data, out, computeInfluence(17, c, 1), [2, 2, -2]);
    for (const v of out) expect(v >= 0 && v <= 1).toBe(true);
  });
  it('元の場所へ戻せば、LUTも完全に元に戻る', () => {
    const lut = Lut.identity(17);
    const field = computeInfluence(17, 900, 0.7);
    const out = lut.data.slice();
    applyMove(lut.data, out, field, [0.5, 0.1, -0.9]);
    applyMove(lut.data, out, field, [0, 0, 0]);
    expect(out).toEqual(lut.data);
  });
  it('鮮やかな赤をグレーまで引いても、反対の色へ裏返らない', () => {
    const lut = Lut.identity(17);
    const red = lut.indexOf(16, 0, 0);
    const out = lut.data.slice();
    applyMove(lut.data, out, computeInfluence(17, red, 1), [-2 / 3, 1 / 3, 1 / 3]);
    for (let i = 0; i <= 16; i++) {
      const o = lut.indexOf(i, 0, 0) * 3;
      expect(out[o]).toBeGreaterThanOrEqual(out[o + 1] - 1e-6);
    }
  });
});

const roughness = (lut: Lut) => {
  const n = lut.size;
  let sum = 0;
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 1; r < n - 1; r++) {
    const o = lut.indexOf(r, g, b) * 3;
    for (let c = 0; c < 3; c++) sum += (lut.data[o - 3 + c] + lut.data[o + 3 + c] - 2 * lut.data[o + c]) ** 2;
  }
  return Math.sqrt(sum / n ** 3);
};
const everywhere = (n: number) => ({ weights: new Float32Array(n ** 3).fill(1), active: Uint32Array.from({ length: n ** 3 }, (_, i) => i) });

describe('均す', () => {
  it('均等に並んだLUTは何度均しても変わらない', () => {
    const lut = Lut.identity(17);
    const scratch = new Float32Array(lut.data.length);
    for (let i = 0; i < 100; i++) smoothStep(lut.data, scratch, 17, everywhere(17), 0.5);
    close(lut.data, Lut.identity(17).data, 1e-4);
  });
  it.each([5, 17, 33])('ばらばらに乱した点が、回数とともに滑らかになる（%i）', (n) => {
    const lut = Lut.identity(n);
    let seed = 7;
    for (let i = 0; i < lut.data.length; i++) {
      seed = (seed * 16807) % 2147483647;
      lut.data[i] = lut.data[i] * 0.8 + 0.1 + (seed / 2147483647 - 0.5) * 0.12;
    }
    const scratch = new Float32Array(lut.data.length);
    let before = roughness(lut);
    const first = before;
    for (let k = 0; k < 6; k++) {
      for (let i = 0; i < 10; i++) smoothStep(lut.data, scratch, n, everywhere(n), 0.5);
      const now = roughness(lut);
      expect(now).toBeLessThan(before);
      before = now;
    }
    expect(before).toBeLessThan(first * 0.1);
  });
  it('飛び出した角も周りになじむ', () => {
    const lut = Lut.identity(17);
    const red = lut.indexOf(16, 0, 0);
    lut.data.set([0.6, 0.3, 0.3], red * 3);
    const scratch = new Float32Array(lut.data.length);
    const field = computeInfluence(17, red, 0.5, 'round');
    for (let i = 0; i < 60; i++) smoothStep(lut.data, scratch, 17, field, 0.5);
    expect(roughness(lut)).toBeLessThan(0.002);
  });
});

describe('カラーワーパー', () => {
  it('輪郭線は、LUTを真上から見た外周そのもの', () => {
    const lut = Lut.identity(17);
    const path = warperOutline(lut);
    expect(new Set(path).size).toBe(96);
    for (const i of path) {
      const c = lut.output(i);
      expect(Math.max(...c) - Math.min(...c)).toBeCloseTo(1); // 外周 = いちばん鮮やかな色
    }
    // となり合う点どうしがつながっている
    path.forEach((p, k) => {
      const a = lut.output(p);
      const b = lut.output(path[(k + 1) % path.length]);
      expect(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])).toBeCloseTo(1 / 16);
    });
  });
});

describe('進む・戻る', () => {
  it('戻る・進む・新しい変更で先の履歴が消える', () => {
    const h = new History<string>((s) => s.length, 100);
    h.record('a');
    h.record('b');
    expect(h.undo('c')).toBe('b');
    expect(h.undo('b')).toBe('a');
    expect(h.undo('a')).toBeNull();
    expect(h.redo('a')).toBe('b');
    h.record('b');
    expect(h.canRedo).toBe(false);
  });
  it('上限を超えたら古いものから捨てる', () => {
    const h = new History<string>((s) => s.length, 6);
    ['aaa', 'bbb', 'ccc'].forEach((s) => h.record(s));
    expect(h.undo('x')).toBe('ccc');
    expect(h.undo('x')).toBe('bbb');
    expect(h.canUndo).toBe(false);
  });
});
