# AUD-005 Content Script監視制御・DOM collector境界調査（2026-12-11）

## 結論

最新mainを静的に確認し、監視対象ページの判定だけを状態非依存の処理として `monitor-control-utils.js` へ移す小さな変更を実施した。監視通信・DOM走査・購入進行のオーケストレーションは今回の変更対象から外した。

## 現在の責務境界

| ファイル | 現在の責務 | 判断 |
|---|---|---|
| `content.js` | monitor owner、generation、Abort、polling、Product JSON取得、検知dispatch、購入handler、Checkout遷移 | 状態所有者として維持。通信・購入handlerを一括移動しない |
| `monitor-control-utils.js` | 監視時間窓、購入進行状態、1秒interval、owner gate、state snapshot更新 | 純粋なページ適格性判定を追加するのが自然 |
| `monitor-network-utils.js` | request gate、Abort、generation、HTTP応答policy、失敗backoff | owner/generation境界を維持。通信処理の移動は別設計が必要 |
| `dom-mutation-observer.js` | MutationObserver生成、関連DOM変更の絞り込み | 独立済み。Content Script側にowner/time-window gateとmutation metricsの所有を維持 |
| `dom-scan-scheduler.js` | requestAnimationFrameの重複予約抑止 | 独立済み |
| `dom-scan-executor.js` | 監視状態・owner・page gateを確認してDOM収集を実行し、metricsを返す | 独立済み。状態を渡す契約を維持 |
| `dom-product-collector.js` | DOMカード境界、商品コード・名称・在庫・画像・Variant ID抽出、WeakMap cache | 抽出ロジックとして独立済み。DOM環境依存関数は注入契約を維持 |

## 今回の実装

- `isMonitorablePage(pathname, sessionStatus)` を `monitor-control-utils.js` に追加。
- `content.js` のローカル判定関数を削除し、監視リクエスト判定とpolling gateから共通utilityを参照。
- 既存条件をそのまま維持：
  - `/` は監視対象。
  - `/products/*` は `opening-product` の場合だけ監視対象。
  - collection、cart、checkout等は対象外。
- `test-monitor-control-utils.mjs` にトップ、商品ページのopening-product/idle、collection、checkoutの境界テストを追加。
- Manifest、Storage schema、timer interval、MutationObserver options、generation、Abort、fetch回数、purchaseSession、cart POST、Checkout遷移は変更しない。

## 監視制御の依存・危険境界

`content.js` 内のpolling closureは、少なくとも次の状態を共有している：

- `monitorControl` owner/state、`monitorRequestGate` generation
- `pollInFlight` / `collectionPollInFlight` と次回実行時刻・連続失敗数
- `ajaxProbeDone`、snapshot queue / recent Product JSON cache
- `isMonitorRequestCurrent`、`invalidateMonitorRequests`、検知dispatch
- DOMParser、fetch、Chrome runtime messaging、performance metrics

このため `pollOfficialPage` / `pollComparisonCollection` / `probeAjaxProduct` をそのまま別ファイルへ移すと、request ownership、Abort、retry/backoff、stale generation防止、dispatch順序の契約が崩れるリスクが高い。次の段階では、通信を実行する関数そのものではなく、先にpoll state machineの入力・出力と副作用境界を定義し、純粋な判定・遅延計算だけをfixtureで切り出す。

## DOM collector境界の判断

`collect(root, pageUrl, metrics)` は live document scan、pollで取得したHTMLのDOMParser結果、collection HTMLの3経路から呼ばれる。さらに `visible` / `buttonText` はCheckout buttonと購入フォーム処理でも使われ、`parseOfficialVariantId` は購入処理でも使われる。これらをcollector専用モジュールへ無造作に移すと、購入側の依存や実DOM環境の注入契約を変えるため、今回の小PRでは移動しない。

次の安全な候補は、collectorに渡す環境adapterの責務とテスト契約を整理すること。抽出時は live DOM / detached HTML、official image host allowlist、CSS.escape、document参照、Variant IDの完全一致、WeakMap metricsを同時に維持する。

## 検証

- `npm run test:monitor-control`：今回追加した境界条件を含む。
- `npm run test:dom-collector`：既存collector fixture。
- `npm run test:dom-mutation-scheduler`：Observer / frame scheduler fixture。
- `npm run test:dom-scan-executor`：owner / active / within-window gateとmutation metrics。
- `npm run test:manifest`、`npm run check:syntax`、`npm run validate`、Chromium E2E、Package ExtensionをPR CIで確認する。
- すべてfixture / mockで実施し、実ショップのカート・注文・決済には接続しない。

## 次の作業

1. この小PRのCIを確認し、mainへ反映する。
2. 次のP1-2はpolling state machineの純粋な判断・backoff計算を切り出せるか調査する。request gate / Abort / timer / dispatch ownershipは移動しない。
3. DOM collector adapterは独立した小PR候補として契約を先に定義する。
4. P1-3の重複GET抑止は別課題として維持し、generation/Abort ownershipを保証できるテストができるまで実装しない。
