# リポジトリ総合監査・改善バックログ（2026-12-09）

## 監査の目的・範囲

Mellojoy Quick Purchase の main（監査基準コミット：093ae978bfecb73621ba92e6cf0be2e5edd93ad6）を対象に、構成・README・仕様書・商品カタログ・Manifest V3・Service Worker・Content Script・Popup・ユーティリティ・テスト・GitHub Actions・配布構成を静的に確認した。

この文書は、コード変更を安全に段階実施するための監査結果と受け入れ条件をまとめたもの。指摘を一度に直すのではなく、優先度と依存関係に沿って小さなPRに分ける。

### 監査方法と制約

- Git tree（recursive）でファイル構成・追跡ファイル数・サイズを集計。
- README、仕様書、テスト計画、性能計測ガイド、既存保守性監査、改善ロードマップを確認。
- Manifest、CI workflow、主要な実行ファイルとユーティリティを確認。
- main の直近CI run 48249792214（再実行 attempt 2）の validate / chromium-e2e / package-extension がすべて成功したことを確認。
- 実店舗・実カート・注文・決済へのアクセスは行っていない。Chromeの利用者プロファイルや実機の性能も直接計測していない。
- したがって、コード上の競合可能性・性能候補は「実測で発生を確認した不具合」と区別して記録する。

## 1. 現状スナップショット

| 項目 | mainの状態 |
|---|---:|
| Git管理ファイル | 125 |
| Git管理ファイル合計 | 11,225,888 bytes（約10.7 MiB） |
| extension/ | 28ファイル・479,338 bytes |
| scripts/ | 45ファイル・411,468 bytes |
| docs/ | 8ファイル・167,095 bytes |
| products/ | 37ファイル・44,754 bytes |
| review-upload/ | 5ファイル・10,099,197 bytes |
| 直近CI | 全3ジョブ成功（validate / chromium-e2e / package-extension） |

主要ファイルは background.js 約95KB、content.js 約92KB、popup.js 約95KB、scripts/validate.mjs 約96KB。これらは直ちに分割すべきという意味ではなく、責務と依存関係を可視化してから段階的に扱う対象である。

## 2. 監査指摘一覧

優先度：
- **P1：先に安全性・データ保全を確認する**
- **P2：機能改善に入る前に整備する**
- **P3：計測結果を見ながら継続改善する**

### AUD-001 / P1：purchaseSession更新キューが全更新経路に統一されていない

**確認できたこと**
- background.js 冒頭で purchaseQueue を導入し、webNavigation計測とCHECKOUT_PROGRESSを同じキューへ通している。
- CART_PAGE_LOADED / PURCHASE_RESULTの一部もpurchaseQueueを使う。
- 一方、stopCheckoutNavigation() はキュー外でpurchaseSessionを読み取り・更新する。
- RECORD_PURCHASE_OUTCOMEも独立した非同期処理でpurchaseSessionを更新する。
- 商品検知ハンドラーは別のdetectionQueueを使い、購入セッション開始時にStorageを書き込む。
- Popupのセッションリセットも独立したStorage更新経路を持つ。

**リスク**
別々の経路が同じpurchaseSessionを読み取り、各自の古いスナップショットを基に保存すると、後から保存した側が先の更新を上書きする可能性がある。特にCheckout到達イベントとタイムアウトAlarmの競合は、到達記録が保存された直後に古い状態を基にstoppedへ戻す危険がある。過去に到達時刻保存の不整合を修正した経緯があるため、ここを最優先にする。

**改善**
- purchaseSessionを更新する単一のmutatePurchaseSession関数を用意する。
- 関数内でキューへ入り、必ず最新Storageを読み直してから純粋な更新関数を適用し、保存する。
- Checkout進捗、webNavigation、タイムアウトAlarm、Cart検証、購入結果の手動記録、セッションリセット、検知開始の全経路を棚卸しして同じ入口へ集約する。
- キュー内で外部通信・通知・長時間処理を待たない。状態更新だけを直列化し、Checkout遷移速度を落とさない。
- セッションID / generationを使い、古いタブ・古いセッションからの更新を拒否する。

**受け入れテスト**
1. checkout-arrivedとtimeout Alarmを同時に発生させ、到達済みセッションが古い値でstoppedに上書きされない。
2. queue-waiting / queue-passed / checkout-readyを連続送信し、時刻と順番が保持される。
3. webNavigationイベントとCHECKOUT_PROGRESSを交互に発生させ、trace・到達時刻・待ち時間がすべて残る。
4. RECORD_PURCHASE_OUTCOMEと遅延イベントを競合させ、completed / failedを古いstatusへ戻さない。
5. 古いtabId・sessionId・generationのメッセージは新しいセッションを変更しない。
6. 既存Chromium E2Eに加え、競合を意図的に発生させる決定的なユニットテストを追加する。

**実装状況（2026-12-09追記）**
- PR #131で共通Serial Queue / Purchase Session Storeを導入し、Storageの最新状態を読み直してから更新する構成に変更。
- Checkout進捗、navigation trace、カート検証、購入結果、タイムアウト、検知開始、手動結果記録、Popupリセットを共通キューに統合。
- 新しい一括セッションにUUIDを発行し、Checkout遷移前にtab-scoped sessionStorageへ識別子を同期。遅延した古いメッセージはsessionId / startedAt / tabId / statusで拒否。
- Popupのバックアップ復元ではpurchaseSessionを一括Storage保存から除外し、直接書き換えを防止。
- PR #131のSquash Mergeは完了。競合ユニットテスト・既存ユニットテスト・Chromium E2Eが成功。
- 完了後のmain CI run 48275015300でValidate / Chromium E2E / Package Extensionの3ジョブ成功を確認。

