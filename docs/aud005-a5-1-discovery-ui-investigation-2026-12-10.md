# AUD-005 A5-1 発見候補UIの現状調査（2026-12-10）

## 調査範囲と基準

- 対象: `v3n1l/Mellojoy-Quick-Purchase` の `main`、調査基準コミット `a7cafca06a00032f7123de87cf833031a353a0de`。
- 方法: GitHub上のソース、Manifest、既存ドキュメントとテストを静的に確認。実ブラウザー操作・購入操作は行っていない。今回コード・Storage・カタログ・画像・ログに変更なし。
- 既存の [AUD-005責務境界マップ](aud005-responsibility-map.md) はA5-1を次の小分け順の先頭に挙げていた。本書はその調査結果を具体化する。
- この調査は呼び出しグラフの完全な動的トレースではない。条件付き処理・Chrome runtimeの実挙動・実利用時の競合は、追加の回帰テストで確認する。

## 1. 現状の依存関係図

```mermaid
flowchart LR
  DOM["公式ページ DOM / Shopify page state"] --> COL["dom-product-collector.js"]
  COL --> CS["content.js: scan / page state"]
  CS --> AGG["detection-aggregation-utils.js"]
  AGG --> DIS["detection-dispatch-utils.js"]
  DIS -->|"PRODUCT_DETECTIONS + items"| BG["background.js: handleDetections"]
  BG -->|"discoveredProducts 更新"| ST[("chrome.storage.local")]
  BG -->|"通知・ログ・性能計測"| FX["Chrome notifications / Discord / logs"]
  ST -->|"refreshPopup read"| POP["popup.js: refreshPopup"]
  DU["discovery-utils.js"] --> POP
  TU["thumbnail-utils.js"] --> POP
  HTML["popup.html script order"] -->|"utils before popup.js"| POP
  POP -->|"discoveredList DOM"| USER["利用者が照合・手動選択"]
  USER -->|"hold / ignore / delete / link / register"| POP
  POP -->|"discoveredProducts, deletedDiscoveries"| ST
  POP -->|"candidates / productSeries / imageLibrary"| ST
  ST -->|"candidates + prioritySlots + variantMappings"| BG
  BG -->|"background-detection-decision-utils.js"| DEC["希望枠に一致する登録商品のみ判断"]
  DEC -->|"購入開始メッセージ（条件成立時）"| CS
  CS -->|"Product JSON・Variant・在庫確認、カートPOST"| SHOP["公式商品 / カート"]
```

発見候補UIの直接データ経路はBackgroundが保存する `discoveredProducts` をPopupが読み、手動判断後にPopupが更新する経路である。検知メッセージは同時にBackgroundの商品検知判断へ渡る。購入候補の判定根拠は `candidates`・`prioritySlots`・`variantMappings` 側であり、新規発見候補を自動的に希望枠へ登録する実装は確認できなかった。新規登録Candidateは `enabledForPurchase: false` で保存される。

## 2. ファイル・関数別の責務

