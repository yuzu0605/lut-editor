import { rgbToWorld, worldToRgb, worldToRgbDelta, type Vec3 } from '../core/space';
import type { Camera } from './camera';
import type { DisplayLut } from './display-lut';
import type { Editor, SmoothSession } from './editor';

/** 3D空間の中でつかんでいる間の操作。移動量は「つかんだ所からの合計」で渡す。 */
export interface SpatialGrab {
  readonly index: number;
  /** つかんだ瞬間の点の位置 */
  readonly origin: Vec3;
  moveTo(worldDelta: Vec3): void;
  end(): void;
  cancel(): void;
}

/**
 * 3D空間に対してできることの一覧。入力機器（マウス、キーボード、手）は
 * 自分の信号をここの言葉に直すだけで、LUTの計算には触れない。
 */
export class SpatialControl {
  constructor(
    readonly editor: Editor,
    readonly camera: Camera,
    private readonly display: DisplayLut,
  ) {}

  positionOf(index: number): Vec3 {
    return rgbToWorld(this.display.lut.output(index));
  }

  /** 画面上の位置から点を選ぶ。手前の点を優先し、選択中の点は隠れていても選べる。 */
  pick(x: number, y: number, reach = 13): number | null {
    const { camera, display, editor } = this;
    if (editor.selection !== null) {
      const p = camera.project(this.positionOf(editor.selection));
      if (Math.hypot(p.x - x, p.y - y) < reach) return editor.selection;
    }
    const m = camera.viewProjection();
    const data = display.lut.data;
    const [hw, hh] = [camera.width / 2, camera.height / 2];
    const slack = (2.2 / (editor.size - 1)) / reach;
    let best: number | null = null;
    let bestScore = Infinity;
    for (let i = 0, o = 0; o < data.length; i++, o += 3) {
      const [r, g, b] = [data[o] - 0.5, data[o + 1] - 0.5, data[o + 2] - 0.5];
      const wx = (b - g) * Math.SQRT1_2;
      const wy = (r + g + b) * 0.5773502691896258;
      const wz = (g + b - 2 * r) * 0.4082482904638631;
      const w = m[3] * wx + m[7] * wy + m[11] * wz + m[15];
      if (w < 0.05) continue;
      const dx = ((m[0] * wx + m[4] * wy + m[8] * wz + m[12]) / w + 1) * hw - x;
      if (dx > reach || dx < -reach) continue;
      const dy = (1 - (m[1] * wx + m[5] * wy + m[9] * wz + m[13]) / w) * hh - y;
      const d2 = dx * dx + dy * dy;
      if (d2 > reach * reach) continue;
      const score = w + Math.sqrt(d2) * slack;
      if (score < bestScore) {
        bestScore = score;
        best = i;
      }
    }
    return best;
  }

  /**
   * 3D空間の位置にいちばん近い点（手のように、直接3D位置が分かる入力用）。
   * depthAxis の方向（画面の奥行き）は見た目でも測定でもずれやすいので、半分に数える。
   */
  nearest(position: Vec3, maxDistance: number, depthAxis: Vec3): number | null {
    // 回転しても距離は変わらないので、RGBのまま比べる
    const [pr, pg, pb] = worldToRgb(position);
    const [ar, ag, ab] = worldToRgbDelta(depthAxis);
    const data = this.display.lut.data;
    let best: number | null = null;
    let bestDistance = maxDistance * maxDistance;
    for (let i = 0, o = 0; o < data.length; i++, o += 3) {
      const r = data[o] - pr;
      const g = data[o + 1] - pg;
      const b = data[o + 2] - pb;
      const depth = r * ar + g * ag + b * ab;
      const d = r * r + g * g + b * b - 0.75 * depth * depth;
      if (d < bestDistance) {
        bestDistance = d;
        best = i;
      }
    }
    return best;
  }

  grab(index: number): SpatialGrab | null {
    const origin = this.positionOf(index);
    const session = this.editor.beginGrab(index);
    if (!session) return null;
    return {
      index,
      origin,
      moveTo: (d) => session.moveTo(worldToRgbDelta(d)),
      end: session.end,
      cancel: session.cancel,
    };
  }

  smooth(index: number): SmoothSession | null {
    return this.editor.beginSmooth(index);
  }

  focusSelection(): void {
    const { selection } = this.editor;
    if (selection === null) this.camera.lookFrom('front');
    else this.camera.focus(this.positionOf(selection));
  }
}
