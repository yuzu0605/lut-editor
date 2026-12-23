/** 動かす向きの制限。none: 自由、light: 明るさだけ、color: 色みだけ */
export type Constraint = 'none' | 'light' | 'color';

/** 押している間だけ効くキーの状態。マウスとキーボードの両方が見る。 */
export class HeldKeys {
  private readonly codes = new Set<string>();

  constructor() {
    addEventListener('blur', () => this.codes.clear());
  }

  press(code: string): void { this.codes.add(code); }
  release(code: string): void { this.codes.delete(code); }
  clear(): void { this.codes.clear(); }
  has(code: string): boolean { return this.codes.has(code); }

  get constraint(): Constraint {
    if (this.has('KeyZ')) return 'light';
    if (this.has('KeyX')) return 'color';
    return 'none';
  }
}
