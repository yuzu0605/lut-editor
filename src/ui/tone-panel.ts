import type { Lut } from '../core/lut';
import { clamp01, lightness, type Vec3 } from '../core/space';
import { neutralCurve, sampleCurve } from '../core/tone';
import type { Editor, ToneSession } from '../editor/editor';
import { prepare } from './canvas2d';

const PAD = 9;

/** トーンカーブ。LUTの黒→白の軸をそのまま線にして見せ、どこでもつかんで上下に動かせる。 */
export class TonePanel {
  private session: { edit: ToneSession; x: number; startY: number } | null = null;
  private hoverX: number | null = null;

  constructor(private readonly canvas: HTMLCanvasElement, editor: Editor, private readonly redraw: () => void) {
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || this.session) return;
      const x = this.toX(e);
      const edit = editor.beginTone(x);
      if (!edit) return;
      canvas.setPointerCapture(e.pointerId);
      this.session = { edit, x, startY: e.clientY };
    });
    canvas.addEventListener('pointermove', (e) => {
      if (this.session) this.session.edit.moveTo((this.session.startY - e.clientY) / this.span().h);
      else this.hoverX = this.toX(e);
      this.redraw();
    });
    canvas.addEventListener('pointerup', () => this.close(true));
    canvas.addEventListener('pointercancel', () => this.close(false));
    canvas.addEventListener('pointerleave', () => {
      this.hoverX = null;
      this.redraw();
    });
    addEventListener('keydown', (e) => { if (e.code === 'Escape') this.close(false); });
  }

  private close(keep: boolean): void {
    if (!this.session) return;
    if (keep) this.session.edit.end();
    else this.session.edit.cancel();
    this.session = null;
    this.redraw();
  }

  private span(): { w: number; h: number } {
    return { w: this.canvas.clientWidth - PAD * 2, h: this.canvas.clientHeight - PAD * 2 };
  }

  private toX(e: PointerEvent): number {
    return clamp01((e.clientX - this.canvas.getBoundingClientRect().left - PAD) / this.span().w);
  }

  draw(lut: Lut, probe: Vec3 | null): void {
    const { ctx } = prepare(this.canvas);
    const { w, h } = this.span();
    const X = (x: number) => PAD + x * w;
    const Y = (y: number) => PAD + (1 - y) * h;
    const line = (x0: number, y0: number, x1: number, y1: number) => {
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    };
    const curve = neutralCurve(lut);

    ctx.fillStyle = '#19191a';
    ctx.fillRect(PAD, PAD, w, h);
    // 横線は、軸に並ぶ点の今の高さ。間隔がそのまま密度になる
    const every = Math.max(1, Math.round((lut.size - 1) / 16));
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgb(255 255 255 / 0.1)';
    for (let i = 0; i < curve.length; i += every) line(X(0), Y(curve[i]), X(1), Y(curve[i]));
    ctx.strokeStyle = 'rgb(255 255 255 / 0.06)';
    for (let i = 1; i < 4; i++) line(X(i / 4), Y(0), X(i / 4), Y(1));
    ctx.strokeStyle = 'rgb(255 255 255 / 0.2)';
    ctx.setLineDash([2, 4]);
    line(X(0), Y(0), X(1), Y(1));
    ctx.setLineDash([]);

    const plot = (ys: ArrayLike<number>) => {
      ctx.beginPath();
      for (let p = 0; p <= w; p += 1.5) ctx.lineTo(PAD + p, Y(sampleCurve(ys, p / w)));
      ctx.lineTo(X(1), Y(ys[ys.length - 1]));
    };

    // 無彩色に色がついているときは、RGBごとの線もうっすら見せる
    const rgb = [0, 1, 2].map((c) => curve.map((_, i) => lut.data[lut.indexOf(i, i, i) * 3 + c]));
    if (rgb.some((ys) => ys.some((v, i) => Math.abs(v - curve[i]) > 0.004))) {
      ctx.lineWidth = 1;
      ['#d8605a', '#5fb36a', '#5a86dc'].forEach((color, c) => {
        ctx.strokeStyle = color;
        ctx.globalAlpha = 0.75;
        plot(rgb[c]);
        ctx.stroke();
      });
      ctx.globalAlpha = 1;
    }

    const x = this.session?.x ?? this.hoverX;
    if (x !== null) {
      // つかめる範囲を、点ではなく幅のある光で示す
      const glow = ctx.createLinearGradient(X(x) - w * 0.2, 0, X(x) + w * 0.2, 0);
      const strength = this.session ? 0.13 : 0.08;
      glow.addColorStop(0, 'rgb(255 255 255 / 0)');
      glow.addColorStop(0.5, `rgb(255 255 255 / ${strength})`);
      glow.addColorStop(1, 'rgb(255 255 255 / 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(PAD, PAD, w, h);
    }

    plot(curve);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#f2f2f2';
    ctx.lineWidth = 2;
    ctx.stroke();

    if (probe) {
      const p = lightness(...probe);
      ctx.strokeStyle = 'rgb(255 255 255 / 0.55)';
      ctx.lineWidth = 1;
      line(X(p), Y(0), X(p), Y(1));
    }
  }
}
