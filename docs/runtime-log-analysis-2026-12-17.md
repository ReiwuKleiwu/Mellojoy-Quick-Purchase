# 2026-12-17 実機ログ分析 — 商品検知後Product JSON停止

監査日: 2026-12-17  
対象リポジトリ: `v3n1l/Mellojoy-Quick-Purchase`  
監査方式: 保存済みperformance JSON / CSV / Full BackupとmainのContent Script / Background実装のread-only照合  
実サイトへの追加アクセス、Cart操作、Checkout操作、注文確定、決済は実施していない。

## 1. 結論

今回の主因は、Checkout直前の商品identity/Variant検査が厳しすぎることではない。A040 / A041の購入用Product JSONを取得する前段階でpost-detection prefetchがAbortErrorとなり、通常Product JSONと商品ページHTML fallbackも404だったため、商品照合へ到達せず停止した。さらに、約2秒後に検知されたZ095-1を購入処理へ再評価した記録がない。

Full Backupには12:00:44台のA040 / A041 / Z095-1 Product JSON snapshotが保存され、3商品の選択Variantはいずれも`available: true`、登録済みVariant IDと一致している。したがって、初回404を商品不存在・Variant不一致の根拠にすることはできない。

## 2. 監査対象ファイル

- [Performance JSON](../review-upload/mellojoy-performance-2026-12-17T03-03-58-770Z.json)
- [Performance CSV](../review-upload/mellojoy-performance-2026-12-17T03-04-00-154Z.csv)
- [Full Backup](../review-upload/mellojoy-full-backup-2026-12-17T03-06-25-849Z.json)

Performance JSONは710 records。記録範囲はおおむね11:04〜12:03 JST。CSVは同じ計測データの表形式出力であり、独立した追加観測ではない。

## 3. 12時前後の時系列

| JST | 観測 | 結果 |
|---|---|---|
| 12:00:04.010〜.024 | A040 / A041のraw detection後、専用Product JSON prefetch開始 | 選択済みpriority候補を検知 |
| 12:00:04.438頃 | prefetch request | AbortError。監視世代 / session状態の有効性判定で中断 |
| 12:00:05頃 | 通常購入preflight Product JSON | A040 / A041ともHTTP 404 |
| 12:00:06.472頃 | 商品ページHTML fallback | 両方HTTP 404、購入preflight停止 |
| 12:00:08.100頃 | Z095-1の後続検知 | 先行バッチ終了後の候補 |
| 12:00:44台 | Full Backup内にA040 / A041 / Z095-1のProduct JSON snapshot | 3商品ともVariant available=true、登録Variant ID一致 |

後続snapshotに記録されたVariant ID:
- A041: `50556280537328`
- A040: `50159556395248`
- Z095-1: `51245492535536`

公開情報の反映遅延、Product JSON endpointの一時的404、商品ページ公開と販売データ反映の時間差などが考えられる。ただし、保存済みログだけではShopify/CDN内部のどの層が404を返したかまでは特定できない。

## 4. 直接の停止点

### 4.1 Prefetch handoffのsession transition race

mainのBackgroundはbatch開始時にpurchaseSessionを`adding-to-cart`としてStorageへ保存し、その後にContent Scriptへ`START_BATCH_PURCHASE`を送信する。

一方、mainの`content.js`にある`isPostDetectionPurchasePreflightCurrent(entry)`はhandoff前のrequest validity checkで、purchaseSession.statusが`idle`であることを要求する。

そのため、BackgroundのStorage更新が先に完了し、Content Scriptがhandoff messageを処理する前にpending requestのvalidity check / retry checkが走ると、session statusが`adding-to-cart`になったことを理由にrequestがAbortErrorとなり得る。

handoff後のguardは`purchaseBusy`、`activeBatchPurchase`、sessionId、sessionStartedAtを要求するため、単純に`idle`条件を削除するのも不適切。必要なのは次の状態を限定的につなぐtransition authorizationである。

