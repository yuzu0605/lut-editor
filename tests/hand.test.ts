import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LineReader, readPhoneFrame } from '../server/line-reader';
import type { Vec3 } from '../src/core/space';
import { Camera } from '../src/editor/camera';
import { DisplayLut } from '../src/editor/display-lut';
import { Editor } from '../src/editor/editor';
import { SpatialControl } from '../src/editor/spatial-control';
import { HandInput } from '../src/input/hand/hand-input';
import { HandTracker, type RawFrame, type RawHand } from '../src/input/hand/hand-tracker';

/** 親指と人差し指を gap だけ離した、at でつまむ手 */
function hand(at: Vec3, gap: number, side: RawHand['side'] = 'right'): RawHand {
  const positions: number[] = [];
  for (let i = 0; i < 21; i++) {
    const p = i === 4 ? [-gap / 2, 0, 0] : i === 8 ? [gap / 2, 0, 0] : [0.02, -0.06 - i * 0.001, 0];
    positions.push(at[0] + p[0], at[1] + p[1], at[2] + p[2]);
  }
  return { side, positions, confidences: Array(21).fill(0.9), depthValid: Array(21).fill(true) };
}

describe('iPhoneからのデータ', () => {
  const line = readFileSync(new URL('./fixtures/handtrack-frame.json', import.meta.url), 'utf8');
  it('HandTrackの本物の形式を読める', () => {
    const frame = readPhoneFrame(line) as RawFrame;
    expect(frame.time).toBe(1234.5);
    expect(frame.hands[0].side).toBe('right');
    expect(frame.hands[0].positions[2]).toBeCloseTo(0.4);
    expect(Object.keys(frame.hands[0])).not.toContain('imagePoints');
  });
  it('壊れたデータや別の種類のデータは無視する', () => {
    for (const s of ['{', 'null', '{"ping":{"sent":1}}', '{"frame":{"_0":{"captureTime":1}}}']) expect(readPhoneFrame(s)).toBeNull();
  });
  it('細切れに届いても、1件ずつに直せる', () => {
    const got: string[] = [];
    const reader = new LineReader((l) => got.push(l));
    for (const b of Buffer.from('あい\nうえお\n\nか\n')) reader.push(Buffer.from([b]));
    reader.push(Buffer.from('1\n2\n3'));
    expect(got).toEqual(['あい', 'うえお', 'か', '1', '2']);
  });
});

describe('つまむ判定', () => {
  const run = (tracker: HandTracker, t: number, gap: number, at: Vec3 = [0, 0, 0.4]) =>
    tracker.process({ time: t, hands: [hand(at, gap)] }).get('right')!;
  it('閉じるとつまみ、一瞬開いただけでは離さず、開き続けると離す', () => {
    const tracker = new HandTracker();
    let t = 0;
    const go = (gap: number, frames: number) => {
      let h = run(tracker, (t += 1 / 30), gap);
      for (let i = 1; i < frames; i++) h = run(tracker, (t += 1 / 30), gap);
      return h.pinching;
    };
    expect(go(0.08, 10)).toBe(false);
    expect(go(0.01, 20)).toBe(true);
    expect(go(0.035, 20)).toBe(true); // 境目ではパタパタしない
    expect(go(0.09, 3)).toBe(true);
    expect(go(0.01, 10)).toBe(true);
    expect(go(0.09, 30)).toBe(false);
  });
  it('手を短い間見失っても、つまんだままにする', () => {
    const tracker = new HandTracker();
    for (let i = 0; i < 20; i++) run(tracker, i / 30, 0.01);
    expect(tracker.process({ time: 19 / 30 + 0.3, hands: [] }).get('right')?.pinching).toBe(true);
    expect(tracker.process({ time: 19 / 30 + 0.6, hands: [] }).size).toBe(0);
  });
  it('左右の判定が途中で入れ替わっても、同じ手として追う', () => {
    const tracker = new HandTracker();
    const [l, r]: Vec3[] = [[-0.1, 0, 0.4], [0.1, 0, 0.4]];
    for (let i = 0; i < 5; i++) tracker.process({ time: i / 30, hands: [hand(l, 0.08, 'left'), hand(r, 0.08, 'right')] });
    const out = tracker.process({ time: 5 / 30, hands: [hand(l, 0.08, 'right'), hand(r, 0.08, 'left')] });
    expect(out.get('left')!.pinchPoint[0]).toBeLessThan(0);
    expect(out.get('right')!.pinchPoint[0]).toBeGreaterThan(0);
  });
});

describe('手で動かす', () => {
  const setup = () => {
    const editor = new Editor(17, 1e9);
    const camera = new Camera();
    const display = new DisplayLut(editor);
    const input = new HandInput(new SpatialControl(editor, camera, display), new HandTracker());
    let t = 0;
    const play = (at: (k: number) => Vec3, gap: number, frames: number) => {
      const shown: number[] = [];
      for (let i = 0; i < frames; i++) {
        t += 1 / 30;
        input.receive({ time: t, hands: [hand(at(i / frames), gap)] }, t);
        for (let f = 0; f < 4; f++) { // 画面は毎秒120コマ
          input.update(1 / 120);
          display.update(1 / 120);
          if (editor.selection !== null) shown.push(editor.lut.output(editor.selection)[0]);
        }
      }
      return shown;
    };
    return { editor, camera, input, play };
  };
  it('つまんで動かして離すと、点が動いて1回分の履歴になる', () => {
    const { editor, play } = setup();
    play(() => [0, 0, 0.4], 0.08, 20);
    expect(editor.hover).not.toBeNull();
    play(() => [0, 0, 0.4], 0.01, 15);
    expect(editor.isEditing).toBe(true);
    play((k) => [0.05 * k, 0, 0.4], 0.01, 30);
    play(() => [0.05, 0, 0.4], 0.09, 20);
    expect(editor.isEditing).toBe(false);
    expect(editor.canUndo).toBe(true);
    editor.undo();
    expect(editor.canUndo).toBe(false);
  });
  it('毎秒30回のデータでも、画面では段々にならずなめらかに動く', () => {
    const { play } = setup();
    play(() => [0, 0, 0.4], 0.08, 20);
    play(() => [0, 0, 0.4], 0.01, 15);
    const xs = play((k) => [0.05 * k, 0, 0.4], 0.01, 30).slice(40);
    const steps = xs.slice(1).map((v, i) => Math.abs(v - xs[i]));
    const mean = steps.reduce((a, b) => a + b) / steps.length;
    expect(mean).toBeGreaterThan(0);
    expect(Math.max(...steps)).toBeLessThan(mean * 2);
    expect(Math.min(...steps)).toBeGreaterThan(mean * 0.4);
  });
  it('LUTの外でつまむと、LUTは変わらず視点だけ回る', () => {
    const { editor, camera, play } = setup();
    const before = camera.basis().back;
    play(() => [0.25, 0, 0.4], 0.08, 20);
    play(() => [0.25, 0, 0.4], 0.01, 15);
    play((k) => [0.25 + 0.08 * k, 0, 0.4], 0.01, 30);
    for (let i = 0; i < 60; i++) camera.update(1 / 60);
    expect(editor.canUndo || editor.isEditing).toBe(false);
    expect(Math.abs(camera.basis().back[0] - before[0])).toBeGreaterThan(0.1);
  });
});
