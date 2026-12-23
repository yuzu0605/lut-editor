import type { Vec3 } from '../../core/space';

/** 止まっているときは強くなめらかにし、速く動くときは遅れないように弱める（One Euro Filter） */
export class OneEuroFilter {
  private value: Vec3 | null = null;
  private speed: Vec3 = [0, 0, 0];
  private time = 0;

  constructor(private readonly minCutoff: number, private readonly beta: number) {}

  reset(): void {
    this.value = null;
  }

  filter(x: Vec3, time: number): Vec3 {
    const previous = this.value;
    const dt = time - this.time;
    this.time = time;
    if (!previous || dt <= 0 || dt >= 0.5) {
      this.speed = [0, 0, 0];
      return (this.value = x);
    }
    const alpha = (cutoff: number) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));
    const a = alpha(1);
    this.speed = this.speed.map((v, i) => v + a * ((x[i] - previous[i]) / dt - v)) as Vec3;
    const k = alpha(this.minCutoff + this.beta * Math.hypot(...this.speed));
    return (this.value = previous.map((v, i) => v + k * (x[i] - v)) as Vec3);
  }
}
