import { spawn, type ChildProcess } from 'node:child_process';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import type { Plugin } from 'vite';
import { LineReader, readPhoneFrame } from './line-reader.ts';

const SERVICE = '_handtrack._tcp';
const NAME = 'LUT Editor';

/**
 * iPhone（HandTrackアプリ）とブラウザの中継役。
 * ブラウザはWi-Fi上のiPhoneから直接受け取れないので、開発サーバーが代わりに受け取って渡す。
 * 画面で「手」に切り替えている間だけ、iPhoneからの接続を待つ。
 */
export function handBridge(): Plugin {
  const bridge = new Bridge();
  const route = (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (req.url === '/hand/stream' && req.method === 'GET') bridge.addViewer(res);
    else if (req.url === '/hand/feedback' && req.method === 'POST') bridge.feedback(req, res);
    else if (req.url === '/hand/status' && req.method === 'GET') {
      res.setHeader('Content-Type', 'application/json').end(JSON.stringify(bridge.status()));
    } else next();
  };
  return {
    name: 'hand-bridge',
    configureServer(server) {
      server.middlewares.use(route);
      server.httpServer?.on('close', () => bridge.stop());
    },
    configurePreviewServer(server) {
      server.middlewares.use(route);
      server.httpServer?.on('close', () => bridge.stop());
    },
  };
}

class Bridge {
  private viewers = new Set<ServerResponse>();
  private server: Server | null = null;
  private phone: Socket | null = null;
  private helpers: ChildProcess[] = [];
  /** 同じWi-Fiで待ち受けている、別のMacアプリの名前 */
  private others = new Set<string>();
  private problem: string | null = null;

  constructor() {
    process.once('exit', () => this.stop());
  }

  status() {
    return {
      connected: this.phone !== null,
      port: (this.server?.address() as AddressInfo | null)?.port ?? null,
      others: [...this.others],
      problem: this.problem,
    };
  }

  addViewer(res: ServerResponse): void {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
    this.viewers.add(res);
    res.on('close', () => {
      this.viewers.delete(res);
      if (!this.viewers.size) this.stop();
    });
    this.start();
    this.sendStatus();
  }

  /** 判定結果をiPhoneに返す（HandTrackの画面でも、つまんだことが分かるように） */
  feedback(req: IncomingMessage, res: ServerResponse): void {
    let body = '';
    req.on('data', (d) => { if (body.length < 4096) body += d; });
    req.on('end', () => {
      try {
        const { pinchPoints, holdingCount } = JSON.parse(body);
        this.phone?.write(`${JSON.stringify({ feedback: { pinchPoints, holdingCount } })}\n`);
        res.writeHead(204).end();
      } catch {
        res.writeHead(400).end();
      }
    });
  }

  private start(): void {
    if (this.server) return;
    this.problem = null;
    const server = createServer({ noDelay: true }, (socket) => this.accept(socket));
    this.server = server;
    server.on('error', (e) => this.fail(`待ち受けを始められませんでした（${e.message}）`));
    server.listen(0, () => {
      const { port } = server.address() as AddressInfo;
      this.helper(['-R', NAME, SERVICE, 'local', String(port)]);
      const browse = this.helper(['-B', SERVICE, 'local']);
      const lines = new LineReader((line) => this.noticeOther(line));
      browse.stdout?.on('data', (d: Buffer) => lines.push(d));
      this.sendStatus();
    });
  }

  stop(): void {
    this.helpers.forEach((h) => h.kill());
    this.helpers = [];
    this.others.clear();
    this.phone?.destroy();
    this.phone = null;
    this.server?.close();
    this.server = null;
  }

  /** macOSに入っている、同じWi-Fiの機器に名前を知らせる・探すための道具 */
  private helper(args: string[]): ChildProcess {
    const child = spawn('dns-sd', args, { stdio: ['ignore', 'pipe', 'ignore'] });
    child.on('error', () => this.fail('iPhoneに見つけてもらう準備ができませんでした（dns-sdが必要です）'));
    this.helpers.push(child);
    return child;
  }

  private noticeOther(line: string): void {
    const m = line.match(/\s(Add|Rmv)\s.*_handtrack\._tcp\.\s+(.+)$/);
    if (!m || m[2].startsWith(NAME)) return;
    if (m[1] === 'Add') this.others.add(m[2]);
    else this.others.delete(m[2]);
    this.sendStatus();
  }

  private accept(socket: Socket): void {
    this.phone?.destroy();
    this.phone = socket;
    const lines = new LineReader((line) => {
      const frame = readPhoneFrame(line);
      if (frame) this.broadcast('frame', frame);
    });
    socket.on('data', (d: Buffer) => {
      try {
        lines.push(d);
      } catch {
        socket.destroy();
      }
    });
    socket.on('error', () => socket.destroy());
    socket.on('close', () => {
      if (this.phone !== socket) return;
      this.phone = null;
      this.sendStatus();
    });
    this.sendStatus();
  }

  private fail(message: string): void {
    this.problem = message;
    this.sendStatus();
  }

  private sendStatus(): void {
    this.broadcast('status', this.status());
  }

  private broadcast(event: string, data: unknown): void {
    const text = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    this.viewers.forEach((v) => v.write(text));
  }
}
