# AI shared handoff

最終更新: 2026-12-10  
対象リポジトリ: `v3n1l/Mellojoy-Quick-Purchase`

このファイルを現在状態の引き継ぎ情報の正本とする。役割・標準手順は `docs/ai-collaboration-protocol.md`、過去の作業履歴は追記専用の `docs/ai-progress-log.md`、正式な優先順位・依存関係は最新mainの `docs/improvement-roadmap.md` を参照する。PR本文は概要・状態・本共有記録への案内に限定する。PR・CI状態は作業開始時にGitHubで再確認すること。

## 監査基準と現在位置

- 最新main: `a7cafca06a00032f7123de87cf833031a353a0de`（確認時点）。
- 共有文書はPR #181のheadブランチで更新中。PR #181はDraft / Open / 未マージのため、これらの文書はmainには未反映。
- PR #181の確認済みCI: head `175b100cd6655465f365ba03b2bec75ddfac0d2b` のActions Run #1254（run ID `48535259097`）はValidate success、Chromium E2E success、Package Extension skipped。skipは成功として数えない。Run #1254はこのheadに対する確認結果。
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

## 次の作業候補（Codex提案・未承認）

- ChatGPTの独立監査候補: 正式ロードマップ先頭のP0-1について、最新mainのVariant照合経路とPR #156の実差分・Chromium E2E失敗を照合し、未完了項目と安全に着手できる範囲を判断する。
- PR #156が古いbaseで失敗中のため、P0-1を「テスト追加済み」「完了」とは扱わない。公式の商品情報未確認のままカタログIDを変更する作業も候補にしない。
- これはCodexの提案に限る。ChatGPTがロードマップ・依存関係・差分・CIを独立監査し、ユーザーが具体的な指示をCodexへ渡すまで、次の実装タスクは承認済みではない。

## 作業・変更のガードレール

- 専用ブランチとPRを使用する。ユーザーの明示承認なしにマージしない。
- 商品台帳、画像、既存review-uploadデータ、ローカルデータを保護する。
- Variant ID不一致・曖昧さがあれば停止する。
- 自動化はCheckoutページへの遷移まで。注文確定・決済は自動化しない。
- 購入フローのテストはモックのみ。実サイトのカート追加・Checkout・注文・決済通信は禁止。
- テスト未実施、CI未実行、ログ未取得を成功扱いしない。
