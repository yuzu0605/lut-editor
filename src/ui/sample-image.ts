/** 最初から色を試せるように描く、見本の風景。いろいろな色相・明るさ・無彩色が入るようにしてある。 */
export function drawSampleImage(): HTMLCanvasElement {
  const [W, H] = [1200, 800];
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext('2d')!;
  const gradient = (y0: number, y1: number, stops: [number, string][]) => {
    const g = c.createLinearGradient(0, y0, 0, y1);
    stops.forEach(([t, color]) => g.addColorStop(t, color));
    return g;
  };
  const glow = (x: number, y: number, r: number, stops: [number, string][]) => {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    stops.forEach(([t, color]) => g.addColorStop(t, color));
    c.fillStyle = g;
    c.fillRect(x - r, y - r, r * 2, r * 2);
  };

  c.fillStyle = gradient(0, 520, [[0, '#1f4f9a'], [0.35, '#5b8fce'], [0.62, '#e9b7a4'], [0.85, '#f8c777'], [1, '#fbe3b0']]);
  c.fillRect(0, 0, W, 520);
  glow(860, 440, 420, [[0, '#fff6dcff'], [0.08, '#fff0c4f0'], [0.3, '#ffcf7a66'], [1, '#ffcf7a00']]);

  const ridge = (base: number, amp: number, seed: number, fill: CanvasGradient | string) => {
    c.beginPath();
    c.moveTo(0, H);
    for (let x = 0; x <= W; x += 4) {
      const t = x / W;
      const y = Math.sin(t * 5.1 + seed) * 0.5 + Math.sin(t * 12.7 + seed * 2.3) * 0.27 + Math.sin(t * 31 + seed * 5.1) * 0.1 + Math.sin(t * 77 + seed) * 0.03;
      c.lineTo(x, base - y * amp);
    }
    c.lineTo(W, H);
    c.fillStyle = fill;
    c.fill();
  };
  ridge(430, 90, 1.2, gradient(330, 540, [[0, '#8d84ad'], [1, '#d7a79c']]));
  ridge(480, 70, 3.9, gradient(400, 560, [[0, '#4f5f86'], [1, '#9a8a94']]));
  ridge(530, 46, 0.4, gradient(480, 600, [[0, '#2f5a4a'], [1, '#1d3a30']]));

  c.fillStyle = gradient(560, 720, [[0, '#e8b98a'], [0.25, '#6f93b8'], [1, '#123a5e']]);
  c.fillRect(0, 560, W, 160);
  c.globalAlpha = 0.5;
  for (let i = 0; i < 90; i++) {
    const y = 564 + (i * 37) % 150;
    const w = 20 + ((i * 53) % 90) * (y - 540) / 120;
    c.fillStyle = i % 3 ? '#ffe2ae' : '#0f3052';
    c.globalAlpha = 0.12 + ((i * 7) % 5) * 0.06;
    c.fillRect(860 - w / 2 + (((i * 91) % 200) - 100) * (y - 540) / 90, y, w, 2);
  }
  c.globalAlpha = 1;
  ridge(716, 14, 2.2, gradient(690, 800, [[0, '#6f9a35'], [0.5, '#3d6b22'], [1, '#1b3512']]));

  const balloon = (x: number, y: number, r: number, colors: string[]) => {
    c.save();
    c.beginPath();
    c.arc(x, y, r, Math.PI * 0.86, Math.PI * 2.14);
    c.quadraticCurveTo(x + r * 0.62, y + r * 0.95, x + r * 0.2, y + r * 1.42);
    c.lineTo(x - r * 0.2, y + r * 1.42);
    c.quadraticCurveTo(x - r * 0.62, y + r * 0.95, x - r * 0.9, y + r * 0.42);
    c.clip();
    const n = colors.length;
    for (let i = n - 1; i >= 0; i--) {
      c.beginPath();
      c.ellipse(x, y + r * 0.2, (r * 1.05 * (i + 1)) / n, r * 1.4, 0, 0, Math.PI * 2);
      c.fillStyle = colors[i];
      c.fill();
    }
    const shade = c.createRadialGradient(x + r * 0.4, y - r * 0.4, r * 0.1, x, y, r * 1.6);
    shade.addColorStop(0, '#ffffff66');
    shade.addColorStop(0.35, '#ffffff00');
    shade.addColorStop(1, '#00000088');
    c.fillStyle = shade;
    c.fillRect(x - r * 2, y - r * 2, r * 4, r * 4);
    c.restore();
    c.strokeStyle = '#3a2a20';
    c.lineWidth = Math.max(1, r * 0.02);
    for (const k of [-1, 1]) {
      c.beginPath();
      c.moveTo(x + k * r * 0.18, y + r * 1.42);
      c.lineTo(x + k * r * 0.13, y + r * 1.66);
      c.stroke();
    }
    c.fillStyle = '#7a4a26';
    c.fillRect(x - r * 0.15, y + r * 1.66, r * 0.3, r * 0.22);
  };
  balloon(270, 210, 122, ['#f5c21b', '#e4322b', '#f7f3ea', '#d3221f']);
  balloon(560, 150, 74, ['#25b7b0', '#f3f0e6', '#1467c4', '#0f3f94']);
  balloon(1010, 170, 58, ['#e83f9a', '#7a2bb8', '#f0a3d0', '#5a1c95']);
  balloon(730, 300, 36, ['#58b947', '#f4e04d', '#1d8a3c', '#0f6a33']);

  // 下の帯：無彩色・肌の色・色相
  const [y, h] = [728, 72];
  const tones = ['#000', '#242424', '#494949', '#6d6d6d', '#929292', '#b6b6b6', '#dbdbdb', '#fff'];
  const skins = ['#4a2c20', '#7d4e36', '#b27a57', '#d9a47f', '#f0cdb0'];
  [...tones, ...skins].forEach((color, i) => {
    c.fillStyle = color;
    c.fillRect(i * 48, y, 49, h);
  });
  const x0 = (tones.length + skins.length) * 48;
  const hue = c.createLinearGradient(x0, 0, W, 0);
  for (let i = 0; i <= 24; i++) hue.addColorStop(i / 24, `hsl(${i * 15} 100% 50%)`);
  c.fillStyle = hue;
  c.fillRect(x0, y, W - x0, h);
  c.fillStyle = gradient(y, y + h, [[0, '#ffffffcc'], [0.4, '#ffffff00'], [0.6, '#00000000'], [1, '#000000cc']]);
  c.fillRect(x0, y, W - x0, h);
  return canvas;
}
