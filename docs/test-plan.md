# テスト計画

最終更新: 2026-12-17

## 自動検証

GitHub Actionsで次を実行する。

- Manifest V3・公式ショップ権限・商品台帳の整合性
- 商品検知・サムネイル・高速フロー・一括カート検証
- Service Worker停止・再起動・Storage復旧、購入セッションgeneration / 重複アクション防止
- 114レコード（103 leaf + 11 parent）の仮想在庫Checkout検証
- 同一セッション検知→Checkout到達KPI、queue / navigation timing、CSV出力・プライバシー
- 一括購入payload生成と複数商品カート検証
- 監視ページ・ページ比較・商品一覧からの候補検知連携・監視タイミング・購入セッション制御
- background.js / content.js / popup.js の構文検査
- 商品カタログMarkdownとJSONのSKU一覧・商品メモ参照整合性
- 補足商品メモの商品コード・親コード・子コード参照と未登録親コード一覧の整合性
- Backgroundの特権メッセージ送信元が拡張機能Popupに限定されること
- Discovery / priority slot / image libraryのProduct URL・image URLが許可リスト外を拒否すること
- GitHub Actionsのtoken権限、checkout credential、job timeout、依存lock/cache versionの整合性

## 実装監査で確認する条件

- [x] 第1〜第3希望の候補を1回の検知データから全件抽出し、優先順位順に保持する
- [x] 商品データ照合は候補ごとに並列実行する
- [x] カート事前確認の失敗・タイムアウト時は並行中の商品JSON取得を中断する
- [x] 個別の商品JSON取得失敗は他候補の照合を中断せず、確認済み候補だけを継続できる
- [x] カート追加POST開始後はAbortで結果を曖昧にせず、応答不明でも再送せずカート照合へ進む
- [x] 商品名・商品CD・handle・variant IDを確認できない候補は除外する。購入時は選択Variant自身のavailable=trueを必須とし、在庫なし・不明をカート追加しない。SKU・variant title/optionsは取得状況を記録する
- [x] 確認できた商品だけを1回の /cart/add.js POSTにまとめる
- [x] 既存カートに商品がある場合は変更せず停止する
- [x] POST応答が不明な場合に再送しない
- [x] 公式カートの全行・variant ID・商品名・数量を検証する。SKU・variant titleは取得状況を記録する
- [x] 不足・余分・重複・variant ID違い・数量違いがあればチェックアウトへ進まない
- [x] 検知のみモードはbackground.jsとcontent.jsの両側で購入開始・カート処理・チェックアウト遷移を遮断する
- [x] 監視停止・所有権喪失・購入処理開始時にトップ/一覧の監視GETと一覧由来の補助JSON診断を中断する
- [x] 監視世代が古い応答はDOM解析・候補dispatch・性能ログへ反映しない
- [x] 監視通信のAbortErrorは通常の通信障害・再試行回数に含めない
- [x] 個別の5秒タイムアウトは通信障害として扱い、監視世代全体の停止とは区別する
- [x] 最終注文確定・決済は公式チェックアウト上のユーザー操作のままにする。拡張機能独自の追加確認画面は設けない
- [x] 旧バージョンの進行中単品セッションを安全に継続できる
- [x] 公式商品一覧ページの検知結果も候補判定へ渡し、トップページと同じSKU・優先順位ルールで処理する
- [x] 商品一覧の比較計測ログと購入候補検知ログを区別する
- [x] 希望商品名の5文字以上の連続部分一致で候補検知し、短すぎる一般語の断片は除外する
- [x] 部分一致後も商品コード・Handle・Variant ID・available=trueの購入ゲートを維持する

## セキュリティ境界のオフライン自動テスト

