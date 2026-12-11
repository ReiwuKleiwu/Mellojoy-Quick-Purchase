# P1-2 polling state machine境界調査（2026-12-11）

## 方針

Content Scriptは監視所有権、request generation / Abort、fetch、response validation、DOMParser、検知dispatchを引き続き所有する。polling state utilityは通信を実行せず、poll channelごとのin-flight・次回実行時刻・連続失敗数の遷移だけを所有する。

## 分離した状態

- `createPollingState()` は通常ページpollとcollection pollで独立したchannelを生成。
- `tryStart(now)` はin-flight中またはnextAt前の開始を拒否。
- `onSuccess(startedAt)` は連続失敗数を0へ戻し、開始時刻+1000msを次回時刻にする。
- `onFailure(error, now, pollingFailureDecision)` は失敗回数を増やし、既存network policyに判定を委譲。retry delayまたは停止時刻を保持。
- `finish()` はasync処理のfinallyでin-flightを解除。

## Content Scriptに残す責務

owner判定、purchaseSession / monitoring window、monitorable page、request gate generation / Abort、fetch / timeout、HTTP origin・status policy、DOMParser、collector呼び出し、dispatch、performance metrics、MONITOR_ACCESS_BLOCKED通知。これらはpoll state utilityへ移さない。

## 追加で修正した境界

DOM scan executor内にmonitorable page条件が重複していたため、`monitor-control-utils.isMonitorablePage` を注入して単一の判定元に統一。owner / active / monitoring window / Mutation metrics / force dispatchの既存契約は維持。

## DOM collector adapterの次段階

`content.js` はcollect wrapper内でregex、可視性判定、button text、official image URL、origin、document、CSS.escapeをcollectorへ渡す。次はこの環境依存の組み立てを専用adapterへ移す。ただしvisible / buttonTextはCheckout・購入handlerでも使用するため、汎用関数自体はcontent側に残してadapterへ注入する。parseOfficialVariantIdも購入処理から参照されるのでcollector exportを維持する。

## 安全条件

- 1秒成功間隔、retry delay、3連続失敗時停止、generation / Abort、owner ownershipを変更しない。
- Product JSON取得・重複GET抑止、cart POST、Checkout navigation、注文確定・決済は対象外。
- DOM collectorの抽出規則、official image allowlist、Variant ID完全一致、WeakMap cache / metricsは変更しない。
- すべてoffline fixtureで検証し、公式ショップへ通信しない。
