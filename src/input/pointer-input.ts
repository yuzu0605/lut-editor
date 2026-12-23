import type { Vec3 } from '../core/space';
import type { Camera } from '../editor/camera';
import { keepInGamut } from '../editor/gamut';
import type { SmoothSession } from '../editor/editor';
import type { SpatialControl, SpatialGrab } from '../editor/spatial-control';
import type { Constraint, HeldKeys } from './constraint';

const DRAG_START = 3;
const ORBIT_SPEED = 0.0065;

type Gesture =
  | { kind: 'press'; index: number | null }
  | { kind: 'orbit' | 'pan' }
  | { kind: 'grab'; grab: SpatialGrab; startX: number; startY: number }
  | { kind: 'smooth'; session: SmoothSession };

/** マウス・トラックパッドの動きを、3D空間の操作に直す */
export class PointerInput {
  private gesture: Gesture | null = null;
  private last = { x: 0, y: 0 };
  private start = { x: 0, y: 0 };
  private hoverAt: { x: number; y: number } | null = null;

  constructor(
    private readonly element: HTMLElement,
    private readonly control: SpatialControl,
    private readonly keys: HeldKeys,
  ) {
    element.addEventListener('pointerdown', this.down);
    element.addEventListener('pointermove', this.move);
    element.addEventListener('pointerup', this.up);
    element.addEventListener('pointercancel', () => this.cancel());
    element.addEventListener('pointerleave', () => {
      this.hoverAt = null;
      if (!this.gesture) this.control.editor.setHover(null);
    });
    element.addEventListener('wheel', this.wheel, { passive: false });
    element.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /** ホバー判定は1コマに1回で足りる */
  update(): void {
    if (this.gesture?.kind === 'grab') this.dragTo(this.last.x, this.last.y);
    if (this.gesture || !this.hoverAt) return;
    const { editor } = this.control;
    const index = this.keys.has('Space') ? null : this.control.pick(this.hoverAt.x, this.hoverAt.y);
    editor.setHover(index);
    this.setCursor(index === null ? 'orbit' : 'point');
  }

  /** 動かしている途中なら、なかったことにする */
  cancel(): boolean {
    const g = this.gesture;
    this.gesture = null;
    if (g?.kind === 'grab') g.grab.cancel();
    else if (g?.kind === 'smooth') g.session.cancel();
    else return false;
    return true;
  }

  private point(e: MouseEvent): { x: number; y: number } {
    const r = this.element.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private down = (e: PointerEvent): void => {
    if (this.gesture) return;
    const p = this.point(e);
    this.start = this.last = p;
    this.element.setPointerCapture(e.pointerId);
    (document.activeElement as HTMLElement | null)?.blur();
    const { control, keys } = this;

    if (e.button === 1 || (e.button === 2 && e.shiftKey)) this.gesture = { kind: 'pan' };
    else if (e.button === 2 || keys.has('Space')) this.gesture = { kind: 'orbit' };
    else {
      const index = control.pick(p.x, p.y);
      const smoothing = e.shiftKey || control.editor.tool === 'smooth';
      const session = smoothing && index !== null ? control.smooth(index) : null;
      this.gesture = session ? { kind: 'smooth', session } : { kind: 'press', index };
      if (session) control.editor.setHover(null);
    }
    if (this.gesture.kind === 'orbit' || this.gesture.kind === 'pan') control.editor.setHover(null);
    this.setCursor(this.gesture.kind);
  };

  private move = (e: PointerEvent): void => {
    const p = this.point(e);
    const [dx, dy] = [p.x - this.last.x, p.y - this.last.y];
    const { control } = this;
    const g = this.gesture;
    this.last = p;
    this.hoverAt = p;
    if (!g) return;
    switch (g.kind) {
      case 'orbit':
        control.camera.orbit(-dx * ORBIT_SPEED, dy * ORBIT_SPEED);
        break;
      case 'pan':
        control.camera.pan(dx, dy);
        break;
      case 'smooth': {
        const index = control.pick(p.x, p.y, 24);
        if (index !== null) g.session.moveTo(index);
        break;
      }
      case 'press': {
        if (Math.hypot(p.x - this.start.x, p.y - this.start.y) < DRAG_START) return;
        const grab = g.index === null ? null : control.grab(g.index);
        control.editor.setHover(null);
        this.gesture = grab ? { kind: 'grab', grab, startX: this.start.x, startY: this.start.y } : { kind: 'orbit' };
        this.setCursor(this.gesture.kind);
        break;
      }
    }
  };

  private up = (e: PointerEvent): void => {
    const g = this.gesture;
    if (!g) return;
    this.last = this.point(e);
    if (g.kind === 'press') this.control.editor.select(g.index);
    if (g.kind === 'grab') {
      this.dragTo(this.last.x, this.last.y);
      g.grab.end();
    }
    if (g.kind === 'smooth') g.session.end();
    this.gesture = null;
    this.hoverAt = this.last;
  };

  private dragTo(x: number, y: number): void {
    const g = this.gesture;
    if (g?.kind !== 'grab') return;
    g.grab.moveTo(dragDelta(this.control.camera, g.grab.origin, g.startX, g.startY, x, y, this.keys.constraint));
  }

  private wheel = (e: WheelEvent): void => {
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : 1;
    // Altと一緒のときや、Shiftで横スクロールに変わる環境でも同じように扱う
    const delta = (Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX) * unit;
    const { editor, camera } = this.control;
    const editing = this.gesture?.kind === 'grab' || this.gesture?.kind === 'smooth';
    if (editing || e.altKey) editor.setInfluence(editor.influence - clamp(delta, 60) * 0.0012);
    else camera.zoom(Math.exp(clamp(delta, 120) * (e.ctrlKey ? 0.01 : 0.0014)));
  };

  private setCursor(kind: Gesture['kind'] | 'point'): void {
    this.element.dataset.cursor = kind;
  }
}

/** 画面上の動きを、点を通る「画面に平行な面」の上の動きに直す */
export function dragDelta(
  camera: Camera, origin: Vec3, x0: number, y0: number, x1: number, y1: number, constraint: Constraint,
): Vec3 {
  const s = camera.worldPerPixel(origin);
  const [dx, dy] = [(x1 - x0) * s, (y0 - y1) * s];
  const { right, up } = camera.basis();
  if (constraint === 'light') return [0, dy / Math.max(0.35, Math.cos(camera.elevation)), 0];
  if (constraint === 'color') {
    // 画面の上下を、水平面の奥・手前にする。真横に近いときは動きすぎないよう抑える
    const tilt = Math.sin(camera.elevation);
    const len = Math.hypot(right[0], right[2]);
    const [rx, rz] = [right[0] / len, right[2] / len];
    const depth = (dy * Math.sign(tilt || 1)) / Math.max(0.4, Math.abs(tilt));
    return [rx * dx + rz * depth, 0, rz * dx - rx * depth];
  }
  const target = [0, 1, 2].map((i) => origin[i] + right[i] * dx + up[i] * dy) as Vec3;
  const kept = keepInGamut(camera, target);
  return [0, 1, 2].map((i) => kept[i] - origin[i]) as Vec3;
}

function clamp(v: number, limit: number): number {
  return Math.min(limit, Math.max(-limit, v));
}
