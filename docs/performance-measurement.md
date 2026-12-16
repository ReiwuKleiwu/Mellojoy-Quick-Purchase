# 性能計測ガイド（トップページHTML / 商品一覧HTML / Ajax Product JSON）

## 目的

公式サイトの監視時間（日本時間 11:55:00以上・12:10:00未満）に取得した実測値を使い、トップページHTML方式とShopify Ajax Product JSON方式の役割・処理時間・データの完全性を確認する。

**現時点の位置づけ:** 計測コードと一括購入コードは実装済み。公式サイトの実測値はまだ取得していない。比較用JSON診断（1商品だけの性能観測）は購入判定に使用しない。購入候補のProduct JSON照合は別系統で実行する。.js取得失敗時のみ通常商品ページHTMLを代替取得し、Variant IDを確認できない場合は停止する。選択Variant自身の`available === true`を必須とする。SKUはVariant ID未登録時の一意な識別に利用し、登録済みVariant IDで照合できる場合はSKU・variant title/optionsを取得状況の診断情報として扱う。

## 1. ログの確認方法

1. ChromeでMellojoy Quick Purchaseの拡張機能ポップアップを開く。
2. 「保存済み計測データ」の件数を確認する。
3. 「通信ログ」欄を確認する。
4. 監視時間中に、次のログを探す。
   - `poll-html`: 監視対象ページ（トップページ / 商品一覧 / 購入対象の商品ページ）のHTML取得・解析
   - `ajax-product-json`: 商品ページ単位のAjax Product JSON診断
   - `cart-validation`: カート全体のVariant ID・商品名・数量の照合（SKU・variant title/optionsは取得できた場合の診断情報）
   - `計測`: DOM収集やバックグラウンド処理などの計測
   - `受信` / `応答`: 拡張機能内のメッセージ通信
4. 通信ログは拡張機能のローカル領域に直近100件保存され、ポップアップには直近30件が表示される。性能計測データは通常ログ最大20,000件、重要ログ最大5,000件の別枠で保存される。重要ログにはProduct JSON失敗、variant照合・購入フロー結果、カート照合、通信エラー、在庫状態変化を含む。両方を時系列に統合して従来どおりJSON / CSVとして書き出せる。各枠には3MBの保存サイズ上限もあり、Chromeのストレージ容量を圧迫しないよう古い記録から整理する。表示ログ消去では性能計測データは消えない。

### ログ項目の意味

| 表示 | 意味 | 比較時の見方 |
|---|---|---|
| `poll-html` | トップページまたは商品一覧HTMLの計測 | ページ内に表示された商品リンクの取得・解析 |
| `ajax-product-json` | 単一商品のJSON診断 | 商品1件のデータ取得候補 |
| `HTTP 200` | HTTP応答コード | 200でも中身が正しいとは限らない |
| `取得 xxx ms` | fetch開始から本文取得まで | 通信・本文受信の時間 |
| `解析 xxx ms` | HTML DOMまたはJSONの解析時間 | 解析負荷の比較 |
| `収集 xxx ms` | DOMから商品情報を集める時間 | HTML側の商品一覧抽出で主に使用 |
| `応答 xxx B` | 本文サイズ（バイト） | 通信量の目安 |
| `バリエーション n件` | JSON内のvariants数 | JSONの商品構造確認 |
| `SKU あり/なし` | いずれかのvariantにSKUがあるか | Variant ID未登録時の識別候補。登録済みVariant IDで照合する場合は必須ではない |
| `在庫状態 あり/なし` | boolean型のavailableがあるか | 在庫情報を判定できる形式か |
| `変更 n/m件` | 前回から変化した商品数 / 収集商品数 | 差分検知の動作確認 |
| `BG xxx ms` | バックグラウンド側の処理時間 | メッセージ受信後の処理負荷 |
| `往復 xxx ms` | 検知メッセージ送信から応答まで | 拡張機能内の連携遅延 |
| `検知からカート確認 xxx ms` | 商品検知からカート追加確認まで | 購入フロー全体の参考値 |
| `商品ページ処理 xxx ms` | 商品JSON照合・一括追加・カート確認 | 購入フロー内の処理時間 |
| `cart-validation` | Shopify `/cart.js` によるカート全体の照合 | Variant ID・商品名・数量・商品行数・取得時間を確認。SKU・variant title/optionsは診断値としてCSVに保存 |

※Checkout計測は未計測・取得不能をJSONのnull、CSVの空欄として保持し、実測0msは数値0として保持する。Popupでも実測0msは「0ms」、未計測は表示しない。Navigation Timing APIが値を返さない場合は0へ変換しない。

## 2. HTML方式とJSON方式の比較表

明日の初回計測では、実測値をそのまま記録する。値が取れなかった項目は推測で埋めず「未取得」とする。

| 比較項目 | トップページHTML（poll-html） | Ajax Product JSON（ajax-product-json） |
|---|---:|---:|
| HTTPステータス | 未取得 | 未取得 |
| 取得時間（ms） | 未取得 | 未取得 |
| 解析時間（ms） | 未取得 | 未取得 |
| 商品情報収集時間（ms） | 未取得 | 対象外 / 未計測 |
| 応答サイズ（B） | 未取得 | 未取得 |
| 商品件数 / バリエーション数 | 商品件数：未取得 | バリエーション数：未取得 |
| SKU情報 | HTMLから抽出できたコードを確認 | あり/なし・実際の値を確認 |
| 在庫情報 | 一覧表示から抽出できた状態を確認 | availableの有無と実際の値を確認 |
| 商品発見への適性 | 一覧全体から新着候補を発見 | URLが既知の単一商品の情報取得 |
| 初回判定 | 未判定 | 未判定 |

### 比較上の注意

- HTMLは商品一覧全体、JSONは一覧から選んだ**1商品のみ**を取得する。対象データ量が異なるため、取得時間だけを比べて「JSONの方が速い」と断定しない。
- HTML側は `取得 + 解析 + 収集` を一覧情報の処理時間として記録する。
- JSON側は `取得 + JSON解析` に加え、商品名・Handle・商品コード・Variant IDの識別根拠と、選択Variantの在庫確認状態を分けて記録する。SKU・variant title/optionsは識別補助または診断情報として扱う。
- 現在のJSON診断は、監視中に一覧から見つけた商品URLを使って**1ページにつき1商品・1回**だけ実行する。大量の商品へ連続アクセスしない。
- 初回の1サンプルは疎通・データ形式の確認用。安定性や平均性能の判断には、負荷を増やさず複数回の監視機会で同じ条件の記録を集める。

