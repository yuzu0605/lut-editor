import type { Vec3 } from '../core/space';
import type { Camera, ViewName } from '../editor/camera';
import type { Editor, Tool } from '../editor/editor';
import { exportCube, importCube } from '../editor/lut-files';
import { CubeFileError } from '../core/cube-file';
import { css } from './canvas2d';

export function $<T extends Element = HTMLElement>(selector: string): T {
  const e = document.querySelector<T>(selector);
  if (!e) throw new Error(`画面の部品がありません: ${selector}`);
  return e;
}

export interface ShellActions {
  onImage(bitmap: ImageBitmap): void;
}

/** ボタン・スライダー・ファイルの出し入れ・お知らせ */
export class Shell {
  private noticeTimer = 0;
  private readonly slider = $<HTMLInputElement>('#influence');

  constructor(private readonly editor: Editor, camera: Camera, private readonly actions: ShellActions) {
    const click = (id: string, run: () => void) => $(id).addEventListener('click', run);
    const lutInput = $<HTMLInputElement>('#lut-file');
    const imageInput = $<HTMLInputElement>('#image-file');
    click('#open-lut', () => lutInput.click());
    click('#open-image', () => imageInput.click());
    for (const input of [lutInput, imageInput]) {
      input.addEventListener('change', () => {
        if (input.files?.[0]) void this.openFile(input.files[0]);
        input.value = '';
      });
    }
    click('#save-lut', () => this.save());
    click('#undo', () => editor.undo());
    click('#redo', () => editor.redo());
    click('#reset', () => editor.reset());
    click('#help-open', () => this.toggleHelp());
    click('#help', () => this.toggleHelp());
    addEventListener('keydown', (e) => { if (e.code === 'Escape') $('#help').setAttribute('hidden', ''); });
    click('#notice-close', () => this.notify(null));
    document.querySelectorAll<HTMLElement>('[data-tool]').forEach((b) =>
      b.addEventListener('click', () => editor.setTool(b.dataset.tool as Tool)));
    document.querySelectorAll<HTMLElement>('[data-view]').forEach((b) =>
      b.addEventListener('click', () => camera.lookFrom(b.dataset.view as ViewName)));
    // ボタンに選択が残ると、スペースキーなどが効かなくなる
    document.addEventListener('click', (e) => (e.target as HTMLElement).closest('button')?.blur());
    this.slider.addEventListener('input', () => editor.setInfluence(Number(this.slider.value) / 100));
    this.slider.addEventListener('change', () => this.slider.blur());

    addEventListener('dragover', (e) => {
      e.preventDefault();
      document.body.classList.add('dropping');
    });
    addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('dropping'); });
    addEventListener('drop', (e) => {
      e.preventDefault();
      document.body.classList.remove('dropping');
      const file = e.dataTransfer?.files[0];
      if (file) void this.openFile(file);
    });
    this.update(null);
  }

  toggleHelp(): void {
    $('#help').toggleAttribute('hidden');
  }

  /** @param readout 画面に数値を出す色（入力 → 出力） */
  update(readout: { input: Vec3; output: Vec3 } | null): void {
    const { editor } = this;
    const doc = editor.document;
    $('#lut-name').textContent = doc.name;
    const converted = doc.sourceSize !== null && doc.sourceSize !== editor.size;
    $('#lut-size').textContent = converted ? `${doc.sourceSize} → ${editor.size} に変換` : `${editor.size}×${editor.size}×${editor.size}`;
    $('#lut-size').classList.toggle('converted', converted);
    $<HTMLButtonElement>('#undo').disabled = !editor.canUndo;
    $<HTMLButtonElement>('#redo').disabled = !editor.canRedo;
    const percent = Math.round(editor.influence * 100);
    if (Number(this.slider.value) !== percent) this.slider.value = String(percent);
    this.slider.style.setProperty('--fill', `${percent}%`);
    $('#influence-value').textContent = String(percent);
    document.querySelectorAll<HTMLElement>('[data-tool]').forEach((b) =>
      b.setAttribute('aria-pressed', String(b.dataset.tool === editor.tool)));

    $('#readout').toggleAttribute('hidden', !readout);
    if (readout) {
      const show = (id: string, color: Vec3) => {
        $(`#${id}-swatch`).style.background = css(color);
        $(`#${id}-value`).textContent = color.map((v) => String(Math.round(v * 255)).padStart(3, '\u2007')).join(' ');
      };
      show('in', readout.input);
      show('out', readout.output);
    }
  }

  notify(message: string | null, kind: 'info' | 'error' = 'info'): void {
    clearTimeout(this.noticeTimer);
    const box = $('#notice');
    box.toggleAttribute('hidden', !message);
    if (!message) return;
    box.dataset.kind = kind;
    $('#notice-text').textContent = message;
    this.noticeTimer = window.setTimeout(() => this.notify(null), kind === 'error' ? 15000 : 9000);
  }

  async openFile(file: File): Promise<void> {
    if (/\.cube$/i.test(file.name)) {
      try {
        const { document, notes } = importCube(await file.text(), file.name, this.editor.size);
        this.editor.load(document);
        this.notify(notes.length ? notes.join(' ') : `「${document.name}」を読み込みました。`);
      } catch (e) {
        if (!(e instanceof CubeFileError)) throw e;
        this.notify(`「${file.name}」を読み込めませんでした。${e.message}`, 'error');
      }
      return;
    }
    try {
      this.actions.onImage(await createImageBitmap(file));
    } catch {
      this.notify(`「${file.name}」は開けませんでした。.cube か、JPEG・PNGなどの画像を選んでください。`, 'error');
    }
  }

  private save(): void {
    const { fileName, text } = exportCube(this.editor.document);
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    this.notify(`「${fileName}」を書き出しました。`);
  }
}