- `scripts/test-background-ui-message-authorization.mjs` でPopup以外の送信元（公式サイトcontent script、外部サイト、別extension、他のextension page、tab sender）による特権Background messageを拒否する。
- `scripts/test-discovery-utils.mjs` と `scripts/test-popup-discovery-utils.mjs` でHTTP、外部host、userinfo、port、不正pathの商品URLを拒否する。
- `scripts/test-detection.mjs` でBackgroundが検知URL・画像URLをStorageへ保存する前に再検証し、外部URLをlastDetections / discoveredProducts / candidatesへ取り込まないことを確認する。
- `scripts/test-detection-only-mode.mjs` でも共有thumbnail validatorを読み込み、通常検知・検知のみモード双方で同じ信頼境界を使うことを確認する。
- `scripts/test-dom-product-collector-adapter.mjs` で共有画像URLvalidatorのロード順、HTTPS、userinfo、port、Shopify host完全一致を確認する。
- `scripts/test-thumbnail-collector.mjs`、`scripts/test-thumbnails.mjs`、Popup画像UIテストで外部host・HTTP・不正画像URLを表示・取得しない。
- `npm audit --audit-level=high` と CodeQL JavaScript/TypeScriptをCIで実行する。Official Product JSON auditのskipは成功扱いにしない。

## オフライン自動テスト

- GitHub Actionsでは `scripts/test-monitor-network-cancellation.mjs` で監視世代の無効化、トップ/一覧の並行通信中断、古い応答の破棄、個別タイムアウトとの区別を検証する
- GitHub Actionsでは `scripts/test-page-comparison.mjs` で約4分10秒・30秒間隔のcontent script再生成を模擬し、first-seenの永続重複抑止と同一商品コードのトップ/一覧初回検知時刻差を検証する

- GitHub Actionsでは `scripts/test-purchase-network.mjs` と `scripts/test-batch-communication.mjs` で購入前通信の中断・継続条件をモック検証する
- GitHub Actionsでは `scripts/benchmark-batch-flow.mjs` の1〜3商品別の旧順序・並列化後のp50と計測範囲をログに出力する。固定遅延の仮想計測であり、実サイトの速度保証には使わない

- カート事前確認と各商品Product JSON照合が並行して開始されること、両方の完了前にカート追加POSTが行われないこと
- カート事前確認の失敗時に親AbortSignalが並行中の商品JSONリクエストを中断し、POSTを開始しないこと
- 商品JSONの個別失敗では他商品のリクエストを中断せず、正常照合できた商品だけを候補に残すこと
- 子リクエストのタイムアウトはそのリクエストだけに適用し、親の事前確認キャンセルとは分離すること
- カート追加POST開始後は事前確認用AbortSignalを使わず、応答不明時に再送せず公式カート照合へ進むこと
- 1〜3商品の仮想購入フロー時間を、旧順序と並列化後で比較する（固定遅延モデル。実サイト計測ではない）

- トップページだけ先に到着、商品一覧が遅れて到着、片方が未到着の初回フォールバック
- トップページと商品一覧の別商品を1セットへ統合し、同一SKU・同一URLを重複排除
- 一覧名が登録商品名の5文字以上の一部の場合は候補検知し、4文字以下の断片では候補化しない
- 公式Product JSONの正式名が登録商品名の5文字以上の一部でも、商品コード・Handle・Variant IDが一致すれば照合できる
- 最新スナップショットの優先、同時刻の在庫表示競合をunknown化、TTL超過結果の除外
- 1商品・2商品・3商品の一括payload（SKUなしでもvariant IDから生成できること）
- variant IDの重複・不正ID、4商品以上の拒否。SKU欠落は拒否条件にしない
- 登録Variant IDあり：Product JSON内ID完全一致を優先し、SKU・variant title/optionsの欠落だけでは拒否しない
- Variant ID未登録：一意なVariant子コード、完全一致SKU、完全オプション組、単一Variantの各解決ルートを検証する
- SKUと完全オプション組の競合、Variant IDと公式商品コードの矛盾、複数候補の曖昧判定を拒否する
- SKU・variant titleが欠落した商品でもvariant ID・商品名・数量が一致したカートを許可
- 購入可能判定では在庫あり検知後に新規取得したProduct JSON、`available === true`、`inventoryVerified === true`を要求し、検知前のcache・in-flight応答は拒否。5秒経過だけではpayload生成を拒否しない
- 商品不足、余分な商品行、variant ID違い、数量違いの拒否。SKU・variant titleの欠落や不一致だけでは拒否しない
- 並列商品照合・一括POST・在庫状態の診断記録・応答不明時の再送禁止の静的検査