## 3. 高速化の判断基準

### JSON方式を採用候補にできる条件

次の条件をすべて確認してから、用途を限定して採用を検討する。

1. 公式日本サイトの同一オリジンから正常応答する。
2. JSONとして解析でき、商品名・handle・Variant ID・availableの値を確認できる。SKUはVariant IDが事前登録されていない場合の識別候補として評価し、variant title/optionsは診断情報として扱う。
3. 登録Variant IDまたは公式URLのVariant IDがある場合はJSON内のIDと完全一致すること。IDがない場合はSKU完全一致で一意に特定できるか、SKUが取得できない場合は単一Variantであることを確認する。複数候補を一意に特定できない場合は停止する。
4. availableの値が実際の在庫状態と一致することを公式画面と照合できる。
5. 複数回の測定で、対象用途の処理時間または通信量に明確な改善がある。
6. 取得頻度を増やさず、公式サイトへのリクエスト数・負荷を不必要に増やさない。

### 用途の切り分け

- **新着商品の発見:** トップページHTML / DOM監視を入口にする。トップページに表示される商品リンクから候補を発見する。トップページに掲載されない商品はこの方式だけでは発見できないため、ページ表示内容の網羅性は実測で確認する。単一商品のJSONだけでは、まだ知らない商品のURLや存在を発見できない。
- **既知商品の詳細確認:** JSONの商品名・handle・Variant構造・availableを確認する。SKUやvariant title/optionsは取得できた値を照合・診断に使うが、登録Variant IDで一意に識別できる場合は必須条件にしない。
- **購入直前の最終確認:** 希望商品ごとのProduct JSONで商品名・handle・Variant IDを厳密照合し、.js取得失敗時のみ通常商品ページHTMLを代替解析する。選択Variant自身の`available === true`を必須とする。SKU・variant title/optionsは取得状況の診断情報であり、登録Variant IDで一意に識別できる場合は欠落・不一致だけで停止しない。

### 数値の見方

- 1回だけ速かった値では切り替えない。通信の揺れがあるため、複数回の中央値を中心に見る。
- 平均値だけでなく最大値も記録し、遅延のばらつきを確認する。
- 取得時間が短くても、解析・照合に必要な項目が欠ける方式は採用しない。
- 体感差だけでなく、一覧検知の欠落・誤照合・在庫誤判定が発生しないことを優先する。
- 改善幅が小さい場合は、既存の安定したHTML/DOM方式を維持する。

## 4. 異常値・API取得失敗時の確認

| 症状 | 確認すること | 対応方針 |
|---|---|---|
| JSONログが出ない | 監視時間内か、トップページからの商品一覧比較取得が成功したか、商品URLが検出されたか | 条件を確認。ログがないだけでAPI停止と断定しない |
| HTTP 200以外 | ステータス、URL、応答内容 | 失敗として記録。繰り返し手動アクセスしない |
| 429 | アクセス制限の可能性 | 診断を中止し、回避・連続再試行をしない |
| 5xx | 公式側の一時的なサーバーエラー | その回の結果を無効扱いにし、次の通常監視機会で確認 |
| タイムアウト / AbortError | 通信状況、5秒の診断タイムアウト | 失敗として記録し、即時の再試行を追加しない |
| JSON解析エラー | 本文がJSONか、エラーページやHTMLが返っていないか | JSON方式は未確認として扱う |
| variantsが0件 | 商品データ構造・URL・応答本文 | 商品情報源として採用しない |
| SKUなし | 登録Variant IDの有無、variant数 | 登録IDがある場合はIDで照合。IDがなくSKUもない場合は単一Variantのみ採用可能。複数Variantなら停止 |
| availableなし | boolean型の在庫項目があるか | 在庫判定に使えると判断しない |
| SKUが識別条件と不一致 / availableがfalse・欠落 | 商品・variantの対応関係、販売状態 | SKU不一致はID未登録時の識別失敗として扱う。選択Variantのavailableがtrueでなければカートへ追加しない |
| 取得時間が極端に短い / 0ms | ログ項目が欠けていないか、キャッシュや計測範囲 | 計測漏れの可能性を確認し、異常値として除外 |
| HTML側で429 / 5xx | 通信ログのHTTP状態・エラー | 実装済みのバックオフに任せ、連続アクセスしない |

現在、HTML監視は429・5xx等で段階的なバックオフを行う。Ajax診断はページ内で1商品1回の診断で、HTML監視を待たせず、失敗時にエラーをログへ残す。診断失敗を理由に購入処理やHTML監視の安全条件を緩めない。

## 5. 購入フローのカート照合

カート追加通知の後は、公式カートページへ移動し、同一オリジンのShopify `/cart.js` から必要最小限の商品情報を取得して照合する。

- カート内の商品行数が一括追加対象の商品数（1〜3行）と一致すること
- 各カート行の`variant_id`が対応する希望Variant IDと完全一致し、重複・不足・余分な行がないこと
- 各商品の数量が1個であること
- 各カート行の商品名が希望商品名と一致すること
- Variant ID・商品名・数量のいずれかが不一致、余分な商品行、またはAPI取得失敗の場合はチェックアウトへ進まず停止する。SKU・variant title/optionsの欠落・不一致は診断情報として記録し、それだけでは停止しない。

照合成功時のみチェックアウトへ自動遷移する。注文確定・決済や本人認証は自動実行しない。Checkout計測の `checkoutPreparationMs` / `checkoutNavigationDispatchMs` / `checkoutRequestToArrivalMs` / `checkoutRequestToReadyMs` / `queueWaitMs` / `checkoutReadyAfterQueueMs` / `cartVerifiedToCheckoutReadyMs` とNavigation Timing値はJSON・CSVへ出力し、未計測nullと実測0msを区別する。

