import type { Vec3 } from '../../core/space';
import type { RawFrame } from './hand-tracker';

export interface LinkStatus {
  connected: boolean;
  others: string[];
  problem: string | null;
}

/** 中継役（server/hand-bridge.ts）から、手のデータを受け取る */
export class HandLink {
  private source: EventSource | null = null;

  constructor(
    private readonly onFrame: (frame: RawFrame) => void,
    private readonly onStatus: (status: LinkStatus) => void,
  ) {}

  open(): void {
    if (this.source) return;
    const source = new EventSource('/hand/stream');
    this.source = source;
    source.addEventListener('frame', (e) => this.onFrame(JSON.parse(e.data)));
    source.addEventListener('status', (e) => this.onStatus(JSON.parse(e.data)));
    source.addEventListener('error', () =>
      this.onStatus({ connected: false, others: [], problem: '中継役につながりません。npm run dev で起動しているか確かめてください' }));
  }

  close(): void {
    this.source?.close();
    this.source = null;
  }

  sendFeedback(pinchPoints: Vec3[], holdingCount: number): void {
    void fetch('/hand/feedback', { method: 'POST', body: JSON.stringify({ pinchPoints, holdingCount }) }).catch(() => {});
  }
}
