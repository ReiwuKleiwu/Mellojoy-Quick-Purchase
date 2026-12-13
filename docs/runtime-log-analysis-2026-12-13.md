# 2026-12-13 実機ログ統合・Checkout待機分析

## 対象ファイルと基準

- Full Backup: `mellojoy-full-backup-2026-12-13T03-58-33-747Z.json`（export 12:58:33.717 JST）
- Performance JSON: `mellojoy-performance-2026-12-13T03-09-24-387Z.json`（1,978 records、export 12:09:24.387 JST）
- Performance CSV: `mellojoy-performance-2026-12-13T03-09-27-763Z.csv`（1,978 rows）
- 後続CSV: `mellojoy-performance-2026-12-13T03-58-26-253Z.csv`（1,976 rows、export 12:58:26.253 JST）

後続CSVは前CSVと加算する別ログではなく、後から出力されたrolling logのスナップショットとして扱う。JSONと初回CSVは12:00:29.946 JSTまで、後続CSVは12:15:13.684 JSTのCheckout準備完了イベントまでを含む。件数差を重複排除やイベント欠落と誤認しない。

## 1. Product JSON収集Alarm・保存結果

- 11:55:00.027 JSTに `missing-alarm-recovery` で回復起動。Alarm自体が見つからず、予約状態から安全にrun-nowへ移行した。
- 収集開始: 11:55:00.088 JST
- 収集完了: 11:55:00.335 JST
- 所要時間: 247ms
- 取得商品 / Snapshot保存: 4 / 4
- 失敗: 0
- `productJsonCollectionStatus.state=completed`、`complete=true`

取得した4 HandleはD002、Z094、Z095-1、Z095-2。過去27 Handleとの比較では新しいHandleは0件、4件の新しいfingerprint versionを取得し、残り9件は既存fingerprintと重複した。これを履歴63 versionsへ統合すると27 Handles / 67 versions / 43 Variant IDsとなる。商品Handleの再利用はできているが、今回の収集で未取得Handleを増やせたわけではない。

4件のVariant IDは既存登録値と一致。各商品のVariantは取得時点でavailable=false。これは11:55時点の履歴観測であり、将来・現在の在庫保証ではない。

注意: `productJsonCollectionStatus.state=completed` は今回のcollection run（4 Handle）が完了した意味で、102 leaf全件の公式情報が揃った意味ではない。Popup audit側は `collectionComplete=false`、96件が要確認のまま。全体の情報収集完了条件は満たしていないため、run単位のcompletedだけを根拠に全監視通信を停止する設計にはしない。

## 2. 11:55〜12:10の通信停止検証

後続CSVで確認できた定期監視系の最終記録:

| Source | 件数 | 最終記録 (JST) |
|---|---:|---:|
| poll-html | 460 | 12:00:19.189 |
| page-comparison-poll | 449 | 12:00:18.825 |
| page-comparison | 46 | 12:00:19.775 |
| merged-detection | 990 | 12:00:20.651 |

- Product JSON収集は11:55:00.335に完了したが、poll-html / page-comparison-pollはその後も12:00:19頃まで続いた。したがって「商品情報収集完了直後に全監視通信を停止した」とは言えない。
- 定期pollの最終記録はCheckout遷移前後に集中し、12:10以降のpoll記録は0件。
- ただし明示的なmonitor-stop / communication-stop reasonの記録はない。Checkoutへowner tabが遷移したことでContent Script側のpollが終了した可能性が高いが、12:10の終了条件が発火した証拠とは区別する。
- Full Backup export時点では `enabled=false`、statusは「バックアップから復元済み（監視停止）」、purchaseSessionはidle。これはexport時点の停止状態を示すが、12:10ちょうどの停止原因を証明しない。

**判定:** 12:10以降に定期pollがないことは確認。11:55〜12:10の全通信が予定どおり停止したこと、Product JSON収集完了直後に監視も停止したことは未確認。次の実装ではcollection完了・monitor stop・navigationによるContent Script終了を別イベントとして記録する。

## 3. A032購入成功・Z050-1安全停止

### A032 — 成功

- 実測時刻: 12:00:21.055 JST
- 公式商品名: Mellojoy - ムースクリーム - にぎにぎおにぎり【A032】
- Handle: `mellojoy-にぎにぎおにぎり-a032-開封後のキャンセルができません-ブラインドボックスのおもちゃ`
- Variant ID: `49015389946096`
- Variant title: `1 * ボックス`
- Product code / official title / Handle / Variant IDの照合成功。Variant自身のavailable=trueを確認。
- Product JSON: 2 requests、retryCount 2、wall 1,256.6ms、累積total 2,376.9ms。
- pre-cart ready 1,257.8ms、cart baseline 398.5ms、cart-add POST 725.9ms。
- detection→cart verified 2,052ms。
- Cart add HTTP 200、1 item、cart read-back verified=true（12:00:22.479 JST）。
- Checkout page arrival timestamp: 12:00:29.345 JST（進捗イベントのPerformance記録時刻は12:00:29.559 JST）、request→arrival 6,897ms。

### Z050-1 — 売り切れで安全停止