待機時間はCheckout専用Content Script内の `performance.now()` 差分で計測する。`queueMeasurementStatus` は `complete`（queue enter/releaseの両方と単調時計差分あり） / `incomplete`（開始または単調時計差分が欠落） / `not-observed`（待機表示を検知しなかった）を示す。壁時計の `queueEnteredAt` / `queueReleasedAt` はイベント照合用で、待機時間の算出には使わない。`checkout-ready` を待機終了イベントの代わりにせず、通過イベントが欠けた場合の `queueWaitMs` はnullのままにする。`checkoutReadyAfterQueueMs` は待機通過から準備完了までの同一document内の単調時計差分。`checkoutRequestToReadyMs` と `cartVerifiedToCheckoutReadyMs` はセッションをまたぐ壁時計の総区間であり、キューのみの時間とは解釈しない。`purchaseSessionStartedAt` は同一セッションのログ行を関連付けるための時刻キーで、sessionIdやCheckout URLは保存しない。CSVには `cartItemCount`、`cartSku`、`cartQuantity`、`cartVerified`、`expectedBatchCount`、`batchCount`、`batchSkus`、`skippedCandidates`、`cartAddStatus` に加え、`detectionToCartMs`（検知からカート確認まで）と `cartProcessMs`（並列商品照合から一括追加要求まで）を保存する。これらは購入フロー段階の実測候補であり、チェックアウト表示・通信待ちなどを含む総時間とは区別する。

## 6. 明日の実測手順

1. 拡張機能を最新版に更新してChromeで再読み込みする。
2. 監視開始前にポップアップを開き、必要なら通信ログを消去する（消去すると過去ログは戻せない）。
3. 11:55:00以上・12:10:00未満の監視中、公式日本サイトのトップページを開いておく。監視開始処理もトップページを開く仕様。
4. `poll-html` のトップページHTML取得ログと `page-comparison-poll` の商品一覧HTML取得ログを確認する。比較用Ajax Product JSON診断は商品一覧HTMLから見つけた1商品について非同期で実行される。購入候補のProduct JSON照合は別処理として各希望商品に対して並列実行する。
5. HTMLとJSONそれぞれの取得時間・解析時間・応答サイズを比較表に転記する。
6. JSONのバリエーション数・SKU・availableを確認し、公式画面の同一商品と照合する。
7. 購入処理がカートへ進んだ場合は、自動のカート照合結果とチェックアウト到達を確認する。
8. 異常応答があれば再試行を繰り返さず、症状と時刻を記録する。
9. JSON診断は引き続き比較専用とし、購入判定へ接続しない。

**重要:** 注文確定・決済はユーザー本人が公式画面で確認・実行する。計測や高速化のために、購入優先順位・購入条件・安全確認を変更しない。

## 7. 3秒以内・高速購入フロー模擬テスト

`node scripts/test-fast-flow.mjs` で、Mellojoyに似た購入フローをオフラインで模擬する。GitHub Actionsでも実行する。

### 計測段階

1. 商品検知・商品識別（登録Variant ID、または必要に応じたSKU照合）
2. 商品JSON並列照合
3. 在庫・バリエーション確認
4. カート投入
5. カート内容照合
6. チェックアウト画面到達

目標は合計3,000ms以内。テストには正常ケース、3秒超過ケース、Variant ID未登録時のSKU識別不一致、カート内の余分な商品、在庫なしを含める。SKU・variant titleの欠落や不一致だけではカート照合を拒否せず、Variant ID・商品名・数量の不一致や在庫未確認ではチェックアウト段階へ進まないことを確認する。

**重要:** このテストは固定の模擬遅延を使うオフラインのロジック検証であり、実際のChrome描画・通信・Mellojoy公式サイトの速度を測るものではない。正常ケースの1,850msはテスト用の仮定値であり、実測値や3秒以内の達成保証として扱わない。実サイトの所要時間は、別途ユーザー環境での計測が必要。注文確定・決済は実行しない。


## 8. カート検証のオフライン異常系テスト

`node scripts/test-cart-validation.mjs` は本番コードの `validateCartSnapshot` を直接読み込み、公式サイトへ接続せずに次の16ケースを確認する。

- 正常な1商品・数量1
- カート情報なし / items配列なし / 空カート
- Variant ID欠落・不一致 / SKU欠落は許容・別SKUでもVariant ID一致なら許容
- 数量違い
- 同一Variant IDの重複行 / 別Variant IDの商品行の混入
- 商品名不一致 / variant title不一致・欠落（variant titleだけでは停止しないこと）

GitHub Actionsでも実行し、将来の変更でカート照合条件が弱くならないようにする。これは関数のロジック検証であり、Shopify側の実際の応答やブラウザ上の購入操作を検証するものではない。

## 9. 計測項目の追加

購入フローで `PURCHASE_RESULT: cart-added` を受け取った際、次の2項目を性能計測データへ保存する。

- `detectionToCartMs`: 購入セッション開始からカート追加確認通知までの経過時間
- `cartProcessMs`: 商品JSON照合を開始してから一括追加要求までの経過時間

CSVにも両項目を追加した。JSONは既存どおり全計測レコードを保持する。計測が存在しない項目は空欄として扱い、0msと解釈しない。


## 10. トップページ起点の監視

監視開始時に開くページを、商品一覧ページから公式トップページ（`https://www.mellojoyjapan.com/`）へ変更した。トップページに含まれる同一オリジンの商品リンクを既存の `collect()` で抽出し、1秒間隔のHTML再取得とMutationObserverによるDOM変化検知の対象にする。

- トップページに表示された商品リンク・商品コードを候補として検出する。
- 商品コードが表示されない場合は、既存の商品名照合ルールを使用する。
- トップページ上で在庫状態を確定できない場合は、商品名・handle・Variant IDを厳密に確認できるまでカートへ追加しない。
- 購入前にProduct JSONで商品名・handle・Variant IDを確認し、選択Variant自身の`available === true`を必須とする。SKU・variant title/optionsは取得状況に応じて診断する。カード表示だけでカート投入しない。
- 一括追加後はカートAPIで全商品のVariant ID・商品名・数量1を照合する。SKU・variant title/optionsは診断値として記録し、必須照合条件にしない。
- トップページに掲載されていない商品は検出できない可能性がある。トップページが全商品の在庫一覧であるとは仮定せず、実際に表示された商品リンクの範囲で検証する。
- 比較用Ajax Product JSON診断は、商品一覧HTMLから見つけた1商品だけ非同期で実行する。購入候補の照合は各候補を並列に確認する別処理であり、購入判定に使用する。

