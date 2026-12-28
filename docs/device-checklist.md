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

## 3. iPad の表示（センサーなし）

信頼できる家庭内 LAN だけで行う。公開 Wi-Fi では行わない。

1. PC の LAN IP を調べる。`192.168.` などで始まる IPv4 アドレスを使う。

   ```powershell
   ipconfig
   ```

2. 確認ページを起動する。

   ```powershell
   pnpm --filter web build
   pnpm --filter web preview --host <PC の LAN IP> --port 4173
   ```

   Windows Firewall の確認が出たら、許可するかを自分で判断する。許可する場合は「プライベート ネットワーク」だけにする。

3. iPad の Safari を横画面にして `http://<PC の LAN IP>:4173/feasibility.html` を開く。

   想定：「地図: 準備完了」と「WebGL2: 可」が出て、街並みが見える。

4. 画質を切り替え、それぞれ「前進」で 1 分ほど走らせて FPS を記録する。その後、使えそうな画質で 5 分続ける。

| 確認 | 結果 |
|---|---|
| 画質 低 / 中 / 高 の平均 FPS | |
| 5 分後の FPS、描画の中断の回数、ページの再読み込みの有無 | |
| スリープ防止の可否 | |
| 位置 0 / 190 / 660 / 1000m の見た目で気になる点 | |

うまくいかないとき：

- ページが開かない：iPad と PC が同じ Wi-Fi か、ゲスト用 Wi-Fi でないか、Firewall で拒否していないかを確認する。
- 地図が失敗になる：インターネット接続を確認し、「地図を再読み込み」を押す。
- 途中で落ちる：画質「低」で試し、落ちるまでの時間を記録する。

終わったら PowerShell で Ctrl+C を押して止める。

## 4. iPad で模擬走行

「3. iPad の表示」で動いた画質を使う。

1. PC で起動する。

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\start-mock.ps1 -Lan
   ```

2. iPad のカメラで、表示された QR コードを読み取って Safari で開く。「開始」が押せるようになるまで待つ。
3. 次を順に確認する。

| 操作 | 想定 | 結果 |
|---|---|---|
| 開始（80W のまま） | 前進し、平地で約 23km/h になる（体重 65kg） | |
| 模擬センサーで 0W | 10 秒ほどで止まる | |
| 80W に戻す → 一時停止 → 再開 | 一時停止中は距離が変わらない | |
| 模擬センサーで「途絶」 | 「センサー更新なし」と出て止まる | |
| iPad の画面をロックして 1 分後に戻る | 一時停止していて、距離が飛んでいない | |
| PC 側を Ctrl+C で止め、もう一度起動する | 接続コードの入力欄が出る。新しいコードを入れると続きから走れる | |
| 120W でゴールまで | 「ゴール」と距離・時間が出る | |
| 走り始めと走行中の滑らかさ、ボタンの押しやすさ | | |

つながらないときは、起動したまま別の PowerShell で `scripts\diagnose-lan.ps1` を実行する。
