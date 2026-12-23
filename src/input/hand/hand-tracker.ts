import type { Vec3 } from '../../core/space';
import { OneEuroFilter } from './one-euro';

/** iPhoneから届く1本の手。単位はメートルで、X: 右、Y: 上、Z: iPhoneから使う人へ向かう方向 */
export interface RawHand {
  side: 'left' | 'right' | 'unknown';
  positions: number[];
  confidences: number[];
  depthValid: boolean[];
}

export interface RawFrame {
  time: number;
  hands: RawHand[];
}

export type HandId = 'left' | 'right';

export interface TrackedHand {
  joints: Vec3[];
  valid: boolean[];
  /** 親指と人差し指の間。ここでつかむ */
  pinchPoint: Vec3;
  /** 指先どうしの距離（メートル） */
  pinchDistance: number;
  pinching: boolean;
}

export const JOINT = { wrist: 0, thumbTip: 4, indexTip: 8, middleMCP: 9 } as const;

const PINCH_ON = 0.025;
const PINCH_OFF = 0.045;
const RELEASE_DELAY = 0.15;

interface HandState {
  filters: OneEuroFilter[];
  hand: TrackedHand | null;
  center: Vec3;
  lastSeen: number;
  openSince: number | null;
  /** 指を閉じていた最後のコマの、つまむ位置と手のひらの位置 */
  closed: { point: Vec3; palm: Vec3 } | null;
  opening: { point: Vec3; palm: Vec3 } | null;
  wrist: { at: Vec3; time: number; speed: number } | null;
}

/**
 * 届いた関節の位置から、左右の区別・ガタつき取り・つまむ判定をする。
 * 判定の考え方と数値は HandTrack の AppModel.swift に合わせてある。
 */
export class HandTracker {
  private states = new Map<HandId, HandState>();

  process(frame: RawFrame): Map<HandId, TrackedHand> {
    const { time } = frame;
    const seen = new Set<HandId>();
    for (const [id, raw] of this.assignSides(frame.hands.slice(0, 2), time)) {
      this.track(id, raw, time);
      seen.add(id);
    }
    const result = new Map<HandId, TrackedHand>();
    for (const [id, s] of this.states) {
      // 一瞬見失っただけなら前の手を残す。つまんでいる手は長めに待つ
      const grace = s.hand?.pinching ? 0.5 : 0.25;
      if (!seen.has(id) && (time - s.lastSeen >= grace || time < s.lastSeen)) this.states.delete(id);
      else if (s.hand) result.set(id, s.hand);
    }
    return result;
  }

  reset(): void {
    this.states.clear();
  }

  private assignSides(hands: RawHand[], time: number): [HandId, RawHand][] {
    if (!hands.length) return [];
    const centers = hands.map(centroid);
    let ids = hands.map((h) => h.side) as (HandId | 'unknown')[];
    if (hands.length === 2 && (ids[0] === ids[1] || ids.includes('unknown'))) {
      ids = centers[0][0] < centers[1][0] ? ['left', 'right'] : ['right', 'left'];
    } else if (ids[0] === 'unknown') ids[0] = centers[0][0] < 0 ? 'left' : 'right';

    // 左右の判定は時々入れ替わる。直前まで見えていた手に近ければ、その手のまま扱う
    const other = (id: HandId): HandId => (id === 'left' ? 'right' : 'left');
    const cost = (assigned: HandId[]) =>
      assigned.reduce((sum, id, i) => {
        const s = this.states.get(id);
        return sum + (s && time - s.lastSeen < 0.5 ? Math.min(0.15, distance(s.center, centers[i])) : 0.1);
      }, 0);
    const straight = ids as HandId[];
    const swapped = straight.map(other);
    const final = cost(swapped) < cost(straight) - 0.03 ? swapped : straight;
    return final.map((id, i) => [id, hands[i]]);
  }

