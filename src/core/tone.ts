import type { Lut } from './lut';
import { clamp01, lightness, smoothstep } from './space';

/**
 * トーンカーブ。カーブ自体のデータは持たず、常にLUTの黒→白の軸から読み取る。
 * だから、LUTを変形すればカーブが変わり、カーブを動かせばLUTが変わる。
 */

/** 黒→白の軸に並ぶ点の明るさ（入力の順） */
export function neutralCurve(lut: Lut): Float32Array {
  const n = lut.size;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const [r, g, b] = lut.output(lut.indexOf(i, i, i));
    out[i] = lightness(r, g, b);
  }
  return out;
}

/** なめらかで、点の間で行き過ぎない曲線として値を読む（単調3次補間） */
export function sampleCurve(ys: ArrayLike<number>, x: number): number {
  const n = ys.length;
  const p = clamp01(x) * (n - 1);
  const i = Math.min(Math.floor(p), n - 2);
  const t = p - i;
  const slope = (k: number) => ys[k + 1] - ys[k];
  const tangent = (k: number) => {
    if (k === 0) return slope(0);
    if (k === n - 1) return slope(n - 2);
    const a = slope(k - 1);
    const b = slope(k);
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  };
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    ys[i] * (2 * t3 - 3 * t2 + 1) +
    tangent(i) * (t3 - 2 * t2 + t) +
    ys[i + 1] * (3 * t2 - 2 * t3) +
    tangent(i + 1) * (t3 - t2)
  );
}

const TABLE_SIZE = 512;
const STEPS = 32;
const WIDTH = 0.24;

/**
 * 明るさ from を to へ動かす変換表（明るさ → 新しい明るさ）を作る。
 *
 * 足し算で一気に動かすと、大きく動かしたとき明暗が逆転する。
 * そこで少しずつ流すように動かし、どれだけ動かしても順番が入れ替わらないようにする。
 * 広がりは「出力の明るさ」で測るので、軸の点が密な所ではカーブの広い範囲が、
 * まばらな所では狭い範囲が動く。
 */
export function buildToneWarp(from: number, to: number): Float32Array {
  const target = clamp01(to);
  const table = new Float32Array(TABLE_SIZE);
  // 端の近くをつかんだときだけ、黒や白そのものも動く
  const holdBlack = smoothstep(0.02, 0.14, from);
  const holdWhite = smoothstep(0.02, 0.14, 1 - from);
  const velocity = (y: number, c: number) => {
    const d = (y - c) / WIDTH;
    const black = 1 - holdBlack * (1 - smoothstep(0, Math.max(c, 1e-3), y));
    const white = 1 - holdWhite * (1 - smoothstep(0, Math.max(1 - c, 1e-3), 1 - y));
    return Math.exp(-0.5 * d * d) * black * white;
  };
  const step = (target - from) / STEPS;
  for (let i = 0; i < TABLE_SIZE; i++) {
    let y = i / (TABLE_SIZE - 1);
    for (let k = 0; k < STEPS; k++) {
      const c = from + step * k;
      const mid = y + 0.5 * step * velocity(y, c);
      y += step * velocity(mid, c + step * 0.5);
    }
    table[i] = clamp01(y);
  }
  // 計算の誤差で順番が入れ替わらないようにする
  for (let i = 1; i < TABLE_SIZE; i++) table[i] = Math.max(table[i], table[i - 1]);
  return table;
}

export function readWarp(table: Float32Array, y: number): number {
  const p = clamp01(y) * (table.length - 1);
  const i = Math.min(Math.floor(p), table.length - 2);
  return table[i] + (table[i + 1] - table[i]) * (p - i);
}

/** 全部の点を上下（明るさ）だけ動かす。色みの方向には動かさない。 */
export function applyToneWarp(base: Float32Array, out: Float32Array, table: Float32Array): void {
  for (let o = 0; o < base.length; o += 3) {
    const y = lightness(base[o], base[o + 1], base[o + 2]);
    const d = readWarp(table, y) - y;
    out[o] = clamp01(base[o] + d);
    out[o + 1] = clamp01(base[o + 1] + d);
    out[o + 2] = clamp01(base[o + 2] + d);
  }
}
