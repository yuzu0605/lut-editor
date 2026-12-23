import type { Camera } from '../editor/camera';
import { Lut } from '../core/lut';
import { warperOutline } from '../core/warper';
import { worldToRgb, type Vec3 } from '../core/space';
import { LutBuffer, type Gpu } from './gpu';
import shader from './cloud.wgsl?raw';

export interface Marker {
  /** 出力色 = 3D空間での位置 */
  color: Vec3;
  /** 画面上の半径（CSSピクセル） */
  radius: number;
  style: 'ring' | 'thin-ring' | 'dot';
}

/** 手の骨組み。関節の位置は3D空間、半径も3D空間での長さ */
export interface HandShape {
  joints: Vec3[];
  valid: boolean[];
}

const JOINTS = 21;
const MAX_HANDS = 2;
const JOINT_RADIUS = 0.017;
const BONES = [
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [9, 10], [10, 11], [11, 12],
  [13, 14], [14, 15], [15, 16], [0, 17], [17, 18], [18, 19], [19, 20], [5, 9], [9, 13], [13, 17],
];
const SAMPLES = 4;
const DEPTH: GPUTextureFormat = 'depth24plus';
const MAX_MARKERS = 8;
const MARKER_STYLE = { ring: 0, 'thin-ring': 1, dot: 2 } as const;

/** LUTの点群・枠線・印を描く。何が選ばれているかなどの意味は知らない。 */
export class CloudRenderer {
  private readonly context: GPUCanvasContext;
  private readonly uniforms: GPUBuffer;
  private readonly markers: GPUBuffer;
  private readonly lutGroup: GPUBindGroup;
  private readonly ghostGroup: GPUBindGroup;
  private readonly handGroup: GPUBindGroup;
  private readonly handBuffer: GPUBuffer;
  private readonly bones: GPUBuffer;
  private readonly pipelines: Record<'points' | 'joints' | 'lines' | 'linesOnTop' | 'markers', GPURenderPipeline>;
  private readonly lines: { buffer: GPUBuffer; count: number };
  private readonly ghostLines: { buffer: GPUBuffer; count: number };
  private targets: { color: GPUTexture; depth: GPUTexture } | null = null;

  constructor(private readonly gpu: Gpu, private readonly canvas: HTMLCanvasElement, private readonly lut: LutBuffer) {
    const { device, format } = gpu;
    this.context = canvas.getContext('webgpu')!;
    this.context.configure({ device, format, alphaMode: 'opaque' });

    this.uniforms = device.createBuffer({ size: 112, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.markers = device.createBuffer({ size: MAX_MARKERS * 32, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });

    const layout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: {} },
        { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
      ],
    });
    const group = (buffer: GPUBuffer) =>
      device.createBindGroup({
        layout,
        entries: [{ binding: 0, resource: { buffer: this.uniforms } }, { binding: 1, resource: { buffer } }],
      });
    this.lutGroup = group(lut.buffer);

    // 元の立方体の枠（変形しても動かない目安）
    const cube = new LutBuffer(device, 2);
    cube.write(Lut.identity(2).data, null);
    this.ghostGroup = group(cube.buffer);
    this.ghostLines = this.lineBuffer(cubeEdges(2).map(([a, b]) => [a, b, 0]));
    this.lines = this.lineBuffer(latticeLines(lut.size));

