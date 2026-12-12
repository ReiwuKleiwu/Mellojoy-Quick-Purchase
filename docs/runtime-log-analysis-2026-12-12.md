# 2026-12-12 実利用ログ詳細分析

## 対象・方法

対象はcommit `22c735ef0bed337c1d2a2868447c42321811ab5a` で追加された6ファイル。Full Backup、Performance JSON/CSV、Product JSON catalog audit JSON/CSV、Product JSON snapshotsを相互照合し、実装コード（Product JSON collection、Popup audit、DOM collector、detection dispatch、Background alarm）も読み合わせた。個人情報やWebhook等の秘密値は分析・記載対象から除外。

## 1. 観測時間と全体状態

- Performance JSON: 1,460 records。
- 観測範囲: 2026-12-12 11:55:01.131〜12:03:18.649 JST（約8分17秒）。12:03:18以降〜12:10の記録なし。
- Full Backup exportedAt: 12:03:27.812 JST。monitor enabled=false、purchaseSession idle、statusは「バックアップから復元済み（監視停止）」。
- 優先slot: B002 / Z079-3 / A040。variantMappingsは空。

## 2. P0: Product JSON collection Alarmが動いた証拠がない

Full Backup時点の `productJsonCollectionStatus` は `state=scheduled`、`scheduledFor=11:55:00 JST`、`updatedAt=11:49:48.310 JST`。12:03:27 JST時点でも予約状態のまま。Full BackupのcommunicationLogs（直近100件）には「全商品Product JSON収集を開始」「収集終了」などのメッセージがない。

実装ではAlarm handlerが `productJsonCollectionScheduledDate === japanDate()` かつ `japanClock() < 12:10:00` の場合に `runProductJsonCollection()` を呼ぶ。ログにAlarm firedAtやhandler resultがないため、Alarmが発火しなかったのか、Service Worker起動/日付条件で処理に入らなかったのかは確定できない。

**改善:** Alarm scheduled/fired/handler-start/handler-end/expiredを記録。予定時刻経過後にscheduledが残っていた場合、監視窓内なら安全に1回だけ回復起動、12:10以降ならexpiredへ遷移。重複実行防止とSW停止・再起動テストを追加。収集完了を確認できない状態をcompleted扱いしない。

## 3. P0: Catalog auditが保存済みsnapshotを認識していない

Catalog audit summary:

- catalogCount 113、parentSeriesCount 11、candidateCount 102。
- publishedProductCount 0、collectionComplete false。
- 102/102すべてclassification=要確認、matchReason=not-found、availability=未公開・未取得。

一方、Product JSON snapshots exportには9商品 / 9 versionが保存されている（A039、A040、B002、Z001、Z002、Z060-2、Z072-12、Z079、Z089）。Performanceにも9件の `product-json-image-audit` 成功記録があり、保存確認はすべてtrue。

Popupのaudit処理はsnapshot一覧を取得後、`productJsonCollectionStatus.collectedHandles` が配列ならSetにして、その集合に含まれないsnapshotを除外する。今回のaudit入力は実質0商品だったことが `publishedProductCount=0` から分かる。collection statusが空のcollectedHandlesを持つ時に保存済みsnapshotをすべて除外した可能性があるが、backupとaudit exportの時刻差・状態差があるため原因確定にはfixture再現が必要。

**改善:** absent / empty / non-empty collectedHandlesの意味を明確化。未実行・未完了のcollection statusを理由に既存snapshotを全除外しない。collection由来snapshotとpage-discovery由来snapshotをsource/fetchedAt付きで扱い、部分収集・未公開・未取得・在庫不明を分離。9 snapshotを入力にしたaudit fixtureで、少なくとも一致候補がnot-found一律にならないことを確認する。

## 4. P1: PreflightのProduct JSON取得が間に合わず安全停止

Purchase-flow record（12:00:22.508 JST）:

- status=stopped。B002の選択Variant在庫を確認できないため停止。
- detectionToJsonStartMs=528、productJsonRequestCount=3、retryCount=0、productJsonTotalMs=2,543ms。
- productJsonPrefetchHitCount=0、productJsonInFlightHandoffCount=0。
- batchCount=0、cartAddStatus=0、cartAddResponseItems=0。カート追加POSTなし。

時系列:

- Product JSON snapshot fetch 6件はHTTP 404。追加のproduct-json-fetch 2件も404。
- A040 HTML fallbackは404。
- B002 HTML fallbackは200だがproductIdAvailable=false、Variant自体は1件識別できてもProduct IDが取れず、購入前照合の根拠として不足。
- その後のimage-auditは9商品すべてHTTP 200、snapshot保存確認true。B002の成功記録は12:00:52.206 JSTで、purchase-flow停止後。

