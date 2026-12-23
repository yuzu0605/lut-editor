import type { Vec3 } from '../../core/space';
import type { SmoothSession } from '../../editor/editor';
import type { SpatialControl, SpatialGrab } from '../../editor/spatial-control';
import { distance, mix, type HandId, type HandTracker, type RawFrame, type TrackedHand } from './hand-tracker';

/** 手の1メートルを、3D空間でどれだけの長さにするか（LUTの対角線が約29cmになる） */
const SCALE = 6;
/** この距離までの点をつかめる。外でつまむと視点を回す */
const REACH = 0.17;
const ORBIT_SPEED = 1.35;
/** 離してすぐつまみ直したら、同じ点をつかみ直す（秒） */
const REGRAB = 0.5;

type Gesture =
  | { kind: 'grab'; grab: SpatialGrab; from: Vec3 }
  | { kind: 'smooth'; session: SmoothSession }
  | { kind: 'view'; last: Vec3 };

interface HandView {
  /** 届いた手と、いま画面に見せている手（30コマ/秒の間を埋めたもの） */
  from: Pose;
  to: Pose;
  shown: Pose;
  hand: TrackedHand;
  gesture: Gesture | null;
  candidate: number | null;
  released: { index: number; time: number } | null;
}

interface Pose {
  joints: Vec3[];
  pinch: Vec3;
}

/** 画面に描くための手 */
export interface HandPicture {
  joints: Vec3[];
  valid: boolean[];
  pinch: Vec3;
  /** 0: つまんでいる 〜 1: 開いている */
  openness: number;
  candidate: number | null;
  busy: boolean;
}

/** 手の動きを、3D空間の操作に直す */
export class HandInput {
  private views = new Map<HandId, HandView>();
  private center: Vec3 | null = null;
  private firstSeen: number | null = null;
  private lastArrival = 0;
  private interval = 1 / 30;
  private progress = 1;
  private spread: number | null = null;
  private clock = 0;

  constructor(private readonly control: SpatialControl, private readonly tracker: HandTracker) {}

  get visible(): boolean {
    return this.views.size > 0;
  }

  /** つまんでいる位置（iPhoneに返す、手の座標） */
  get pinchPoints(): Vec3[] {
    return [...this.views.values()].filter((v) => v.hand.pinching).map((v) => v.hand.pinchPoint);
  }

  get holding(): number {
    return [...this.views.values()].filter((v) => v.gesture?.kind === 'grab').length;
  }

  /** 今の手の位置が、LUTの少し手前に来るように合わせ直す */
  recenter(): void {
    this.center = null;
    this.firstSeen = null;
  }

  receive(frame: RawFrame, now: number): void {
    const hands = this.tracker.process(frame);
    const gap = now - this.lastArrival;
    if (gap > 0.01 && gap < 0.15) this.interval += (gap - this.interval) * 0.1;
    this.lastArrival = now;
    this.progress = 0;

    if (!this.center && hands.size) {
      this.firstSeen ??= frame.time;
      // 出てきた直後は位置が安定しないので、少し待ってから決める
      const list = [...hands.values()];
      const c = list.reduce((s, h) => s.map((v, i) => v + h.pinchPoint[i] / list.length) as Vec3, [0, 0, 0] as Vec3);
      if (frame.time - this.firstSeen > 0.3) this.center = [0, c[1], c[2] - 0.05];
      else return;
    }

    for (const [id, hand] of hands) {
      const to: Pose = { joints: hand.joints, pinch: hand.pinchPoint };
      const view = this.views.get(id);
      if (view) {
        view.from = view.shown;
        view.to = to;
        view.hand = hand;
      } else {
        this.views.set(id, { from: to, to, shown: to, hand, gesture: null, candidate: null, released: null });
      }
    }
    for (const [id, view] of this.views) {
      if (hands.has(id)) continue;
      this.finish(view);
      this.views.delete(id);
    }
  }

  /** 毎フレーム呼ぶ。動きがあれば true */
  update(dt: number): boolean {
    this.clock += dt;
    if (!this.views.size) return false;
    this.progress = Math.min(1, this.progress + dt / this.interval);
    for (const v of this.views.values()) {
      v.shown = {
        joints: v.to.joints.map((j, i) => (v.hand.valid[i] ? mix(v.from.joints[i], j, this.progress) : j)),
        pinch: mix(v.from.pinch, v.to.pinch, this.progress),
      };
      this.act(v);
    }
    this.moveView();
    const { editor } = this.control;
    if (!editor.isEditing) editor.setHover([...this.views.values()].find((v) => v.candidate !== null)?.candidate ?? null);
    return true;
  }