| ファイル | 関数・範囲 | 現状の責務 / 境界 |
|---|---|---|
| [popup.html](../extension/popup.html) | `#discoveryKeywords`, `#discoveredList` とスクリプト列 | 発見キーワード・候補UIのホスト。Popupユーティリティの後に `popup.js` を読む。画像/シリーズ機能も同一Popupに同居。 |
| [popup.js](../extension/popup.js) | `refreshPopup()` | 複数Storageキーを一括読込し、カタログと発見候補を組み立てる。カタログURL重複を除外した結果を描画前にStorageへ書き戻す副作用も持つ。 |
| [popup.js](../extension/popup.js) | `renderDiscoveredProducts` 相当の描画ブロック（候補描画ループ） | 最大40件のカード、画像、検知状態・一致キーワード・URL/コード/名前の照合警告、検索・シリーズ登録フォームをDOM生成する。描画とイベント登録が一つの大きな手続きにある。 |
| [popup.js](../extension/popup.js) | `discoveryKey(item)` | `code + "|" + url` を候補識別キーとして組み立てる。 |
| [popup.js](../extension/popup.js) | `updateDiscoveryResolution(item, resolution)` | `discoveredProducts` の一致項目にresolution/resolvedAtを加えて保存し再描画。 |
| [popup.js](../extension/popup.js) | `markDiscoveryRegistered(discoveries, item, resolution)` | 候補を一覧から外し、`deletedDiscoveries` に最大500件のtombstoneを保存。現実装では引数 `resolution` は書込値に使われない。 |
| [popup.js](../extension/popup.js) | `saveDiscoveryKeywords` handler | キーワード正規化・重複排除（正規化値で一意）・1文字語の除外後、`discoveryKeywords` を保存する。 |
| [discovery-utils.js](../extension/discovery-utils.js) | `matchKeywords`, `normalizeProductUrl`, `assessCatalogCandidate`, `removeCatalogDuplicates` | 文字列/URLの正規化と照合の純粋処理。既存商品と自動除外するのは公式Product URL完全一致のみ。コード衝突・名前一致は警告情報として残す。 |
| [thumbnail-utils.js](../extension/thumbnail-utils.js) | `isOfficialImageUrl`, `applyManual`, `pruneAssignedImages` | 候補画像URLの許可判定・手動割当・割当済み画像整理。UIの画像適用選択から利用。 |
| [background.js](../extension/background.js) | `handleDetections(message, sender)` | 監視・送信元条件を確認し検知判断を行う。同じ検知配列から未登録候補を作成/更新し、`discoveredProducts` を最大200件保存。新候補時はDiscordイベント通知も試みる。 |
| [background-detection-decision-utils.js](../extension/background-detection-decision-utils.js) | `decideDetectionAction` | 登録候補・希望枠・Variant mapping・セッション等から購入開始/検知のみ等の判断を行う。Popup発見カードの表示判断とは独立した購入側境界。 |
| [content.js](../extension/content.js) | scan / 検知dispatch接続 | DOM収集・ページ状態を統合しruntime message送信。Content Scriptには購入開始・商品/Variant確認・カート操作の機能もあるが、候補カードのUIは持たない。 |
| [manifest.json](../extension/manifest.json) | `content_scripts` | Background Service Worker登録、Popupはactionから指定。ISOLATED/document_idleグループ内で各依存JSを列挙順にロードし、`content.js` を最後に置く。Popupスクリプト順はpopup.html側で制御。 |
| [test-discovery-utils.mjs](../scripts/test-discovery-utils.mjs) | Discovery utility tests | 正規化、キーワード、URL/コード/名前照合、重複判定のユニット検証。UIイベントとStorage副作用のテストではない。 |

### 主要な操作

- **既存商品へ統合:** 明示選択した既存候補へ `productUrl` / `productTitle` を空の場合だけ補い、検出画像を選んだ場合はCandidate画像へ適用。画像ライブラリ整理、発見候補除去、削除tombstoneを同一 `storage.local.set` に含める。
- **単品/シリーズ/Variant登録:** URLが公式形式であること、コード形式、衝突、名前類似、親シリーズ条件などを画面イベントで検証。親シリーズ登録は `productSeries` を更新。商品登録は新Candidateを追加し、選択画像が許可URLなら初期画像を設定する。新Candidateは購入無効で作る。続いて候補履歴を除去・tombstone化する。
- **保留/対象外:** `discoveredProducts` のresolutionを更新。対象外ではconfirmを表示。
- **履歴から削除:** 確認後に候補配列から削除し、再表示抑止用 `deletedDiscoveries` にキー追加（最大500件）。
- **描画時整理:** `refreshPopup` がStorageから読んだ候補についてURL一致重複を除いた時、差があればそのまま保存する。

## 3. Storage・状態管理・副作用一覧

| Key / 外部操作 | 読み書き主体 | 内容・副作用 |
|---|---|---|
| `discoveredProducts` | Background write、Popup read/write | 検出商品情報、状態、キーワード一致、firstSeenAt/lastSeenAt等。Popupの保留/対象外/削除/登録/統合で状態・配列を変更。描画中にもURL重複整理結果を保存する。 |
| `deletedDiscoveries` | Popup read/write、Background read | `code|url` 抑止キーの配列。削除・登録・統合後に追加し、直近500件に切り詰める。Backgroundは再検知時の再追加抑止に利用。 |
| `discoveryKeywords` | Popup read/write、Background read | ユーザー指定キーワード。Backgroundはコード未確認の商品を候補化する条件に利用。 |
| `candidates` | Popup read/write、Background read/write | 登録済み購入対象カタログ。統合でURL/titleや任意の手動画像を補完。新規商品は `enabledForPurchase:false` で追加。Backgroundは検知後に画像/Variant名を補完する場合がある。 |
| `productSeries` | Popup read/write | シリーズ親登録・管理。登録と新規Candidate追加は別Storage書込となる場合がある。 |
| `imageLibrary` | Popup read/write | Candidateへ検出画像を適用した時の割当整理。カタログ画像資産を保護する必要がある。 |
| `prioritySlots`, `variantMappings`, `purchaseSession` | Popup refresh read、Background/Content Script購入経路 | 発見カード表示は読み取りのみ。発見候補登録イベントではこれらを直接変更しないことを確認。新Candidateの購入ON化は別操作/別機能の対象。 |
| Discord / Chrome通知 / communication/performance logs | Background | 新候補検知イベント等。Popupの表示操作とは別タイミングで発生し、UI分離の対象に混ぜるべきでない。 |

