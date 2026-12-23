import { rgbToWorld, worldToRgb, worldToRgbDelta, type Vec3 } from '../core/space';
import type { Camera } from './camera';

/**
 * 色の範囲（元の立方体）の外へ動かそうとした点を、カーソルの真下に見えるまま範囲内へ収める。
 * カーソル自体が立方体の外にあるときは、立方体の見た目の輪郭に沿って滑らせる。
 */
export function keepInGamut(camera: Camera, target: Vec3): Vec3 {
  if (worldToRgb(target).every((v) => v >= 0 && v <= 1)) return target;
  const p = camera.project(target);
  const outline = convexHull(
    Array.from({ length: 8 }, (_, i) => {
      const q = camera.project(rgbToWorld([i & 1, (i >> 1) & 1, i >> 2]));
      return [q.x, q.y] as Point;
    }),
  );
  const [x, y] = nearestInside(outline, [p.x, p.y]);

  // カーソルからの視線が、立方体の中を通る区間を求める
  const ray = camera.ray(x, y);
  const o = worldToRgb(ray.origin);
  const d = worldToRgbDelta(ray.dir);
  let near = 0;
  let far = Infinity;
  for (let c = 0; c < 3; c++) {
    if (Math.abs(d[c]) < 1e-9) continue;
    const a = -o[c] / d[c];
    const b = (1 - o[c]) / d[c];
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
  }
  const t = near < far ? Math.min(far, Math.max(near, p.depth)) : (near + far) / 2;
  return [0, 1, 2].map((i) => ray.origin[i] + ray.dir[i] * t) as Vec3;
}

type Point = [number, number];
const cross = (o: Point, a: Point, b: Point) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

function convexHull(points: Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: Point[]) => {
    const h: Point[] = [];
    for (const p of list) {
      while (h.length > 1 && cross(h[h.length - 2], h[h.length - 1], p) <= 1e-9) h.pop();
      h.push(p);
    }
    h.pop();
    return h;
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

function nearestInside(hull: Point[], p: Point): Point {
  let inside = true;
  let best = p;
  let bestDistance = Infinity;
  hull.forEach((a, i) => {
    const b = hull[(i + 1) % hull.length];
    if (cross(a, b, p) < 0) inside = false;
    const [ex, ey] = [b[0] - a[0], b[1] - a[1]];
    const t = Math.min(1, Math.max(0, ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / (ex * ex + ey * ey || 1)));
    const q: Point = [a[0] + ex * t, a[1] + ey * t];
    const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (d < bestDistance) {
      bestDistance = d;
      best = q;
    }
  });
  return inside ? p : best;
}