これらは固定データによるオフライン検証であり、実ショップへのアクセス、カート変更、注文、決済は行わない。

## 現時点で確認済みの実利用・仮想テスト（2026-12-13）

- **実利用 A032:** 公式Product JSONのVariant ID一致、選択Variantのavailable=true、Cart API HTTP 200、1 item、公式カートread-back一致、Checkout画面到達を確認。注文完了・決済の記録ではない。
- **実利用 Z050-1:** 選択Variantのavailable=falseを検出し停止。同一Product JSON内に在庫ありの別Variantがあっても自動代替しない。
- **仮想カタログCheckout:** 102 leafすべてavailable=trueのfixtureで100件Checkout-ready、2件は厳格なidentity stop。その他の失敗0、注文送信0、決済要求0。実サイトの在庫・通信・所要時間を証明しない。
- **同一セッションKPI:** v0.1.11で検知・候補集約・Product JSON / Variant・Cart add / read-back・Checkout要求・画面到達を記録する。商品数1/2/3件の複数回実機ログは未取得で、実販売環境の速度改善は未判定。
- **CI / browser E2E:** GitHub-hosted Chromium / Windows Chrome for Testingでoffline fixtureを検証。通常版Google Chrome stableの実PC loadは別途確認が必要。

## Chromeで必要な実機テスト

### 監視・候補検知

- 公式トップページと `/collections/all` のHTMLをそれぞれ約1秒間隔で取得し、商品一覧で新たに見つかった商品も購入候補判定へ渡す
- 初回は両ページの結果が最大1.5秒以内に揃う場合、トップと一覧の希望商品が同じ一括候補セットに入ることを確認する
- 片方のページが1.5秒以内に返らない場合、到着済みページで処理が開始されること、後着結果は購入セッションがidleのときのみ次の統合に反映されることを確認する
- `merged-detection`ログの`sourcePages`、`sourceSnapshotCount`、`sourceSnapshotAgeMs`、`mergeWindowMs`、`initialMergeFallback`を確認する
- 通常監視中にトップ先行・一覧先行の両パターンを模擬し、650msの集約窓内なら同じ候補セットに入ることを確認する
- 商品一覧由来の候補も、登録商品名・希望順位の既存ルールで照合する
- 検知のみモードでは統合候補と検知元ページを保存し、background.jsから購入開始メッセージを送らず、content.jsも単品/一括購入開始とチェックアウト遷移の各メッセージを拒否する。通常モードでは従来の一括購入開始経路を維持する

1. 公式トップページの重複タブを閉じ、監視に使うトップページを1タブだけにする
2. 最新版へ拡張機能を再読み込みする
3. 第1〜第3希望でシリーズと購入するバリエーションを設定する
4. 「検知のみモード」をONにする（このモードでは商品JSON照合・カート追加・チェックアウトへ進まない）
5. 当日の「Bot作動を確定」を明示操作し、11:55〜12:10の監視時間にトップページと商品一覧の検知を記録する
6. ポップアップの検知テスト結果で、統合候補・検知元ページ・時刻を確認する。性能ログのJSON/CSVも保存する
7. 検証終了後、監視を停止する。検知のみモードは次回の通常購入運用に備え、明示的にOFFへ戻す
8. 通常モードの実機購入フローを検証する場合は、別途安全確認を行い、今回の検知統合テストとは分離する

### 一括カート追加・検証

