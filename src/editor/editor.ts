import { applyPulls, smoothStep, type Pull } from '../core/deform';
import { History } from '../core/history';
import { computeInfluence, influenceRadius, type WeightField } from '../core/influence';
import { Lut } from '../core/lut';
import { applyToneWarp, buildToneWarp, neutralCurve, sampleCurve } from '../core/tone';
import type { Vec3 } from '../core/space';

/** 編集中のLUTと、その出どころ。進む・戻るの単位。 */
export interface LutDocument {
  lut: Lut;
  name: string;
  /** 読み込んだファイルの元のサイズ。新規なら null */
  sourceSize: number | null;
}

/** つかんで動かしている間だけ生きる操作。どの入力機器からでも同じ使い方をする。 */
export interface GrabSession {
  readonly index: number;
  /** つかんだ所からの合計の移動量（RGB） */
  moveTo(delta: Vec3): void;
  end(): void;
  cancel(): void;
}

export interface SmoothSession {
  moveTo(index: number): void;
  end(): void;
  cancel(): void;
}

export interface ToneSession {
  /** つかんだ所からの合計の移動量（明るさ） */
  moveTo(delta: number): void;
  end(): void;
  cancel(): void;
}

export type Tool = 'move' | 'smooth';

interface ActiveEdit {
  before: LutDocument;
  field: WeightField | null;
  onInfluence?: () => void;
  onTick?: (dt: number) => void;
}

interface LivePull extends Pull {
  /** まだつかんでいるか（先に離した方の点は、置いた位置のまま残す） */
  held: boolean;
  refresh(): void;
}

/**
 * 編集の状態と、操作の意味（選ぶ・つかんで動かす・均す・カーブを動かす・戻る…）。
 * 画面・マウス・WebGPUのことは何も知らない。
 */
export class Editor {
  readonly size: number;
  /** 編集のたびに増える。表示側はこれを見て更新する */
  revision = 0;
  /** 次の更新を、なめらかに移り変わらせるか（戻る・リセットなど） */
  transition = false;

  private doc: LutDocument;
  private readonly history: History<LutDocument>;
  private active: ActiveEdit | null = null;
  private pulls: LivePull[] | null = null;
  private listeners = new Set<() => void>();
  private focusCache: { key: string; field: WeightField } | null = null;

  private _influence = 0.5;
  private _tool: Tool = 'move';
  private _selection: number | null = null;
  private _hover: number | null = null;
  private _probe: Vec3 | null = null;

  constructor(size: number, historyBytes: number) {
    this.size = size;
    this.doc = { lut: Lut.identity(size), name: '新しいLUT', sourceSize: null };
    this.history = new History((d) => d.lut.data.byteLength, historyBytes);
  }

  onChange(listener: () => void): void {
    this.listeners.add(listener);
  }

  private emit(): void {
    this.listeners.forEach((l) => l());
  }

  get document(): Readonly<LutDocument> { return this.doc; }
  get lut(): Lut { return this.doc.lut; }
  get influence(): number { return this._influence; }
  get tool(): Tool { return this._tool; }
  get selection(): number | null { return this._selection; }
  get hover(): number | null { return this._hover; }
  /** 画像の上で指している色（入力色） */
  get probe(): Vec3 | null { return this._probe; }
  get isEditing(): boolean { return this.active !== null; }
  get canUndo(): boolean { return this.history.canUndo && !this.active; }
  get canRedo(): boolean { return this.history.canRedo && !this.active; }

  setInfluence(value: number): void {
    const v = Math.min(1, Math.max(0, value));
    if (v === this._influence) return;
    this._influence = v;
    this.active?.onInfluence?.();
    this.emit();
  }

  setTool(tool: Tool): void {
    if (tool === this._tool) return;
    this._tool = tool;
    this.emit();
  }

  select(index: number | null): void {
    if (index === this._selection) return;
    this._selection = index;
    this.emit();
  }

  setHover(index: number | null): void {
    if (index === this._hover) return;
    this._hover = index;
    this.emit();
  }

  setProbe(color: Vec3 | null): void {
    if (!color && !this._probe) return;
    this._probe = color;
    this.setHover(color ? this.lut.nearestIndex(color) : null);
    this.emit();
  }

  /** いま強調して見せる影響範囲 */
  get focusField(): WeightField | null {
    if (this.active) return this.active.field;
    const index = this._hover ?? this._selection;
    if (index === null) return null;
    const shape = this._tool === 'smooth' ? 'round' : 'auto';
    const key = `${index}/${this._influence}/${shape}`;
    if (this.focusCache?.key !== key) {
      this.focusCache = { key, field: computeInfluence(this.size, index, this._influence, shape) };
    }
    return this.focusCache.field;
  }

  // ---- つかんで動かす -------------------------------------------------

