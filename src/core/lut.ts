import { clamp01, type Vec3 } from './space';

/**
 * 3D LUT。各格子点が「入力色 → 出力色」を持つ。
 * 並びは .cube と同じで、赤がいちばん速く変わる（r + g*N + b*N*N）。
 */
export class Lut {
  readonly data: Float32Array;

  constructor(readonly size: number, data?: Float32Array) {
    if (!Number.isInteger(size) || size < 2) throw new Error(`LUTのサイズが正しくありません: ${size}`);
    const length = size ** 3 * 3;
    if (data && data.length !== length) throw new Error('LUTのデータ数がサイズと合っていません');
    this.data = data ?? new Float32Array(length);
  }

  static identity(size: number): Lut {
    const lut = new Lut(size);
    const m = size - 1;
    let o = 0;
    for (let b = 0; b < size; b++)
      for (let g = 0; g < size; g++)
        for (let r = 0; r < size; r++) {
          lut.data[o++] = r / m;
          lut.data[o++] = g / m;
          lut.data[o++] = b / m;
        }
    return lut;
  }

  get count(): number {
    return this.size ** 3;
  }

  clone(): Lut {
    return new Lut(this.size, this.data.slice());
  }

  indexOf(r: number, g: number, b: number): number {
    return r + this.size * (g + this.size * b);
  }

  /** 格子点の出力色 */
  output(index: number): Vec3 {
    const o = index * 3;
    return [this.data[o], this.data[o + 1], this.data[o + 2]];
  }

  /** 格子点の入力色 */
  input(index: number): Vec3 {
    const n = this.size;
    const m = n - 1;
    return [(index % n) / m, (Math.floor(index / n) % n) / m, Math.floor(index / (n * n)) / m];
  }

  /** 入力色にいちばん近い格子点 */
  nearestIndex([r, g, b]: Vec3): number {
    const m = this.size - 1;
    const q = (v: number) => Math.round(clamp01(v) * m);
    return this.indexOf(q(r), q(g), q(b));
  }

  /** 四面体補間で色を変換する（render/image-renderer.ts のシェーダーと同じ計算） */
  sample([r, g, b]: Vec3): Vec3 {
    const n = this.size;
    const m = n - 1;
    const p = [clamp01(r) * m, clamp01(g) * m, clamp01(b) * m];
    const base = p.map((v) => Math.min(Math.floor(v), m - 1));
    const f = p.map((v, i) => v - base[i]);
    const stride = [1, n, n * n];
    const order = [0, 1, 2].sort((x, y) => f[y] - f[x]);
    let index = this.indexOf(base[0], base[1], base[2]);
    const weights = [1 - f[order[0]], f[order[0]] - f[order[1]], f[order[1]] - f[order[2]], f[order[2]]];
    const out: Vec3 = [0, 0, 0];
    for (let k = 0; k < 4; k++) {
      if (k > 0) index += stride[order[k - 1]];
      for (let c = 0; c < 3; c++) out[c] += this.data[index * 3 + c] * weights[k];
    }
    return out;
  }

  /** 別のサイズに変換する */
  resample(size: number): Lut {
    if (size === this.size) return this.clone();
    const next = Lut.identity(size);
    for (let i = 0; i < next.count; i++) next.data.set(this.sample(next.input(i)), i * 3);
    return next;
  }
}
