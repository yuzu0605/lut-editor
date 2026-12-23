import type { Lut } from '../core/lut';
import { CORNER_CHROMA, rgbToWorld, worldToRgbDelta, type Vec3 } from '../core/space';
import { warperCorners, warperOutline, warperWeb } from '../core/warper';
import type { Editor, GrabSession } from '../editor/editor';
import { css, prepare } from './canvas2d';

const REACH = 26;

/** 六角形のカラーワーパー。LUTを真上から見た形をそのまま描き、6つの角をつかめる。 */
export class WarperPanel {
  private session: { edit: GrabSession; corner: number; x: number; y: number } | null = null;
  private hover: number | null = null;
  private readonly web: number[][];
  private readonly outline: number[];

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly editor: Editor,
    private readonly shown: Lut,
    private readonly redraw: () => void,
  ) {
    this.web = warperWeb(shown);
    this.outline = warperOutline(shown);
    canvas.addEventListener('pointerdown', (e) => {
      const corner = this.cornerAt(e);
      if (e.button !== 0 || this.session || corner === null) return;
      const edit = editor.beginGrab(warperCorners(shown)[corner].index, 1);
      if (!edit) return;
      canvas.setPointerCapture(e.pointerId);
      this.session = { edit, corner, x: e.clientX, y: e.clientY };
      this.redraw();
    });
    canvas.addEventListener('pointermove', (e) => {
      if (this.session) {
        const s = this.scale();
        // パネルの右・下は、3D空間の右・手前と同じ
        const d: Vec3 = [(e.clientX - this.session.x) / s, 0, (e.clientY - this.session.y) / s];
        this.session.edit.moveTo(worldToRgbDelta(d));
        return;
      }
      const corner = this.cornerAt(e);
      canvas.style.cursor = corner === null ? 'default' : 'grab';
      this.setHover(corner);
    });
    canvas.addEventListener('pointerup', () => this.close(true));
    canvas.addEventListener('pointercancel', () => this.close(false));
    canvas.addEventListener('pointerleave', () => { if (!this.session) this.setHover(null); });
    addEventListener('keydown', (e) => { if (e.code === 'Escape') this.close(false); });
  }

  private setHover(corner: number | null): void {
    if (corner === this.hover) return;
    this.hover = corner;
    this.editor.setHover(corner === null ? null : warperCorners(this.shown)[corner].index);
    this.redraw();
  }

  private close(keep: boolean): void {
    if (!this.session) return;
    if (keep) this.session.edit.end();
    else this.session.edit.cancel();
    this.session = null;
    this.redraw();
  }

  private scale(): number {
    return (Math.min(this.canvas.clientWidth, this.canvas.clientHeight) / 2 - 12) / CORNER_CHROMA;
  }

  private toPanel(color: Vec3): [number, number] {
    const [x, , z] = rgbToWorld(color);
    const s = this.scale();
    return [this.canvas.clientWidth / 2 + x * s, this.canvas.clientHeight / 2 + z * s];
  }

  private cornerAt(e: PointerEvent): number | null {
    const r = this.canvas.getBoundingClientRect();
    let best: number | null = null;
    let bestDistance = REACH;
    warperCorners(this.shown).forEach(({ index }, k) => {
      const [x, y] = this.toPanel(this.shown.output(index));
      const d = Math.hypot(e.clientX - r.left - x, e.clientY - r.top - y);
      if (d < bestDistance) {
        bestDistance = d;
        best = k;
      }
    });
    return best;
  }

  draw(lut: Lut, probe: Vec3 | null): void {
    const { ctx } = prepare(this.canvas);
    const at = (i: number) => this.toPanel(lut.output(i));

    // 変形前の六角形
    ctx.beginPath();
    for (const { index } of warperCorners(lut)) ctx.lineTo(...this.toPanel(lut.input(index)));
    ctx.closePath();
    ctx.fillStyle = '#19191a';
    ctx.fill();
    ctx.setLineDash([2, 4]);
    ctx.strokeStyle = 'rgb(255 255 255 / 0.22)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.lineJoin = ctx.lineCap = 'round';
    const colored = (path: number[], width: number, alpha: number) => {
      ctx.lineWidth = width;
      for (let k = 1; k < path.length; k++) {
        const [a, b] = [lut.output(path[k - 1]), lut.output(path[k])];
        ctx.strokeStyle = css(a.map((v, c) => (v + b[c]) / 2) as Vec3, alpha);
        ctx.beginPath();
        ctx.moveTo(...at(path[k - 1]));
        ctx.lineTo(...at(path[k]));
        ctx.stroke();
      }
    };
    this.web.forEach((path) => colored(path, 1, 0.55));
    colored([...this.outline, this.outline[0]], 2.5, 1);

    const hot = this.session?.corner ?? this.hover;
    warperCorners(lut).forEach(({ index }, k) => {
      const [x, y] = at(index);
      ctx.beginPath();
      ctx.arc(x, y, k === hot ? 8 : 6, 0, Math.PI * 2);
      ctx.fillStyle = css(lut.output(index));
      ctx.fill();
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = 'rgb(0 0 0 / 0.5)';
      ctx.stroke();
      ctx.lineWidth = 1.75;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
    });

    if (probe) {
      const c = lut.sample(probe);
      ctx.beginPath();
      ctx.arc(...this.toPanel(c), 4.5, 0, Math.PI * 2);
      ctx.fillStyle = css(c);
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
    }
  }
}
