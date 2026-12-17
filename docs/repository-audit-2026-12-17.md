# リポジトリ総合監査 — 2026-12-17

## 監査基準

- 対象リポジトリ: `v3n1l/Mellojoy-Quick-Purchase`
- 監査基準main: `6c59e73cc935fc36eb2c705c196fe541b496e7c4`
- main extension version: `0.1.16`
- 監査ブランチ: `audit/security-and-repository-integrity-20261217`
- main tree: 284 tracked files。5 workflows、extension runtime / popup / UI modules、scripts、catalog、docs、review-uploadを確認。
- main CI: Run #3978 / `49981912779` Validate・Chromium E2E・Package Extension success。
- Windows Chrome for Testing: Run #73 / `49981912832` success。
- この監査で追加したコード変更のCIは監査ブランチ上で実行中。完了結果はPR・CIを再取得して追記する。
- 実サイトへのアクセス、監視、Cart / Checkout通信、注文確定、決済は行っていない。

## 総合判定

主要な購入フローの既存安全条件は維持されている。今回の監査で、Background message senderの制限、外部URLを使った画像・商品リンクの表示境界、GitHub Actionsのtoken権限を追加で強化する必要が見つかった。修正は監査ブランチに実装し、回帰テストを追加した。CI成功前・main統合前のため、まだ完了扱いにはしない。

別途、公開リポジトリの過去バックアップにCheckout URLが含まれるデータ公開リスクが確認された。既存のraw backupとGit履歴を破壊的に変更する必要があるため、この監査では削除・書換えを行っていない。

## 1. 優先度別の監査結果

| 優先 | 項目 | 発見内容 | 対応・状態 |
|---|---|---|---|
| P0 | Backgroundの特権message sender | 日次監視確定・解除、購入キャンセル、状態全件取得、Product JSON収集予約、手動購入結果記録など一部handlerでPopup sender制限がなかった | 共通のextension UI sender guardを追加。Popup以外のsenderを拒否するテストを追加。監査ブランチCI待ち |
| P0 | 商品リンク・画像URL | Discovery UI、候補一覧、優先枠、画像ライブラリの一部が保存データ由来URLを直接href/srcへ設定。商品URL正規化はHTTP・非標準port・userinfoを拒否していなかった | HTTPS公式商品URL・公式画像hostのみ許可。外部リンクは無効化し外部画像は読み込まない。新規候補登録・既存候補への紐付けも正規化。テスト追加、CI待ち |
| P1 | GitHub Actions token / checkout credential | Workflowでtoken権限を明示せず、checkout credentialがjob中にpersistされる設定だった | Validate workflowに`contents: read`を明示。全workflowのcheckoutで`persist-credentials: false`。job timeoutを追加。CI待ち |
| P1 | 公開バックアップ内のCheckout URL | `review-upload/mellojoy-full-backup-2026-12-10T03-25-36-871Z.json`にCheckout URLが2件残存。リポジトリはpublicで、Git履歴にも残る | 値は本書に転載しない。現行ファイルの削除だけでは履歴から消えない。既存バックアップを保全し、ユーザー承認後にCheckout link失効確認・履歴scrub・公開範囲変更を検討 |
| P2 | 依存更新 | PlaywrightはdevDependencyで1.57.0固定。現行latestとの差がある | Dependabot weekly（npm / GitHub Actions）を追加。互換性テストを通さず依存を自動更新しない |
| P2 | 不要権限 | Manifestの`activeTab`はコード内利用が確認できなかった | permissionから削除。既存のtabs / storage / alarms / notifications / webNavigationは維持 |
| P2 | 重複処理 | PopupでDiscovery countを同じ値に連続代入していた | 重複代入を1つ削除 |
| P2 | 文書整合性 | READMEが0.1.13、handoff/roadmapに古いmain SHA・CI・未統合状態、test-planが113件と記載 | README / test-plan / docs indexを更新。handoff / roadmap / progress log / 監査記録をこのPRのCI確定後に同期 |
| P2 | 重複データ | review-uploadに同一SHAのperformance CSVが2ファイル | 元データは削除せず棚卸し記録へ記載。バックアップ確認後に整理判断 |
| P2 | 未マージPR | #257は古いbaseでmerge conflict、#259は過去3-run検証、#357はZ085仮登録 | #257/#259は現mainとの差分を再確認しrebase要否を判断。#357は商品根拠とVariant情報の確認が終わるまでmergeしない |

