# Official Product JSON coverage audit — 2026-12-13

更新: 2026-12-13 11:28 JST  
対象: canonical catalog 113 records / purchasable leaf 102 records  
取得時刻: 2026-12-13T02:28:28.920Z

## 結果

| 指標 | 件数 |
|---|---:|
| 公開Product JSONで取得した商品 | 4 |
| 取得したVariant | 4 |
| 商品コードとVariantを一意照合できた商品 | 4 |
| 登録Variant IDも一致 | 4 |
| 現在available=true | 0 |
| 現在available=false | 4 |
| カタログ登録URL | 16 |
| 登録URLのProduct JSON GET成功 | 4 |
| 登録URLのHTTP 404 | 12 |
| 公式URL未登録 | 86 |
| 取得した公開ソース内でコード一致なし | 98 |

公開一覧のページネーションは終了まで確認した。ただし、公開一覧だけで全102候補が掲載・公開されていると証明できないため、strict auditには collectionComplete=false を渡した。98件は「今回取得した公開ソースで未発見」であり、「未公開」「販売終了」とは断定しない。

## 一意照合できた商品

| コード | 公式商品名 | Variant ID | 登録ID一致 | 取得時available |
|---|---|---:|---|---|
| D002 | Mellojoy - Melloyaスターウィッシュツリー ぬいぐるみブリスターパック | 51281641570544 | yes | false |
| Z094 | Mellojoy - ムースクリーム-クリスマスジンジャーブレッドシリーズ | 51244933808368 | yes | false |
| Z095-1 | Mellojoy - もちもちもち - クリスマスイブの大変身！ | 51245492535536 | yes | false |
| Z095-2 | Mellojoy - もちもちもち - クリスマス ストッキングのクリームわん | 51245719388400 | yes | false |

4件ともVariant IDは既存カタログ登録値と一致している。今回新たに確定できたVariant mappingはない。4件とも取得時点で売り切れのため、現時点の在庫を購入可能とは扱わない。

## URL・検索結果の確認

### 登録済み公式URL 16件

HTTP 404だったコード:
A037, A039, A040, A042, A043, B002, Z002, Z072-12, Z087-1, Z087-2, Z089-1, Z089-2

HTTP 200だったコード:
D002, Z094, Z095-1, Z095-2

### 公式検索で見つかったHandle候補

A035の候補Handle 2件、A036、A041、Z002-1、Z079-3、Z001-1の候補Handleを公式Product .js endpointで確認したが、すべてHTTP 404。検索エンジンの古い商品ページ結果だけではmappingを追加しない。

Shopify predictive search endpointは12コードのprobeすべてHTTP 417となり、商品候補を取得できなかった。これは検索APIが今回の取得方法を受け付けなかった結果であり、商品が存在しない証拠ではない。

## 厳格監査の判定

| 判定 | 件数 | 主な理由 |
|---|---:|---|
| 進行可能 | 0 | 現在在庫を含む証拠が不足 |
| 要確認 | 96 | Product JSON未取得・Handle/URL/Variant根拠不足 |
| 停止 | 6 | 売り切れ4件、商品コード不一致2件 |

停止6件:
- D002, Z094, Z095-1, Z095-2: 一意照合できたが、取得時 available=false
- Z080-1, Z080-2: 商品名の一部が別コード商品と似ているが、公式商品コードが一致しないため停止

## 取得・安全境界

- /products.json、/collections/all/products.json、/collections/mellojoy/products.json をGETで取得。
- 登録URL・確認済みHandleに対してProduct .js をGET。
- 検索probeはGETのみ。
- カタログ、拡張機能Storage、カート、Checkout、注文、決済、Discordへの書き込みは一切なし。
- 現在在庫は観測値として保存し、仮想在庫テストの available=true と混同しない。

## 全102コードの明細

CI artifact official-product-json-coverage-49056490833-1 に以下を保存:
- official-product-json-coverage.csv — 102コードの商品別結果
- official-product-json-coverage.json — 商品別根拠と集計
- official-product-json-coverage.md — 一覧レポート
- official-product-json-snapshot.json — 取得した公式Product JSON snapshot

Run: https://github.com/v3n1l/Mellojoy-Quick-Purchase/actions/runs/49056490833

## 次の作業

1. 実PCのProduct JSON収集Alarmで、販売サイトのページから発見したHandleを使って再収集する。公開一覧に出ない既存商品を、コード・商品名・ページURLから推測して補完しない。
2. 新しいsnapshotをコード別に再監査し、公式title・Handle・URL・Variant IDの一致根拠が揃ったものだけカタログへ反映する。
3. Z002-1 / Z019-2 など不一致は停止を維持する。
4. 公式情報の補完が完了した範囲で、113-record virtual-inventory Checkout testを再実行し、前回との差分を比較する。


## Runtime Product JSON evidence supplement（2026-12-13 12:00 JST）

以下は11:28の公開一覧・登録URL監査とは別に、12:00台の実機purchase-flow診断から取得した公式Product JSONの補足証拠。公開一覧の集計値（4 products / 96 review / 6 stopped）は11:28時点の監査結果として維持し、この実機イベントを過去の在庫値や11:28の集計へ遡及反映しない。

| コード | 公式Handle | Variant ID | 取得時available | 実機結果 |
|---|---|---:|---|---|
| A032 | `mellojoy-にぎにぎおにぎり-a032-開封後のキャンセルができません-ブラインドボックスのおもちゃ` | `49015389946096` | true | Product JSON照合・カートread-back照合成功、Checkout page到達 |
| Z050-1 | `mellojoy-メロジョイフルーツマーケット-z050-ブラインドボックスのおもちゃ-12歳以上対象` | `49780577403120` | false | `variant-sold-out`で停止 |

- A032は過去Snapshotと今回の実機Product JSONでVariant IDが一致。Product JSON取得は2 requests / retryCount 2 / wall 1,256.6ms。Cart add HTTP 200、1 item、read-back verified=true。Checkout page arrivalは12:00:29.345 JST（Performance event記録12:00:29.559 JST）。
- Z050-1のVariant titleは「【Z050-1】ねっとりヨーグルト-ベイビーバナナ」。同じProduct JSON内のZ050-6（Variant ID `50312032583920`）はavailable=trueだったが、選択Variantを変更せず停止した。
- いずれも取得時点の観測値。availableをcatalogへ固定せず、A032・Z050-1とも購入対象ONへ変更しない。
- この補足は実機ログのProduct JSON診断に基づく追加証拠であり、完全なSnapshotファイルとしてStorageへ保存されたことを意味しない。今後の監査ではsource=runtime-purchase-flowとして区別する。
- 11:55のcollection run完了は4 Handleの取得完了であり、102 leaf全体の情報収集完了ではない。監査はcollectionComplete=falseを維持し、96件は要確認。全体の通信停止条件はglobal completion gateで別途判定する。
