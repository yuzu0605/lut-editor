import type { Lut } from './lut';

/**
 * 六角形のカラーワーパー。トーンカーブと同じく自分ではデータを持たず、
 * LUTの6つの角とそれをつなぐ辺を、真上から見た形をそのまま使う。
 */
export interface WarperCorner {
  name: string;
  index: number;
}

const CORNERS: [string, number, number, number][] = [
  ['赤', 1, 0, 0],
  ['黄', 1, 1, 0],
  ['緑', 0, 1, 0],
  ['シアン', 0, 1, 1],
  ['青', 0, 0, 1],
  ['マゼンタ', 1, 0, 1],
];

export function warperCorners(lut: Lut): WarperCorner[] {
  const m = lut.size - 1;
  return CORNERS.map(([name, r, g, b]) => ({ name, index: lut.indexOf(r * m, g * m, b * m) }));
}

/** 赤→黄→緑→シアン→青→マゼンタ→（赤）とたどる、輪郭線の格子点 */
export function warperOutline(lut: Lut): number[] {
  const m = lut.size - 1;
  const path: number[] = [];
  CORNERS.forEach(([, r0, g0, b0], k) => {
    const [, r1, g1, b1] = CORNERS[(k + 1) % 6];
    for (let i = 0; i < m; i++) {
      path.push(
        lut.indexOf(r0 * m + (r1 - r0) * i, g0 * m + (g1 - g0) * i, b0 * m + (b1 - b0) * i),
      );
    }
  });
  return path;
}

/** 白を中心にした上側3面の網目（変形の様子を見せるための線） */
export function warperWeb(lut: Lut, divisions = 4): number[][] {
  const m = lut.size - 1;
  const lines: number[][] = [];
  const at = (face: number, u: number, v: number) =>
    face === 0 ? lut.indexOf(m, u, v) : face === 1 ? lut.indexOf(v, m, u) : lut.indexOf(u, v, m);
  for (let face = 0; face < 3; face++)
    for (let d = 1; d <= divisions; d++) {
      const c = Math.round((d / divisions) * m);
      lines.push(Array.from({ length: m + 1 }, (_, i) => at(face, c, i)));
      lines.push(Array.from({ length: m + 1 }, (_, i) => at(face, i, c)));
    }
  return lines;
}