1. テスト前に公式カートが空であることを手動確認する（拡張機能は既存商品を削除しない）
2. 2〜3商品が購入可能な模擬データで、商品JSONの照合が並列に行われることを確認する
3. 購入可能な商品だけが1回の /cart/add.js POSTに含まれることを確認する
4. 一部の商品が在庫なし・在庫不明・variant ID不一致・APIエラーの場合、該当候補を除外し、別の独立した在庫あり候補だけが追加対象になることを確認する。SKU・optionの取得状況は診断ログで確認する
5. POSTの応答が不明な場合、自動再送せず公式カートへ移動して実際の内容を照合することを確認する
6. カートのvariant ID・商品名・数量が期待値と一致する場合だけチェックアウトへ進むことを確認する
7. カートの商品不足・余分・重複・variant ID違い・数量違いではチェックアウトへ進まないことを確認する
8. カート全体の照合が成功した場合、拡張機能独自の確認画面を挟まず公式チェックアウトへ遷移することを確認する
9. 注文内容・配送先・送料・合計金額は公式チェックアウトの表示で確認し、注文確定・決済はユーザー本人が実行する（拡張機能は最終決済ボタンを自動操作しない）
10. 購入ロック解除前に公式カート・注文状態を確認する

## 実購入運用の当日手順

### 起動前（監視開始前）

1. ChromeでMellojoy日本公式ショップにログイン済みであることを確認する
2. 公式カートを開き、既存商品がないことを確認する（拡張機能は既存商品を削除しない）
3. 拡張機能を再読み込みし、第1〜第3希望に今回購入したい商品・バリエーションだけを設定する
4. 「検知のみモード」がOFF、監視が停止中、購入セッションがidleであることを確認する
5. 公式トップページは監視用に1タブだけ開く

### 監視・購入

1. 当日の「Bot作動を確定」を明示操作し、11:55〜12:10 JSTの監視時間に入る
2. 希望商品がトップページまたは商品一覧に出現した場合、検知結果を優先順位順に統合する
3. 商品名・商品CD・handle・variant IDを公開Product JSONで確認し、選択Variant自身のavailable=trueを確認できた商品だけを1回の一括カート追加で処理する。SKU・optionは取得状況をログで確認する
4. 追加前カートが空でない場合、商品名・variant IDを確認できない場合、商品情報取得に失敗した場合、available=falseまたはavailable不明の場合は停止・除外する
5. 一括追加POSTの応答が不明な場合は再送せず、公式カートを再取得して照合する
6. カートの全行・variant ID・商品名・数量が期待値と一致した場合だけ公式チェックアウトへ進む
7. 拡張機能独自の確認画面は挟まない。公式チェックアウト上の注文内容・配送先・送料・合計金額を確認し、注文確定・決済はユーザー本人が公式画面で実行する
8. 注文完了画面を確認した後、拡張機能の「注文完了を記録」で任意に注文番号を保存する

### 監視窓終了後の境界

- 11:55〜12:10の範囲で商品DOM検知・トップ / 一覧HTMLの定期poll・新規候補dispatchを行う。
- 12:10以降は新しい商品検知・定期pollを停止する。
- すでにCheckoutへ進んだセッションのqueue / readiness / navigation trace / 手動結果記録は、Checkout専用 `checkout-progress.js` とBackground traceで独立して追跡する。
- Checkout後の状態をDOM商品検知の `isMonitoringActive` gateへ追加して監視窓を延長しない。

### 実行時の停止条件

- 検知のみモードがONなら購入処理は開始しない
- 既存カートに商品がある、希望外商品が混在する、variant ID・商品名・数量が一致しない場合は停止
- CAPTCHA、待機列、購入制限、アクセス制限、追加認証が表示された場合は自動操作を止め、公式画面でユーザーが対応する
- 注文確定・決済ボタンは自動操作しない。実際の注文・決済はユーザー本人が公式画面で行う

## 未実施・未保証