  /** 全部の操作をやめる。keep が false なら、動かした分を元に戻す */
  stop(keep: boolean): void {
    for (const v of this.views.values()) {
      this.finish(v, keep);
      // つまんだままでも、いったん離すまでは何もつかまない
      if (v.hand.pinching) v.gesture = { kind: 'view', last: this.toWorld(v.shown.pinch) };
    }
  }

  clear(): void {
    for (const v of this.views.values()) this.finish(v);
    this.views.clear();
    this.tracker.reset();
    this.recenter();
    this.control.editor.setHover(null);
  }

  pictures(): HandPicture[] {
    return [...this.views.values()].map((v) => ({
      joints: v.shown.joints.map((j) => this.toWorld(j)),
      valid: v.hand.valid,
      pinch: this.toWorld(v.shown.pinch),
      openness: v.hand.pinching ? 0 : Math.min(1, Math.max(0, (v.hand.pinchDistance - 0.02) / 0.06)),
      candidate: v.gesture ? null : v.candidate,
      busy: v.gesture !== null,
    }));
  }

  private act(v: HandView): void {
    const at = this.toWorld(v.shown.pinch);
    if (!v.hand.pinching) {
      this.finish(v);
      v.candidate = this.control.nearest(at, REACH, this.control.camera.basis().back);
      return;
    }
    const g = v.gesture;
    if (!g) this.begin(v, at);
    else if (g.kind === 'grab') g.grab.moveTo([at[0] - g.from[0], at[1] - g.from[1], at[2] - g.from[2]]);
    else if (g.kind === 'smooth') {
      const index = this.control.nearest(at, REACH, this.control.camera.basis().back);
      if (index !== null) g.session.moveTo(index);
    }
  }

  private begin(v: HandView, at: Vec3): void {
    const { control } = this;
    const again = v.released && this.clock - v.released.time < REGRAB ? v.released.index : null;
    const index = again ?? v.candidate;
    if (index !== null) {
      if (control.editor.tool === 'smooth') {
        const session = control.smooth(index);
        if (session) v.gesture = { kind: 'smooth', session };
      } else {
        const grab = control.grab(index);
        if (grab) v.gesture = { kind: 'grab', grab, from: at };
      }
    }
    v.gesture ??= { kind: 'view', last: at };
  }

  private finish(v: HandView, keep = true): void {
    const g = v.gesture;
    v.gesture = null;
    if (g?.kind === 'grab') {
      if (keep) g.grab.end();
      else g.grab.cancel();
      v.released = keep ? { index: g.grab.index, time: this.clock } : null;
    } else if (g?.kind === 'smooth') {
      if (keep) g.session.end();
      else g.session.cancel();
    }
  }

  /** 何もない所をつまんだら視点を回す。両手なら、広げて近づき、縮めて離れる */
  private moveView(): void {
    const { camera, editor } = this.control;
    const views = [...this.views.values()].filter((v) => v.gesture?.kind === 'view');
    if (editor.isEditing || !views.length) {
      this.spread = null;
      return;
    }
    if (views.length === 2) {
      const now = distance(views[0].shown.pinch, views[1].shown.pinch);
      if (this.spread !== null) camera.zoom(this.spread / Math.max(0.02, now));
      this.spread = Math.max(0.02, now);
    } else {
      this.spread = null;
    }
    for (const v of views) {
      const g = v.gesture as Extract<Gesture, { kind: 'view' }>;
      const at = v.shown.pinch;
      const world = at.map((p) => p * SCALE) as Vec3;
      if (views.length === 1) {
        camera.orbit(-(world[0] - g.last[0]) * ORBIT_SPEED, -(world[1] - g.last[1]) * ORBIT_SPEED);
      }
      g.last = world;
    }
  }

  /** 手の座標 → 3D空間。視点を回しても、右に動かせば画面の右へ動く */
  private toWorld(p: Vec3): Vec3 {
    const c = this.center ?? [0, 0, 0.4];
    const { right, up, back } = this.control.camera.basis();
    const { target } = this.control.camera;
    const d = [(p[0] - c[0]) * SCALE, (p[1] - c[1]) * SCALE, (p[2] - c[2]) * SCALE];
    return [0, 1, 2].map((i) => target[i] + right[i] * d[0] + up[i] * d[1] + back[i] * d[2]) as Vec3;
  }
}
