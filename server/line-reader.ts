/** 細切れに届くデータを、改行ごとの1件にまとめ直す */
export class LineReader {
  private chunks: Buffer[] = [];
  private size = 0;

  constructor(private readonly onLine: (line: string) => void, private readonly maxBytes = 8 * 1024 * 1024) {}

  push(chunk: Buffer): void {
    let rest = chunk;
    for (let at = rest.indexOf(10); at >= 0; at = rest.indexOf(10)) {
      this.chunks.push(rest.subarray(0, at));
      const line = Buffer.concat(this.chunks).toString('utf8').trim();
      this.chunks = [];
      this.size = 0;
      if (line) this.onLine(line);
      rest = rest.subarray(at + 1);
    }
    if (!rest.length) return;
    this.size += rest.length;
    if (this.size > this.maxBytes) throw new Error('1件のデータが大きすぎます');
    this.chunks.push(rest);
  }
}

/** HandTrackのiPhoneアプリが送る1件から、手の操作に必要な部分だけを取り出す */
export function readPhoneFrame(line: string): unknown {
  let message: any;
  try {
    message = JSON.parse(line);
  } catch {
    return null;
  }
  const frame = message?.frame?._0;
  if (typeof frame?.captureTime !== 'number' || !Array.isArray(frame.hands)) return null;
  return {
    time: frame.captureTime,
    hands: frame.hands
      .filter((h: any) => h?.positions?.length === 63 && h.confidences?.length === 21 && h.depthValid?.length === 21)
      .map(({ side, positions, confidences, depthValid }: any) => ({ side, positions, confidences, depthValid })),
  };
}
