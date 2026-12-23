import './style.css';
import { HISTORY_BYTES, lutSizeFromUrl } from './config';
import type { WeightField } from './core/influence';
import { worldToRgb } from './core/space';
import { Camera } from './editor/camera';
import { DisplayLut } from './editor/display-lut';
import { Editor } from './editor/editor';
import { SpatialControl } from './editor/spatial-control';
import { HeldKeys } from './input/constraint';
import { HandInput } from './input/hand/hand-input';
import { HandLink } from './input/hand/hand-link';
import { HandTracker } from './input/hand/hand-tracker';
import { KeyboardInput } from './input/keyboard-input';
import { PointerInput } from './input/pointer-input';
import { CloudRenderer, type Marker } from './render/cloud-renderer';
import { GpuUnavailable, LutBuffer, openGpu, type Gpu } from './render/gpu';
import { ImageRenderer } from './render/image-renderer';
import { showGpuMessage } from './ui/gpu-message';
import { HandModePanel } from './ui/hand-mode-panel';
import { ImagePanel } from './ui/image-panel';
import { drawSampleImage } from './ui/sample-image';
import { $, Shell } from './ui/shell';
import { TonePanel } from './ui/tone-panel';
import { WarperPanel } from './ui/warper-panel';

/** 部品を組み立てて、毎フレーム「入力 → 編集 → 表示」の順に動かす */
function start(gpu: Gpu): void {
  const editor = new Editor(lutSizeFromUrl(location.search), HISTORY_BYTES);
  const camera = new Camera();
  const display = new DisplayLut(editor);
  const control = new SpatialControl(editor, camera, display);

  const view = $<HTMLCanvasElement>('#cloud');
  const original = $<HTMLCanvasElement>('#original');
  const result = $<HTMLCanvasElement>('#result');
  const lutBuffer = new LutBuffer(gpu.device, editor.size);
  const cloud = new CloudRenderer(gpu, view, lutBuffer);
  const imageRenderer = new ImageRenderer(gpu, result, lutBuffer);

  // 視点や手だけが動いたときは、3Dの表示だけを描き直す
  let cloudDirty = true;
  let panelsDirty = true;
  const redraw = () => { cloudDirty = panelsDirty = true; };
  editor.onChange(redraw);

  const tone = new TonePanel($<HTMLCanvasElement>('#tone'), editor, redraw);
  const warper = new WarperPanel($<HTMLCanvasElement>('#warper'), editor, display.lut, redraw);
  const images = new ImagePanel(original, result, editor);
  const setImage = (source: CanvasImageSource, width: number, height: number) => {
    images.setImage(source, width, height);
    imageRenderer.setImage(original);
    redraw();
  };
  const sample = drawSampleImage();
  setImage(sample, sample.width, sample.height);

  const shell = new Shell(editor, camera, { onImage: (b) => setImage(b, b.width, b.height) });
  const keys = new HeldKeys();
  const pointer = new PointerInput(view, control, keys);
  const hand = new HandInput(control, new HandTracker());
  const keyboard = new KeyboardInput(control, keys, pointer, {
    help: () => shell.toggleHelp(),
    cancel: () => hand.stop(false),
    recenterHand: () => hand.recenter(),
    toggleHand: () => handMode.toggle(),
  });
  const handMode = new HandModePanel({
    setActive: (on) => {
      if (on) link.open();
      else {
        link.close();
        hand.clear();
        redraw();
      }
    },
    recenter: () => hand.recenter(),
  });
  let feedbackSent = false;
  const link = new HandLink(
    (raw) => {
      hand.receive(raw, performance.now() / 1000);
      handMode.countFrame(hand.visible);
      redraw();
      // iPhoneの画面でも、つまんだことが分かるように返す
      const points = hand.pinchPoints;
      if (points.length || feedbackSent) link.sendFeedback(points, hand.holding);
      feedbackSent = points.length > 0;
    },
    (status) => {
      handMode.setStatus(status);
      if (!status.connected) hand.clear();
      redraw();
    },
  );

  const resize = () => {
    const { clientWidth: w, clientHeight: h } = view;
    if (!w || !h) return;
    camera.width = w;
    camera.height = h;
    view.width = Math.round(w * devicePixelRatio);
    view.height = Math.round(h * devicePixelRatio);
    redraw();
  };
  const observer = new ResizeObserver(resize);
  [view, $('#tone'), $('#warper')].forEach((e) => observer.observe(e));
  resize();

  let last = performance.now();
  let shownField: WeightField | null = null;
  let focus = 0;

  const frame = (now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    keyboard.update(dt);
    pointer.update();
    if (hand.update(dt)) cloudDirty = true;
    editor.tick(dt);

    if (camera.update(dt)) cloudDirty = true;
    const changed = display.update(dt);
    const field = editor.focusField;
    // 影響範囲の強調は、操作中ははっきり、指しているだけのときは控えめに
    const goal = !field ? 0 : editor.isEditing ? 1 : editor.hover !== null ? 0.5 : 0.22;
    if (Math.abs(goal - focus) > 0.004) {
      focus += (goal - focus) * (1 - Math.exp(-14 * dt));
      cloudDirty = true;
    } else focus = goal;

    if (changed || cloudDirty) {
      cloudDirty = false;
      // 強調が消えていく間は、直前の範囲を残しておく
      if (changed || !imagesShown || (field && field !== shownField)) {
        shownField = field ?? shownField;
        lutBuffer.write(display.lut.data, shownField?.weights ?? null);
      }
      cloud.render(camera, focus, markers(), hand.pictures());
      if (changed || !imagesShown) imageRenderer.render();
      imagesShown = true;
    }
    if (changed || panelsDirty) {
      panelsDirty = false;
      tone.draw(display.lut, editor.probe);
      warper.draw(display.lut, editor.probe);
      const index = editor.hover ?? editor.selection;
      shell.update(
        editor.probe
          ? { input: editor.probe, output: display.lut.sample(editor.probe) }
          : index === null ? null : { input: display.lut.input(index), output: display.lut.output(index) },
      );
    }
    requestAnimationFrame(frame);
  };

  let imagesShown = false;
  new MutationObserver(() => { imagesShown = false; }).observe(result, { attributes: true, attributeFilter: ['width', 'height'] });

  const markers = (): Marker[] => {
    const list: Marker[] = [];
    if (editor.selection !== null) list.push({ color: display.lut.output(editor.selection), radius: 10, style: 'ring' });
    if (editor.hover !== null && editor.hover !== editor.selection) {
      list.push({ color: display.lut.output(editor.hover), radius: editor.probe ? 13 : 9, style: editor.probe ? 'thin-ring' : 'ring' });
    }
    if (editor.probe) list.push({ color: display.lut.sample(editor.probe), radius: 6, style: 'dot' });
    for (const h of hand.pictures()) {
      // 指を閉じるほど輪が縮み、つまむ瞬間が分かる
      list.push({ color: worldToRgb(h.pinch), radius: h.busy ? 5 : 8 + h.openness * 16, style: h.busy ? 'dot' : 'thin-ring' });
      if (h.candidate !== null && h.candidate !== editor.hover) {
        list.push({ color: display.lut.output(h.candidate), radius: 9, style: 'ring' });
      }
    }
    return list;
  };

  void gpu.device.lost.then((info) => {
    if (info.reason !== 'destroyed') showGpuMessage('lost', () => $('#save-lut').click());
  });
  if (import.meta.env.DEV) Object.assign(window, { lutEditor: { editor, camera, display, control, gpu, hand } });
  requestAnimationFrame(frame);
}

const blocked = new URLSearchParams(location.search).get('webgpu') === 'off'; // 案内の表示を確かめるため
openGpu(blocked ? undefined : navigator.gpu)
  .then(start)
  .catch((e) => {
    if (!(e instanceof GpuUnavailable)) throw e;
    showGpuMessage(e.problem);
  });
