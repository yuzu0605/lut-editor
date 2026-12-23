/**
 * RGBの立方体を「黒が下・白が上」に立てる座標変換。
 *
 * 真上から見たとき、赤が上・黄が左上・緑が左下…と反時計回りに並ぶ
 * （ベクトルスコープや色相環と同じ向き）。
 *   X = 右、Y = 明るさ、Z = 手前
 */
export type Vec3 = [number, number, number];

const S2 = Math.SQRT1_2;
const S3 = 1 / Math.sqrt(3);
const S6 = 1 / Math.sqrt(6);

/** 無彩色の軸から、いちばん鮮やかな6つの角までの水平距離 */
export const CORNER_CHROMA = Math.sqrt(2 / 3);

/** 移動量（向きと長さ）の変換：RGB → 3D空間 */
export function rgbToWorldDelta([r, g, b]: Vec3): Vec3 {
  return [(b - g) * S2, (r + g + b) * S3, (g + b - 2 * r) * S6];
}

/** 移動量の変換：3D空間 → RGB（回転だけなので転置が逆変換） */
export function worldToRgbDelta([x, y, z]: Vec3): Vec3 {
  return [y * S3 - 2 * z * S6, -x * S2 + y * S3 + z * S6, x * S2 + y * S3 + z * S6];
}

/** 位置の変換：立方体の中心（中間グレー）が原点 */
export function rgbToWorld([r, g, b]: Vec3): Vec3 {
  return rgbToWorldDelta([r - 0.5, g - 0.5, b - 0.5]);
}

export function worldToRgb(p: Vec3): Vec3 {
  const [r, g, b] = worldToRgbDelta(p);
  return [r + 0.5, g + 0.5, b + 0.5];
}

/** 明るさ（立てた立方体の高さを 0〜1 にしたもの） */
export function lightness(r: number, g: number, b: number): number {
  return (r + g + b) / 3;
}

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function smoothstep(a: number, b: number, v: number): number {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
}