`node scripts/test-monitor-pages.mjs` は監視ページ判定を8ケースでオフライン検証する。トップページが通常監視の対象で、商品ページは購入セッション中だけ対象となる。商品一覧を直接開いたタブ、カート、チェックアウトは独立した監視対象にならないことを確認する。


## 11. トップページと商品一覧ページの掲載タイミング比較

今回、トップページ起点の監視を維持したまま、商品一覧ページも比較取得し、その検知結果を購入候補判定へ統合する仕組みを追加した。

### 取得方法と通信頻度

- **トップページ:** DOM変化を即時検知し、トップページHTMLをリクエスト開始時刻基準で約1秒間隔で再確認する。
- **商品一覧ページ:** トップページ上で監視している間だけ、`/collections/all` をリクエスト開始時刻基準で約1秒間隔で比較取得する。
- 商品一覧HTMLの取得はトップページのcontent scriptから行い、抽出した商品情報を共通の検知パイプラインへ渡す。商品一覧を直接開いたタブは検知を送信できず、購入開始にも使われない。トップページを複数開いた場合も、バックグラウンドが指定した所有者タブだけがHTML取得・DOM検知を行う。購入候補の優先順位は既存ルールを維持する。
- **ページ横断の候補統合:** トップページと商品一覧ページの最新スナップショットを同じcontent script内で保持し、検知メッセージを送る前に統合する。初回だけ両方の結果を最大1,500ms待ち、片方が届かなければ期限後に届いているページだけで処理を開始する。通常監視中も最初の検知更新から650msの集約窓を設け、その間に届いたページ更新をまとめてから候補セットを送る。各ページのスナップショットは2,600ms以内のものに限定し、古い情報を候補へ残さない。集約窓の終了時に最新の統合集合を作り直す。
- 同一SKUは1候補に重複排除する。SKUがない商品は商品URLのパスで重複排除する。同一SKUについて同時刻の在庫表示が食い違う場合は`unknown`にし、表示上の在庫だけで購入可能と判断しない。最終的なSKU・バリエーション・在庫は既存の公開Product JSON照合で再確認する。
- 統合結果は通信ログの`source = merged-detection`に記録する。`sourcePages`は統合に使ったページ、`sourceSnapshotCount`は有効なスナップショット数、`sourceSnapshotAgeMs`は最新スナップショットの経過時間、`mergeWindowMs`は候補送信前に適用した集約時間（初回両ページ揃いは0ms、初回フォールバックは1,500ms、通常監視中は650ms）、`initialMergeFallback`は初回待機が期限切れになり片ページで開始したかを示す。
- トップページで優先商品を検知すると、商品ページへ画面遷移せずProduct JSONを並列照合し、一括追加後にカートへ移動する。.js取得失敗時だけ同じ商品ページHTMLをバックグラウンドで取得する。購入処理中はトップページ・商品一覧の比較計測が停止するため、比較計測のために購入処理を遅らせない。
- 商品一覧の比較取得は同時に1件まで。タイムアウトは5秒。正常時はリクエスト開始から次回開始まで約1秒を目標とし、429・5xx等の失敗時は応答後1秒から段階的にバックオフする。
- 比較取得は日本時間11:55:00以上・12:10:00未満の15分間だけ実行し、購入処理中（カート投入・照合・チェックアウト遷移中）は停止する。
- 正常時は所有者タブ1つだけがトップページHTMLと商品一覧HTMLをそれぞれ約1秒間隔で取得する（各取得は同時に1件まで）。15分間連続した場合、商品一覧だけで最大約900回の追加取得となり、トップページ分と合わせて概ね毎秒2件が上限目安となる。複数のトップページタブを開いても監視通信は重複しない。公式サイトへの負荷・429応答に注意し、失敗時は自動バックオフする。リクエストが1秒以上かかった場合は重複取得せず、実際の間隔は通信時間分だけ延びる。

### 記録するデータ

`source = page-comparison` のレコードは商品ごとの初回検知・在庫表示変化を示す。

| CSV / JSON項目 | 意味 |
|---|---|
| `pageType` | `homepage` または `collection` |
| `pageUrl` | 観測対象のページURL |
| `productCode` | 商品カードから抽出したSKU。表示がない場合は空欄 |
| `productName` | 商品カードから取得した表示テキスト |
| `productUrl` | 商品詳細ページURL |
| `stockState` | `available` / `sold-out` / `unknown` |
| `firstSeenAt` | そのページで初めて観測した時刻（Unixミリ秒） |
| `observedAt` | 今回の観測時刻（Unixミリ秒） |
| `event` | `first-seen` または `stock-state-change` |

在庫状態の変化ログは、初回の既知状態を基準として、別の既知状態を5秒以内に2回観測した場合だけ記録する。1回だけの表示揺れや `unknown` は変化として記録せず、既知状態を上書きしない。これは比較ログ専用の安定化処理であり、商品検知・Product JSON照合・購入処理の開始を遅らせない。

購入候補のProduct JSON照合に失敗した場合は、`purchase-flow.variantRejectedCandidates` に候補ごとの限定診断（失敗理由、実際の商品ハンドル・商品タイトル、期待タイトル、variant ID、SKU、variant title/options、available）を保存する。次回の実測ログから、商品名不一致とSKU欠落を分けて原因確認できる。診断は最大20 variant、各項目の文字数も制限し、カート追加条件には使用しない。

### Variant IDの解決とカート全体検証

商品識別と在庫判定、カート全体検証は別々の段階として扱う。

**Variant IDの解決順序**

1. 登録済みVariant IDまたは日本公式商品URLのVariant IDがある場合は、Product JSON内のID完全一致を優先する。SKU・variant title/optionsの欠落や不一致だけでは拒否しない。ただし公式商品コード・Variant子コードなどの強い識別情報と矛盾する場合は停止する。
2. Variant IDが未登録の場合は、公式商品名・Handle・商品コードを確認し、Variant title/options内の子商品コードが一意に一致する場合に採用する。
3. 次に、登録商品コードと完全一致するSKUが1件だけの場合に採用する。
4. SKUで一意に決まらない場合は、ユーザーが登録した完全なオプション組が1件だけに一致し、SKUの根拠と矛盾しない場合に限り採用する。単一オプション名の部分一致・類似一致は使わない。
5. 上記で特定できない場合は、Product JSONのVariantが1件だけのときに限り採用する。複数Variantが残る場合は停止する。

