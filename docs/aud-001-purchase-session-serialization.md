# AUD-001: purchaseSession更新の直列化・世代ガード

## 目的

Checkout到達、順番待ち、タイムアウト、手動結果記録、リセット、商品検知・カート照合の更新が競合しても、古い状態や別セッションのイベントで最新状態を上書きしない。

## 実装

- `extension/purchase-session-utils.js` に共通の直列トランザクション実行器を追加。
- Service Workerの購入セッション更新を同じ `purchaseSessionCoordinator` に集約。
- 各更新はキュー内で最新の `purchaseSession` と `purchaseSessionGeneration` を読み直してから同期的な更新関数を実行する。
- コミット時に `revision` を単調増加させる。
- 更新関数内で非同期処理を許可しない。通信・通知などを状態更新関数へ持ち込まないため、状態更新の読み取り〜保存区間を短く保つ。
- 新しい購入セッションにはUUID形式の `sessionId` と増加する `generation` を付与する。
- 商品ページ・カート・CheckoutのContent Scriptメッセージ、Checkout進捗通知、手動結果記録に `sessionId` を伝播する。
- 古い `sessionId` / generation、許可されないstatus、終了済みセッションへの更新を拒否する。
- CheckoutのタイムアウトAlarm名にセッションIDを含め、前セッションの遅延Alarmが新セッションを停止しないようにする。
- Checkout進捗は観測時刻の逆転、順番待ち通過後の再待機、未確認の到達前のreadyを拒否する。
- 手動結果記録・セッションリセットは拡張機能のUIからのメッセージだけを受け付け、表示中のセッションIDを固定して更新する。
- `scripts/validate.mjs` に競合・世代・連続更新のテストを追加し、CIで新ユーティリティの構文検査を行う。

## 更新経路

| 更新元 | キュー | ガード |
|---|---|---|
| 商品検知によるセッション開始 | 共通Coordinator | idle / opening-product、tabId、sessionId |
| 商品ページ通信失敗 | 共通Coordinator | 作成したsessionId、adding-to-cart |
| カート内容検証 | 共通Coordinator | sessionId、tabId、adding-to-cart / checking-cart |
| Checkout遷移要求・fallback | 共通Coordinator | sessionId、Checkout進行中status |
| Checkout進捗 | 共通Coordinator | sessionId、sender tab / route、status、observedAt |
| webNavigation計測 | 共通Coordinator | tabId、Checkout要求時刻、status |
| Checkoutタイムアウト | 共通Coordinator | Alarmに埋め込まれたsessionId、checkout-opening |
| 購入結果（停止・Checkout-ready等） | 共通Coordinator | sessionId、tabId、許可status |
| 手動完了・失敗記録 | 共通Coordinator | UI送信元、sessionId、checkout-ready |
| 手動リセット | 共通Coordinator | UI送信元、sessionId、リセット可能status |

## テスト

- Checkout到達が先に確定した後のタイムアウトを拒否する。
- タイムアウトが先に確定した後の遅延Checkout到達を拒否する。
- Checkout-ready後の遅延queue-waitingを拒否する。
- 手動完了後の遅延自動イベントを拒否する。
- 旧sessionId / generationからの更新を拒否する。
- 50件の同時更新で更新欠落がなくrevisionが50増加する。
- 非同期mutation callbackを拒否し、キュー内に外部処理が入り込まないことを確認する。
- 既存のvalidate・全オフラインテスト・Chromium E2Eを回帰実行する。

## 保護する条件

- 商品カタログ、商品画像ライブラリ、ローカル候補、希望商品枠、既存設定を変更・初期化しない。
- Product JSON / Variant ID / available=true / カート全体の照合条件を緩和しない。
- 監視ポーリング間隔を短縮しない。
- 待機列・CAPTCHA・Bot対策・アクセス制限を回避しない。
- カート追加の再送を追加しない。
- 注文確定・決済は自動化せず、Checkout画面で停止する。

## 受け入れ条件

- [ ] すべての実行時purchaseSession更新が共通Coordinatorを通る。
- [ ] 競合・古いイベント・手動結果・リセットのテストが成功する。
- [ ] validateとChromium E2Eが成功する。
- [ ] CI成功後にSquash Mergeし、mainのCIと配布成果物を確認する。
- [ ] ユーザー更新後もローカル商品データ・画像・設定が保持される。