  /**
   * influence を渡すと、その範囲に固定する（カラーワーパーは常に1）。
   * つかんでいる間にもう1点つかむこともでき、2点の動きは1回分の操作としてまとまる。
   */
  beginGrab(index: number, influence?: number): GrabSession | null {
    if (this.active && (!this.pulls || this.pulls.length > 1 || this.pulls[0].index === index)) return null;
    const newField = () => computeInfluence(this.size, index, influence ?? this._influence);
    const pull: LivePull = { index, delta: [0, 0, 0], field: newField(), held: true, refresh: () => {
      if (influence === undefined && pull.held) pull.field = newField();
    } };
    const edit = this.active ?? this.open(null);
    this.pulls = [...(this.pulls ?? []), pull];
    const { end, cancel } = this.closers(edit);
    const base = edit.before.lut.data;
    const update = () => {
      applyPulls(base, this.lut.data, this.pulls!);
      this.touch();
    };
    const refocus = () => {
      const held = this.pulls!.filter((p) => p.held).map((p) => p.field);
      edit.field = held.length === 2 ? strongest(held[0], held[1]) : held[0] ?? null;
    };
    edit.onInfluence = () => {
      this.pulls!.forEach((p) => p.refresh());
      this.lut.data.set(base);
      refocus();
      update();
    };
    refocus();
    this.select(index);

    const release = (keep: boolean) => {
      if (this.active !== edit || !pull.held) return;
      pull.held = false;
      const others = this.pulls!.filter((p) => p !== pull);
      if (!keep && others.length) {
        this.pulls = others;
        this.lut.data.set(base);
        update();
      }
      if (this.pulls!.some((p) => p.held)) {
        refocus();
        this.emit();
        return;
      }
      this.pulls = null;
      if (keep || others.length) end();
      else cancel();
    };
    return {
      index,
      moveTo: (d) => {
        if (this.active !== edit || !pull.held) return;
        pull.delta = d;
        update();
      },
      end: () => release(true),
      cancel: () => release(false),
    };
  }

  // ---- 均す -----------------------------------------------------------

  beginSmooth(index: number): SmoothSession | null {
    if (this.active) return null;
    let center = index;
    let carry = 0;
    const scratch = new Float32Array(this.lut.data.length);
    const field = () => computeInfluence(this.size, center, this._influence, 'round');
    const edit = this.open(field());
    // 広いブラシほど、同じ時間で均すのに多くの回数がいる
    const reach = influenceRadius(this.size, this._influence) * (this.size - 1);
    const perSecond = 25 * Math.min(6, Math.max(1, reach / 3));
    edit.onInfluence = () => { edit.field = field(); };
    edit.onTick = (dt) => {
      carry = Math.min(carry + dt * perSecond, 8);
      if (carry < 1) return;
      for (; carry >= 1; carry--) smoothStep(this.lut.data, scratch, this.size, edit.field!, 0.5);
      this.touch();
    };
    return {
      moveTo: (i) => {
        if (this.active !== edit || i === center) return;
        center = i;
        edit.field = field();
        this.emit();
      },
      ...this.closers(edit),
    };
  }

  // ---- トーンカーブ ---------------------------------------------------

  beginTone(x: number): ToneSession | null {
    if (this.active) return null;
    const edit = this.open(null);
    const base = edit.before.lut;
    const from = sampleCurve(neutralCurve(base), x);
    return {
      moveTo: (delta) => {
        if (this.active !== edit) return;
        applyToneWarp(base.data, this.lut.data, buildToneWarp(from, from + delta));
        this.touch();
      },
      ...this.closers(edit),
    };
  }

  // ---- 全体 -----------------------------------------------------------

  load(doc: LutDocument): void {
    if (doc.lut.size !== this.size) throw new Error('編集サイズに変換してから渡してください');
    this.replace(doc);
  }

  reset(): void {
    this.replace({ lut: Lut.identity(this.size), name: '新しいLUT', sourceSize: null });
  }

  undo(): void {
    if (this.active) return;
    this.show(this.history.undo(this.doc));
  }

  redo(): void {
    if (this.active) return;
    this.show(this.history.redo(this.doc));
  }

  /** 毎フレーム呼ぶ。押し続ける操作（均す）を進める */
  tick(dt: number): void {
    this.active?.onTick?.(dt);
  }

  private replace(doc: LutDocument): void {
    if (this.active) return;
    this.history.record(this.doc);
    this.show(doc);
  }

  private show(doc: LutDocument | null): void {
    if (!doc) return;
    this.doc = doc;
    this.transition = true;
    this.touch();
  }

  private touch(): void {
    this.revision++;
    this.emit();
  }

  private open(field: WeightField | null): ActiveEdit {
    const before = this.doc;
    this.doc = { ...before, lut: before.lut.clone() };
    this.active = { before, field };
    return this.active;
  }

  private closers(edit: ActiveEdit): { end(): void; cancel(): void } {
    const close = (keep: boolean) => {
      if (this.active !== edit) return;
      this.active = null;
      const a = edit.before.lut.data;
      const changed = this.lut.data.some((v, i) => v !== a[i]);
      if (keep && changed) {
        this.history.record(edit.before);
        this.emit();
      } else {
        this.doc = edit.before;
        this.transition = changed;
        this.touch();
      }
    };
    return { end: () => close(true), cancel: () => close(false) };
  }
}

function strongest(a: WeightField, b: WeightField): WeightField {
  return { weights: a.weights.map((w, i) => Math.max(w, b.weights[i])), active: a.active };
}
