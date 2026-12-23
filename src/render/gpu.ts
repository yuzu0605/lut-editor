export type GpuProblem = 'no-webgpu' | 'no-adapter' | 'no-device';

export class GpuUnavailable extends Error {
  constructor(readonly problem: GpuProblem) {
    super(problem);
  }
}

export interface Gpu {
  device: GPUDevice;
  format: GPUTextureFormat;
}

export async function openGpu(gpu: GPU | undefined): Promise<Gpu> {
  if (!gpu) throw new GpuUnavailable('no-webgpu');
  const adapter = await gpu.requestAdapter({ powerPreference: 'high-performance' }).catch(() => null);
  if (!adapter) throw new GpuUnavailable('no-adapter');
  try {
    return { device: await adapter.requestDevice(), format: gpu.getPreferredCanvasFormat() };
  } catch {
    throw new GpuUnavailable('no-device');
  }
}

/**
 * GPU上のLUT。点群の表示と画像への適用が、同じ1つのバッファを読む。
 * 1点につき (r, g, b, 影響の重み)。
 */
export class LutBuffer {
  readonly buffer: GPUBuffer;
  private readonly packed: Float32Array<ArrayBuffer>;

  constructor(private readonly device: GPUDevice, readonly size: number) {
    this.packed = new Float32Array(size ** 3 * 4);
    this.buffer = device.createBuffer({
      size: this.packed.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
  }

  write(rgb: Float32Array, weights: Float32Array | null): void {
    const p = this.packed;
    for (let i = 0, o = 0, q = 0; o < rgb.length; i++, o += 3, q += 4) {
      p[q] = rgb[o];
      p[q + 1] = rgb[o + 1];
      p[q + 2] = rgb[o + 2];
      p[q + 3] = weights ? weights[i] : 0;
    }
    this.device.queue.writeBuffer(this.buffer, 0, p);
  }
}