- 実際の補充時刻における全候補の商品出現・在庫状態ログと複数商品Cart API応答（A032の限定実利用例は確認済みだが、全候補・複数商品条件は未確認）
- Mellojoy公式サイトが未取得を含む全対象商品のProduct JSONを期待どおり返すか（公開一覧・保存済みsnapshot・実利用で一部確認済み。全catalog完了は未確認）
- 複数商品一括追加APIの実ストア応答・部分失敗時のカート状態
- 商品ごとのSKU・variant title/optionsの実データ取得状況（購入判定の必須条件ではなく、次回実機確認の対象）
- 複数商品を含む全条件でのCheckout遷移と、実際の配送・決済条件（A032の単品Checkout画面到達は確認済み。注文準備完了・注文条件は未確認）
- サーバー側の在庫確保、注文成立、購入完了
- Chromeを閉じた状態での監視（対象外）

## 同一セッションKPIの実機測定

通常版Google Chromeへv0.1.11を読み込んだ後、実際の監視で取得したPerformance CSVを使う。実注文・決済を行う必要はなく、Checkout画面到達までを対象にする。

1. 商品数1件・2件・3件を分けて複数セッションを記録する。
2. `purchaseSessionStartedAt` と `extensionVersion` を使って同一セッションをまとめる。Navigation traceとCheckout progress行も同じ相関時刻で対応づける。
3. `node scripts/summarize-checkout-kpi.mjs` を実行し、商品数別のサンプル数・中央値・最大値・version別集計を確認する。
4. `queueMeasurementStatus=complete` の場合だけ `queueWaitMs` をqueue実測時間として扱う。incomplete / not-observedは不明として残す。
5. 販売日・商品構成・拡張機能バージョン・サイト / 通信条件が異なるサンプルを同条件比較として扱わない。
6. 実機ログが集まるまでは、速度改善率を確定しない。

## 合格条件

- 希望variant IDが一致しない商品をカートに入れない
- available=false・不明・欠落のVariantは商品識別情報が一致してもCart APIへ追加しない
- トップページと商品一覧ページの検知タイミングがずれても、初回集約窓内に届いた候補は優先順位順に統合し、公開Product JSONで商品名・商品CD・variant IDと選択Variant自身のavailable=trueを確認した候補だけを一括追加する
- 既存カートに商品があれば追加前に停止し、既存商品を消去・上書きしない
- 一括追加POSTの応答が不明な場合は再送せず、カートを再取得して検証する
- カート全体のvariant ID・商品名・数量が期待値と一致しなければチェックアウトへ進まない
- CAPTCHA、待機列、購入制限、アクセス制限を回避しない
- 注文確定・決済ボタンを自動操作しない（公式チェックアウトの最終確認はユーザー操作）

ソース検査とオフラインテストが完了しても、Chrome実機テストと実在庫テストは別途必要。CIでは実ショップ・実カート・注文・決済に接続しない。実際の注文・決済を行う場合は、公式チェックアウトでユーザー本人が最終確認・実行する。


## バックアップ・カタログ出力テスト

- [x] バックアップ形式名・schemaVersionを検証する
- [x] 監視ON・購入途中の状態を復元しない
- [x] 既存データとバックアップデータを安定キーで統合し、バックアップの同一レコードを復元し、現在PCだけのレコードは保持する
- [x] 画像URL・新規発見商品・variantMappings・希望枠・計測データを保持する
- [x] 不正JSON・未知バージョン・不正データ構造を拒否する
- [x] 正式カタログ既存コードを上書きせず、重複・不正コード・名称なし候補を追加しない
- [x] カタログ出力は購入OFFで生成し、個人の希望枠を含めない
- [x] 8MB上限を検証する
- [x] 監視停止かつ購入セッションidle以外のデータ操作をUIで拒否する
- [x] 購入処理ロジック・監視通信・Cart APIへバックアップ機能から依存しない

これらはローカル関数・モックによるオフラインテストであり、Chrome実機でのファイル保存/復元操作と、PC間移行後の実データ確認は別途必要。Gitカタログ出力は差分ファイルの生成までで、GitHubへの自動pushは行わない。