- 親商品: Mellojoy -メロジョイフルーツマーケット-【Z050】
- Handle: `mellojoy-メロジョイフルーツマーケット-z050-ブラインドボックスのおもちゃ-12歳以上対象`
- 選択Variant: `49780577403120`
- Variant title: `【Z050-1】ねっとりヨーグルト-ベイビーバナナ`
- available=false、reasonCode=`variant-sold-out`。
- 同じProduct JSON内のZ050-6（Variant ID `50312032583920`）はavailable=trueだったが、自動代替せずZ050-1を停止。これは正しいfail-closed動作。
- 注文送信・決済要求は今回の記録にない。実行していない。

## 4. Checkout準備に14分51秒かかった理由

重要な計測項目の区別:

| 指標 | 実測 |
|---|---:|
| checkoutPreparationMs | 0ms |
| checkoutRequestToArrivalMs | 6,897ms |
| cartVerifiedToCheckoutReadyMs | 891,175ms |
| Checkout page arrival | 12:00:29.345 JST（Performance行記録 12:00:29.559） |
| checkout-ready observedAt | 12:15:13.623 JST |

891.175秒はCheckout前処理ではなく、purchaseSessionのcartVerifiedAtからCheckout準備完了までの壁時計総区間。カートread-backの検証ログは12:00:22.479 JST、Checkout page arrivalは12:00:29.345 JST。画面到達から準備完了までは約884.278秒（14分44.278秒）。

Navigation Timing:

- responseStatus 200
- redirectCount 1、redirectDuration 364.4ms
- requestStart 368.9ms、responseStart 427ms、TTFB 58.1ms
- First Contentful Paint 516ms
- DOM Interactive 1,063.6ms
- DOMContentLoaded 1,063.7ms
- Load event 1,065.5ms

Queue診断:

- queueIndicator空
- queueEstimateText空
- queueMeasurementStatus=`not-observed`
- queueWaitMs=null
- accessChallengeIndicator空
- queue-start / queue-passed eventなし

Observer負荷:

- callback 91回、records 704件、inspect 89回
- textRead 80.5ms、inspect elapsed 8ms

**判定:** 初期ページ応答・描画・DOM load・Observer処理時間は14分超の遅延を説明しない。Checkout UIの準備条件が満たされたのは約14分44秒後だが、queue indicatorが観測されていないため、待機列・Shopify側処理・UI hydrationのどれが原因かは未確定。891.175秒をqueue時間として扱わない。

### 今回追加した診断改善

- Queue判定対象にdocument.titleを追加。本文より先に「キュー」等がタイトルに出るケースを検知する。
- Checkout準備完了理由をcontent-free enumで保存: `visible-checkout-field` / `checkout-body-text` / `not-ready`。
- 本文・フォーム値は保存しない。購入処理・Checkout遷移・待機列を回避する動作は変更しない。

## 5. 公式商品情報の補完

12/9〜12/12の27 Handle / 63 versions / 43 Variant IDを再利用し、コード・公式商品名・Handle・Variant title・Variant IDが一意に一致するものだけを補完する。

今回catalogに追加するidentity fields:

- A028: officialTitle / productUrl / variantName / variantId
- A032: officialTitle / productUrl / variantName / variantId（過去snapshotと今日の実機照合が一致）
- A036: officialTitle / productUrl / variantName（登録Variant IDは既存値を維持）
- A038: officialTitle / productUrl / variantName / variantId
- A041: officialTitle / productUrl / variantName / variantId
- Z048-8: officialTitle / productUrl / variantName / variantId
- Z050: 親商品のofficialTitle / productUrl
- Z050-1: 親公式title / productUrl / variantId（Variant titleで子コード一致）

在庫値はcatalogへ保存しない。全対象の `enabledForPurchase=false` と既存statusを維持。古いsnapshotのavailable=trueも現在在庫の根拠にしない。

カタログ件数差分（PR branch対main）: productUrl 16→24 records（unique URL 14→22）、officialTitle 16→24 records、登録Variant ID 21→27件。購入対象ONは引き続き0件。これは識別情報の補完数であり、102 leafの在庫・Checkout進行可能件数ではない。

次の曖昧・不一致候補は停止を維持し、別Variantへの自動代替・名前類似だけでのmappingは行わない。未取得・未公開・販売終了も区別する。

## 6. 次の作業

1. Validate / Checkout progress / queue diagnostics / Chromium E2EをCIで実行。
2. PR差分でcatalog identity mappingとdiagnostic-only変更を確認し、問題がなければSquash Merge。
3. 次回実機ログではCheckout到着時のreadiness reason、Queue title/body detection、queue start/pass、Checkout readyを同一セッションで照合。
4. 11:55収集完了後のpoll stop reasonを明示ログ化し、収集完了・監視終了・Checkout navigationを区別。
5. 既存27 Handleと63 versionsを保持し、未取得の商品情報だけを追加収集。全102 leafの情報収集完了を示すglobal completion gateを別途定義し、単一collection runのcompletedとは区別する。全体完了後に定期通信を停止する。

実ショップのカート・注文確定・決済はテストしない。



## PR #305 反映結果

- PR #305 Squash Merge完了: `03e7bd0edce7677df9486a9515d0ecfd55ea353b`。
- Validate Push Run #2806 / `49068126382`: success。
- PR Run #2807 / `49068130045`: Validate / Chromium E2E success。Package Extension skipped（pull_request条件）。
- mainへ反映した内容は本レポート、Product JSON audit supplement、catalog identity enrichment、Checkout queue/readiness diagnostics。
