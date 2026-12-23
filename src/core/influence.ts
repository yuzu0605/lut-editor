import { CORNER_CHROMA, smoothstep } from './space';

/** 1点を動かしたとき、他の点がどれだけついてくるか（0〜1） */
export interface WeightField {
  weights: Float32Array;
  /** 重みが0でない点だけの一覧（大きなLUTで計算を減らすため） */
  active: Uint32Array;
}

/**
 * auto  : 影響範囲が広いとき、鮮やかな点はパイ状・中心の点は丸く広がる
 * round : 常に丸く広がる（均すブラシ用）
 */
export type InfluenceShape = 'auto' | 'round';

/** 影響範囲（0〜1）を、RGB空間での球の半径にする。0なら1点だけ。 */
export function influenceRadius(size: number, influence: number): number {
  const single = 0.95 / (size - 1);
  return single + (1 - single) * Math.pow(influence, 1.5);
}

/**
 * 重みは「入力色どうしの近さ」で決める。
 * 変形後の位置で決めると、潰れて重なった点を二度と引き離せなくなるため。
 */
export function computeInfluence(
  size: number,
  center: number,
  influence: number,
  shape: InfluenceShape = 'auto',
): WeightField {
  const n = size;
  const m = n - 1;
  const weights = new Float32Array(n * n * n);
  const active = new Uint32Array(n * n * n);
  let count = 0;

  const cr = (center % n) / m;
  const cg = (Math.floor(center / n) % n) / m;
  const cb = Math.floor(center / (n * n)) / m;
  const cx = (cb - cg) * Math.SQRT1_2;
  const cz = (cg + cb - 2 * cr) / Math.sqrt(6);
  const cChroma = Math.hypot(cx, cz);

  const radius = influenceRadius(n, influence);
  const invR2 = 1 / (radius * radius);
  // どれだけパイ状にするか：鮮やかな点ほど、範囲が広いほどパイに寄せる
  const pie =
    shape === 'round' ? 0 : smoothstep(0.2, 0.8, cChroma / CORNER_CHROMA) * smoothstep(0.45, 1, influence);

  for (let b = 0, i = 0; b < n; b++)
    for (let g = 0; g < n; g++)
      for (let r = 0; r < n; r++, i++) {
        const pr = r / m;
        const pg = g / m;
        const pb = b / m;
        let w = 0;
        if (pie < 1) {
          const d2 = ((pr - cr) ** 2 + (pg - cg) ** 2 + (pb - cb) ** 2) * invR2;
          if (d2 < 1) w = (1 - d2) * (1 - d2) * (1 - pie);
        }
        if (pie > 0) {
          w += pie * pieWeight((pb - pg) * Math.SQRT1_2, (pg + pb - 2 * pr) / Math.sqrt(6), cx, cz, cChroma);
        }
        if (w > 1e-5) {
          weights[i] = w;
          active[count++] = i;
        }
      }
  weights[center] = 1;
  return { weights, active: active.slice(0, count) };
}

/**
 * カラーワーパーの1点を動かしたときの重み。
 * 色相の方向は、となりの頂点（60度先）でちょうど0。
 * 中心からの距離には比例し、無彩色の軸は動かない。
 */
function pieWeight(x: number, z: number, cx: number, cz: number, cChroma: number): number {
  const chroma = Math.hypot(x, z);
  if (chroma < 1e-9) return 0;
  const cos = Math.min(1, (x * cx + z * cz) / (chroma * cChroma));
  if (cos <= 0.5) return 0;
  // 直線（六角形の辺がまっすぐなまま動く）と、なめらかな曲線の中間にして、折れ目を目立たなくする
  const sin = Math.sqrt(1 - cos * cos);
  const straight = 1 - sin / (sin + (Math.sqrt(3) * cos - sin) / 2);
  const round = 0.5 + 0.5 * (4 * cos * cos * cos - 3 * cos); // (1 + cos 3θ) / 2
  const hue = 0.6 * straight + 0.4 * round;
  const t = Math.min(1, chroma / cChroma);
  // 軸の近くだけ少し緩める。t を超えないので、彩度を0まで下げても反対の色へ裏返らない
  const ease = 0.12;
  return hue * ((t * t * (1 + ease)) / (t + ease));
}
