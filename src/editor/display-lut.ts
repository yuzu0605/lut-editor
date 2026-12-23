import { Lut } from '../core/lut';
import type { Editor } from './editor';

const DURATION = 0.24;

/**
 * 画面に見せるLUT。普段は編集中のLUTと同じで、
 * 戻る・リセット・読み込みのときだけ、前の形からなめらかに移り変わる。
 */
export class DisplayLut {
  readonly lut: Lut;
  private from: Float32Array | null = null;
  private time = 0;
  private seen = 0;

  constructor(private readonly editor: Editor) {
    this.lut = editor.lut.clone();
    this.seen = editor.revision;
  }

  /** 中身が変わったら true */
  update(dt: number): boolean {
    const { editor, lut } = this;
    if (editor.revision !== this.seen) {
      this.seen = editor.revision;
      if (editor.transition) {
        editor.transition = false;
        this.from = lut.data.slice();
        this.time = 0;
      } else if (editor.isEditing) {
        this.from = null;
      }
      if (!this.from) {
        lut.data.set(editor.lut.data);
        return true;
      }
    }
    if (!this.from) return false;
    this.time += dt;
    const t = Math.min(1, this.time / DURATION);
    const k = 1 - (1 - t) ** 3;
    const to = editor.lut.data;
    for (let i = 0; i < to.length; i++) lut.data[i] = this.from[i] + (to[i] - this.from[i]) * k;
    if (t === 1) {
      lut.data.set(to);
      this.from = null;
    }
    return true;
  }
}