1. monitor owner / enabled / official homepage / not detection-onlyを確認。
2. `adding-to-cart`への遷移中は、保存済みbatch sessionのsessionId / startedAt / tab ownershipと候補コード・Handleが一致するrequestだけを一時的に許可。
3. Content Scriptがhandoffを受理した後は、activeBatchPurchaseのsessionId / startedAt一致を必須にする。
4. 候補外Handle、別session、owner変更、manual cancel、古いgeneration、検知前requestは必ずabort。

### 4.2 初回404後の取得回数・待機時間が不足

現行post-detection requestは404を最大2 attempts・350ms retry delayで扱い、その後HTML fallbackへ進む。JSONとHTMLの両方が404の場合、購入preflightは停止する。

今回のように後続snapshotが取得可能となる場合、短いretry windowだけで候補を確定的な不存在として扱うのは不適切。404は「商品不存在」ではなく「この時点で取得不能 / unresolved」と扱い、限定回数・限定時間のbackoffで再確認する必要がある。

- retry対象は選択済みpriority候補の公式Handleだけ、最大3件。
- 404 / 408 / 425 / 429 / 5xx / timeout / abortを分類し、retryableな結果だけ再試行する。
- 429 / 5xxは過度に再試行せず、負荷を抑えたbackoffとする。
- retry上限後は当該候補をunresolvedとして除外し、商品不存在・在庫なしとは分類しない。
- Product JSON取得失敗を成功扱いにしたり、HTMLの表示情報だけでVariant ID / availableを補完してカートへ進めたりしない。

### 4.3 後続候補を再評価しない

Z095-1はA040 / A041の購入preflight停止後に検知された。Full Backupには後続Product JSON snapshotがあるが、今回の購入sessionでZ095-1を再評価した記録はない。

後続候補は、ユーザーが明示登録したpriority slotに一致し、最大3件以内の場合だけ再評価対象とする。再評価はCart Add POST開始前、Cart Add uncertainty lock claim前に限る。POST開始後・結果不明・uncertainty lock保持中は、新候補の投入、session再開、POST再送を禁止する。

先行候補の失敗は候補単位の`unresolved`として扱い、他の独立した候補について商品identity・最新Product JSON・Variant ID・available=trueが揃えば継続可能にする。誤ったVariantへの代替や曖昧な候補の自動選択は行わない。

## 5. 監視・通信の状態

| 指標 | 観測 |
|---|---:|
| Performance records | 710 |
| Homepage HTML poll | 224 |
| Collection HTML poll | 216 |
| HTML poll HTTP 200 | 全件 |
| HTML poll HTTP 5xx | 0 |
| ETag request header | 0 |
| HTTP 304 | 0 |
| decoded response bytes | 約225 MiB |
| Prefetch hit | 0 |
| In-flight handoff | 0 |
| Prefetch overlap | 0 ms |
| Prefetch fallback count | 0 |

HTTP 500連続で監視停止したケースではない。HTML polling自体は続いている。Product JSON / product-page HTMLの404が購入preflightの直接停止条件だった。

Monitor lifecycleには11:56:05頃のhidden tab状態で約5.97秒のloop gap、12:00:42頃のvisibility change、12:00:47頃のowner releaseが記録されている。これらは検知遅延や監視所有権の安定性に関する追加確認事項だが、今回の404を直接発生させた証拠とは扱わない。

Product JSON collection alarmは起動時に`no-active-schedule`を4回記録。collection completeを示す事前収集が動いていたとは確認できない。12:03:33頃の収集では一覧14件・保存13件。事前収集alarmのschedule/owner/active-window条件は別途監査する。

## 6. 商品検査の厳格さに関する判定

**検査条件は緩めない。**

Checkout到達までの安全ゲートは次を維持する。

- 登録商品コード・商品名・公式Handle / URLの一致
- 登録Variant IDとProduct JSON Variant IDの完全一致
- 選択Variant自身の`available === true`
- 商品情報が検知後に取得された最新データであること
- 空Cart baseline
- Cart Add uncertainty lock
- Cart Add POSTは1回だけ。結果不明時は再送しない
- 同一タブのCart全体read-backでVariant ID・商品名・数量・件数を照合
- 完全一致後だけCheckoutへ遷移
- 注文確定・決済はユーザー本人が実行