SKUと完全オプション組が別Variantを示す場合、Variant IDと公式商品コード・子コードが矛盾する場合、候補が複数残る場合は停止する。商品識別に成功しても在庫確認は別途必要で、在庫あり検知後に新規取得したProduct JSONで選択Variant自身の`available === true`を確認しなければカートへ進まない。5秒は通常監視用先読みcacheの保持条件であり、購入判断の有効期限ではない。

**カート全体の検証**

カートでは各行のVariant ID・商品名・数量（各1個）・商品行数を必須照合する。SKU・variant title/optionsは取得状況の診断値であり、欠落や不一致だけを理由にカート検証を拒否しない。Variant ID・商品名・数量の不一致、重複・不足・余分な行、API取得失敗はチェックアウト前に停止する。

`source = page-comparison-poll` は商品一覧ページの比較取得1回ごとの通信計測で、HTTP状態・取得時間・解析時間・収集時間・応答サイズ・商品件数を記録する。

### 比較方法

1. JSONまたはCSVをエクスポートする。
2. `source = page-comparison` の行を取り出す。
3. `productCode` が同じ行をトップページと商品一覧ページで対応付ける。コードがない商品は `productUrl` で照合する。
4. 両方に記録がある商品の `firstSeenAt` を比較する。
5. 商品一覧の初回観測時刻からトップページの初回観測時刻を引き、負ならトップページが先、正なら商品一覧が先と判定する。

**計測精度の注意:** トップページと商品一覧ページは、どちらもリクエスト開始時刻を基準に約1秒間隔を目標とする。通信中は次の同一ページ取得を重ねないため、応答が1秒を超える場合は実際の間隔が延びる。トップページはDOM変化も即時検知する一方、商品一覧は取得HTMLの観測時刻で記録するため、完全に同一条件ではない。1秒未満〜数秒程度の差は誤差を含む可能性があるため、複数商品の結果と複数回の補充機会で傾向を見る。

また、両ページに掲載されない商品は比較できない。トップページ・商品一覧のどちらにも出ない商品について、未掲載なのか取得失敗なのかをこの計測だけで断定しない。商品コードがカード内に表示されない場合はURLで照合し、SKUの有無を別途確認する。

この比較データは掲載・表示の観測結果であり、実際の在庫確保や購入成功時刻を保証するものではない。購入処理はProduct JSONでの商品識別・Variant ID照合・選択Variantの`available === true`確認と、カート全体の安全確認を通す。


## 12. 並列事前確認とチェックアウト到達時間の仮想計測

一括購入処理では、購入前の空カート確認（読み取りGET）と、希望商品のProduct JSON照合（読み取りGET）を同時に開始する。両方が完了し、カートが空で、少なくとも1商品について商品名・handle・Variant IDを厳密に確認できた場合に限り、1回の一括カート追加POSTへ進む。既存カートが空でない場合や商品情報が不正な場合は、POSTしない。追加後のカート全体照合は省略しない。

`node scripts/benchmark-batch-flow.mjs` は1商品・2商品・3商品の各ケースで、旧順序と並列化後の仮想購入フローを3回ずつ実行する。検知集約（650ms）→カート事前確認 / Product JSON照合→一括追加→カート全体照合→チェックアウト画面到達相当までを含める。計測結果はGitHub Actionsのログに出力する。

仮想遅延の前提は、カート事前確認100ms、各Product JSON取得150ms（複数商品は並列）、一括追加120ms、カート照合110ms、チェックアウト画面到達80ms。通常監視の候補集約窓650msを加える。したがって、このモデルでは並列化による理論上の短縮はカート事前確認時間相当（約100ms）となる。商品数が増えてもProduct JSONは並列取得するため、この遅延モデルでは1〜3商品でほぼ同じ時間になる。

**重要:** これは固定遅延を与えた仮想環境の比較であり、実サイト・実ネットワーク・Chrome画面の実測値ではない。実店舗の在庫確保や注文成立を保証しない。ここでいう完了は「カート全体の照合後、公式チェックアウト画面が開いた状態」までであり、最終注文確定・決済は含まない。最終注文はユーザーが公式チェックアウトで確認・実行する。


## 13. GitHub Actionsでの自動検証

`.github/workflows/validate.yml` は `main` へのpush、`main` 向けPull Request、および `workflow_dispatch` で実行する。Actionsの実行ログでは、通信モック統合テストと1〜3商品別の仮想ベンチマークを確認する。失敗時は失敗したステップのログを確認し、原因を修正して再実行する。全ステップが成功しても、実Chrome・実ショップの通信や注文・決済を検証したことにはならない。


## DOM監視・ページ内商品データの計測

Content ScriptのMutationObserverは既存のまま維持し、ページ内の初期データ調査を追加した。Manifest V3のMAIN worldブリッジは次の読み取り専用ソースだけを参照する。

- `window.ShopifyAnalytics.meta.product`
- `window.meta.product`
- `script[type="application/json"]` / `script[type="application/ld+json"]` / `script[data-product-json]` のJSON

JSON scriptの追加・DOMContentLoaded・window loadをきっかけにスナップショットを作る。任意のwindow globalを総当たりしたり、ページ関数を呼び出したり、非公開APIを呼んだりしない。データは同一オリジンのwindow messageでContent Scriptへ渡す。

ページ内データは候補発見のヒントに限定する。variant IDとavailableは購入可否の根拠にせず、在庫状態は常にunknownとして統合する。SKUが正規の商品コードと完全一致し、handleが安全な形式である場合だけ候補化する。同じSKUが複数handleに出る場合は曖昧として候補から除外する。最終的な商品名・handle・Variant ID・availableは公式Product JSONで照合し、.js取得失敗時のみ通常商品ページHTMLを代替取得する。SKUはVariant ID未登録時の識別に利用し、variant title/optionsは取得できた場合の診断情報として扱う。

追加された性能項目:

