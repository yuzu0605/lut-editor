import { parseCube, serializeCube } from '../core/cube-file';
import type { Lut } from '../core/lut';
import type { LutDocument } from './editor';

export interface ImportedLut {
  document: LutDocument;
  /** 変換したことなど、画面で知らせる内容 */
  notes: string[];
}

/** .cube を読み込み、編集できるサイズにそろえる */
export function importCube(text: string, fileName: string, editSize: number): ImportedLut {
  const { lut, title, clipped } = parseCube(text);
  const notes: string[] = [];
  let edited = lut;
  if (lut.size !== editSize) {
    edited = lut.resample(editSize);
    const diff = largestDifference(lut, edited) * 100;
    notes.push(
      `${lut.size}×${lut.size}×${lut.size} のLUTを ${editSize}×${editSize}×${editSize} に変換しました。` +
        (diff < 0.05 ? '元との差はありません。' : `元との色の差は最大 ${diff.toFixed(1)}% です。`),
    );
  }
  if (clipped) notes.push('0〜1を超える値があったので、範囲内に切りそろえました。');
  const name = fileName.replace(/\.cube$/i, '') || title || 'LUT';
  return { document: { lut: edited, name, sourceSize: lut.size }, notes };
}

export function exportCube(doc: Readonly<LutDocument>): { fileName: string; text: string } {
  const base = doc.sourceSize === null ? 'MyLUT' : `${doc.name}_edited`;
  return { fileName: `${base}_${doc.lut.size}.cube`, text: serializeCube(doc.lut, base) };
}

function largestDifference(source: Lut, converted: Lut): number {
  let max = 0;
  for (let i = 0; i < source.count; i++) {
    const a = source.output(i);
    const b = converted.sample(source.input(i));
    for (let c = 0; c < 3; c++) max = Math.max(max, Math.abs(a[c] - b[c]));
  }
  return max;
}
