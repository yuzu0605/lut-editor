import type { Vec3 } from '../core/space';

export const VIEWS = {
  front: { azimuth: 2.62, elevation: 0.36 },
  top: { azimuth: 0, elevation: Math.PI / 2 },
  side: { azimuth: 2.62, elevation: 0 },
} as const;
export type ViewName = keyof typeof VIEWS;

const FOV = (32 * Math.PI) / 180;
const NEAR = 0.05;
const FAR = 40;
const HOME_DISTANCE = 4.4;

export interface Ray {
  origin: Vec3;
  dir: Vec3;
}

/** 注目点のまわりを回るカメラ。目標の値へなめらかに近づき、行き過ぎずに止まる。 */
export class Camera {
  private goal = { ...VIEWS.front, distance: HOME_DISTANCE, target: [0, 0, 0] as Vec3 } as State;
  private now: State = { ...this.goal, target: [...this.goal.target] };
  private rate = 26;
  width = 1;
  height = 1;

  orbit(dAzimuth: number, dElevation: number): void {
    this.rate = 26;
    this.goal.azimuth += dAzimuth;
    this.goal.elevation = clamp(this.goal.elevation + dElevation, -Math.PI / 2, Math.PI / 2);
  }

  zoom(factor: number): void {
    this.rate = 20;
    this.goal.distance = clamp(this.goal.distance * factor, 0.7, 12);
  }

  /** 画面上のピクセルだけ平行移動する */
  pan(dx: number, dy: number): void {
    this.rate = 26;
    const s = this.worldPerPixel(this.now.target);
    const { right, up } = this.basis();
    for (let i = 0; i < 3; i++) {
      this.goal.target[i] = clamp(this.goal.target[i] - right[i] * dx * s + up[i] * dy * s, -1.5, 1.5);
    }
  }

  lookFrom(view: ViewName): void {
    this.rate = 10;
    const v = VIEWS[view];
    const turn = Math.PI * 2;
    // 近い方へ回る
    this.goal.azimuth = v.azimuth + Math.round((this.goal.azimuth - v.azimuth) / turn) * turn;
    this.goal.elevation = v.elevation;
    this.goal.distance = HOME_DISTANCE;
    this.goal.target = [0, 0, 0];
  }

  focus(point: Vec3): void {
    this.rate = 10;
    this.goal.target = [...point];
    this.goal.distance = Math.min(this.goal.distance, 2.4);
  }

  /** 動いている間は true */
  update(dt: number): boolean {
    const k = 1 - Math.exp(-this.rate * dt);
    let rest = 0;
    const ease = (a: number, b: number) => {
      const d = b - a;
      if (Math.abs(d) < 1e-4) return b;
      rest = 1;
      return a + d * k;
    };
    const { now, goal } = this;
    const before = `${now.azimuth}${now.elevation}${now.distance}${now.target}`;
    now.azimuth = ease(now.azimuth, goal.azimuth);
    now.elevation = ease(now.elevation, goal.elevation);
    now.distance = ease(now.distance, goal.distance);
    for (let i = 0; i < 3; i++) now.target[i] = ease(now.target[i], goal.target[i]);
    return rest > 0 || before !== `${now.azimuth}${now.elevation}${now.distance}${now.target}`;
  }

  get elevation(): number { return this.now.elevation; }
  get target(): Vec3 { return this.now.target; }

  basis(): { right: Vec3; up: Vec3; back: Vec3 } {
    const { azimuth: a, elevation: e } = this.now;
    const [sa, ca, se, ce] = [Math.sin(a), Math.cos(a), Math.sin(e), Math.cos(e)];
    return { right: [ca, 0, -sa], up: [-sa * se, ce, -ca * se], back: [sa * ce, se, ca * ce] };
  }

  get position(): Vec3 {
    const { back } = this.basis();
    const { target, distance } = this.now;
    return [0, 1, 2].map((i) => target[i] + back[i] * distance) as Vec3;
  }

  /** 1の長さが、距離1のとき何ピクセルに見えるか */
  get focal(): number {
    return this.height / 2 / Math.tan(FOV / 2);
  }

  worldPerPixel(p: Vec3): number {
    return this.depth(p) / this.focal;
  }

  depth(p: Vec3): number {
    const { back } = this.basis();
    const o = this.position;
    return Math.max(NEAR, -(back[0] * (p[0] - o[0]) + back[1] * (p[1] - o[1]) + back[2] * (p[2] - o[2])));
  }

  project(p: Vec3): { x: number; y: number; depth: number } {
    const { right, up } = this.basis();
    const o = this.position;
    const d: Vec3 = [p[0] - o[0], p[1] - o[1], p[2] - o[2]];
    const depth = this.depth(p);
    const s = this.focal / depth;
    return { x: this.width / 2 + dot(right, d) * s, y: this.height / 2 - dot(up, d) * s, depth };
  }

  ray(x: number, y: number): Ray {
    const { right, up, back } = this.basis();
    const u = (x - this.width / 2) / this.focal;
    const v = (this.height / 2 - y) / this.focal;
    return { origin: this.position, dir: [0, 1, 2].map((i) => right[i] * u + up[i] * v - back[i]) as Vec3 };
  }

  /** WebGPU用の行列（列優先、奥行きは0〜1） */
  viewProjection(): Float32Array {
    const { right: r, up: u, back: b } = this.basis();
    const o = this.position;
    const f = 1 / Math.tan(FOV / 2);
    const fx = (f * this.height) / this.width;
    const z = FAR / (NEAR - FAR);
    const [tx, ty, tz] = [-dot(r, o), -dot(u, o), -dot(b, o)];
    const m = new Float32Array(16);
    for (let i = 0; i < 3; i++) {
      m[i * 4] = fx * r[i];
      m[i * 4 + 1] = f * u[i];
      m[i * 4 + 2] = z * b[i];
      m[i * 4 + 3] = -b[i];
    }
    m.set([fx * tx, f * ty, z * tz + z * NEAR, -tz], 12);
    return m;
  }
}

interface State {
  azimuth: number;
  elevation: number;
  distance: number;
  target: Vec3;
}

function clamp(v: number, a: number, b: number): number {
  return Math.min(b, Math.max(a, v));
}

function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