- `domMutationObservedAt`: 関連DOM変化を最初に観測した時刻
- `domMutationToScanMs`: DOM変化観測からContent ScriptのDOM走査完了まで
- `mutationRecordCount`: まとめて処理したMutationRecord数
- `pageStateExtractMs`: MAIN world側の商品データ抽出時間
- `pageStateProductCount`: 正規化後の商品候補数
- `pageStateMessageLatencyMs`: ページ側観測からContent Script受信まで
- `pageStateObservedAt`: ページ内データを観測した時刻
- `pageStateToJsonStartMs`: ページ内データ観測から購入候補Product JSON取得開始まで

これらは計測コードの追加であり、実Chrome・実店舗での速度改善は未実測。page-stateにデータが存在しない場合も正常な結果として記録し、既存DOM/HTML方式で検知を続ける。ページ側メッセージは候補ヒントとして扱い、偽装・欠落・古いデータがあってもProduct JSONとカート照合を通過しない限りカート追加しない。

## 検知からProduct JSON取得開始までの計測

今回の計測では、既存の一括購入ルートを変更せず、次の時刻を記録する。

- `detectionObservedAt`: トップページまたは商品一覧で候補を観測した時刻
- `sentAt`: 候補セットをバックグラウンドへ送信した時刻
- `backgroundReceivedAt`: バックグラウンド処理を開始した時刻
- `candidateMatchedAt`: 希望商品との一致を確定した時刻
- `productJsonStartedAt`: Product JSON照合処理を開始した時刻

購入フローの計測ログには、検知観測からJSON開始まで、候補セット送信からJSON開始まで、バックグラウンドのキュー待ち時間と候補処理時間を別々に記録する。実測値はChrome拡張機能を実店舗ページで動作させた場合にのみ得られる。CIの数値はオフラインの決定論モデルであり、実店舗の応答時間ではない。

### 集約窓の比較

`scripts/benchmark-detection-to-json.mjs` は、ページ間到着差を50 / 200 / 450 / 700 / 1000msと仮定し、150 / 300 / 650 / 900msの集約窓を比較する。これは遅れて到着する別ページの商品を同じ一括候補へ含められるかを確認するためのモデルであり、実際の到着分布を示すものではない。同スクリプトでは、カート事前確認60〜900ms、商品JSON 85〜1,150msの可変遅延ケースも用意し、1〜3商品で逐次実行と並列実行のp50/p95を比較する。これらの遅延も比較用の仮定値であり、実店舗の測定値ではない。

現時点では300msへ一律短縮すると、仮定モデル上の2ページ統合率が650msより低下するため、集約窓は650msのまま維持する。実測ログが蓄積してから、実際の到着差に基づいて変更を判断する。初回の最大1,500ms待機も、トップページと一覧ページの初回データを取りこぼさないため現状維持とする。

### 回帰条件

- メイン一括購入は公式トップページからのみ開始する
- 商品ページHTMLへのGET・商品ページへの画面遷移を行わない
- 商品情報は `/products/{handle}.js` から読み取る
- カート事前確認と商品JSON照合は並列で開始する
- 両方の完了後にのみカート追加へ進む
- カート追加後の全行・Variant ID・商品名・数量照合を維持する（SKU・variant title/optionsは診断情報）
- POST応答不明時に再送しない

## Product JSON・監視通信の処理コスト分解（P2-3）

性能CSVでは、Product JSONの取得からSnapshot保存までを次の段階に分けて記録する。

- `productJsonRequestCount` / `productJsonRetryCount` / `productJsonHttpStatus`: request回数・retry回数・HTTP状態
- `productJsonFetchMs`: fetchReadWithRetry全体（retry待ちを含む）
- `productJsonBodyReadParseMs`: Response bodyの読み込みとJSON parse
- `productJsonSnapshotBuildMs`: Snapshot構築・正規化
- `productJsonImageAuditMs`: 画像フィールド監査
- `productJsonSnapshotSaveRoundTripMs`: Content ScriptからBackgroundへのStorage保存依頼の往復
- `productJsonSnapshotQueueWaitMs`: Background内の直列保存queue待ち
- `productJsonSnapshotStorageReadMs` / `productJsonSnapshotStorageWriteMs`: Chrome Storage read / write
- `productJsonSnapshotSanitizeMs` / `productJsonSnapshotMergeMs`: 保存前sanitizeと既存Snapshotとのmerge
- `productJsonSnapshotBackgroundMs`: Background内の保存処理時間（queue waitは別列）
- `duplicateSuppressedCount` / `detectionDispatchAttemptCount`: 前回の実送信以降に抑止した重複候補数とdispatch試行数

これらは処理時間・回数の代理指標であり、ブラウザ全体のCPU使用率%ではない。Chrome拡張APIから信頼できるCPU使用率を直接取得できないため、DOM collect、JSON body parse、Snapshot build、Storage read/write、Checkout inspect等の処理時間でmain-thread / Background work costを比較する。本文・URL・フォーム値は保存しない。

`detectionToJsonStartMs` / `pageStateToJsonStartMs` / `mergeDispatchToJsonStartMs` は購入セッション単位の遅延であり、first-seen起点のp50/p95集計とは区別する。first-seenからProduct JSON開始までのp50/p95は、十分な実利用ログを得てから別途算出する。

## Product JSON画像URLの正規化監査

Product JSONの `images` / `featured_image` は、値そのものをログへ出さず、型・件数・URL形式・hostのみを記録する。

- `productJsonRawImageUrlFormats` / `productJsonRawFeaturedImageFormat`: `absolute-https` / `absolute-http` / `protocol-relative` / `root-relative` / `relative-path` / `other-scheme` / `empty` 等の形式分類。
- `productJsonRawImageHosts` / `productJsonRawFeaturedImageHost`: 解析できたhostのみ。
- `productJsonRawImageUrlFormats` / `productJsonRawFeaturedImageFormat` はCSVにも出力する。既存ログにこの列がない場合、画像値の形式は後から復元できないため、次回の実測ログで確認する。
- `productJsonNormalizedImagesCount` / `productJsonNormalizedFeaturedImagePresent`: 正規化後に残った画像数・featured imageの有無。
- 後続の `productJsonSanitized*` / `productJsonStored*` 列と合わせ、raw → normalized → sanitized → storedのどの境界で失われたかを確認する。

