# 同一セッション Checkout到達KPI

## 最重要KPI

`detectionToCheckoutMs` は、同じ購入セッションで記録した最初の商品検知時刻から、公式Checkout画面の到達確認時刻までの直接差分。異なるログ行の区間を足し合わせて作らず、同一セッションの時刻ペアから算出する。

セッションの相関キーは `purchaseSessionStartedAt`（購入セッション開始Unix ms）とし、秘密情報であるsession IDやURL、トークンは性能ログに出さない。

## 工程別の記録

| 工程 | ログ項目 | 境界 |
|---|---|---|
| 商品検知→候補集約 | `candidateAggregationMs` | detectionObservedAt → candidateMatchedAt |
| 候補照合 | `candidateMatchingMs` | Background候補照合処理の既存実測 |
| Product JSON | `productJsonWallMs`, `productJsonTotalMs`, `productJsonRetryCount` | 既存の並列取得・累積取得時間 |
| Variant・在庫照合 | `variantValidationMs` | 既存の照合工程計測 |
| カート追加 | `cartAddRequestMs` | Cart Add POST所要時間 |
| カート確認 | `cartAddToCartVerifiedMs`, `cartFetchMs` | カート追加応答受信 → 公式カート検証完了 |
| Checkout要求 | `cartVerifiedToCheckoutRequestMs`, `checkoutPreparationMs` | カート照合完了 → Checkout遷移要求 |
| Checkout到達 | `checkoutRequestToArrivalMs` | 遷移要求 → 公式Checkout画面確認 |
| **総時間** | **`detectionToCheckoutMs`** | **最初の商品検知 → 公式Checkout画面確認** |

各 `checkout-progress` レコードには、同じセッションの相関キー・商品数・工程値を出力する。CSVにも同じ項目を固定列として追加し、既存列を維持する。

Navigation trace（`source=checkout-navigation-trace`）にも同じ `purchaseSessionStartedAt` を付け、Checkout progress行と同一セッションで結合できるようにする。CSVには `type` / `hostClass` / `routeClass` と `elapsedFromRequestMs` 等の分類・時間だけを出し、生URL・Checkout pathname・session ID・token・page title/bodyは出力しない。

queueの分析では `stage`、`queueMeasurementStatus`、`queueTimingClock`、`queueEnteredAt` / `queueReleasedAt`、`queueWaitMonotonicMs`、`checkoutReadyAfterQueueMonotonicMs` を確認する。`queueWaitMs` はenter / releaseの両方と単調時計差分が確認できる `queueMeasurementStatus=complete` の場合だけ実測値として扱い、`incomplete` / `not-observed` は不明として残す。

## 比較方法

- 商品数1件・2件・3件を別グループにする。
- 同一販売条件・同じ計測起点・同じCheckout到達定義の複数サンプルを採る。
- `node scripts/summarize-checkout-kpi.mjs` で review-upload 内のPerformance CSVを読み込み、rolling exportをセッション時刻で重複排除して商品数1/2/3件別に集計する。中央値・最大値は拡張機能バージョン別にも表示する。必要ならCSVパスを引数で指定する。
- 各グループでサンプル数、中央値、最大値を比較する。各商品数グループ3セッション以上は最低サンプル数の目安であり、同一条件を保証しない。実際の改善判定前に販売日・商品構成・拡張機能バージョン・サイト/通信条件も揃っていることを確認する。
- 同一条件が揃うまで改善率を算出しない。nullの工程を0msとして扱わない。
- Checkout画面到達後の待機・準備・queue時間は総時間に含めず、独立したKPIとして保持する。

## 安全性と検証範囲

この変更は計測のみ。監視頻度、照合条件、カートPOSTの再送制御、購入対象、Checkout遷移方針は変更しない。注文確定・決済も行わない。ユニットテストとCIは合成時刻・モックで計算とCSV列を検証し、実販売環境の性能改善を証明するものではない。実測の中央値・最大値は実PCで同条件のセッションが複数集まってから判定する。
