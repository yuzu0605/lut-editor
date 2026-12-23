import type { LinkStatus } from '../input/hand/hand-link';
import { $ } from './shell';

export interface HandModeActions {
  setActive(on: boolean): void;
  recenter(): void;
}

/** マウス／手の切り替えと、iPhoneとのつながり具合の表示 */
export class HandModePanel {
  private on = false;
  private status: LinkStatus = { connected: false, others: [], problem: null };
  private frames: number[] = [];
  private seeing = false;

  constructor(private readonly actions: HandModeActions) {
    document.querySelectorAll<HTMLElement>('[data-mode]').forEach((b) =>
      b.addEventListener('click', () => this.set(b.dataset.mode === 'hand')));
    $('#hand-recenter').addEventListener('click', () => actions.recenter());
    setInterval(() => { if (this.on) this.show(); }, 500);
    this.show();
  }

  toggle(): void {
    this.set(!this.on);
  }

  setStatus(status: LinkStatus): void {
    this.status = status;
    this.show();
  }

  countFrame(seeing: boolean): void {
    this.seeing = seeing;
    this.frames.push(performance.now());
  }

  private set(on: boolean): void {
    if (on === this.on) return;
    this.on = on;
    this.status = { connected: false, others: [], problem: null };
    this.frames = [];
    this.actions.setActive(on);
    this.show();
  }

  private show(): void {
    document.querySelectorAll<HTMLElement>('[data-mode]').forEach((b) =>
      b.setAttribute('aria-pressed', String((b.dataset.mode === 'hand') === this.on)));
    const box = $('#hand-status');
    box.toggleAttribute('hidden', !this.on);
    if (!this.on) return;
    const now = performance.now();
    this.frames = this.frames.filter((t) => now - t < 1000);
    const fps = this.frames.length;
    const ready = this.status.connected && fps > 0 && this.seeing;
    box.dataset.state = ready ? 'ready' : 'waiting';
    $('#hand-recenter').toggleAttribute('hidden', !ready);
    $('#hand-text').textContent = this.message(fps);
  }

  private message(fps: number): string {
    const { connected, others, problem } = this.status;
    if (problem) return problem;
    if (!connected) {
      return others.length
        ? `iPhoneを待っています。「${others[0]}」を終了すると、こちらにつながります`
        : 'iPhoneを待っています。HandTrackアプリを開いてください';
    }
    if (!fps) return 'iPhoneとつながりました。データを待っています';
    if (!this.seeing) return `手をiPhoneの30〜50cm前に出してください（毎秒${fps}回）`;
    return `手を認識しています（毎秒${fps}回）`;
  }
}