正規化では、URLを `https://www.mellojoyjapan.com` 基準で解決した後、HTTPSかつ公式ストアまたは許可済みShopify hostであることを再確認する。protocol-relative URLはHTTPSへ解決し、root-relative / relative pathは公式ストアhostに限定する。既知のobject形式は `src` / `url` / `originalSrc` / `original_src` の値だけを候補にする。HTTP・外部host・未対応形式は引き続き除外する。フルURL・画像path・商品ページ本文は性能ログへ保存しない。


### Checkout準備判定の内訳

- `checkoutUiReady`: Checkout画面で準備完了条件を満たしたか（boolean）。
- `checkoutUiReadinessReason`: `visible-checkout-field`（可視フォーム・入力欄） / `checkout-body-text`（連絡先・配送先・支払い等の本文シグナル） / `not-ready`（未準備）の固定enum。Checkout本文・入力値は保存しない。
- Queue判定は本文に加えて `document.title` も確認する。Shopify queue画面でタイトルだけが「キュー」等へ切り替わるケースを拾うためであり、`queueWaitMs` は引き続きqueue開始・通過の両方を同一document内で観測した場合だけ確定する。
- `cartVerifiedToCheckoutReadyMs` はカート照合からCheckout準備完了までの総時間であり、queue時間やCheckout前処理時間そのものではない。Queueが未検知なら `queueWaitMs=null` を維持し、総時間をQueue時間へ読み替えない。


## Product JSON prefetch queue vs Background snapshot save queue

- `productJsonPrefetchQueueWaitMs`: Content Script内でfirst-seen taskがsnapshot capture queueへ入ってからfetch開始するまでの待ち時間。
- `productJsonPrefetchFirstSeenToStartMs`: 商品のfirst-seen観測からProduct JSON fetch開始までのwall-clock差分。
- `productJsonPrefetchPriorityRank` / `productJsonPrefetchPrioritySelected`: prioritySlots第1〜第3希望の順位・選択状態。
- `productJsonSnapshotQueueWaitMs`: 既存どおりBackground内の直列snapshot保存queue待ち。上記prefetch queue waitとは別工程であり、混同しない。


## MAIN world Page Bridge JSON解析負荷

トップページのPage Bridgeは、JSON scriptの追加・内容変更をMutationObserverで検知し、次の描画フレームで商品候補を収集する。検知速度を落とすためのpoll間隔延長やMutationObserverの一律debounceは行わない。

- `pageStateJsonScriptCount`: metrics送信区間内で走査したJSON script数の累計（1回の収集上限60）。
- `pageStateJsonScriptBytes`: metrics送信区間内で走査したJSON script本文のUTF-8サイズ合計（byte、同じscriptを複数回走査した場合は各回分を含む）。各scriptは先頭262,148 bytesまでを計測し、262,144 bytesを超えた場合はoversizeとしてparseを行わない。oversize scriptの値は実サイズではなく下限値。
- `pageStateJsonParsedScriptCount`: script内容が新規または変更され、JSON.parseを実行した回数（失敗を含む）。
- `pageStateJsonParseCacheHits`: 同一script nodeの内容が前回と同一で、保存済みparse結果を再利用した回数。
- `pageStateJsonOversizeScriptCount`: 256KB上限を超えてparseを省略したscript数。
- `pageStateJsonParseMs`: 新規・変更scriptに対するJSON.parse処理時間の合計。
- `pageStateExtractMs`: metrics送信区間内でのPage Bridge収集処理時間の累計。snapshotが変化しない場合も、候補再dispatchを行わないmetrics-only記録を最大1秒間隔で送る。

解析cacheはscript DOM nodeをWeakMap keyとして保持し、nodeが破棄されればcacheも解放対象になる。script本文が変わった場合は再parseし、同一本文ならparse結果を再利用する。商品snapshotが変化した場合だけ通常のsnapshotを送信し、metrics-only messageではContent Scriptから商品候補を再dispatchしない。

この指標はPage Bridgeの処理量・parse削減を測る代理指標であり、ブラウザ全体のCPU使用率ではない。実機ログでcache hit、parse回数、対象サイズ、parseMs、検知遅延を比較し、検知速度を維持したまま重複処理が減ったかを判断する。


## P0-B — Same-tab Cart read-back to Checkout dispatch phase timings

Batch purchase emits a privacy-minimized `purchase-flow` metric with phase `cart-readback-to-checkout-dispatch` after the existing full Cart verification and Checkout navigation dispatch. The companion `cart-validation` metric captures the validation-side timings, including failed validation attempts.

| Field | Meaning |
|---|---|
| `cartAddRequestStartedAt` / `cartAddRequestCompletedAt` / `cartAddRequestMs` | Actual Cart Add POST attempt start, response/uncertain outcome completion, and monotonic duration |
| `cartReadbackStartedAt` / `cartReadbackFetchStartedAt` | Same-tab read-back start and actual `cart.js` fetch start |
| `cartReadbackFetchCompletedAt` / `cartReadbackCompletedAt` | Fetch+JSON parsing completion and read-back payload completion |
| `backgroundMessageSentAt` / `backgroundMessageReceivedAt` | Content Script send and Background listener receipt |
| `purchaseQueueEnteredAt` / `purchaseQueueStartedAt` / `purchaseQueueWaitMs` | Serial queue entry, task start and queue wait |
| `sessionStorageReadStartedAt` / `sessionStorageReadCompletedAt` / `sessionStorageReadMs` | Background session/catalog state read |
| `cartValidationStartedAt` / `cartValidationCompletedAt` / `cartValidationMs` | Full Cart snapshot validation |
| `sessionStorageWriteStartedAt` / `sessionStorageWriteCompletedAt` / `sessionStorageWriteMs` | Exact Chrome Storage `set()` call for the checkout-opening session; measured only when explicitly requested, excluding concurrent alarm setup |
| `checkoutNavigationDispatchStartedAt` / `checkoutNavigationDispatchCompletedAt` / `checkoutNavigationDispatchMs` | Runtime message round-trip or tabs.update fallback dispatch |

`cartReadbackFetchMs` is the Content Script's monotonic fetch+JSON duration; the epoch timestamps provide cross-context correlation. `backgroundMessageLatencyMs` measures message-send to Background receipt. `cartReadbackStartDelayMs` measures Cart Add completion to read-back start. Queue wait and task work are kept separate. Storage write duration is measured inside the shared session store around the actual Storage `set()` call; opt-in instrumentation avoids adding timestamp overhead to unrelated session updates. These are internal-extension phase timings, not Shopify network TTFB or Checkout arrival; existing navigation trace metrics remain the source for document start/response/commit/arrival.