**完了確認（2026-12-09）**
- PR #131で共通直列キュー・最新Storage再読込・世代／タブ／状態ガードを導入してSquash Merge。
- PR #134でPopupの手動結果記録に表示中の `sessionId / startedAt / tabId` を引き継ぎ、古い画面からの遅延記録を拒否する追加ガードを実装してSquash Merge。
- PR #134のValidate・Chromium E2E成功を確認。
- main CI run 48275015300でvalidate / chromium-e2e / package-extensionの3ジョブ成功を確認。
- 商品カタログ・画像・Variant mapping・監視間隔・注文／決済処理は変更していない。

### AUD-002 / P1：review-uploadに大容量のローカルバックアップ・実測ログがGit管理されている

**確認できたこと**
- review-upload/ は合計約10.1MBで、リポジトリ全体の約90%を占める。
- 内訳に約4.0MBのfull-backup JSON、約3.7MBのperformance JSON、約2.3MBのCSV、Product JSON snapshotsが含まれる。
- review-upload/README.mdはCookie・Webhook・個人情報等を除去するよう注意している。
- リポジトリはPrivateであることを確認した。

**リスク**
ローカル全体バックアップには、商品候補・画像URL・ログ・希望枠など利用者固有データが含まれる可能性がある。現在のファイル内容をこの監査で機密情報なしと保証していない。Private repoでもGit履歴・clone・権限を持つメンバーへの複製は残る。大容量JSON/CSVはclone・diff・レビュー・CI用チェックアウトを重くする。

**改善**
- review-uploadは一時受け渡し専用とし、通常のGit管理から外す。
- 必要なログは対象時間帯・失敗周辺だけに絞り、Webhook URL・Cookie・注文情報・個人情報をマスキングした小さなサンプルを残す。
- 生バックアップはユーザーのローカル保管を原則とし、GitHubへアップロードしない。
- .gitignoreを追加し、review-upload内の生データ、OS一時ファイル、ローカル生成物を除外する。
- 既存の追跡済み大容量ファイルは.gitignoreだけでは外れないため、履歴上の取り扱いを含めて別PRで検討する。削除・履歴書き換えはユーザーのデータ保全確認後に実施する。
- もしWebhook URL等の秘密情報が過去ファイルに含まれていたと判明した場合は、ファイル削除だけで済ませず当該Webhookを再発行する。

**受け入れテスト**
- 通常のgit statusに生ログ・バックアップ・ローカル生成物が出ない。
- ログ共有手順にマスキング・最小化・ローカル保管を明記する。
- 必要なサンプルのみがGitに残り、拡張機能の実行に必要なcatalog.jsonや画像資産を誤って除外しない。

**2026-12-09 追跡ファイル棚卸し**
- PR #135をSquash Merge。今後の新規 `review-upload/*` は `.gitignore` で除外し、READMEだけを追跡対象に残す。
- 既存4データファイルは削除・追跡解除せず維持。詳細なファイル名・Git blob SHA・サイズ・構造・限定的な秘密情報スキャン結果は `docs/review-upload-inventory-2026-12-09.md` に記録。
- 現在のblob本文を対象にした単純パターンスキャンでは明白なWebhook URL / Bearer token / メールアドレス / 認証情報フィールドは検出されなかった。ただし完全な機密性保証ではなく、自由記述・未知形式・過去履歴の全監査は未実施。
- バックアップには候補112件、優先枠3件、性能ログ2,664 + 1,073件が含まれ、性能ログJSON/CSVは3,737件。利用者環境に結び付くため公開用fixtureとして扱わない。
- ユーザーのPC上の別コピーと保管状況はGitHubから確認できない。ローカル保管の確認が取れるまで追跡解除・削除・履歴変更は行わない。

### AUD-003 / P2：仕様書・性能計測ガイドに現在のカート照合仕様と異なる記述が残っている

**確認できたこと**
- README・specification・cart-validation-utils.jsは、Variant ID・商品名・数量を中心にカート全体を照合し、SKUやvariant title/optionsは取得状況の診断情報として扱う。
- 一方、docs/performance-measurement.mdのカート検証説明には「すべてのSKU完全一致」「SKU欠落なら停止」「希望バリエーション一致」を必須とする古い記述が残っている。
- 現在のvalidateCartSnapshotはvariant_idを必須照合し、商品タイトルと数量を確認する。SKUは記録するが必須条件にしていない。

**リスク**
運用時の手順・実装・テストの判断基準が異なり、将来の修正でSKU欠落を誤って拒否したり、逆に本当に必要なVariant ID照合を弱めたりする可能性がある。

**改善**
- 実装を正として仕様書・性能計測ガイド・テスト計画の記述を同期する。
- 「商品識別の購入前ゲート」と「カート全体の照合」を別項目にする。
- 旧仕様を削除するだけでなく、SKU欠落時に何を確認し、何を停止条件とするかを明記する。
- READMEから仕様・テスト・性能計測の正しい参照先を整理する。

**実装状況（2026-12-09追記）**
- PR #137で性能計測ガイドのカート検証説明を現行のvariant ID・商品名・数量・正確な行数の条件へ同期。
- PR #138でREADME / specification / performance-measurement / test-planのVariant解決順を現行実装へ統一。登録Variant IDを優先し、子コード・完全一致SKU・完全オプション組・単一Variantの順で補完。矛盾・曖昧さは停止。
- 商品識別、fresh inventory eligibility（available true・検証済み・5秒以内）、カート全体検証を別段階として記載。
- PR #137 / #138のPR CIとmain CIを確認。AUD-003完了。

