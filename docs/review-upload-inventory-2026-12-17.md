# review-uploadデータ棚卸し — 2026-12-17

## 現在追跡されているファイル

- 対象: `review-upload/`
- ファイル数: 35
- 合計サイズ: 52,570,311 bytes（約50.13 MiB）
- 内訳:
  - Full Backup JSON: 7
  - Performance JSON: 8\n  - Performance CSV: 10
  - Product JSON snapshots / catalog audit JSON / CSV: 9
  - README: 1

このディレクトリはpublic repositoryに含まれている。内容は商品情報だけでなく、拡張機能の設定・実行時刻・通信計測・購入セッションの診断情報を含み得る。今後の実利用ログやFull Backupをpublic repoへ追加しないこと。

## 限定パターンスキャン

2026-12-17時点の35ファイルを対象に、Checkout URL、Discord Webhook URL、Bearer token、email形式、代表的なauth-token keyを走査した。

| 対象 | Checkout URL | Webhook URL | Bearer token | Email形式 |
|---|---:|---:|---:|---:|
| Full Backup 7件 | 2件（12/10 backup） | 0 | 0 | 0 |
| Performance JSON 8件 | 0 | 0 | 0 | 0 |
| Performance CSV 10件 | 0 | 0 | 0 | 0 |
| Product JSON / catalog audit 9件 | 0 | 0 | 0 | 0 |

Checkout URLの実値はここに転載しない。検出された2件は `review-upload/mellojoy-full-backup-2026-12-10T03-25-36-871Z.json` に含まれる。公開リポジトリ上のCheckout URLは第三者がアクセスできる可能性があるため、対象linkの失効・有効期限を確認する必要がある。

このスキャンは正規表現による限定チェックであり、全種類の秘密情報・個人情報・Git履歴を網羅するものではない。GitHub Secret Scanningの結果はこの監査では取得していない。

## 重複

次の2ファイルはGit blob SHAが同一で、内容が完全一致する。

- `mellojoy-performance-2026-12-10T03-25-28-136Z.csv`
- `mellojoy-performance-2026-12-10T03-25-30-950Z.csv`

元データの取り違えや別名保存の可能性があるため、この監査では削除していない。利用者のバックアップ確認後に片方を整理する。

## Git履歴と今後の対応

- `.gitignore`は`/review-upload/*`を除外し、READMEだけを例外としている。今後の新規raw dataは通常のGit追加対象にならない。
- 既に追跡された35ファイルは、`.gitignore`追加だけでは削除されない。
- 現行ファイルを削除しても過去commitには残る。Checkout URLを完全に公開履歴から除くには、Git履歴rewrite（filter-repo等）とforce pushが必要になる。
- 履歴rewriteは既存clone・branch・PRへ影響し、ユーザーのraw backupを破壊し得るため、明示承認なしには実行しない。
- repositoryをprivateへ変更することも公開範囲の変更であり、所有者の判断を要する。
- 今後はraw backup / performance exportをprivate storageまたはローカル保存とし、public repoには匿名化済みの集計・再現fixtureのみ追加する。