    this.handBuffer = device.createBuffer({
      size: JOINTS * MAX_HANDS * 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.handGroup = group(this.handBuffer);
    this.bones = device.createBuffer({
      size: BONES.length * MAX_HANDS * 2 * 12, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });

    const module = device.createShaderModule({ code: shader });
    const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] });
    const blend: GPUBlendState = {
      color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' },
      alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
    };
    const make = (
      vertex: string,
      fragment: string,
      buffers: GPUVertexBufferLayout[],
      options: { blend?: boolean; depthWrite: boolean; depthCompare: GPUCompareFunction },
    ) =>
      device.createRenderPipeline({
        layout: pipelineLayout,
        vertex: { module, entryPoint: `${vertex}_vs`, buffers },
        fragment: { module, entryPoint: `${fragment}_fs`, targets: [{ format, blend: options.blend ? blend : undefined }] },
        primitive: { topology: 'triangle-list' },
        multisample: { count: SAMPLES, alphaToCoverageEnabled: !options.blend },
        depthStencil: { format: DEPTH, depthWriteEnabled: options.depthWrite, depthCompare: options.depthCompare },
      });
    const lineLayout: GPUVertexBufferLayout[] = [
      { arrayStride: 12, stepMode: 'instance', attributes: [{ shaderLocation: 0, offset: 0, format: 'uint32x3' }] },
    ];
    this.pipelines = {
      points: make('point', 'point', [], { depthWrite: true, depthCompare: 'less' }),
      joints: make('joint', 'point', [], { depthWrite: true, depthCompare: 'less' }),
      lines: make('line', 'line', lineLayout, { blend: true, depthWrite: false, depthCompare: 'less' }),
      linesOnTop: make('line', 'line', lineLayout, { blend: true, depthWrite: false, depthCompare: 'always' }),
      markers: make(
        'marker', 'marker',
        [{
          arrayStride: 32,
          stepMode: 'instance',
          attributes: [
            { shaderLocation: 0, offset: 0, format: 'float32x4' },
            { shaderLocation: 1, offset: 16, format: 'float32x4' },
          ],
        }],
        { blend: true, depthWrite: false, depthCompare: 'always' },
      ),
    };
  }

  /** @param focus 影響範囲の強調の強さ（0〜1） */
  render(camera: Camera, focus: number, markers: Marker[], hands: HandShape[] = []): void {
    const { device } = this.gpu;
    const { canvas } = this;
    const scale = canvas.height / camera.height;
    const { right, up } = camera.basis();
    const spacing = 1 / (this.lut.size - 1);
    const u = new Float32Array(28);
    u.set(camera.viewProjection(), 0);
    u.set([...right, focus], 16);
    u.set([...up, spacing * 0.19], 20);
    u.set([canvas.width, canvas.height, camera.focal * scale, scale], 24);
    device.queue.writeBuffer(this.uniforms, 0, u);

    const shown = markers.slice(0, MAX_MARKERS);
    device.queue.writeBuffer(
      this.markers, 0,
      new Float32Array(shown.flatMap((m) => [...m.color, m.radius * scale, MARKER_STYLE[m.style], 0, 0, 0])),
    );

    const boneCount = this.writeHands(hands.slice(0, MAX_HANDS));
    const { color, depth } = this.ensureTargets();
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [{
        view: color.createView(),
        resolveTarget: this.context.getCurrentTexture().createView(),
        clearValue: { r: 0.112, g: 0.112, b: 0.116, a: 1 },
        loadOp: 'clear',
        storeOp: 'discard',
      }],
      depthStencilAttachment: { view: depth.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' },
    });
    pass.setBindGroup(0, this.lutGroup);
    pass.setPipeline(this.pipelines.points);
    pass.draw(6, this.lut.size ** 3);

    if (hands.length) {
      pass.setBindGroup(0, this.handGroup);
      pass.setPipeline(this.pipelines.joints);
      pass.draw(6, JOINTS * MAX_HANDS);
      pass.setBindGroup(0, this.lutGroup);
    }

    pass.setPipeline(this.pipelines.lines);
    pass.setVertexBuffer(0, this.lines.buffer);
    pass.draw(6, this.lines.count);
    pass.setBindGroup(0, this.ghostGroup);
    pass.setVertexBuffer(0, this.ghostLines.buffer);
    pass.draw(6, this.ghostLines.count);

    if (boneCount) {
      pass.setBindGroup(0, this.handGroup);
      pass.setVertexBuffer(0, this.bones);
      pass.draw(6, boneCount, 0, 0);
      pass.setPipeline(this.pipelines.linesOnTop);
      pass.draw(6, boneCount, 0, boneCount);
    }

    if (shown.length) {
      pass.setBindGroup(0, this.lutGroup);
      pass.setPipeline(this.pipelines.markers);
      pass.setVertexBuffer(0, this.markers);
      pass.draw(6, shown.length);
    }
    pass.end();
    device.queue.submit([encoder.finish()]);
  }

  /** 描く骨の本数を返す。前半が普通の骨、後半が隠れた部分用 */
  private writeHands(hands: HandShape[]): number {
    if (!hands.length) return 0;
    const joints = new Float32Array(JOINTS * MAX_HANDS * 4);
    const bones: number[][] = [];
    hands.forEach((hand, h) => {
      hand.joints.forEach((p, i) => {
        if (hand.valid[i]) joints.set([...worldToRgb(p), JOINT_RADIUS], (h * JOINTS + i) * 4);
      });
      for (const [a, b] of BONES) if (hand.valid[a] && hand.valid[b]) bones.push([h * JOINTS + a, h * JOINTS + b]);
    });
    const { queue } = this.gpu.device;
    queue.writeBuffer(this.handBuffer, 0, joints);
    if (bones.length) {
      queue.writeBuffer(this.bones, 0, new Uint32Array([4, 5].flatMap((kind) => bones.flatMap(([a, b]) => [a, b, kind]))));
    }
    return bones.length;
  }

  private ensureTargets(): { color: GPUTexture; depth: GPUTexture } {
    const { width, height } = this.canvas;
    if (this.targets && this.targets.color.width === width && this.targets.color.height === height) return this.targets;
    this.targets?.color.destroy();
    this.targets?.depth.destroy();
    const make = (format: GPUTextureFormat) =>
      this.gpu.device.createTexture({
        size: [width, height], sampleCount: SAMPLES, format, usage: GPUTextureUsage.RENDER_ATTACHMENT,
      });
    this.targets = { color: make(this.gpu.format), depth: make(DEPTH) };
    return this.targets;
  }

  private lineBuffer(lines: number[][]): { buffer: GPUBuffer; count: number } {
    const data = new Uint32Array(lines.flat());
    const buffer = this.gpu.device.createBuffer({ size: data.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    this.gpu.device.queue.writeBuffer(buffer, 0, data);
    return { buffer, count: lines.length };
  }
}

/** [始点, 終点, 種類]（1: 表面の網目、2: 外枠と無彩色の軸、3: カラーワーパーの輪郭） */
function latticeLines(n: number): number[][] {
  const lut = new Lut(n);
  const m = n - 1;
  const lines: number[][] = [];
  const step = Math.max(1, Math.round(m / 16)); // 点が多いときは網目を間引く
  const at = (axis: number, side: number, u: number, v: number) =>
    axis === 0 ? lut.indexOf(side, u, v) : axis === 1 ? lut.indexOf(u, side, v) : lut.indexOf(u, v, side);
  for (let axis = 0; axis < 3; axis++)
    for (const side of [0, m])
      for (let c = step; c < m; c += step)
        for (let i = 0; i < m; i++) {
          lines.push([at(axis, side, c, i), at(axis, side, c, i + 1), 1]);
          lines.push([at(axis, side, i, c), at(axis, side, i + 1, c), 1]);
        }
  const outline = warperOutline(lut);
  const onOutline = new Set(outline);
  cubeEdges(n).forEach(([a, b]) => { if (!(onOutline.has(a) && onOutline.has(b))) lines.push([a, b, 2]); });
  for (let i = 0; i < m; i++) lines.push([lut.indexOf(i, i, i), lut.indexOf(i + 1, i + 1, i + 1), 2]);
  outline.forEach((a, k) => lines.push([a, outline[(k + 1) % outline.length], 3]));
  return lines;
}

function cubeEdges(n: number): number[][] {
  const lut = new Lut(n);
  const m = n - 1;
  const edges: number[][] = [];
  for (const u of [0, m]) for (const v of [0, m]) for (let i = 0; i < m; i++) {
    edges.push([lut.indexOf(i, u, v), lut.indexOf(i + 1, u, v)]);
    edges.push([lut.indexOf(u, i, v), lut.indexOf(u, i + 1, v)]);
    edges.push([lut.indexOf(u, v, i), lut.indexOf(u, v, i + 1)]);
  }
  return edges;
}
