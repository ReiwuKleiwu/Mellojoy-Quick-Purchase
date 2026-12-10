# AI shared handoff

最終更新: 2026-12-10  
対象リポジトリ: `v3n1l/Mellojoy-Quick-Purchase`

このファイルを現在状態の引き継ぎ情報の正本とする。役割・標準手順は `docs/ai-collaboration-protocol.md`、過去の作業履歴は追記専用の `docs/ai-progress-log.md`、正式な優先順位・依存関係は最新mainの `docs/improvement-roadmap.md` を参照する。PR本文は概要・状態・本共有記録への案内に限定する。PR・CI状態は作業開始時にGitHubで再確認すること。

## 監査基準と現在位置

- 最新main: `276487d60eacd0402bf01ed00461e9217c3c96ea`（PR #184 Squash Merge後）。
- 共有文書はPR #181でmainへ統合済み。PR #181は2026-12-10にSquash Merge済み（merge commit `844b29159a99c8bb17b31873221ed5b8b9653cd5`）。
- PR #181の最終head `dba2ad4da0c718aad0e791cd79ea41ac8207d671` のActions Run #1255（run ID `48536074129`）はValidate success、Chromium E2E success、Package Extension skipped。skipは成功として数えない。PR #181はこのCI確認後にSquash Merge済み。
- PR #183はhead `599902c781d96b1eaf260b0857c116d946779ac9` でRun #1258（run ID `48536852469`）のValidate・Chromium E2Eがsuccess、Package Extensionはskipped。2026-12-10にSquash Merge済み（merge commit `2965d95434649ea59ddc15ed958016adb54c88d4`）。
- PR #183 merge後のmain Run #1260（run ID `48537113993`）はValidate・Chromium E2E・Package Extensionすべてsuccess。Artifact `Mellojoy-Quick-Purchase-0.1.5`（137,686 bytes）を生成。
- PR #182（バッチ購入手動キャンセル）はDraft / Open / 未マージ。ValidateとChromium E2E成功、Package Extensionはスキップ（head `4e7b77652dfb770b0faa5714b6f5adb297b6be16`, run 48527924618）。これはPRブランチ上の結果であり、main反映済みではない。
- PR #180（AUD-005 A5-1調査）はDraft / Open / 未マージ。Validate・Chromium E2E成功、Package Extensionはスキップ（run 48522129526）。
- PR #179（ロードマップ台帳更新）はOpen・非Draft・未マージ。Validate・Chromium E2E成功、Package Extensionはスキップ（run 48502683616）。マージされるまではmainのロードマップを正本として扱う。
- PR #156（Variant不一致E2E）はOpen・非Draft・未マージ。Validate成功、Chromium E2E失敗、Package Extensionスキップ（run 48315605153）。base SHA `8fd3f952e23dd2178565f469bd90b78ce00d187e` は現在のmainと異なる。P0-1の完了根拠として扱わず、失敗原因・現行mainとの差分の独立確認が必要。
- PR #174（batch preflight分離）はOpen・非Draft・未マージ。Validate・Chromium E2E・Package Extensionは確認時点でqueued（run 48486753517）。base SHA `938d5905caf28ab8739338890a08d950353fa65c` は現在のmainと異なる。P0-4は検証完了扱いにしない。
- PR #178（購入・Checkout診断強化）はDraft / Open / 未マージ。Validate・Chromium E2E失敗、Package Extensionスキップ（run 48490614304）。base SHA `938d5905caf28ab8739338890a08d950353fa65c` は現在のmainと異なる。
- mainの最新SHAではValidate・Chromium E2E・Package Extensionが失敗記録（run 48494280077）。本記録では失敗原因ログを再調査していないため、既存のロードマップ記載どおり原因未確定として扱う。

## 正式ロードマップの未完了優先順位（main基準）

`docs/improvement-roadmap.md` の優先順位をそのまま適用する。優先順位の変更は行っていない。

1. **P0 — A041 Variant ID不一致時のフォールバック禁止・照合根拠確認。** 公式情報を確認するまでカタログIDを変更しない。PR #156は関連する不一致E2Eを含むが、OpenかつChromium E2E失敗・古いbaseのため完了根拠ではない。
2. **P0 — Checkout計測のnull / 0分離。**
3. **P0 — Checkout URL・セッション識別情報のログ保管見直し。** 既存ログや追跡データは保全確認前に書き換えない。
4. **P0 — PR #174の購入事前確認分離の検証。** PR #174の最新mainとの差分とqueuedのCI結果が未解決。

P1以下の順序・完了条件は正式ロードマップを参照する。PR #179の未マージ提案でmain上の優先順位を置き換えない。

## 現在の状態

- **P0-1 A041 Variant ID不一致時のフォールバック禁止**：中核コード修正はPR #183、実購入経路のcart/add.js POST禁止テストはPR #184でmainへ統合済み。
- PR #183 merge commit: `2965d95434649ea59ddc15ed958016adb54c88d4`。PR #184 merge commit: `276487d60eacd0402bf01ed00461e9217c3c96ea`。
- PR #184最終head `07bef8427db6478002966ac7a6df6f9514a9c540` のRun #1266（run ID `48538427732`）はValidate success、Chromium E2E success、Package Extension skipped。
- PR #184 merge後のmain Run #1267（run ID `48538774885`）はValidate success（62 steps）、Chromium E2E success（11 steps）、Package Extension success（6 steps）。Artifact `Mellojoy-Quick-Purchase-0.1.5`（137,686 bytes、artifact ID `16402386876`）を生成。
- PR #183で `extension/product-identity-utils.js` と `extension/product-json-collection-utils.js` の不一致時フォールバックを削除。登録済み／学習済みVariant ID不一致は `variant-id-mismatch` で停止し、SKU・option・単一Variantへの再照合をしない。
- PR #184で `scripts/test-batch-communication.mjs` にA041の実購入経路モック統合テストを追加。単一Variant・SKU一致・学習ID不一致でも処理が停止し、`cart/add.js` POSTが0件であることを検証。
- 公式商品ページのURLのvariant queryには `50556280537328` が含まれる。ただしProduct JSONのVariant配列は独立取得・照合できていないため、登録Variant IDの確定根拠にはしない。PR #156は古いbaseかつChromium E2E失敗のため、完了根拠として扱わない。
- **ユーザー作業待ち**：A041の公式Product JSON全Variant IDを確認する。公式JSONを照合するまでカタログを変更せず、A041は `status: 未確認` / `enabledForPurchase: false` を維持する。

## 作業・変更のガードレール

- 専用ブランチとPRを使用する。ユーザーの明示承認なしにマージしない。
- 商品台帳、画像、既存review-uploadデータ、ローカルデータを保護する。
- Variant ID不一致・曖昧さがあれば停止する。
- 自動化はCheckoutページへの遷移まで。注文確定・決済は自動化しない。
- 購入フローのテストはモックのみ。実サイトのカート追加・Checkout・注文・決済通信は禁止。
- テスト未実施、CI未実行、ログ未取得を成功扱いしない。
