import { Lut } from './lut';
import { clamp01, type Vec3 } from './space';

export interface CubeFile {
  title: string | null;
  lut: Lut;
  /** 0〜1に収まっていない値があり、切りそろえたか */
  clipped: boolean;
}

/** 読めなかった理由をそのまま画面に出せるエラー */
export class CubeFileError extends Error {}

const MAX_SIZE = 129;

export function parseCube(text: string): CubeFile {
  let title: string | null = null;
  let size = 0;
  let min: Vec3 = [0, 0, 0];
  let max: Vec3 = [1, 1, 1];
  const values: number[] = [];

  const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/);
  lines.forEach((raw, n) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const fail = (why: string): never => {
      throw new CubeFileError(`${n + 1}行目: ${why}`);
    };
    const numbers = (parts: string[], count: number): number[] => {
      const v = parts.map(Number);
      if (v.length !== count || v.some((x) => !Number.isFinite(x))) fail(`数値が${count}個並んでいません`);
      return v;
    };
    if (/^[-+.\d]/.test(line)) {
      if (!size) fail('LUTのサイズ（LUT_3D_SIZE）より先にデータがあります');
      if (values.length >= size ** 3 * 3) fail('データの行が多すぎます');
      const v = numbers(line.split(/\s+/), 3);
      values.push(v[0], v[1], v[2]);
      return;
    }
    const [keyword, ...rest] = line.split(/\s+/);
    switch (keyword.toUpperCase()) {
      case 'TITLE':
        title = line.slice(5).trim().replace(/^"|"$/g, '') || null;
        break;
      case 'LUT_3D_SIZE':
        [size] = numbers(rest, 1);
        if (!Number.isInteger(size) || size < 2 || size > MAX_SIZE) fail(`サイズは2〜${MAX_SIZE}に対応しています`);
        break;
      case 'LUT_1D_SIZE':
        fail('1D LUTには対応していません。3D LUTの .cube を選んでください');
        break;
      case 'DOMAIN_MIN':
        min = numbers(rest, 3) as Vec3;
        break;
      case 'DOMAIN_MAX':
        max = numbers(rest, 3) as Vec3;
        break;
      case 'LUT_3D_INPUT_RANGE': {
        const [a, b] = numbers(rest, 2);
        min = [a, a, a];
        max = [b, b, b];
        break;
      }
      default: // 知らない見出しは読み飛ばす
    }
  });

  if (!size) throw new CubeFileError('3D LUTのサイズ（LUT_3D_SIZE）が見つかりません');
  if (values.length !== size ** 3 * 3) {
    throw new CubeFileError(`データが足りません（${size ** 3}行必要ですが、${values.length / 3}行でした）`);
  }
  if (min.some((v, i) => v >= max[i])) throw new CubeFileError('入力範囲（DOMAIN）の指定が正しくありません');

  const clipped = values.some((v) => v < -1e-6 || v > 1 + 1e-6);
  let lut = new Lut(size, Float32Array.from(values, clamp01));
  if (min.some((v) => v !== 0) || max.some((v) => v !== 1)) lut = remapDomain(lut, min, max);
  return { title, lut, clipped };
}

/** 入力範囲が0〜1でないLUTを、0〜1の入力で使える形に直す */
function remapDomain(source: Lut, min: Vec3, max: Vec3): Lut {
  const next = new Lut(source.size);
  for (let i = 0; i < next.count; i++) {
    const p = next.input(i).map((v, c) => (v - min[c]) / (max[c] - min[c])) as Vec3;
    next.data.set(source.sample(p), i * 3);
  }
  return next;
}

export function serializeCube(lut: Lut, title: string): string {
  const safeTitle = title.replace(/["\r\n]/g, ' ').trim();
  const lines = [
    `TITLE "${safeTitle}"`,
    `LUT_3D_SIZE ${lut.size}`,
    'DOMAIN_MIN 0.0 0.0 0.0',
    'DOMAIN_MAX 1.0 1.0 1.0',
  ];
  const d = lut.data;
  for (let o = 0; o < d.length; o += 3) {
    lines.push(`${d[o].toFixed(6)} ${d[o + 1].toFixed(6)} ${d[o + 2].toFixed(6)}`);
  }
  return lines.join('\n') + '\n';
}