Storage key/schemaは既存のものを維持する前提。配列をread-modify-writeするため、Popupが開いたままBackgroundの新しい検知が入る場合、古い読み取り値を書き戻す競合を静的には否定できない。実際に失われる条件・頻度は未確認であり、現状のリスク仮説として回帰テスト対象にする。

## 4. 購入処理への接続・副作用

1. **同じ検知メッセージの分岐:** Backgroundは `PRODUCT_DETECTIONS` を検知判断キューへ入れ、`handleDetections` 内で購入判断を実行した後、発見候補の更新処理も行う。候補UIへ出る処理と購入判断は入口データを共有する。
2. **自動購入へ直結しない根拠:** 判断ユーティリティへ渡るのは登録済み `candidates`・`prioritySlots`・`variantMappings` 等。発見候補は自動でpriority slotへ入らず、新規登録Candidateも購入無効で作る。UI文言も手動確認・明示選択を要求する。
3. **既存商品統合の間接影響:** 統合操作は既存Candidateの空の `productUrl` / `productTitle` を埋め、任意で画像を更新する。これらの値が今後の同じCandidate購入照合へ使われる可能性があるため、統合処理を純粋描画へ移す際に購入ロジックと一緒に移動/再解釈しない。
4. **購入ロジックの保護境界:** `purchaseSession`、`prioritySlots`、`variantMappings`、購入Network、カートPOST、Checkout遷移、カタログの既存Variant情報をこのUI分割PRで変更しない。購入経路は本A5-1調査の実装範囲外。

## 5. Manifest・読み込み順

- Manifest V3のBackgroundは `background.js` Service Worker。
- `popup.html` はaction popupであり、HTML末尾に `thumbnail-utils.js`、`discovery-utils.js` 等を先に置き、最後に `popup.js` をロードする。
- そのためPopup側で新しい発見候補View関数モジュールを追加する場合、依存するutilityより後、`popup.js` より前へscriptを挿入し、manifest testで存在・順序を検証する必要がある。
- Content Script群は `document_idle` / ISOLATEDに `purchase-network-utils.js`, `monitor-network-utils.js`, page/product/detection utils, DOM modulesを順に読み、`content.js` を最後に読む。別の `document_start` MAIN-world `page-bridge.js` とISOLATED `checkout-progress.js` は独立グループ。
- Popup発見候補UIをContent Scriptへ移す設計上の根拠は見当たらない。DOM収集・検知を担うContent Scriptと、拡張Popupのユーザー編集UIの実行コンテキストは分離されている。

## 6. 既存テストと不足している回帰テスト

**既存で確認できたもの:** `test-discovery-utils.mjs`（utility判定）、`test-popup-state-utils.mjs`（Popupの状態変換等）、`test-popup-communication-ui.mjs`、`test-popup-series-ui.mjs`、`test-popup-image-library-ui.mjs`、`test-manifest-dependencies.mjs`（Popup/Content/Background参照先・読み込み順を静的に確認）。package.jsonはこれらの一部をscriptとして公開。既存[AUD-005責務マップ](aud005-responsibility-map.md)と[改善ロードマップ](improvement-roadmap.md)ではユーティリティ分離後のValidate/E2E実績が記載されるが、本調査では再実行していない。

**発見候補UIについて不足しているもの:**

- popup.jsの実DOM fixtureで、検知状態、複数一致、コード衝突、URL未確認、空/長い候補一覧、URL/名称の安全な表示が期待通りになる。
- 「保留」「対象外」「削除」「既存へ統合」「単品登録」「シリーズ親登録」「Variant登録」それぞれのイベントから、更新対象のStorage keyと値が意図どおりである。購入関連keyへ書込がない。
- 削除/登録/統合の `deletedDiscoveries` tombstone生成・上限500・同じキー再検知抑止、およびresolutionの保持・更新。
- UI初期化/再描画だけではデータを書き換えないこと、URL重複整理時に意図しない他候補やメタデータを失わないこと。
- Background検知がPopupの描画前後に起きた場合のStorage read-modify-write競合で新規候補を消さないこと。
- 既存商品へ統合した時、空欄だけを補完し、既存URL・Variant ID・手動画像を上書きしないこと。画像適用のON/OFF両方。
- 新Candidateが `enabledForPurchase:false` であり、prioritySlots/purchaseSession/variantMappingsが変わらない契約。
- Content/Background契約: `PRODUCT_DETECTIONS` payloadから保存される候補属性・コード未確認時のキーワード条件・URL完全一致重複・tombstone抑止・上限200、検知判断と候補保存の順序。
- Popupの追加scriptがManifest/PHPではなくpopup.html内で意図した順にロードされ、従来のPopup機能/Chromium E2Eを保つ。
- 実ブラウザー、Chrome Storage競合、実通知の到達など、静的/fixtureテストでは証明できないものは別の実機確認として明記する。

