# 総合テスト・受け入れレポート（優先項目7）

更新日: 2026-12-09

## 目的と安全境界

本レポートは、商品検知からCheckout到達までの各段階をローカルfixture・mock fetch・Chromium E2Eで検証し、実店舗での注文・決済を行わずに安全性を確認する。

- 購入対象はユーザーが明示的に選択した最大3枠のみ。
- 購入可否には公式Product JSON等の最新データ、厳密な商品識別、選択Variantの `available === true`、5秒以内の在庫情報を要求する。
- カート追加後は公式カートのVariant ID・商品名・数量・商品数を照合する。
- Checkout画面への到達を自動処理の終点とし、注文確定・決済POSTは行わない。
- CAPTCHA・順番待ち・購入制限・アクセス制御を回避しない。
- CIは実店舗・実Discordへ接続しない。ネットワークはfixtureまたはmockに限定する。

## 自動テスト結果

対象CI: [main CI run 48201178053](https://github.com/v3n1l/Mellojoy-Quick-Purchase/actions/runs/48201178053)

| 領域 | テスト | 結果 |
|---|---|---|
| 商品識別・Variant | `test-product-json-collection.mjs` | PASS |
| A035 Product JSON 404 | `test-a035-product-json-404.mjs` / Chromium E2E HTML fallback | PASS |
| 在庫判定・通信異常 | `test-batch-communication.mjs` | PASS |
| 12商品・20記録バージョン由来のfixture | `test-catalog-snapshot-checkout.mjs` | PASS |
| カート照合 | `test-cart-validation.mjs` / `test-batch-purchase.mjs` | PASS |
| 検知のみモード | `test-detection-only-mode.mjs` | PASS |
| 監視通信・古い応答 | `test-monitor-network-cancellation.mjs` / `test-monitor-ownership.mjs` | PASS |
| トップ・一覧の統合検知 | `test-page-comparison.mjs` / `test-cross-page-aggregation.mjs` / `test-collection-detection.mjs` | PASS |
| 監視タイミング | `test-monitor-timing.mjs` / `test-polling-policy.mjs` | PASS |
| Checkout・待機列 | `test-chromium-e2e.mjs` | PASS |
| Discord通知・重複抑止・設定UI | `test-discord-event-notifications.mjs` / `test-discord-webhook-utils.mjs` | PASS |
| 通知設定のバックアップ | `test-backup-utils.mjs` | PASS |
| ログ保持・性能 | `test-performance-log-utils.mjs` | PASS |
| 拡張機能パッケージ | `package-extension` | PASS |

### 主要な確認内容

- Product JSONのHTTP 404をモックで再現し、A035のHTML代替取得から厳密なVariant照合へ進む経路を確認。
- 全Variant在庫ありのfixtureでは、12商品・20記録バージョンの構造を使い、カタログに対応する14候補を3件以下のグループに分けて照合。
- 一部売り切れ、全件売り切れ、在庫情報欠落、Variant ID不一致、HTML代替取得失敗、POST応答不明を確認。売り切れ・不明・不一致はカート追加対象から除外し、POST応答不明時に再送しない。
- カートの商品数・Variant ID・商品名・数量の不一致、余計な商品・重複を検出した場合はCheckoutへ進まない。
- Chromium E2EでCheckout到達、待機列開始・通過、待機エラー時の停止、二重遷移抑止、Checkout未到達タイムアウトを確認。
- Chromium E2Eの注文送信カウンターは0件。注文・決済のPOSTは実行していない。
- 検知のみモードは候補統合結果だけを記録し、Product JSON照合・購入開始・カート追加・Checkout遷移を遮断する。
- 通常ログ最大20,000件・重要ログ最大5,000件、保存容量上限、1,000件保存の性能、バックアップ容量を検証。

注: 12商品・20記録バージョンのテストは、保存されたVariant IDと現行カタログを対応づけたfixtureで行い、在庫値をtrueに上書きしたシミュレーションである。生の公式JSONを再取得した実測ではない。

## 実機で残る受け入れ確認（ユーザー操作）

自動テストでは実店舗の当日表示・ネットワーク遅延・Discord端末通知を証明できない。次は実店舗の**検知のみモード**で確認する。購入操作は行わない。

1. 最新版を読み込んだChromeで拡張機能ポップアップを開く。
2. 「複数ページ検知の安全テスト」の「検知のみモード：OFF」を押してONにする。
3. 「本日のBot作動を確定して監視予約」を押す。日次確認を明示的に行う。
4. 監視時間（11:55〜12:10）にトップページを1タブだけ開いておく。
5. 「検知テスト結果」に候補が記録され、トップページ・商品一覧の両方から来た候補が統合されることを確認する。
6. 検知のみモード中はProduct JSON照合・カート追加・Checkout遷移が発生しないことを確認する。カート画面へ進まず、注文・決済操作をしない。
7. 「計測データをJSON保存」「CSV保存」でログを出力する。必要ならDiscordに商品検知通知が届くかも確認する。
8. テスト後は監視を停止し、検知のみモードをONのままにしておく（通常購入モードへ切り替えない）。

### 実機テストで共有してほしいもの

- 検知テスト結果の候補件数と、トップ／一覧の統合状況
- 最初の検知時刻（first-seen）と、Product JSON取得開始の計測値（検知のみモードでは購入用JSON取得は抑止されるため、既存のHTML監視・ページ比較の指標を確認）
- 通信エラーの有無・件数
- JSON/CSVの計測ログ

Webhook接続テストを実施したとの報告は受けているが、Discordチャンネルへのテストメッセージ到達は未確認。実機テスト時に商品検知イベントの受信も確認する。

## 判定

- 自動オフラインテスト・Chromium E2E・CI: 完了。
- 実店舗の検知のみモードによる安全な実測: ユーザー操作待ち。
- 実注文・決済: テスト対象外。自動化しない。


### 2026-12-13 P1-5 最新mainへの選別移植

- 最新mainを基準に新規ブランチを作成し、#260からZ072-13、18件の公式Variant ID・商品情報、33件の公式画像URLを選別移植した。
- mainに存在する値は上書きせず、空欄のみ補完。A041、Z050、Z050-1の既存公式情報を保持し、全114レコードの購入設定をOFFに維持。
- A032・A042・D002・Z078-1の手動画像割当を保護し、ローカル画像同期・画像再取得防止の回帰テストを追加。
- PR #323をSquash Merge済み（merge commit `252fdc84648a460b930ce5b8d74f657b1fd0487b`）。PR Run #3079はValidate / Chromium E2E success。Push Run #3075とpost-merge main Run #3080はValidate / Chromium E2E / Package Extensionすべてsuccess。GitHub-hosted Windows Chrome for Testing Run #22もsuccess。実店舗通信、カートPOST、注文確定、決済は実施していない。
