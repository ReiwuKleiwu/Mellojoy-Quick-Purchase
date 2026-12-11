# 総合テスト・受け入れレポート（優先項目7）

更新日: 2026-12-12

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

### 2026-12-12 3回分データ統合・全Variant在庫あり仮想検証

対象データは、12/9・12/10・12/11の性能JSONとProduct JSONスナップショット。実サイトへ接続せず、保存データを統合したローカルfixtureで検証した。

| 入力 | 12/9 | 12/10 | 12/11 | 統合 |
|---|---:|---:|---:|---:|
| 性能ログ records | 3,737 | 3,752 | 3,757 | 11,246 |
| 性能ログ内の商品コード | — | — | — | 25種類 |
| Product JSON商品レコード | 16 | 23 | 26 | 65件 |
| Product JSONバージョン | 26 | 36 | 41 | 103件 |

- Product JSONをHandle単位で統合し、最新fetchedAtのバージョンを採用。26 Handle・40種類のVariant IDを確認した。
- 25種類の観測商品コードが統合Product JSONの商品タイトル・Variant・optionsに存在することを確認。
- 仮想環境では、公式Product JSONに記録されたVariant ID・タイトル・Handleを維持し、在庫状態だけを全件 `available: true` に上書きした。公式URLが確認できる36 Variantを厳密照合し、最大3商品ずつ12グループに分けてカートpayload・カート読戻し照合・Checkoutパス判定までPASS。
- 公式URLがスナップショットにも一致する性能ログにも存在しない1 Handle（4 Variant）は停止。URLを推測・生成して補完しない。
- 性能ログの25コードとカタログを照合した結果、Variant ID・公式URL・正式商品名が揃う11コードのみstrict-ready。残る14コードは未登録または必須情報不足としてfail-closed。
- 3回分のProduct JSONスナップショットは `images: []` かつfeatured imageなし（画像URL 0件）。カタログ側の手動画像割当はD002に確認できるが、今回の在庫あり購入フロー検証とは別に画像取得・割当の実データ確認が必要。
- Checkoutパスのローカル判定は成功。実店舗GET、実カートPOST、順番待ち、Discord Webhook、注文確定・決済POSTはすべて0件。

CI Run [#48822628769](https://github.com/v3n1l/Mellojoy-Quick-Purchase/actions/runs/48822628769): Validate / Chromium E2E / Package Extensionすべて成功。新設した3回分統合テストもPASS。

注: `available: true` は仮想fixture内だけの上書きであり、現在の実店舗在庫・実際の購入成立・実店舗の応答速度を示さない。実機の検知のみ受け入れ確認と、実Webhook到達確認は別途必要。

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