**判定:** fail-closed停止は正しい。問題は取得の時系列と共有不足。後から取得したsnapshotを過去の停止判断へ遡及適用してはいけない。

**改善:** 商品Handleのcanonicalizationを検証し、preflightとsnapshot collectorで同一のcanonical URLを使う。鮮度・Handle・商品コード・Variant IDを満たす既存snapshotだけを再利用し、同一generationのin-flight requestは安全にhandoff。期限内に必要情報がそろわなければ理由を明示して停止。無条件404 retryや似たVariantへの代替はしない。

## 5. Variant在庫

保存snapshot時点で:

| 商品 | Variant ID | available |
|---|---:|---|
| B002 | 51331910271216 | true |
| A040 | 50159556395248 | true |
| Z079-3 | 50408637661424 | false |
| Z079-4 | 50408637694192 | true |

Z079の優先slotはZ079-3。Z079-4がavailable=trueでも自動代替は禁止。snapshotの値は取得時点の履歴であり、現在在庫ではない。

## 6. P1: 監視HTML通信量

| Source | Request count | Decoded response body bytes |
|---|---:|---:|
| poll-html（homepage） | 326 | 151.51 MiB |
| page-comparison-poll（collection） | 327 | 169.16 MiB |
| 合計 | 653 | 約320.67 MiB |

- 1レスポンス平均はそれぞれ約0.49 MiB / 約0.52 MiB（いずれもresponse.text()をTextEncoderで計測したdecoded body bytes）。
- fetch時間medianは約824ms / 約832ms、p95は約858ms / 約868ms。
- 2 sourceはhomepageとcollectionの別URLを取得しているため、同一URLの二重取得とは断定しない。
- **重要:** responseBytesは`response.text()`をTextEncoderで測った展開後の本文サイズであり、実ネットワーク転送量（wire bytes）ではない。Content-Encoding / Content-Lengthは今回のログにないため、約320.67 MiBを実際の回線転送量として扱わない。
- merged-detection metricsにもresponseBytesが伝播するため、その12.47 MiBは同じ本文の重複計上となり、653件の本文サイズ合計には加算しない。

**改善:** ETag / Last-Modified / 304の実応答有無を計測。対応が確認できる場合のみ条件付き再検証を最適化。未対応なら監視窓内のページ取得タイミング調整、HTML全文のparse回数削減、検知用最小データ抽出を比較する。11:55〜12:10と既定の1秒要件を壊さず、アクセス制御・待機列を回避しない。

## 7. P1: DOM metadata / detection dispatch

- 733 metric rowsでdomCardLinkAnalysisCount=14、domCardMetadataBuildCount=14。cache hitは両方0。
- 744 merged-detection records。changedCountは4/13/14が繰り返し観測された。
- poll-htmlの計測ログには変更0/13の例がある一方、merged-detectionでは13/13 changed扱いとなる例が複数。
- DOM collectorの `cardName` は `card.innerText` 全体を保存し、商品カード内の「追加」「追加済み」など操作UIの文言を含み得る。dispatch signatureはitem.nameを含む。

**仮説:** 動的な操作UI文言やページ間のカード表記差が商品識別signatureに混入し、同一商品の再dispatchを増やしている可能性。744件すべての根本原因と断定はしない。

**改善:** 商品表示名とカード全文を分離。購入ボタン、数量、操作状態、アクセシビリティ用ボタン文言を商品identityから除外。商品コード・canonical handle・商品名・Variant情報・在庫状態などを別々に署名し、同一内容のpollではdispatch 0件となるfixtureを追加。

## 8. 画像パイプラインは今回正常

9/9 snapshot productsでraw / normalized / sanitized / stored image countsが一致（各6〜12枚）、featured imageは9/9あり。rawはarray/string、hostはcdn.shopify.com、URL形式はprotocol-relative。保存確認true。今回のログでは画像欠落は再現していないため、画像正規化を不用意に変更せず回帰テストで維持。

## 9. 監視窓の後半が未観測

最後のPerformance recordは12:03:18.649 JST。12:03〜12:10の残り約6分42秒について、monitor停止・商品収集停止・通信停止・通知状態を確認できない。次回は停止時刻、最終request時刻、alarm/monitor stop reasonを保存し、12:10で全定期通信が止まることを検証。

## 10. 安全性

- Purchase flowはB002の照合不足で停止。
- cart-add POST 0、注文送信0、決済要求0。
- 実利用ログの在庫値は取得時点のもの。次回の購入判断には再取得・鮮度確認が必要。
- 次の実装・テストはoffline/mock only。実店舗・実カート・Checkout・注文・決済へのテスト通信は行わない。