## 2. セキュリティ境界の詳細

### Background message

以下のhandlerは拡張機能Popupからの操作であることを確認するようにした。

- `CONFIRM_DAILY_RUN` / `CANCEL_DAILY_RUN` / `SCHEDULE_DAILY_START`
- `CANCEL_PURCHASE`
- `GET_STATE`（全Storage read）
- `SCHEDULE_PRODUCT_JSON_COLLECTION` / `CANCEL_PRODUCT_JSON_COLLECTION`
- `RECORD_PURCHASE_OUTCOME`
- `SAVE_DISCORD_WEBHOOK` / `TEST_DISCORD_WEBHOOK`
- `RESET_PURCHASE_SESSION`

公式サイトのContent Scriptや別extension、tab senderをPopupとして扱わない。既存のowner tab / session / candidate identity / Variant ID / Cart / uncertainty-lock検証は別途維持する。

### URL・画像

- Product URL: HTTPS、公式shop hostname、商品path、userinfoなし、非標準portなし。
- Image URL: HTTPS、`cdn.shopify.com`または`www.mellojoyjapan.com`、userinfoなし、非標準portなし。
- Backupから読み込んだcandidate/image library dataもUI表示時に検査する。
- 公式外URLを自動で開かず、画像を外部へ取りに行かない。
- `innerHTML`の利用箇所は固定選択肢のテンプレートで、外部データをHTMLとして挿入しないことを確認。

### Page Bridge

Content Script側のmessage受信で`event.source === window`と`event.origin === location.origin`を確認する既存guardを確認。今回の修正でこの境界は変更していない。

### GitHub Actions

- `pull_request_target` / `workflow_run`でPRコードを実行するworkflowは確認されなかった。
- `contents: read`とcheckout credential非永続化を明示。
- action versionのSHA pinningは未実施。依存更新と併せて別途検討。

## 3. 依存関係

- Runtime dependencies: なし。
- Development dependency: Playwright 1.57.0。
- 公開のSnyk package recordではPlaywright 1.57.0のdirect vulnerabilityは報告されていないが、これは完全な`npm audit`や推移依存全体の保証ではない。
- 最新版への一括更新はE2E差分を生むため行わず、Dependabot PRごとにValidate / Chromium E2E / Windows E2Eを実施する。

## 4. review-upload公開リスク

詳細は[review-uploadデータ棚卸し](review-upload-inventory-2026-12-17.md)を参照。

- 35 files / 52,570,311 bytes（約50.13 MiB）。
- Full Backup 7、Performance JSON/CSV 18、Product JSON snapshot / catalog audit 9、README 1。
- 12/10 full backupにCheckout URLが2件。Webhook URL、Bearer token、email形式の文字列は検査対象ファイルでは検出されなかった。
- これはパターンベースの限定スキャンであり、GitHub secret scanningや完全なPII検出の代替ではない。
- 同一内容のCSV 2件が存在する。
- `.gitignore`は新規review-uploadファイルを除外しているが、すでに追跡されたファイルには遡及しない。

## 5. 既存の購入安全条件

今回の監査修正では次を緩和・変更していない。

- 登録済み優先枠のみ、最大3候補。
- 商品コード・公式Handle・商品名・exact Variant IDの照合。
- 最新Product JSONと商品・Variant双方のavailable確認。
- 空Cart baseline、Cart Addは一度だけ、結果不明時は再POSTしない。
- Cart全行のread-back検証後だけCheckoutへ進む。
- 最終注文確定・決済はユーザー操作。自動実行しない。
- 公式サイトへの監視・追加通信はユーザーの明示許可時間帯のみ。

## 6. 次の優先順位

1. 監査ブランチのValidate / Chromium E2E / Package Extension / Windows E2Eをすべて成功させる。
2. 差分レビュー後、監査PRをmainへ統合し、0.1.17のZIPとchecksumを確認する。
3. Checkout URLが含まれる過去backupについて、ユーザー判断のもとでlink失効確認とGit履歴scrub / repo private化を行う。
4. #257/#259の差分をmain基準で再評価し、価値が残る機能だけをrebase・テストする。
5. #357はZ085の公式商品情報・Variant IDの根拠を確認するまで保留。
6. 実サイトでのP0-D/E/F効果は、ユーザーが明示許可した監視窓でのみ測定する。1秒到達を事前に主張しない。
