/**
 * iPhoneの代わりに、決まった動きの手を送る確認用の道具。
 * 使い方：画面で「手」に切り替えてから  node tools/fake-hand.mjs [one|two|view] [秒数]
 */
import { connect } from 'node:net';

const [mode = 'one', seconds = '8', base = 'http://localhost:5180'] = process.argv.slice(2);
const { port } = await (await fetch(`${base}/hand/status`)).json();
if (!port) {
  console.error('先に画面で「手」に切り替えてください');
  process.exit(1);
}

// 手首を原点にした、開いた手の形（メートル、右手）
const REST = [
  [0, 0, 0], [-0.025, 0.025, -0.01], [-0.042, 0.05, -0.02], [-0.05, 0.072, -0.028], [-0.052, 0.092, -0.034],
  [-0.022, 0.088, 0], [-0.026, 0.122, -0.008], [-0.03, 0.142, -0.018], [-0.034, 0.156, -0.028],
  [0, 0.092, 0], [0, 0.132, -0.006], [0, 0.156, -0.012], [0, 0.174, -0.018],
  [0.019, 0.086, 0], [0.022, 0.122, -0.006], [0.023, 0.144, -0.012], [0.024, 0.161, -0.018],
  [0.036, 0.075, 0], [0.043, 0.1, -0.005], [0.046, 0.116, -0.01], [0.049, 0.13, -0.014],
];
const noise = () => (Math.random() - 0.5) * 0.0016;

/** pinch: 0（開く）〜1（閉じる）、at: つまむ位置 */
function hand(side, at, pinch) {
  const flip = side === 'left' ? -1 : 1;
  const p = REST.map(([x, y, z]) => [x * flip, y, z]);
  const meet = p[4].map((v, i) => (v + p[8][i]) / 2);
  for (const [tip, chain] of [[4, [3]], [8, [6, 7]]]) {
    const d = p[tip].map((v, i) => (meet[i] - v) * pinch * 0.9);
    p[tip] = p[tip].map((v, i) => v + d[i]);
    chain.forEach((j, k) => { p[j] = p[j].map((v, i) => v + d[i] * (0.35 + 0.3 * k)); });
  }
  return {
    side,
    positions: p.flatMap((q) => q.map((v, i) => v - meet[i] + at[i] + noise())),
    confidences: Array(21).fill(0.9),
    depthValid: Array(21).fill(true),
    imagePoints: Array(42).fill(0.5),
  };
}

const ease = (t, a, b) => { const k = Math.min(1, Math.max(0, (t - a) / (b - a))); return k * k * (3 - 2 * k); };
const socket = connect(port, 'localhost');
socket.on('error', (e) => { console.error(e.message); process.exit(1); });
socket.on('data', () => {});
const start = Date.now();
let seq = 0;
setInterval(() => {
  const t = (Date.now() - start) / 1000;
  if (t > Number(seconds)) process.exit(0);
  // 1秒待つ → 1.5秒でつまむ → 2〜4秒で動かす → 4.5秒で離す
  const pinch = ease(t, 1.2, 1.5) - ease(t, 4.5, 4.7);
  const move = ease(t, 2, 4);
  const hands = [];
  if (mode === 'view') {
    hands.push(hand('right', [0.24 - 0.1 * move, 0, 0.4], pinch));
  } else {
    hands.push(hand('right', [0.07 + 0.05 * move, 0.0 + 0.04 * move, 0.4 - 0.03 * ease(t, 0.5, 1)], pinch));
    if (mode === 'two') hands.push(hand('left', [-0.07 - 0.03 * move, 0.0 - 0.05 * move, 0.4 - 0.03 * ease(t, 0.5, 1)], pinch));
  }
  socket.write(`${JSON.stringify({ frame: { _0: { seq: seq++, captureTime: Date.now() / 1000, hands } } })}\n`);
}, 1000 / 30);
