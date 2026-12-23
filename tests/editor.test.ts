import { describe, expect, it } from 'vitest';
import { CORNER_CHROMA, rgbToWorld, worldToRgb, type Vec3 } from '../src/core/space';
import { neutralCurve, sampleCurve } from '../src/core/tone';
import { warperCorners } from '../src/core/warper';
import { Camera } from '../src/editor/camera';
import { Editor } from '../src/editor/editor';
import { keepInGamut } from '../src/editor/gamut';
import { exportCube, importCube } from '../src/editor/lut-files';
import { Lut } from '../src/core/lut';

const make = () => new Editor(17, 1e9);

describe('編集', () => {
  it('カラーワーパーと、影響範囲100で同じ点を動かした結果が一致する', () => {
    const [a, b] = [make(), make()];
    a.setInfluence(0.2);
    b.setInfluence(1);
    const { index } = warperCorners(a.lut)[2];
    for (const [e, influence] of [[a, 1], [b, undefined]] as const) {
      const g = e.beginGrab(index, influence)!;
      g.moveTo([0.2, -0.3, 0.1]);
      g.end();
    }
    expect(a.lut.data).toEqual(b.lut.data);
  });
  it('LUTの変形が、カーブにもワーパーにも表れる', () => {
    const e = make();
    e.setInfluence(0.4);
    let g = e.beginGrab(e.lut.indexOf(8, 8, 8))!;
    g.moveTo([0.1, 0.1, 0.1]);
    g.end();
    expect(sampleCurve(neutralCurve(e.lut), 0.5)).toBeCloseTo(0.6);
    const red = warperCorners(e.lut)[0].index;
    g = e.beginGrab(red)!;
    g.moveTo([-0.2, 0.1, 0.1]);
    g.end();
    const [x, , z] = rgbToWorld(e.lut.output(red));
    expect(Math.hypot(x, z)).toBeLessThan(CORNER_CHROMA - 0.2);
  });
  it('1回のドラッグが1回分。戻る・進む・リセット・リセットの取り消しができる', () => {
    const e = make();
    const first = e.lut.data.slice();
    const g = e.beginGrab(900)!;
    for (let i = 1; i <= 5; i++) g.moveTo([i * 0.02, 0, 0]);
    expect(e.canUndo).toBe(false); // 途中では戻れない
    g.end();
    const moved = e.lut.data.slice();
    e.undo();
    expect(e.lut.data).toEqual(first);
    expect(e.canUndo).toBe(false);
    e.redo();
    expect(e.lut.data).toEqual(moved);
    e.reset();
    expect(e.lut.data).toEqual(first);
    e.undo();
    expect(e.lut.data).toEqual(moved);
  });
  it('途中でやめたとき・動かさなかったときは、元のままで履歴も増えない', () => {
    const e = make();
    const first = e.lut.data.slice();
    const g = e.beginGrab(900)!;
    g.moveTo([0.2, 0, 0]);
    g.cancel();
    e.beginGrab(900)!.end();
    const t = e.beginTone(0.5)!;
    t.moveTo(0.2);
    t.cancel();
    expect(e.lut.data).toEqual(first);
    expect(e.canUndo).toBe(false);
  });
  it('つかんだまま影響範囲を変えても、つかんだ点の位置は変わらない', () => {
    const e = make();
    const c = e.lut.indexOf(8, 8, 8);
    const g = e.beginGrab(c)!;
    g.moveTo([0.1, 0, 0]);
    const wide = e.lut.output(e.lut.indexOf(12, 8, 8))[0];
    e.setInfluence(0.05);
    expect(e.lut.output(c)[0]).toBeCloseTo(0.6);
    expect(e.lut.output(e.lut.indexOf(12, 8, 8))[0]).toBeCloseTo(0.75);
    expect(wide).toBeGreaterThan(0.75);
    g.end();
  });
  it('両手で2点を同時に動かすと、どちらも指した場所へ来て、1回で戻せる', () => {
    const e = make();
    const first = e.lut.data.slice();
    const [a, b] = [e.lut.indexOf(6, 8, 8), e.lut.indexOf(10, 8, 8)];
    const [ga, gb] = [e.beginGrab(a)!, e.beginGrab(b)!];
    ga.moveTo([0, 0.1, 0]);
    gb.moveTo([0, -0.1, 0.05]);
    const check = () => {
      e.lut.output(a).forEach((v, i) => expect(v).toBeCloseTo([6 / 16, 0.6, 0.5][i], 4));
      e.lut.output(b).forEach((v, i) => expect(v).toBeCloseTo([10 / 16, 0.4, 0.55][i], 4));
    };
    check();
    expect(e.beginGrab(5)).toBeNull();
    ga.end();
    check();
    gb.end();
    check();
    e.undo();
    expect(e.lut.data).toEqual(first);
    expect(e.canUndo).toBe(false);
  });
  it('均すと、尖った点がなだらかになる', () => {
    const e = make();
    const c = e.lut.indexOf(8, 8, 8);
    e.setInfluence(0);
    const g = e.beginGrab(c)!;
    g.moveTo([0.2, 0.2, 0.2]);
    g.end();
    e.setInfluence(0.5);
    const s = e.beginSmooth(c)!;
    for (let i = 0; i < 60; i++) e.tick(1 / 60);
    s.end();
    expect(e.lut.output(c)[0]).toBeLessThan(0.53);
    e.undo();
    expect(e.lut.output(c)[0]).toBeCloseTo(0.7);
  });
});

describe('LUTの読み込みと書き出し', () => {
  it('違うサイズは編集サイズに変換し、そのことを知らせる', () => {
    const text = exportCube({ lut: Lut.identity(33), name: 'x', sourceSize: 33 }).text;
    const { document, notes } = importCube(text, 'Film.cube', 17);
    expect(document).toMatchObject({ name: 'Film', sourceSize: 33 });
    expect(document.lut.size).toBe(17);
    expect(notes[0]).toContain('33×33×33');
    expect(exportCube(document).fileName).toBe('Film_edited_17.cube');
  });
});

describe('色の範囲の端での動き', () => {
  const camera = new Camera();
  camera.width = 1000;
  camera.height = 800;
  it('カーソルが立方体の上にある間は、点がカーソルの真下に来る', () => {
    const target = rgbToWorld([0.5, 0.5, 0.5]).map((v, i) => v + camera.basis().back[i] * 1.5) as Vec3;
    const kept = keepInGamut(camera, target);
    for (const v of worldToRgb(kept)) expect(v > -1e-6 && v < 1 + 1e-6).toBe(true);
    const [p, q] = [camera.project(target), camera.project(kept)];
    expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeLessThan(0.01);
  });
  it('外へ引っぱっても範囲内に収まり、急に飛ばない', () => {
    const { right, up } = camera.basis();
    let last: Vec3 | null = null;
    for (let k = 0; k <= 400; k++) {
      const a = (k / 400) * Math.PI * 2;
      const kept = keepInGamut(camera, [0, 1, 2].map((i) => (right[i] * Math.cos(a) + up[i] * Math.sin(a)) * 1.4) as Vec3);
      for (const v of worldToRgb(kept)) expect(v > -1e-3 && v < 1 + 1e-3).toBe(true);
      if (last) expect(Math.hypot(...kept.map((v, i) => v - last![i]))).toBeLessThan(0.1);
      last = kept;
    }
  });
});
