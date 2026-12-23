/** 編集するLUTの1辺の点数。65などに変えても動く（URLに ?size=65 を付けて試せる）。 */
export const DEFAULT_LUT_SIZE = 17;

/** 進む・戻るのために覚えておく量の上限（バイト） */
export const HISTORY_BYTES = 200 * 1024 * 1024;

/** 画像の長辺の上限（ピクセル） */
export const MAX_IMAGE_SIZE = 1280;

export function lutSizeFromUrl(search: string): number {
  const n = Number(new URLSearchParams(search).get('size'));
  return Number.isInteger(n) && n >= 5 && n <= 65 ? n : DEFAULT_LUT_SIZE;
}
