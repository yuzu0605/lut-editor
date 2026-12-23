import { describe, expect, it } from 'vitest';
import { CubeFileError, parseCube, serializeCube } from '../src/core/cube-file';
import { Lut } from '../src/core/lut';

const body = (n: number, f = (v: number) => v) => {
  const d = Lut.identity(n).data;
  const lines: string[] = [];
  for (let i = 0; i < d.length; i += 3) lines.push([d[i], d[i + 1], d[i + 2]].map((v) => f(v).toFixed(6)).join(' '));
  return lines.join('\n');
};

describe('.cube', () => {
  it('書き出して読み直すと同じになる', () => {
    const lut = Lut.identity(17);
    for (let i = 0; i < lut.data.length; i++) lut.data[i] = lut.data[i] ** 1.3;
    const text = serializeCube(lut, 'テスト');
    const back = parseCube(text);
    expect(back.title).toBe('テスト');
    expect(back.lut.size).toBe(17);
    lut.data.forEach((v, i) => expect(back.lut.data[i]).toBeCloseTo(v, 5));
    expect(text.trim().split('\n').length).toBe(4 + 17 ** 3);
  });
  it('赤がいちばん速く変わる並びで書き出す', () => {
    const lines = serializeCube(Lut.identity(17), 'x').split('\n');
    expect(lines[5]).toBe('0.062500 0.000000 0.000000');
  });
  it('コメント・空行・Windowsの改行・BOM・指数表記があっても読める', () => {
    const text = `\uFEFF# comment\r\nTITLE "My Look"\r\n\r\nLUT_3D_SIZE 2\r\n${body(2).replaceAll('\n', '\r\n').replace('1.000000', '1e0')}\r\n`;
    expect(parseCube(text)).toMatchObject({ title: 'My Look', clipped: false });
  });
  it('入力範囲の指定を反映する', () => {
    const { lut } = parseCube(`LUT_3D_SIZE 3\nDOMAIN_MIN 0 0 0\nDOMAIN_MAX 2 2 2\n${body(3)}`);
    expect(lut.sample([1, 1, 1])[0]).toBeCloseTo(0.5);
  });
  it('0〜1を超える値は切りそろえて知らせる', () => {
    const file = parseCube(`LUT_3D_SIZE 2\n${body(2, (v) => v * 1.2)}`);
    expect(file.clipped).toBe(true);
    expect(Math.max(...file.lut.data)).toBe(1);
  });
  it.each([
    ['サイズなし', '0 0 0'],
    ['行が足りない', 'LUT_3D_SIZE 2\n0 0 0'],
    ['行が多い', `LUT_3D_SIZE 2\n${body(2)}\n0 0 0`],
    ['数値でない', 'LUT_3D_SIZE 2\n0 abc 0'],
    ['1D LUT', 'LUT_1D_SIZE 2\n0 0 0\n1 1 1'],
    ['空', ''],
  ])('壊れたファイルは理由つきで断る：%s', (_, text) => {
    expect(() => parseCube(text)).toThrow(CubeFileError);
  });
});
