# Historical Product JSON 統合監査（2026-12-13）

## 対象と方法

- 正本カタログ: `extension/catalog.json`（113レコード、購入候補leaf 102件、親series 11件）。
- 入力: 2026-12-09〜12-12の4つのProduct JSON snapshotと、2026-12-12 Full Backup内の`data.productJsonSnapshots`。
- Full Backupの他領域は監査対象にせず、検知履歴も`lastDetections`、`discoveredProducts`、`performanceMetrics`、`criticalPerformanceMetrics`の必要フィールドだけを抽出。
- Handle単位で重複を統合し、全63 versions・43 Variant IDを保持。画像URL、Storage設定、通信payload、認証情報等は出力しない。
- Productionの`prepareAuditProducts` / `auditCatalog`を使用し、collectionComplete=falseを維持。古いavailable=trueを現在在庫とは扱わない。

## 統合結果

| 指標 | 件数 |
|---|---:|
| 統合後の公式商品Handle | 27 |
| 全バージョン | 63 |
| 重複除外後のVariant ID | 43 |
| 商品名またはVariant名にコードを確認 | 33 |
| 登録Variant ID完全一致 | 17 |
| Variant名にコード一致・登録Variant ID不足 | 11 |
| 商品コード一致・単一Variantの商品候補 | 5 |
| IDまたはHandleだけで追加根拠を得た候補 | 6 |
| 公式コードの完全一致根拠なし | 69 |
| 検知履歴から得たコード候補 | 14 |
| 検知履歴から得た公式商品パス | 14 |

各指標は独立した証拠件数であり、重複する。Variant ID一致は、商品名・Handle・在庫まで含む購入可能判定の合格を意味しない。

## Strict audit（2026-12-12 snapshot export時点）

snapshot export: 2026-12-12T03:03:35.977Z

| 判定 | 件数 |
|---|---:|
| 進行可能 | 6 |
| 要確認 | 84 |
| 停止 | 12 |
| 未解決（要確認＋停止） | 96 |

在庫観測値はexport時点の履歴である。6件の進行可能は12/12 export時点での5分鮮度条件を満たした判定であり、12/13現在の在庫保証ではない。売り切れ観測1件、鮮度不足・在庫不明95件。実PCの新しいsnapshotを取得するまでは現在在庫を再確認する必要がある。

### 照合上の重要な区別

- 17件は登録Variant IDと過去の公式Variant IDが完全一致。
- 11件は公式Variant titleに子コードが存在するが、登録Variant ID不足または複数候補のため、自動補完しない。
- 5件は公式商品名のコード一致と単一Variantを確認した候補。登録Variant ID・URL等のカタログ項目を自動書換えせず、個別の最終確認対象とする。
- 6件は厳格監査で複数候補またはコード・Variant不一致に分類。別Variantへの自動代替は禁止。
- 69件は公式商品名またはVariant名に完全一致するコード根拠がない。未公開・販売終了とは断定しない。

## 113件 仮想Checkout再検証

- 実行: PR #304 CI Run #2756 / run ID `49059147986`。
- 統合した27商品のProduct JSONを既存Playwrightテストへ入力。
- 113 records（102 leaf + 11 parent series）。
- 102 leafの仮想Variantはすべてavailable=true。
- Checkout DOM ready: 100/102。厳格な商品識別で2件を停止。その他の処理失敗0。
- Cart add / cart read / Checkout GET: 100 / 100 / 100。
- 注文送信attempt 0、決済request attempt 0。
- 処理時間: 最速25.314ms、最遅65.399ms、中央値27.385ms。

時間は完全intercept済みのoffline Playwright fixture測定であり、実サイト通信・サーバー処理・Shopify待機列・本番Checkoutの所要時間ではない。仮想在庫成功と公式情報の充足率も別指標である。

## CI artifact

Run #2756 artifact `full-catalog-113-checkout-49059147986-1` に以下を保存（30日保持）:

- `historical-product-json-merged-snapshot.json`
- `historical-product-json-audit.json`
- `historical-product-json-audit.csv`
- `historical-product-json-audit.md`
- `113-product-results.csv`
- `113-product-diagnostics.json`
- `113-product-timing-report.md`

Run: https://github.com/v3n1l/Mellojoy-Quick-Purchase/actions/runs/49059147986

## 安全境界と次の作業

- すべてread-only。Live store、cart、Checkout、order、payment、Discordへの通信・書込みなし。
- Full Backup全体をCI artifactへ複製せず、必要なProduct JSONと検知根拠だけをwhitelist抽出。
- カタログ、Variant mapping、拡張機能Storageは変更していない。
- 次は実PCの11:55〜12:10収集Alarmで新しいsnapshotを取得し、今回の27 Handleと重複排除したうえで未取得情報だけを補完する。情報収集完了後は監視通信を停止する既存方針を維持する。



## 2026-12-13 追補 — PR #305 catalog enrichment後の状態

本レポートの17 registered Variant ID exact / 5 single-variant candidatesは、PR #305によるカタログ補完前のhistorical audit baseline。

- A028 / A032 / A038 / A041 / Z048-8の5件は、履歴Product JSONで公式商品コードと単一Variantが一致したため、PR #305でofficialTitle / productUrl / variantName / variantIdを登録。
- A036は登録済みVariant IDを維持し、officialTitle / productUrlを補完。
- これによりhistorical audit scriptの現行期待値はregisteredVariantIdExact=22、singleVariantProductCodeCandidates=0。
- Z050-1は12/13実機purchase-flow Product JSONから得たruntime evidenceであり、上記historical snapshot 27 Handlesには含めず、別sourceとして管理。
- 12/13の4 fresh fingerprint versionsを加えると、統合データは27 Handles / 67 versions / 43 unique Variant IDs。catalogのVariant ID登録は27件（うちZ050-1はruntime evidence）。
- 在庫値はcatalogへ固定せず、購入対象ONも0。過去のavailable=trueは現在の購入可能性を保証しない。
