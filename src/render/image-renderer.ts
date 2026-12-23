import type { Gpu, LutBuffer } from './gpu';
import shader from './image.wgsl?raw';

/** 画像にLUTをかけて描く。点群と同じバッファを読むので、変形がそのまま同じコマに出る。 */
export class ImageRenderer {
  private readonly context: GPUCanvasContext;
  private readonly pipeline: GPURenderPipeline;
  private readonly size: GPUBuffer;
  private group: GPUBindGroup | null = null;
  private texture: GPUTexture | null = null;

  constructor(private readonly gpu: Gpu, private readonly canvas: HTMLCanvasElement, private readonly lut: LutBuffer) {
    const { device, format } = gpu;
    this.context = canvas.getContext('webgpu')!;
    this.context.configure({ device, format, alphaMode: 'opaque' });
    const module = device.createShaderModule({ code: shader });
    this.pipeline = device.createRenderPipeline({
      layout: 'auto',
      vertex: { module, entryPoint: 'vs' },
      fragment: { module, entryPoint: 'fs', targets: [{ format }] },
    });
    this.size = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(this.size, 0, new Uint32Array([lut.size, 0, 0, 0]));
  }

  setImage(source: HTMLCanvasElement): void {
    const { device } = this.gpu;
    const { width, height } = source;
    this.texture?.destroy();
    this.texture = device.createTexture({
      size: [width, height],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
    });
    device.queue.copyExternalImageToTexture({ source }, { texture: this.texture }, [width, height]);
    this.canvas.width = width;
    this.canvas.height = height;
    this.group = device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: this.texture.createView() },
        { binding: 1, resource: { buffer: this.lut.buffer } },
        { binding: 2, resource: { buffer: this.size } },
      ],
    });
  }

  render(): void {
    if (!this.group) return;
    const { device } = this.gpu;
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [{ view: this.context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store' }],
    });
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.group);
    pass.draw(3);
    pass.end();
    device.queue.submit([encoder.finish()]);
  }
}
