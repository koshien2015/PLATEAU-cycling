# 実機確認の手順

コマンドは Windows の PowerShell で、リポジトリの最上位フォルダから実行する。
結果は [feasibility.md](feasibility.md) に書き写す。機器のアドレスは書かない。

## 1. MG03

準備：MG03 の純正アプリを、接続したことのある iPhone / iPad すべてで終了する。Windows の Bluetooth をオンにする。

1. ペダルを回しながら機器を探す。

   ```powershell
   uv run --directory services/gateway python -m gateway.sensors.ble_cli scan
   ```

   想定：電波の強い順に、アドレスと名前が並ぶ。`Fitness Machine (FTMS)` や `Cycling Power` が付いていれば標準規格に対応している可能性が高い。

2. 見つけたアドレスで機能の一覧を表示する。

   ```powershell
   uv run --directory services/gateway python -m gateway.sensors.ble_cli inspect --address <アドレス>
   ```

   想定：`[service]` の一覧。`00002ad2`、`00002a63`、`00002a5b` のどれかがあるかを見る。

3. 60 秒間こぎながら値を記録する。軽い負荷、中くらい、少し重い負荷を約 20 秒ずつ。

   ```powershell
   uv run --directory services/gateway python -m gateway.sensors.ble_cli listen --address <アドレス>
   ```

   想定：`power_w=` と `cadence_rpm=`（または `crank=`）が、本体の表示に近い値で変わる。記録は `services/gateway/captures/` に残る。

| 確認 | 本体の表示 | CLI の値 |
|---|---|---|
| 軽い負荷 W / rpm | | |
| 中くらい W / rpm | | |
| 少し重い W / rpm | | |
| 足を止めて何秒で 0W になるか | | |

うまくいかないとき：

- 一覧に出ない：純正アプリの終了、本体の再起動、PC を近づける、の順に試す。
- 接続できない：Windows の「Bluetooth とデバイス」でペアリング済みなら削除して、もう一度試す。
- `未知の形式` しか出ない：独自形式の可能性がある。`inspect` の表示と `captures/` の記録があれば調査できる。値を推測で使わない。
- `解析失敗` や、パワーだけ極端な値：その行の `raw=` を記録する。

## 2. 心拍（任意）

1. Apple Watch と iPhone で HeartCast を起動し、心拍の送信を始める。iPhone の画面は点けたままにする。
2. `scan` で `Heart Rate` の付いた機器を探し、`listen` を実行する。
3. 想定：`bpm=` が Apple Watch の表示とほぼ一致する。

見つからないときは、HeartCast の送信設定と iPhone の Bluetooth 許可を確認する。心拍がなくても走行はできる。
