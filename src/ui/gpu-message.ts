import type { GpuProblem } from '../render/gpu';
import { $ } from './shell';

const TEXT: Record<GpuProblem | 'lost', { title: string; body: string }> = {
  'no-webgpu': {
    title: 'このブラウザでは表示できません',
    body: 'このアプリは、画面の描画にWebGPUという機能を使います。最新のChrome・Edge、またはmacOS 26以降のSafariで開いてください。別の端末のアドレスで開いている場合は、http://localhost から開き直すと使えることがあります。',
  },
  'no-adapter': {
    title: 'グラフィック機能を使えませんでした',
    body: 'ブラウザの設定で「グラフィック アクセラレーション」がオフになっている可能性があります。オンにしてブラウザを再起動してください。',
  },
  'no-device': {
    title: 'グラフィック機能を準備できませんでした',
    body: 'ほかの重いアプリやタブを閉じてから、もう一度読み込んでください。',
  },
  lost: {
    title: '描画が止まりました',
    body: 'グラフィック機能との接続が切れました。もう一度読み込むと直ります（編集中のLUTは消えます）。先に保存したい場合は、下のボタンで書き出せます。',
  },
};

export function showGpuMessage(problem: GpuProblem | 'lost', onSave?: () => void): void {
  $('#gpu-title').textContent = TEXT[problem].title;
  $('#gpu-body').textContent = TEXT[problem].body;
  $('#gpu-message').removeAttribute('hidden');
  $('#gpu-reload').addEventListener('click', () => location.reload());
  const save = $('#gpu-save');
  save.toggleAttribute('hidden', !onSave);
  if (onSave) save.addEventListener('click', onSave);
}
