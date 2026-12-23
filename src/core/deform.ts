import type { WeightField } from './influence';
import { clamp01, type Vec3 } from './space';

/** base を、重みに応じて delta（RGB）だけ動かした結果を out に書く。色の範囲（0〜1）からは出ない。 */
export function applyMove(base: Float32Array, out: Float32Array, field: WeightField, delta: Vec3): void {
  const { weights, active } = field;
  const [dr, dg, db] = delta;
  for (let k = 0; k < active.length; k++) {
    const i = active[k];
    const w = weights[i];
    const o = i * 3;
    out[o] = clamp01(base[o] + dr * w);
    out[o + 1] = clamp01(base[o + 1] + dg * w);
    out[o + 2] = clamp01(base[o + 2] + db * w);
  }
}

export interface Pull {
  index: number;
  field: WeightField;
  delta: Vec3;
}

/**
 * 2点を同時に動かす（両手用）。
 * 影響範囲が重なると互いに引っぱり合うので、その分を差し引き、どちらの点も指した場所へ来るようにする。
 */
export function applyPulls(base: Float32Array, out: Float32Array, pulls: Pull[]): void {
  if (pulls.length === 1) {
    applyMove(base, out, pulls[0].field, pulls[0].delta);
    return;
  }
  const [a, b] = pulls;
  const ab = b.field.weights[a.index];
  const ba = a.field.weights[b.index];
  const det = Math.max(0.35, 1 - ab * ba); // ほぼ同じ場所をつかんだときに、動きが暴れないように
  const da = a.delta.map((v, i) => (v - ab * b.delta[i]) / det);
  const db = b.delta.map((v, i) => (v - ba * a.delta[i]) / det);
  const [wa, wb] = [a.field.weights, b.field.weights];
  for (const { active } of [a.field, b.field])
    for (let k = 0; k < active.length; k++) {
      const i = active[k];
      for (let c = 0, o = i * 3; c < 3; c++, o++) out[o] = clamp01(base[o] + da[c] * wa[i] + db[c] * wb[i]);
    }
}

/**
 * 凸凹を1回分均す。各点を「まわりの点から予想される位置」へ近づける。
 * 端の点は内側の2点を延長して予想するので、均等に並んだLUTは何度均しても縮まない。
 */
export function smoothStep(
  data: Float32Array,
  scratch: Float32Array,
  size: number,
  field: WeightField,
  strength: number,
): void {
  const { weights, active } = field;
  const n = size;
  const strides = [3, 3 * n, 3 * n * n];
  for (let k = 0; k < active.length; k++) {
    const i = active[k];
    const o = i * 3;
    const coords = [i % n, Math.floor(i / n) % n, Math.floor(i / (n * n))];
    let r = 0;
    let g = 0;
    let b = 0;
    for (let a = 0; a < 3; a++) {
      const s = strides[a];
      const c = coords[a];
      let p: number, q: number, wp: number, wq: number;
      if (c > 0 && c < n - 1) {
        p = o - s; q = o + s; wp = 0.5; wq = 0.5;
      } else if (n > 2) {
        const dir = c === 0 ? s : -s;
        p = o + dir; q = o + 2 * dir; wp = 2; wq = -1;
      } else {
        p = o; q = o; wp = 1; wq = 0;
      }
      r += data[p] * wp + data[q] * wq;
      g += data[p + 1] * wp + data[q + 1] * wq;
      b += data[p + 2] * wp + data[q + 2] * wq;
    }
    const w = weights[i] * strength;
    scratch[o] = clamp01(data[o] + (r / 3 - data[o]) * w);
    scratch[o + 1] = clamp01(data[o + 1] + (g / 3 - data[o + 1]) * w);
    scratch[o + 2] = clamp01(data[o + 2] + (b / 3 - data[o + 2]) * w);
  }
  for (let k = 0; k < active.length; k++) {
    const o = active[k] * 3;
    data[o] = scratch[o];
    data[o + 1] = scratch[o + 1];
    data[o + 2] = scratch[o + 2];
  }
}
