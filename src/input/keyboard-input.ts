import type { SpatialControl, SpatialGrab } from '../editor/spatial-control';
import type { HeldKeys } from './constraint';
import type { PointerInput } from './pointer-input';
import { dragDelta } from './pointer-input';

const ORBIT_SPEED = 1.9;
const ZOOM_SPEED = 1.5;
const NUDGE_SPEED = 170; // ピクセル/秒

const TAP_STEP = 2; // 軽く1回押したときに動く量（ピクセル）

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
};

/** キーボードを、3D空間の操作に直す。押している間なめらかに動き続ける。 */
export class KeyboardInput {
  private nudge: { grab: SpatialGrab; x: number; y: number; speed: number } | null = null;

  /** 1コマより短く押されたキーも、取りこぼさないために覚えておく */
  private tapped: [number, number] = [0, 0];

  constructor(
    private readonly control: SpatialControl,
    private readonly keys: HeldKeys,
    private readonly pointer: PointerInput,
    private readonly actions: { help(): void; cancel(): void; recenterHand(): void; toggleHand(): void },
  ) {
    addEventListener('keydown', this.down);
    addEventListener('keyup', (e) => keys.release(e.code));
  }

  private down = (e: KeyboardEvent): void => {
    const { editor, camera } = this.control;
    if (e.metaKey || e.ctrlKey) {
      this.keys.clear(); // Cmdを押している間は、離したことが届かないキーがある
      if (e.code === 'KeyZ') {
        e.preventDefault();
        if (e.shiftKey) editor.redo();
        else editor.undo();
      } else if (e.code === 'KeyY') {
        e.preventDefault();
        editor.redo();
      }
      return;
    }
    if (e.target instanceof HTMLInputElement && e.code.startsWith('Arrow')) return;
    if (e.code in ARROWS || e.code === 'Space') e.preventDefault();
    this.keys.press(e.code);
    if (e.repeat && !e.code.startsWith('Bracket')) return;
    if (e.code in ARROWS) this.tapped = [this.tapped[0] + ARROWS[e.code][0], this.tapped[1] + ARROWS[e.code][1]];
    switch (e.code) {
      case 'Digit1': editor.setTool('move'); break;
      case 'Digit2': editor.setTool('smooth'); break;
      case 'BracketLeft': editor.setInfluence(editor.influence - 0.05); break;
      case 'BracketRight': editor.setInfluence(editor.influence + 0.05); break;
      case 'KeyF': this.control.focusSelection(); break;
      case 'KeyR': camera.lookFrom('front'); break;
      case 'KeyT': camera.lookFrom('top'); break;
      case 'KeyG': camera.lookFrom('side'); break;
      case 'KeyH': this.actions.help(); break;
      case 'KeyM': this.actions.toggleHand(); break;
      case 'KeyC': this.actions.recenterHand(); break;
      case 'Escape':
        if (this.nudge) {
          this.nudge.grab.cancel();
          this.nudge = null;
          this.keys.clear();
        } else if (!this.pointer.cancel()) {
          if (editor.isEditing) this.actions.cancel();
          else editor.select(null);
        }
        break;
    }
  };

  update(dt: number): void {
    const { camera, editor } = this.control;
    const axis = (minus: string, plus: string) => Number(this.keys.has(plus)) - Number(this.keys.has(minus));
    let [ox, oy] = [axis('KeyA', 'KeyD'), axis('KeyS', 'KeyW')];
    let [ax, ay] = [0, 0];
    for (const code in ARROWS) if (this.keys.has(code)) { ax += ARROWS[code][0]; ay += ARROWS[code][1]; }
    if (editor.selection === null && !this.nudge) { ox += ax; oy -= ay; ax = ay = 0; }

    if (ox || oy) camera.orbit(ox * ORBIT_SPEED * dt, oy * ORBIT_SPEED * dt);
    const zoom = axis('KeyE', 'KeyQ');
    if (zoom) camera.zoom(Math.exp(zoom * ZOOM_SPEED * dt));

    const [tx, ty] = this.tapped;
    this.tapped = [0, 0];
    if (ax || ay || ((tx || ty) && editor.selection !== null)) {
      if (!this.nudge && editor.selection !== null) {
        const grab = this.control.grab(editor.selection);
        if (grab) this.nudge = { grab, x: 0, y: 0, speed: 0.25 };
      }
      if (!this.nudge) return;
      const n = this.nudge;
      n.speed = Math.min(1, n.speed + dt * 1.8); // 軽く押せば細かく、長く押せば速く
      const step = (NUDGE_SPEED * n.speed * dt) / (Math.hypot(ax, ay) || 1);
      n.x += ax * step + tx * TAP_STEP;
      n.y += ay * step + ty * TAP_STEP;
      n.grab.moveTo(dragDelta(camera, n.grab.origin, 0, 0, n.x, n.y, this.keys.constraint));
    } else if (this.nudge) {
      this.nudge.grab.end();
      this.nudge = null;
    }
  }
}
