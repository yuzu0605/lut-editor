/** 進む・戻る。状態をまるごと覚え、合計の大きさが上限を超えたら古いものから捨てる。 */
export class History<T> {
  private past: T[] = [];
  private future: T[] = [];

  constructor(
    private readonly sizeOf: (state: T) => number,
    private readonly maxTotal: number,
  ) {}

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  /** 変更する前の状態を記録する */
  record(before: T): void {
    this.past.push(before);
    this.future = [];
    let total = this.past.reduce((sum, s) => sum + this.sizeOf(s), 0);
    while (total > this.maxTotal && this.past.length > 1) total -= this.sizeOf(this.past.shift()!);
  }

  undo(current: T): T | null {
    const state = this.past.pop();
    if (state === undefined) return null;
    this.future.push(current);
    return state;
  }

  redo(current: T): T | null {
    const state = this.future.pop();
    if (state === undefined) return null;
    this.past.push(current);
    return state;
  }
}
