import { MAX_IMAGE_SIZE } from '../config';
import type { Vec3 } from '../core/space';
import type { Editor } from '../editor/editor';

/** 元の画像。指した場所の色をLUT上で示し、クリックで選ぶ。結果の画像の上でも同じ操作ができる。 */
export class ImagePanel {
  private pixels: ImageData | null = null;

  constructor(private readonly original: HTMLCanvasElement, result: HTMLCanvasElement, private readonly editor: Editor) {
    for (const canvas of [original, result]) {
      canvas.addEventListener('pointermove', (e) => editor.setProbe(this.colorAt(canvas, e)));
      canvas.addEventListener('pointerleave', () => editor.setProbe(null));
      canvas.addEventListener('click', (e) => {
        const color = this.colorAt(canvas, e);
        if (color) editor.select(editor.lut.nearestIndex(color));
      });
    }
  }

  setImage(source: CanvasImageSource, width: number, height: number): void {
    const k = Math.min(1, MAX_IMAGE_SIZE / Math.max(width, height));
    this.original.width = Math.max(1, Math.round(width * k));
    this.original.height = Math.max(1, Math.round(height * k));
    const ctx = this.original.getContext('2d', { willReadFrequently: true })!;
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#fff'; // 透明な部分は白として扱う
    ctx.fillRect(0, 0, this.original.width, this.original.height);
    ctx.drawImage(source, 0, 0, this.original.width, this.original.height);
    this.pixels = ctx.getImageData(0, 0, this.original.width, this.original.height);
  }

  private colorAt(canvas: HTMLCanvasElement, e: MouseEvent): Vec3 | null {
    const p = this.pixels;
    if (!p || this.editor.isEditing) return null;
    const r = canvas.getBoundingClientRect();
    const x = Math.floor(((e.clientX - r.left) / r.width) * p.width);
    const y = Math.floor(((e.clientY - r.top) / r.height) * p.height);
    if (x < 0 || y < 0 || x >= p.width || y >= p.height) return null;
    const o = (y * p.width + x) * 4;
    return [p.data[o] / 255, p.data[o + 1] / 255, p.data[o + 2] / 255];
  }
}