## 7. リスクと問題点（確認事実と未確認事項を分離）

### コードから確認できたこと

- `popup.js` は約81.6 KBで、カタログ、バックアップ、画像、シリーズ等を含む。発見候補UIも同じ大きなファイルの描画とハンドラに含まれる。
- `refreshPopup()` は読込後の候補重複整理でStorageへ書き戻す。表示更新が読み取り専用ではない。
- 発見候補の配列操作とCandidate/Series/ImageLibrary操作は複数の `storage.local.get/set` をまたぐ。
- `markDiscoveryRegistered` の `resolution` 引数は使用されない。
- 既存でDiscovery utilityのテストはあるが、候補カードのStorage副作用を直接扱う専用UIテストはtree上で確認できなかった。

### 追加調査/テストなしに断定できないこと

- Storage競合により本番で候補が失われた事実は確認していない。
- Chromeの画面ライフサイクルと再描画タイミングを含む実機挙動は確認していない。
- 購入判定が特定の商品候補UI操作によって誤作動した事実はない。購入ロジックに変更を入れず、境界テストで不変性を確認する必要がある。
- PR #174の統合・検証状態などロードマップ記載の進行状況を本調査で追跡検証していない。

## 8. 責務分離の推奨順序

1. **ViewModel/純粋表示データ生成だけを先に抽出。** 候補の並び・上限・照合ラベル・警告文と、描画に必要な状態を入力から返す関数にする。Storage・DOM・Chrome APIを渡さない。
2. **カードDOM描画をPopup専用UI moduleへ抽出。** まず描画のみ。既存のPopupから明示callbackを受け取り、副作用実装はpopup.js側に残す。イベント名とpayloadは変えない。
3. **ユーザー操作handlerを独立して整理。** 手動登録/統合/保留/無視/削除のStorage orchestrationを既存のpopup.js側に維持しつつ、関数単位で契約化。差分ごとにstorage key allowlistテストを追加する。
4. **別PRでBackground候補蓄積を検討。** `handleDetections` は購入判断と同じ関数にあるため、この段階では切り離さない。独立させるなら検知payloadから候補保存までを対象とし、判断/セッション/購入処理の実行順を変えない。
5. 各段階の後に専用テスト、既存Validate、Manifest依存関係、Chromium E2E、差分レビューを通し、次段階へ進む。

## 9. 次の実装PRの具体的な計画

**PR名案:** `refactor(popup): extract discovery candidate rendering`

**許容する初回差分:**

1. `popup-discovery-ui.js` のようなPopup専用モジュールを追加し、純粋な行データ生成と候補カードDOM描画のみ移す。
2. popup.htmlで `discovery-utils.js` / `thumbnail-utils.js` の後、`popup.js` の前にロードし、`test-manifest-dependencies.mjs` に参照先・順序を追加。
3. `popup.js` の `refreshPopup` はStorage読込・重複整理・既存書戻し・操作callbackを保持し、描画モジュールにデータを渡す。
4. 書込コード、Storage key/schema、Backgroundの候補蓄積、検知message、purchase decision/session/network、catalog.json、画像資産、ログは移動・変更しない。
5. 専用fixtureテストを追加: 候補表示/警告/複数一致、操作callbackの引数、Storage read-onlyの描画契約、既存購入関連keyを変更しないこと。handlerを別モジュール化する場合は操作別のkey allowlistとread-modify-write fixtureも追加。
6. 既存の `test-discovery-utils`, `test-manifest-dependencies`, Popup系tests, `npm run validate`, `npm run test:e2e` を含め、差分レビューで購入ロジックと既存データ資産に差分がないことを確認する。未実行は成功扱いにしない。

**受け入れ条件:** Popupの候補表示コードだけが分離され、表示結果・手動操作のpayload・Storage schema/更新意味・購入安全条件が同等。候補登録だけで希望枠に入らず、自動購入開始もしない。カタログ・画像・Variant mapping・ログは保持。レビュー後にマージ判断する。

---

## 参照

- [責務境界マップ](aud005-responsibility-map.md)
- [統合改善ロードマップ](improvement-roadmap.md)
- [manifest.json](../extension/manifest.json)
- [popup.html](../extension/popup.html)
- [popup.js](../extension/popup.js)
- [background.js](../extension/background.js)
- [content.js](../extension/content.js)
- [discovery-utils.js](../extension/discovery-utils.js)
- [test-discovery-utils.mjs](../scripts/test-discovery-utils.mjs)
- [test-manifest-dependencies.mjs](../scripts/test-manifest-dependencies.mjs)
