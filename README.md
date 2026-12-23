# LUT Editor

3D LUT（17×17×17）を、立体の点群のまま直接つかんで変形するWebアプリです。

## 起動

```bash
npm install   # 初回だけ
npm run dev
```

http://localhost:5180 を、WebGPUに対応したブラウザ（最新のChrome・Edge、macOS 26以降のSafari）で開きます。
自動テストは `npm test`。

## 操作

画面の「操作方法」（<kbd>H</kbd>）に一覧があります。よく使うもの：

- **点を動かす**：点をドラッグ。<kbd>Z</kbd> を押しながらだと明るさだけ、<kbd>X</kbd> だと色みだけ動く
- **影響範囲**：下のスライダー、<kbd>[</kbd> <kbd>]</kbd>、またはドラッグ中にホイール
- **均す**：<kbd>Shift</kbd>＋ドラッグ（押し続けるほど滑らかになる）
- **視点**：右ドラッグか何もない所のドラッグで回す、ホイールで近づく、<kbd>R</kbd> <kbd>T</kbd> <kbd>G</kbd> で斜め・真上・真横
- **戻る・進む**：<kbd>⌘Z</kbd>・<kbd>⇧⌘Z</kbd>
- **ファイル**：`.cube` や画像は、画面へのドロップでも開ける

17以外のサイズの `.cube` は17に変換して読み込み、変換したことと元との差を画面に出します。書き出しは17です。

## 手で動かす

`HandTrack` のiPhoneアプリをそのまま使います（iPhoneアプリの変更は不要）。

1. Macの **HandTrackアプリを終了する**（動いていると、iPhoneがそちらにつながることがある）
2. 画面下の「手」に切り替える（<kbd>M</kbd>）
3. 同じWi-FiのiPhoneでHandTrackを開く。初回はMacで受信の許可を聞かれることがある

点の近くでつまむと動かせ、両手なら2点を同時に動かせます。LUTの外でつまむと視点が回り、両手でつまんで広げると近づきます。

iPhoneなしで試すには、「手」に切り替えてから `node tools/fake-hand.mjs two`（`one` / `two` / `view`）。

## コードの分け方

| 場所 | 役割 |
|---|---|
| `src/core/` | LUTの変形・カーブ・ワーパー・`.cube`・履歴の計算。画面のことは知らない |
| `src/editor/` | 操作の意味（つかむ・均す・戻る・視点）と編集中の状態。`spatial-control.ts` が、入力から呼べる3D操作の一覧 |
| `src/input/` | マウス・キーボード・手（`hand/`）の信号を、上の操作に直す |
| `src/render/` | WebGPUでの描画。点群と画像が同じLUTのデータを読む |
| `src/ui/` | 右側のパネルやボタン |
| `server/` | iPhoneから手のデータを受け取り、ブラウザへ渡す中継役 |

- トーンカーブとワーパーは自分のデータを持たず、常にLUTから読み取って表示します。だから互いに必ず一致します。
- LUTのサイズは `src/config.ts` の1か所で決まります。`http://localhost:5180/?size=65` で65も試せます。
- つまむ判定の数値は `src/input/hand/hand-tracker.ts` の先頭、手の動く量は `hand-input.ts` の `SCALE` です。