**受け入れテスト**
- README / specification / test-plan / performance-measurement / cart-validation-utils / testsの条件が一致する。
- SKU欠落・SKU不一致・Variant ID不一致・商品名不一致・数量違いのテストを維持する。
- ドキュメントに「実店舗で検証済み」と誤解される表現を残さない。

### AUD-004 / P2：依存パッケージの管理ファイルがない

**確認できたこと**
- Git treeにpackage.json、package-lock.json、pnpm-lock.yaml、yarn.lockがない。
- CIはPlaywright 1.57.0をnpm install --no-save --package-lock=falseで導入している。

**リスク**
Playwrightの直接バージョンは固定されているが、開発依存関係・実行コマンド・依存解決をnpm ciで再現する標準的な入口がない。将来のテスト追加・ローカル再現・依存更新の管理が分散する。

**改善**
- package.jsonにCIで使用する開発スクリプトとPlaywrightの固定devDependencyを定義する。
- package-lock.jsonを作り、CIをnpm ciへ移行する。
- Node 24・Playwright・Chromiumのバージョンを一か所で管理する。
- 拡張機能本体にnpm runtime dependencyを持ち込まない。

**受け入れテスト**
- 新しいcloneでnpm ci後に全ユニットテスト・Chromium E2Eが実行できる。
- lockfile差分がない場合、CIの依存解決結果が変化しない。
- ZIPにnode_modules・開発用ファイルが混入しない。


**実装完了（2026-12-09）**
- main commit `5e018bfeb702bdda5ddf11bf9da6e685b8512fbb` で `package.json` と `package-lock.json` を追加。Node.js 24（`>=24 <25`）とPlaywright 1.57.0を固定。
- `validate` / `test:batch` / `test:e2e` のnpm scriptsを定義し、CIの依存導入を `npm ci` に変更。Validate jobでは `npm ci --ignore-scripts`、Chromium E2E jobでは `npm ci` 後にChromiumを導入。
- 拡張機能本体にnpm runtime dependencyは追加せず、Package Extension jobは従来どおり `extension/` のみをartifact化。
- main CI run 48300509148でValidate / Chromium E2E / Package Extensionの全ジョブ成功。ZIP artifact `Mellojoy-Quick-Purchase-0.1.1`（128,295 bytes）を確認。
- 以上によりAUD-004の受け入れ条件を満たした。
### AUD-005 / P2：大きな実行ファイルと検証スクリプトの責務が集中している

**確認できたこと**
- 現在のmainでは background.js 95,802文字 / 1,676行、content.js 86,483文字 / 1,602行、popup.js 79,860文字 / 1,524行、scripts/validate.mjs 77,538文字 / 891行。サイズはソース文字数であり、圧縮配布サイズではない。
- 商品識別・カート検証・画像収集・ログ・通信など一部の責務はすでに独立ユーティリティへ分離済み。
- Content Script / Service Worker / Popupは実行コンテキストと読み込み順が異なる。

**リスク**
責務が混在したまま変更すると、依存関係・初期化順・Storageの副作用が見えにくく、回帰影響範囲が大きくなる。一方、安易なファイル分割はグローバル関数や読み込み順を壊す。

**改善**
- まず各ファイルの関数一覧・呼び出し関係・Storage read/write・メッセージ種別を可視化する。
- popup.jsは画面単位・データ管理・エクスポートを分ける候補を調査する。
- content.jsはDOM収集・監視制御・購入オーケストレーションの境界を明確化する。
- background.jsは状態更新・検知調停・通知・スケジューラの責務を分ける。
- validate.mjsは静的検証・個別テスト実行・統合検証の入口を分ける。
- 状態を持つ購入経路はAUD-001完了後に扱う。最初は純粋関数と非購入UIから小さく抽出する。

**受け入れテスト**
- ファイル分割前後で既存テスト・Chromium E2Eが同じ結果になる。
- Manifestの読み込み順と実行worldを自動検証する。
- 既存のStorage schema・バックアップ形式・ユーザーデータを変えない。


**2026-12-09実施状況（AUD-005進行中）**
- PR #150：Popupの性能CSV / Product JSON監査CSVの純粋な整形処理を `popup-export-utils.js` へ分離。Storage読込・Blob生成・ダウンロードは `popup.js` に残し、BOM / CRLF / 引用符 / 欠損値 / 列順を専用テストで固定。
- PR #151：ページ別初回検知・在庫状態の2回確認処理を `page-comparison-utils.js` へ分離。未知状態の保持、5秒以内の2回観測、ページ別識別を既存テストで維持。
- PR #152：トップ / 商品一覧 / ページ状態のスナップショット鮮度判定と横断マージを `detection-aggregation-utils.js` へ分離。2.6秒TTL、SKU / URL重複排除、最新観測優先、同時刻の在庫競合をunknownへ倒す動作を維持。
- PR #153：Variant ID不一致E2Eを現在のsessionIdとcart.js fixture応答に結び付け、前シナリオの古いcheckout-ready状態を誤って判定しないようにした。
- いずれもStorage schema、バックアップ、購入オーケストレーション、監視間隔、カートPOST、Checkout遷移条件は変更していない。Manifest依存順検証と既存の本番モジュール直接テストを更新。
- main CI run 48312602359でValidate / Chromium E2E / Package Extensionの全ジョブ成功。ZIP artifact `Mellojoy-Quick-Purchase-0.1.1`（131,025 bytes）を確認。
- PR #152マージ直後のmain CI run 48310324773では、Variant ID不一致E2Eが一度 `checkout-ready` を観測して失敗した。再実行では成功し、PR #153でテスト側のsessionId / fixture読込確認を追加。その後のmain CI run 48312602359は初回成功。