## ChromiumブラウザE2E（GitHub Actions）

`scripts/test-chromium-e2e.mjs` はPlaywrightでChromiumを起動し、Manifest V3拡張機能を一時プロファイルへ読み込むブラウザテスト。

- [x] 拡張機能のservice workerが起動する
- [x] ポップアップとバックアップUIが表示される
- [x] 新規プロファイルで監視が勝手にONにならず、購入セッションがidleである
- [x] MAIN-worldページブリッジが初期JSONと後からDOMへ追加されたJSON scriptを読み取る
- [x] テスト中の公式ショップURLはPlaywrightのローカル応答で置き換え、外部通信を遮断する
- [x] 選択済み候補から実Content ScriptのProduct JSON取得・商品名・商品コード・Handle照合を実行する
- [x] A035のProduct JSON HTTP 404を再現し、同一Handleの商品ページHTMLへフォールバックする
- [x] HTML埋め込み商品データから登録済みVariant ID（49705257763056）を取得し、実カート検証・チェックアウト遷移まで確認する
- [x] HTML内Variant ID欠落・別Variant ID・別商品コード・HTML取得失敗ではカート追加せず停止する
- [x] 登録Variant IDがない候補について、SKU完全一致でVariant IDを一意に解決する
- [x] カート事前確認で空カートを確認してから、解決したVariant ID・数量1を1回の `/cart/add.js` POSTで送る
- [x] 追加後に公式カートJSONを再取得し、Variant ID・商品名・数量の全体照合が成功した場合だけチェックアウトへ遷移する
- [x] SKUだけが不一致でVariant IDが一致する場合は診断扱いで継続する
- [x] Variant ID不一致の場合はカート画面で停止し、チェックアウトへ進まない
- [x] 注文送信・決済リクエストが発生しないことを確認する

このE2Eは、選択済み候補を起点に、実Content ScriptのProduct JSON照合からカート追加・カート全体照合・チェックアウト画面への遷移までを一連で確認する。背景側の検知候補選定・優先枠との照合は既存の検知シナリオテストで別途確認する。公式ショップの全リクエストはPlaywrightのローカルfixtureで応答し、実店舗・実カート・注文・決済には接続しない。


## CI実行構成

- Node.js 24 / Playwright 1.57.0はpackage.jsonとpackage-lock.jsonで固定し、CIはnpm ciで依存関係を復元する。
- `npm run check:syntax` はGit管理下の全.js/.mjsを列挙して構文検査し、新規ファイルの検査漏れを防ぐ。
- `npm run test:manifest` はManifest参照先、重複、MAIN / ISOLATED world、document_start / document_idle、Content ScriptとService Workerの依存読み込み順を検査する。
- `npm run test:popup-state` はPopupの商品グループ構成・希望枠正規化・商品別進捗表示状態をDOMに依存しない単体テストで確認する。

開発用依存関係は `package.json` / `package-lock.json` で固定し、Node.js 24で `npm ci` を実行する。拡張機能本体にはnpm runtime dependencyを含めない。

ローカルでの基本確認:

```bash
npm ci
npm run validate
npm run test:batch
npx playwright install chromium
npm run test:e2e
```


- `validate` ジョブ：マニフェスト・カタログ検証、各種ユニット／モックテスト、JavaScript構文検査を実行する。
- `chromium-e2e` ジョブ：PlaywrightとChromiumを準備し、拡張機能E2Eを実行する。両ジョブは独立して並列実行する。
- PlaywrightのnpmキャッシュとChromiumブラウザーキャッシュを共有し、同じバージョンの依存物を毎回ダウンロードする時間を減らす。
- キャッシュキーはNode 24・Playwright 1.57.0・Chromium構成を含む。Playwrightのバージョンを変更した場合はキーも更新する。
- Chromium E2Eの公式ショップ通信は引き続きPlaywright fixtureで置き換え、実店舗・注文・決済には接続しない。