  private track(id: HandId, raw: RawHand, time: number): void {
    let s = this.states.get(id);
    if (!s) {
      s = {
        filters: Array.from({ length: 21 }, () => new OneEuroFilter(0.4, 20)),
        hand: null, center: [0, 0, 0], lastSeen: time, openSince: null, closed: null, opening: null, wrist: null,
      };
      this.states.set(id, s);
    }
    s.lastSeen = time;
    s.center = centroid(raw);
    const previous = s.hand;
    const valid = raw.confidences.map((c) => c > 0);
    const joints = valid.map((ok, i): Vec3 => {
      if (!ok) {
        s.filters[i].reset();
        return previous?.joints[i] ?? [0, 0, 0];
      }
      return s.filters[i].filter(raw.positions.slice(i * 3, i * 3 + 3) as Vec3, time);
    });

    const speed = this.wristSpeed(s, joints[JOINT.wrist], valid[JOINT.wrist], time);
    const [thumb, index] = [joints[JOINT.thumbTip], joints[JOINT.indexTip]];
    const tips = valid[JOINT.thumbTip] && valid[JOINT.indexTip];
    if (!tips) {
      // 指先が一瞬見えないときは、直前の状態と位置を保つ
      if (previous) s.hand = { ...previous, joints, valid };
      return;
    }

    const gap = tipDistance(thumb, index, raw.depthValid[JOINT.thumbTip] && raw.depthValid[JOINT.indexTip]);
    let pinching = previous?.pinching ?? false;
    if (!pinching) pinching = gap < PINCH_ON;
    else if (gap <= PINCH_OFF) s.openSince = null;
    else {
      // 速く動かすと一瞬だけ指が開いて見えるので、「離した」と決めるのは少し待つ
      s.openSince ??= time;
      if (time - s.openSince >= RELEASE_DELAY + Math.min(speed, 1) * 0.25) pinching = false;
    }

    // 指を開くと、指先の間は人差し指に引っぱられて動く。開き始めたら手のひらの動きについていかせ、
    // 離したときに、開き始めた瞬間の位置で止まるようにする
    let point = mix(thumb, index, 0.5);
    const palm = mix(joints[JOINT.wrist], joints[JOINT.middleMCP], 0.5);
    if (!pinching) {
      s.closed = s.opening = s.openSince = null;
    } else if (gap <= PINCH_ON + 0.004) {
      s.closed = { point, palm };
      s.opening = null;
    } else {
      s.opening ??= s.closed ?? { point, palm };
      const a = s.opening;
      point = [0, 1, 2].map((i) => a.point[i] + palm[i] - a.palm[i]) as Vec3;
    }
    s.hand = { joints, valid, pinchPoint: point, pinchDistance: gap, pinching };
  }

  private wristSpeed(s: HandState, at: Vec3, valid: boolean, time: number): number {
    if (!valid) return s.wrist?.speed ?? 0;
    const last = s.wrist;
    const dt = last ? time - last.time : 0;
    const speed = last && dt > 0.001 && dt < 0.3 ? Math.max(distance(at, last.at) / dt, last.speed * 0.85) : 0;
    s.wrist = { at, time, speed };
    return speed;
  }
}

/** 指先の間の距離。奥行きの測定は誤差が大きいので、弱めに数える。 */
function tipDistance(a: Vec3, b: Vec3, depthReliable: boolean): number {
  const middle = mix(a, b, 0.5);
  const far = Math.hypot(...middle);
  const ray = far > 1e-4 ? (middle.map((v) => v / far) as Vec3) : ([0, 0, 1] as Vec3);
  const diff = a.map((v, i) => v - b[i]);
  const along = diff[0] * ray[0] + diff[1] * ray[1] + diff[2] * ray[2];
  const across2 = Math.max(0, diff[0] ** 2 + diff[1] ** 2 + diff[2] ** 2 - along * along);
  const trust = depthReliable ? Math.max(0.3, Math.min(1, 1.2 - far * 1.5)) : 0.15;
  return Math.sqrt(across2 + (along * trust) ** 2);
}

function centroid(h: RawHand): Vec3 {
  const sum: Vec3 = [0, 0, 0];
  let n = 0;
  h.confidences.forEach((c, i) => {
    if (c <= 0) return;
    n++;
    for (let k = 0; k < 3; k++) sum[k] += h.positions[i * 3 + k];
  });
  return n ? (sum.map((v) => v / n) as Vec3) : sum;
}

export function mix(a: Vec3, b: Vec3, t: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export function distance(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}