**現在の責務境界**
- Popup：`popup-state-utils.js` と `popup-export-utils.js` に状態表示・CSV生成を分離済み。商品一覧・画像ライブラリ・新商品登録などのDOM controllerは `popup.js` に残る。
- Content Script：ページ比較状態と複数ページ候補マージを分離済み。DOM収集・監視タイマー・Product JSON取得・購入進行は `content.js` に残る。
- Background：監視所有権・purchaseSession・通知・スケジューラが `background.js` に残る。状態更新経路の変更は別監査・個別テストを前提とする。
- 検証：構文 / Manifest依存関係はAUD-006で自動化済み。残る `validate.mjs` の静的検査・テスト準備の責務整理は別PR候補。

**2026-12-10後半追補（Popup UI分割の継続）**
- PR #160：シリーズ一覧のViewModel生成を `popup-state-utils.js` へ抽出し、登録済み親シリーズの優先・未登録親の推定・自然な商品コード順を専用テストで固定。A035 E2Eは明示的なsessionIdを渡し、古い購入セッションの状態を新シナリオが拾わないようにした。
- PR #161：シリーズ一覧のDOM描画を `popup-series-ui.js` へ抽出。名前変更・削除のStorage更新は `popup.js` 側のcallbackに残し、派生商品がある親シリーズの削除禁止を維持。
- PR #162：画像ライブラリのDOM描画を `popup-image-library-ui.js` へ抽出。割当済み画像の整理、Storage更新、手動画像適用、Popup更新は `popup.js` に残し、公式URL制限を維持。
- 各PRで専用テストを追加し、Validate CIとChromium E2Eが成功。PR #160後のmain CI run 48439809831、PR #161後のmain CI run 48440690443、PR #162後のmain CI run 48441340764はいずれもValidate / Chromium E2E / Package Extension成功。
- 最新ZIP artifact：run 48441340764 / `Mellojoy-Quick-Purchase-0.1.1`（133,418 bytes）。
- 現在のGit treeサイズ：`background.js` 101,921 bytes、`content.js` 90,531 bytes、`popup.js` 81,574 bytes、`validate.mjs` 102,084 bytes。PopupはPR #158以前の85,207 bytesから3,633 bytes減少。ソース容量であり圧縮後サイズではない。
- Popupは通信ログ・シリーズ一覧・画像ライブラリを別モジュール化済み。次の候補は発見候補の登録UIだが、カタログ・Storage更新の複雑さがあるため、UI描画と登録処理の境界を先に設計する。
- Content ScriptはDOM収集・監視タイマー・Product JSON取得・購入進行を同一IIFE内に保持。購入処理はまだ移動せず、DOM抽出の入力/出力fixtureと監視状態の依存を調査する段階。

**残作業**
- 関数一覧・Storage read/write・runtime message種別の対応表を、ファイル単位ではなく責務単位で完成させる。
- `popup.js` のカタログ / 画像 / 発見候補UI controllerを、状態更新と混ぜずに小さく分離する。
- `content.js` のDOM収集と監視制御の境界を調査する。購入オーケストレーションの移動は最後にし、実装変更前に依存関係と中断条件を明記する。
- `background.js` と `validate.mjs` は現時点では大規模な一括分割を行わない。
### AUD-006 / P2：未追跡の構文・依存・Manifest整合性検査を補強する

**確認できたこと**
- CIは多くのユニットテストと明示されたファイルのnode --checkを実行する。
- node --check対象はworkflowに列挙されており、Git tree内のすべてのJavaScriptファイルを自動列挙しているわけではない。
- Manifestのcontent_scriptsとimportScriptsの依存順は重要である。

**改善**
- Git管理下の全.js/.mjsについて、対象外を明示したうえで構文検査を自動列挙する。
- Manifestが参照するファイルの存在・重複・読み込み順を検証する。
- Service WorkerのimportScripts依存とContent Scriptの依存順を検証する。
- 不要なhost_permissions / permissionsがないか実使用を調べる。根拠なく権限を削らない。

**受け入れテスト**
- Manifest参照先の欠落をCIで検知する。
- 新規JSファイル追加時に構文検査漏れが起きない。
- MAIN world / ISOLATED world / Service Worker / Popupの実行コンテキストが仕様と一致する。


**実装完了（2026-12-09）**
- main commit `95499e249fd6ad68fce00099ff8594749593be12` で自動検査を追加。
- `scripts/check-js-syntax.mjs` が `git ls-files -z` からGit管理下の `.js / .mjs` を列挙し、全ファイルへ `node --check` を実行。個別ファイルの列挙漏れを防ぐ。現行treeでは73ファイルが対象。
- `scripts/test-manifest-dependencies.mjs` がService Worker / Popup / Content Script参照先の存在、Content Script内の重複、MAIN / ISOLATED world、run_at、購入Content Scriptの依存順、Service WorkerのimportScripts参照と順序を検証。
- `package.json` に `check:syntax` / `test:manifest` を追加し、Validate workflowで両方を必須実行。
- main CI run 48301377889でValidate / Chromium E2E / Package Extensionの全ジョブ成功。ZIP artifact `Mellojoy-Quick-Purchase-0.1.1`（128,295 bytes）を確認。
- 以上によりAUD-006の受け入れ条件を満たした。
### AUD-007 / P3：Checkoutページ監視のDOM負荷を実測していない

**確認できたこと**
- checkout-progress.jsはdocument全体のchildList / subtree / characterDataをMutationObserverで監視する。
- inspectごとにdocument.body.innerTextを読み、順番待ち表示・エラー・Checkout準備状態を確認する。
- queueMicrotaskで同一タスク内の複数Mutationをまとめるが、連続したタスク・フレームを時間単位で間引く処理ではない。

**リスク**
Checkout/待機画面が大量のDOM更新を行う場合、全文テキスト取得・正規表現判定が繰り返される可能性がある。現状、実利用時のCPU時間・Mutation回数は未計測であり、性能問題と断定しない。