今回の停止はidentity mismatchやavailable=falseによるものではなく、これらの検査へ到達する前のProduct JSON取得・handoffの失敗。Product JSONが取得できない候補は通過させず、bounded retryまたはunresolvedへ送る。

## 7. 統合改善ロードマップ

### P0-D — session transitionを跨ぐ安全なhandoff
- Backgroundの`idle → adding-to-cart`保存とContent Scriptのhandoff messageの順序を考慮した明示的なtransition authorization。
- 同一session / tab / selected candidate / official Handle / ownerに厳格限定。
- pending requestの応答がmessage配送前・配送後に到着するテストを追加。

### P0-E — bounded 404 retry / candidate-level failure isolation
- 404を不存在と断定しない。
- 選択済み候補だけにbounded retry/backoff。
- 候補単位の`verified / sold-out / unresolved / identity-mismatch`分類。
- 独立したverified候補の処理は、別候補の取得失敗だけで止めない。

### P0-F — pre-POST後続候補再評価
- 後続検知候補をpriority順・最大3件・明示登録slotに限定。
- Cart Add POST / uncertainty lock claim前だけ合流・再評価。
- POST開始後・結果不明・lock保持中は再評価・再送禁止。

### 計測修正
- prefetch開始 / 完了 / abort reason / handoff requested / accepted / rejected / fallbackを別イベントとして記録。
- JSON 404 retry count / final status / HTML fallback result / candidate unresolved reasonを記録。
- `productJsonPrefetchFallbackCount=0`のように、実際に通常GETへ移行したのにfallbackが0と記録される状態を解消する。
- detection→Product JSON start / JSON complete / identity validation / Cart baseline / Cart Add / Cart read-back / Checkout arrivalを同一sessionで計測する。

## 8. オフライン検証ケース

1. Backgroundが`adding-to-cart`を保存した直後、Content Scriptのhandoff message前にProduct JSON responseが返る。
2. handoff message後、activeBatchPurchase確立前後にresponseが返る。
3. owner change / session mismatch / wrong tab / manual cancel / generation invalidation時にrequestが確実にabortする。
4. 初回404→2回目200、複数404継続、timeout、429、5xx、abort、HTML fallback 404。
5. A040 / A041の初期失敗後、Z095-1が後続検知され、Cart Add前に再評価される。
6. 1 / 2 / 3候補、同一Handle dedupe、priority order、max 3。
7. 1候補がunresolvedでも、独立した候補の厳格照合が成功した場合だけverified候補を継続する。
8. Cart Add POSTを一度開始した後は後続候補を合流せず、uncertainty時もPOSTを再送しない。
9. 商品コード / 商品名 / Handle / Variant ID / available / Cart read-backの不一致では必ず停止。
10. 注文送信attempt 0、決済request attempt 0。

## 9. 実装順序と完了条件

1. P0-D handoff race修正。
2. P0-E 404 bounded retryと候補単位の失敗分離。
3. P0-F pre-POST後続候補再評価。
4. 計測項目・fallback分類を修正。
5. Validate / Chromium E2E / Package Extension / Windows Chrome for Testingをすべて成功させる。
6. 差分監査で商品台帳・Variant ID・A041・画像・既存backup/review-uploadが不変であることを確認。
7. 実サイトでの効果は、ユーザーが明示許可した監視窓でのみ測定する。CI / mock値を実サイト性能と混同しない。

## 10. 参照する実装

- `extension/content.js`: `isPostDetectionPurchasePreflightCurrent`、`startPostDetectionProductJsonPreflight`、`preparePostDetectionProductJsonHandoff`、`START_BATCH_PURCHASE` listener、`startBatchPurchase`
- `extension/background.js`: batch sessionを`adding-to-cart`で保存後に`START_BATCH_PURCHASE`を送る経路
- `extension/batch-purchase-preflight-utils.js`: handoff再利用、通常Product JSON GET、HTML fallback
- `extension/purchase-preflight-handoff-utils.js`: selected priority candidate / handoff eligibility
- `extension/monitor-network-utils.js`: monitor generation / abort gate

現在の優先順位・進捗は`docs/improvement-roadmap.md`を正本とする。本書は2026-12-17のログ証拠と原因分析を保持する履歴監査資料。