Only timestamps, durations, counts and fixed mode/method enums are stored. No response body, product-page body, Checkout URL/token, form values, customer data or credentials are added. Missing values remain null; a measured zero remains 0. Metrics are appended asynchronously and do not block Checkout dispatch.

Offline regression coverage asserts ordered timestamps, finite non-negative durations, same-tab mode, CSV column presence, and continued full Cart verification. No live store request is used by these tests.


## P0-C — 1 / 2 / 3 product current-flow benchmark

The shared deterministic model is implemented in `scripts/purchase-flow-benchmark-utils.mjs` and used by both `scripts/test-fast-flow.mjs` (invariants / safety regressions) and `scripts/benchmark-batch-flow.mjs` (p50 / p95 / max reporting). Five fixed profiles are evaluated for each candidate count.

The model follows the current runtime boundaries rather than adding every request sequentially:

1. Detection merge timing is profile-dependent: immediate flush (0ms) when the fresh homepage/collection source pair is already available; 650ms batch-settle for subsequent updates; or 1,500ms initial-merge fallback when a fresh source pair is not available. A new Product JSON GET for each selected unique Handle starts after the first raw priority-candidate detection and overlaps this merge window.
2. After the merged decision arrives, the empty-Cart baseline GET starts. Any remaining Product JSON wait continues in parallel; post-merge preflight wait is `max(cartBaselineMs, max(0, maxProductJsonMs - detectionAggregationMs))`. Product JSON requests for unique Handles run in parallel with each other.
3. Durable Cart Add uncertainty-lock handshake with Background / Storage; no POST is sent unless the lock is accepted.
4. One batched Cart Add POST for all verified candidates.
5. Background `PURCHASE_RESULT` acceptance / session-update handshake before read-back.
6. Same-tab `cart.js` read-back fetch + JSON processing.
7. `CART_PAGE_LOADED` Background message delivery, serial purchase queue wait, Storage read, full Cart validation, opt-in Storage.set duration.
8. Checkout navigation dispatch and Checkout document arrival.

The report separates `networkWaitMs` from `extensionInternalMs`. Detection merge time is internal work; Product JSON time hidden by the merge is reported as `productJsonPrefetchOverlapMs`, and the remaining post-merge wait as `productJsonPrefetchRemainingMs`. It reports detection→Checkout document arrival as the 1,000ms challenge target, and Checkout arrival→queue/hydration/UI ready as a separate KPI. Shopify queue time after document arrival must not be included in the arrival target.

Each 1 / 2 / 3 product case reports sample count, p50, p95 and max for arrival, network wait, internal work and arrival→ready. A serial-equivalent preflight value is shown only as a counterfactual comparison; the current path uses parallel preflight. The model is deterministic and offline; its fixture timings are assumptions, not measured live latency or a service-level guarantee. The 2026-12-16 follow-up corrects the first P0-C version, which had treated the 650ms batch-settle value as universal; that value applies only to subsequent detection updates, not a fresh source-pair immediate flush or the initial 1,500ms fallback.

Safety regression cases stop before Cart Add for product identity mismatch, registered Variant ID mismatch, unavailable/unknown inventory and non-empty Cart baseline. Cart read-back with a wrong Variant ID, product code/name, quantity, item count or extra row stops before Checkout. Multiple selected candidates sharing a Handle reuse one Product JSON request. A successful multi-item case issues exactly one batch Cart Add POST and ends at Checkout document arrival; no order submission or payment stage exists.


### P0-C benchmark interpretation

The model includes the Background `PURCHASE_RESULT` acceptance / session-update handshake between Cart Add completion and the same-tab Cart read-back. Its aggregate duration is represented by `cartReadbackStartDelayMs`; it is not split into unmeasured sub-phases. The subsequent `CART_PAGE_LOADED` message delivery and serial Background purchase queue wait are modeled separately.

The preflight duration is `max(cartBaselineMs, max(productJsonMs[0..uniqueHandles]))`, because the empty-Cart baseline and Product JSON requests for unique Handles start concurrently. Multiple selected variants sharing one Handle reuse one Product JSON request, matching the runtime Promise map. The one batched Cart Add POST, read-back fetch, Background handshake, queue wait, Storage read, full Cart validation, Storage.set, Checkout dispatch and document navigation are then modeled in their current order.

## P1 — Post-detection Product JSON overlap

- `productJsonPrefetchHitCount`: completed post-detection Product JSON GET reused after the merged decision.
- `productJsonInFlightHandoffCount`: post-detection Product JSON GET still in flight at `START_BATCH_PURCHASE` and handed to the active purchase session.
- `productJsonPrefetchOverlapMs`: maximum portion of the Product JSON GET overlapped with detection merge / Background decision.
- `productJsonPrefetchRemainingMs`: maximum Product JSON wait remaining after the merged decision arrived.
- First-seen monitor snapshots are a separate data path and are never used as the purchase stock gate. A selected priority candidate may start a new `cache: no-store` Product JSON GET only after raw DOM detection; the merged candidate's `firstDetectedAt` is the lower bound for request start and response time.
- Only selected priority candidates are eligible, deduplicated by Handle and capped at three. A completed, in-flight or failed post-detection GET is handed off only if `requestStartedAt >= inventoryDetectedAt`, `fetchedAt` / `failedAt >= inventoryDetectedAt`, and the existing freshness window is satisfied. Pre-detection, stale, aborted or unrelated requests are not reused.
- Repeated 1-second HTML / DOM observations for the same selected Handle do not restart a pending, completed or failed speculative request. If that request is stale at the merged purchase decision, it is rejected and the normal purchase preflight performs the fresh GET; repeated observations cannot create a speculative retry loop.
- Empty-Cart baseline still starts after the merged decision and runs in parallel with any remaining Product JSON wait. The strict Product JSON availability / registered Variant ID / product identity gate, empty-Cart check, uncertainty lock, one Cart Add POST and full same-tab Cart read-back remain mandatory.
- These overlap metrics are included in performance CSV export. They measure extension scheduling and request overlap, not Shopify TTFB or live-store latency.