**改善**
- Observer callback回数、inspect回数、テキスト取得時間、処理時間を個人情報を含まない限定メトリクスで計測する。
- 必要なら監視対象をqueue/status領域に限定するか、同一フレーム内の集約を検討する。
- checkout-arrived / queue-waiting / queue-passedの検知遅延を悪化させないことを必須条件にする。

**受け入れテスト**
- 高頻度DOM mutation fixtureでinspect回数・CPU時間が抑制される。
- 順番待ち開始・通過・エラー・Checkout readyの検知遅延が回帰しない。
- Checkout本文や個人情報をログに保存しない。

### AUD-008 / P3：監視ポーリングの通信量・CPU・検知遅延を同時評価する

**確認できたこと**
- README / specification / performance guideは11:55〜12:10の監視窓と、トップページ・商品一覧ページの約1秒間隔取得を説明している。
- content.jsは同時リクエストを抑止し、タイムアウト・429・5xx時のバックオフ・監視世代のキャンセルを実装している。
- 監視所有者でないタブにも1秒タイマーが設定され、callback内で所有権を確認してreturnする構造がある。

**改善**
- 監視所有者以外のタブで不要な周期処理が残るかを測定する。
- 1回のpollでDOMParser・collect・JSON stringify・Storage logへ進む回数を計測する。
- 監視中の通信回数、レスポンスサイズ、CPU時間、検知からProduct JSON開始までのp50/p95をセットで比較する。
- リクエスト頻度を上げる高速化は行わず、重複処理・不要な解析・ログ書き込みを減らす。

**受け入れテスト**
- 監視所有者タブは1つだけ。
- トップ/一覧の既存検知・差分・キャンセル・バックオフ条件を維持する。
- 監視頻度を増やさず、検知遅延とCPU負荷が改善する。

### AUD-009 / P2：未マージPRの重複・競合を管理する

**確認できたこと**
- mainに対してPR #99（在庫判定・優先順位）、PR #63（公式サムネイル手動取得）、PR #53（D002サムネイル）がOpen。
- PR #99はcontent.js / manifest.json / validate workflowを変更し、今回の監査対象の購入判断・Manifest・CIに重なる。
- PR #63はpopup.html / popup.js、PR #53はcatalog.json / product-catalog.md / validate.mjsを変更する。

**改善**
- AUD-001やファイル分割に着手する前に、各PRの差分・CI・最新mainとの競合を確認する。
- PR #99は購入ゲートの変更内容を仕様・テストと照合し、優先順位フォールバックが誤購入を起こさないか確認する。
- PR #63 / #53は古いmainを基点にしていないか確認し、必要なら最新mainへ更新してからマージ判断する。
- 同じファイルを複数PRで同時に変更しない。PRの順序を決める。

**実装状況（2026-12-09追記）**
- PR #99の在庫優先判定は古いmainからの直接マージを避け、現行のVariant ID優先照合・5秒鮮度ゲートに合わせてPR #140として再設計。
- PR #63の手動公式画像取得は最新mainを基点にPR #139として再実装。時間帯制限を撤去しつつ監視確定中の取得停止・公式URL制限を維持。
- PR #53のD002画像は公式商品ページの画像とCDNファイル名／バージョンを照合し、PR #141で手動割当として復元。D002は購入OFFを維持。
- PR #139 / #140 / #141のPR CIはすべて成功。各旧PR #63 / #99 / #53は新PRで置き換え、古い差分をマージせずクローズ。AUD-009完了。

**受け入れテスト**
- 各PRの差分が最新mainに適用できる。
- すべてのCIが成功する。
- 同一責務の二重実装・重複設定・古いカタログ値が残らない。

## 3. 実施順序（改善ロードマップ）

| 順番 | 作業 | 優先度 | 主な成果物 |
|---:|---|---|---|
| 1 | AUD-001 purchaseSession全更新経路の直列化 | P1 | **完了：PR #131 / #134、競合テスト・main CI成功を記録** |
| 2 | AUD-002 review-uploadのデータ保全・Git除外方針 | P1 | **保留：新規除外方針は完了。既存追跡ファイルは削除・追跡解除・履歴変更を禁止し、現状維持** |
| 3 | AUD-003 README / 仕様 / テスト / 性能ガイドの整合 | P2 | **完了：PR #137 / #138** |
| 4 | AUD-009 未マージPRの順序・競合整理 | P2 | **完了：PR #139 / #140 / #141、旧PR #63 / #99 / #53をクローズ** |
| 5 | AUD-004 package.json / lockfile整備 | P2 | **完了：main commit 5e018bf** |
| 6 | AUD-006 構文・Manifest依存関係の自動検証 | P2 | **完了：main commit 95499e2** |
| 7 | AUD-005 大型ファイルの責務分割 | P2 | **進行中：PR #150〜#162のうち #154 / #157 / #158 / #160〜#162までmain反映。残作業は本書「2026-12-10正式開発計画」を参照** |
| 8 | AUD-007 Checkout Observerの負荷測定 | P3 | **未着手：Mutation / scan / CPU / 検知遅延の基準計測後、根拠に基づき最適化を別PR化** |
| 9 | AUD-008 監視ポーリングの総合性能計測 | P3 | **未着手：現行頻度のまま通信量・CPU・検知遅延を測定し、HTML / Ajaxの実測を比較** |

## 4. 全PR共通の保護条件

- 商品カタログ・ローカル候補・画像ライブラリ・Variant mapping・バックアップ復元データを失わない。
- 希望商品1〜3の優先順位と選択バリエーションを維持する。
- Product JSON / HTML代替データで商品名・商品コード・Handle・Variant IDを厳密に確認し、選択Variant自身のavailable=trueが確認できない候補をカートへ進めない。
- 既存カートが空であることを確認し、1回の一括POST後にカート全体を再取得してVariant ID・商品名・数量を照合する。
- POST応答不明時に再送しない。
- Checkoutの順番待ち・CAPTCHA・アクセス制限を回避しない。エラー時は安全停止する。
- 注文確定・決済は自動化しない。
- 監視頻度を増やすことを高速化手段にしない。
- 購入経路に触れるPRは必ずユニットテスト・Chromium E2E・全CIを通す。
- 実測値と固定遅延の模擬ベンチマークを混同しない。
- ZIPにはextension/のみを含め、ローカルデータ・レビュー用ログ・開発ファイルを混入させない。

## 5. 監査結論

現時点でmainのCIは成功しており、商品識別・カート照合・Checkout進捗・Chromium E2Eの基礎は整っている。一方で、購入セッション更新の全経路統一、Git管理下の大容量バックアップ/ログ、仕様書間の照合条件の不一致は、次の改善に入る前に整理する価値が高い。

今回の監査では購入ロジックを変更していない。まずAUD-001を独立PRで直し、競合テストとChromium E2Eを通してから、データ管理・ドキュメント・依存関係・責務分割・実行時軽量化へ進む。


## 2026-12-09追補：AUD-003 / AUD-009実施結果

監査対象mainは `716335be2e95ddc8b850b3fbc102aee6a7e9e592`（PR #141マージ後）。

- AUD-003完了：PR #137 / #138で文書と実装の照合条件を同期。
- AUD-009完了：PR #139 / #140 / #141を最新mainから作成し、各PR CI成功後にSquash Merge。古いPR #63 / #99 / #53は重複マージせずクローズ。
- PR #140後のmain CI run 48298473108：validate / chromium-e2e / package-extensionすべて成功。artifact 16280989484、128,147 bytes。
- PR #141後のmain CI run 48299042716：validate / chromium-e2e / package-extensionすべて成功。artifact 16281107530、128,295 bytes。
- AUD-002は既存追跡データを維持したまま。ユーザーPC上の別バックアップが確認できていないため、追跡解除・削除・履歴変更は行わない。
- 次の監査作業はAUD-004。package.json / package-lock.jsonを追加し、Playwright 1.57.0を固定してCIをnpm ciへ移行する。拡張機能本体へnpm runtime dependencyは追加しない。


## 2026-12-09追補：AUD-004実施結果

- AUD-004完了：main commit `5e018bfeb702bdda5ddf11bf9da6e685b8512fbb` でNode 24 / Playwright 1.57.0の開発依存関係とlockfileを固定し、CIを `npm ci` に移行。
- main CI run 48300509148でValidate / Chromium E2E / Package Extensionの全ジョブ成功。ZIP artifact `Mellojoy-Quick-Purchase-0.1.1`（128,295 bytes）を確認。
- 次の作業はAUD-006：Git管理下のJavaScript構文検査の自動列挙、Manifest参照先・実行world・importScripts / content_scriptsの依存順検証を追加する。


## 2026-12-09追補：AUD-006実施結果

- AUD-006完了：Git管理下の全 `.js / .mjs` を自動列挙する構文検査と、Manifest / Service Worker依存関係検査をValidate workflowへ統合。
- main CI run 48301377889でValidate / Chromium E2E / Package Extensionの全ジョブ成功。ZIP artifact `Mellojoy-Quick-Purchase-0.1.1`（128,295 bytes）を確認。
- 次の作業はAUD-005：background.js / content.js / popup.js / validate.mjsの責務・関数呼び出し・Storage read/write・メッセージ経路を棚卸しし、購入経路を壊さない小さな分割候補を特定する。


## 2026-12-09追補：AUD-005責務分割の進捗

- Popup / Content Scriptの純粋なデータ変換を3つの独立ユーティリティへ分離し、専用テストを本番コードから直接実行する形に変更。
- PR #150 / #151 / #152をSquash Merge。PR #153でVariant ID不一致E2Eのセッション識別を強化。
- main CI run 48312602359：Validate / Chromium E2E / Package Extensionすべて成功。artifact 131,025 bytes。
- AUD-005は未完了。次はPopupの非購入UI controllerとContent ScriptのDOM収集境界を調査し、購入処理・Storage schemaを変えない小さな分割を続ける。

 
**2026-12-10追補（AUD-005継続）**
- PR #154：Popupの購入ON/OFF同期、セッション解除可否、セッション状態ラベルを `popup-state-utils.js` に集約。Storage更新・購入操作の実行はPopup側に残した。
- PR #157：Variant ID不一致E2Eを独立fixtureタブで実行し、Checkout navigation waiterを購入開始前に登録。main CIのテスト間状態干渉を解消。
- PR #158：通信ログDOM rendererを `popup-communication-ui.js` へ分離。Popupはログデータの受け渡しに専念し、DOM描画は独立モジュールが担当する。最新30件・降順・直近応答平均・空状態を専用テストで固定。
- PR #158後のmain CI run 48437913670：Validate / Chromium E2E / Package Extensionすべて成功。ZIP artifact `Mellojoy-Quick-Purchase-0.1.1`（131,654 bytes）。
- PR #157後のmain CI run 48317360837も全3ジョブ成功、ZIP artifact 131,067 bytes。
- 現在のGit treeサイズ（bytes）：`background.js` 101,921、`content.js` 90,531、`popup.js` 85,207、`validate.mjs` 100,982。これはソースファイルの容量であり、ZIPサイズではない。
- 次の分割候補はPopup内のシリーズ・画像・発見候補UI controller。Storage副作用と画面描画を一度に移さず、純粋なViewModel / DOM rendererから分離する。Content ScriptはDOM収集・監視・購入進行が同じIIFEにあるため、関数一覧と状態依存を可視化してから境界を決める。BackgroundのpurchaseSession更新とvalidate.mjsの静的検査は一括変更しない。


## 2026-12-10 正式開発計画・進捗台帳

この節をロードマップの現在の進捗・実施順序の正本とする。過去の追補は当時点の履歴であり、現在状態はこの節の記録で更新する。計画更新時もGitHubの最新 `main` を基準にし、作業ごとに専用ブランチとPRを使う。無料枠で実行できる既存GitHub Actionsを優先する。有料実行環境への移行はしない。

### 現在の状態と根拠

基準としたmain先頭コミット：`a7cafca06a00032f7123de87cf833031a353a0de`（2026-12-10）。

PRの状態はGitHub APIのマージ情報で確認した。PR CIは各head SHAで成功：
- [PR #154](https://github.com/v3n1l/Mellojoy-Quick-Purchase/pull/154) — run 48313751868
- [PR #157](https://github.com/v3n1l/Mellojoy-Quick-Purchase/pull/157) — run 48317016187
- [PR #158](https://github.com/v3n1l/Mellojoy-Quick-Purchase/pull/158) — run 48437655982
- [PR #160](https://github.com/v3n1l/Mellojoy-Quick-Purchase/pull/160) — run 48439582291
- [PR #161](https://github.com/v3n1l/Mellojoy-Quick-Purchase/pull/161) — run 48440463128
- [PR #162](https://github.com/v3n1l/Mellojoy-Quick-Purchase/pull/162) — run 48441070896

以上のPRはすべてclosed / merged。PR本文に記載されたテスト・変更範囲を進捗根拠とした。main先頭コミットのActions run 48494280077はvalidate / chromium-e2e / package-extensionの全jobが失敗。各jobは実行ステップを持たず即時終了し、取得できたログも空のため、失敗原因は現状のGitHub連携から特定できていない。この既存main失敗を今回の変更の合格根拠に流用しない。今回のPRで起動するCI結果を別途記録する。

| AUD | 状態 | 現在の進捗 / 完了根拠 |
|---|---|---|
| AUD-001 | 完了 | PR #131 / #134。共通キュー・世代ガード・競合テスト。過去のmain CI成功記録あり |
| AUD-002 | 保留 | 新規review-upload除外方針はPR #135で反映。既存の追跡データは現状維持し、削除・追跡解除・履歴変更を禁止 |
| AUD-003 | 完了 | PR #137 / #138。仕様・テスト・性能ガイドの照合条件を同期 |
| AUD-009 | 完了 | PR #139 / #140 / #141で競合PRを整理 |
| AUD-004 | 完了 | main commit 5e018bf。Node 24 / Playwright固定とnpm lockfile |
| AUD-006 | 完了 | main commit 95499e2。構文・Manifest依存関係のCI検証 |
| AUD-005 | 進行中 | PR #150〜#162の記録済み分割を反映。次の小タスクは下記 |
| AUD-007 | 未着手 | Checkout Observerの基準計測が未実施 |
| AUD-008 | 未着手 | ポーリングの総合実測比較が未実施 |

### AUD-002 保留条件とデータ保全方針

- `review-upload/` 内の既存追跡ファイルは現在のGit履歴・ブランチ上でそのまま保持する。
- **既存ファイルの削除、Git追跡解除、Git履歴の書き換えは禁止する。** この方針に例外を設けない。
- 新規の生バックアップ・ログ・個人環境データはGitへ追加しない。共有が必要な場合は、必要最小限かつ個人情報・Cookie・Webhook・注文情報等を除去した内容だけを扱う。
- この項目は既存ファイルを削除して完了にするのではなく、現状保全と新規データの流入防止を継続する。既存データの機密性を未確認のまま保証済みと表現しない。
- 完了根拠：既存ファイルが維持され、新規生データを追加しない運用と除外設定を確認できること。履歴変更は完了条件に含めない。

### AUD-005 残作業の小タスクと依存順

各タスクは1つずつ専用PRで進める。実装に入る前に最新mainとの差分を確認し、対象境界・テスト・変更ファイル・未解決事項をPR本文に記録する。今回の計画更新ではコード分割を実施しない。

| 順序 | 小タスク | 依存関係 | 完了条件・主な検証 |
|---:|---|---|---|
| A5-1 | 発見候補UIの現状調査。popup.js内の候補ViewModel、描画、Storage read/write、イベント処理、既存utility/testの関係を図示し、既存機能との重複を確認 | PR #160〜#162の反映済み状態 | 関数・状態・副作用・Manifest読込順の一覧を計画文書またはPRに残す。実装なしの調査PR/記録で完了 |
| A5-2 | 発見候補の純粋なViewModel変換に分離可能な境界を確定し、専用テストを先に定義 | A5-1 | 既存表示順、識別、空/欠損データの扱いを固定。候補選定・購入可否・Storage schemaは変更しない |
| A5-3 | A5-2で安全な境界が確認できた場合に限りViewModelを抽出 | A5-2 | utility直接テスト、Validate、構文・Manifest検査、Chromium E2E成功。実挙動と表示契約を維持 |
| A5-4 | 発見候補のDOM rendererをcallback/依存注入境界で分離 | A5-3 | DOM描画テストで空/複数候補/ユーザー操作を固定。Storage更新と処理開始はPopup controllerに残す |
| A5-5 | content.jsの関数・状態依存マップを作成し、DOM収集、監視制御、Product JSON取得、購入進行の境界を記録 | A5-4 | メッセージ、Abort/世代、timer、Storage副作用、購入優先条件と読込順を記録。調査結果をレビューしてから実装候補を選定 |
| A5-6 | DOM収集のうち独立可能な純粋処理または読み取り専用DOM処理を1単位だけ抽出 | A5-5 | fixtureによる専用テスト、Manifest依存順検証、Validate、Chromium E2E成功。監視頻度・検知条件・購入処理・通信先を変更しない |
| A5-7 | background.jsの検知調停・scheduler・通知・purchaseSession更新経路と、scripts/validate.mjsの検査段階・依存を個別に可視化 | A5-6後に順番に実施 | 責務/呼出し/Storage read-write/メッセージ図を記録。purchaseSessionの直列化や検証条件をまとめて改変しない |
| A5-8 | A5-7の調査結果から副作用のない小単位だけを選び、必要な場合に個別PRで抽出・検証 | A5-7 | 専用テストと全必須CI成功。境界が安全に切れない箇所は理由と未解決リスクを記録し、無理に分割しない |
| A5-9 | AUD-005全体を再評価し、残る大型ファイル・検証スクリプトの責務境界と未実施候補を台帳化 | A5-1〜A5-8 | 指摘範囲を省略せず棚卸しし、受入条件を満たすPR/CI根拠を紐付けて完了判定 |

いずれのタスクでも、商品カタログ、ユーザー候補・画像・Variant mapping、バックアップ形式、Storage schema、購入・Checkoutの安全条件を維持する。購入経路またはManifest読込順に影響する場合は、既存ユニットテスト、Chromium E2E、Validate / Package CIをすべて通す。失敗は修正または原因の記録が済むまで「テスト中」または「保留・要修正」とし、完了にしない。

### AUD-007 Checkout Observer計測計画

| 順序 | 小タスク | 依存関係 | 完了条件 |
|---:|---|---|---|
| 7-1 | 現行Observerの監視対象、callback、DOM inspect回数、timer、ログ経路を確認し、個人情報を記録しない計測項目を定める | AUD-005のContent Script境界調査と競合しない範囲で実施 | 計測方法・fixture・遅延指標を記録 |
| 7-2 | Checkout状態変化と高頻度DOM mutationのfixtureでMutation数、callback/inspect回数、CPU時間、queue/checkout検知遅延を基準計測 | 7-1 | 同一fixtureで再現可能な基準値とテスト結果を保存。本文や個人情報をログ保存しない |
| 7-3 | 基準値に不要な解析負荷が確認された場合だけ、監視対象/集約など最小変更を別PRで提案 | 7-2 | 負荷改善とqueue-waiting / queue-passed / checkout-ready遅延非悪化をテストで確認。必要なCI成功後に完了 |

### AUD-008 監視ポーリングの総合計測計画

| 順序 | 小タスク | 依存関係 | 完了条件 |
|---:|---|---|---|
| 8-1 | 監視owner、トップ/一覧poll、DOMParser、collect/stringify、Storage logの現行経路と計測範囲を確認 | AUD-007の計測指標を再利用 | 重複・不要処理を含む計測対象一覧 |
| 8-2 | 現行の約1秒間隔を維持したfixture/実測で、HTTP回数・応答bytes・CPU・検知からProduct JSON開始までのp50/p95を同じ条件で測る | 8-1 | トップ先行/一覧先行、owner/non-owner、差分なし/ありの測定値を比較可能な形で記録 |
| 8-3 | HTML方式とAjax JSON方式の実測結果を別計測として比較し、固定遅延の模擬benchmarkと混同しない | 8-2 | 実測ログの日時・条件・欠損・偏りを記録。実測できない場合は未実施理由を残す |
| 8-4 | 数値で不要処理が確認された場合に限り、poll頻度を上げず重複解析/ログを減らす変更を別PR化 | 8-3 | 通信量/CPU改善と検知遅延非悪化を検証。必須CI成功後に完了 |

### 実機検証台帳（未実施・保留）

これらはCI・offline fixtureの成功だけでは完了にしない。実ショップでの確認が必要な項目は、対象日時・条件・観測ログ・結果を記録する。注文確定・決済は自動化しない。CAPTCHA、待機列、アクセス制限を回避しない。

| 項目 | 状態 | 完了根拠 |
|---|---|---|
| 実際の補充時刻に商品が出現した際の検知・統合ログ | 未実施／補充待ち | 日時、検知元、候補統合、検知遅延を記録。安全に行える場合は検知のみモードを優先 |
| 実商品Product JSONのSKU・Variant・在庫フィールド取得状況 | 未実施 | 商品を特定できる情報を除去した診断記録で取得状況を確認。在庫判定の安全ゲートは維持 |
| 実ストアの複数商品Cart API応答・部分失敗時の実カート状態 | 未実施 | 追加前後の公式カートを確認し、1回のPOSTと全行照合を記録。応答不明時は再送しない |
| カート全体照合後の公式Checkout遷移 | 未実施 | チェックアウト画面への遷移のみを確認。注文内容・配送条件・金額の確認と注文確定・決済はユーザー本人が行う |
| 実測に基づくHTML方式/Ajax方式比較 | 未実施 | 同一監視条件の実測値と欠損条件を記録。模擬benchmarkとは分離 |

実機検証の準備・利用者操作・発生待ちが必要な項目は、本台帳上で「未実施／補充待ち」と保留条件を維持する。コード上の根拠が得られないまま推定で完了扱いにしない。

### 進捗記録の必須項目

各ロードマップ項目・小タスクで、実装内容、変更ファイル、テスト内容と結果、未解決問題、GitHubのbranch/commit/PR、完了判定の根拠を記録する。状態は「未着手／進行中／テスト中／完了／保留・要修正」を用い、PR作成やコード変更だけでは完了にしない。
