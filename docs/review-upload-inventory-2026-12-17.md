# review-upload データ棚卸し — 2026-12-17

## 公開リポジトリで追跡中のデータ

- Repository visibility: Public
- Tracked files under `review-upload/`: 35
- Total tracked size: 52,570,311 bytes（約50.13 MiB）
- Breakdown:
  - Full Backup JSON: 7
  - Performance JSON: 8
  - Performance CSV: 10
  - Product JSON snapshots / catalog audit JSON・CSV: 9
  - README: 1

これらは商品情報だけでなく、ユーザー環境の候補・優先枠・購入セッション・通信計測・診断情報を含み得る。今後の実利用ログやFull BackupをPublic repositoryへ追加しない。

## 限定パターンスキャン

2026-12-17時点で、現在追跡されている35ファイルの内容を対象に限定的なパターンスキャンを実施した。

| 対象 | Checkout URL | Discord Webhook URL | Bearer token | Email形式 |
|---|---:|---:|---:|---:|
| Full Backup 7件 | 2件（12/10 backup） | 0 | 0 | 0 |
| Performance JSON 8件 | 0 | 0 | 0 | 0 |
| Performance CSV 10件 | 0 | 0 | 0 | 0 |
| Product JSON / catalog audit 9件 | 0 | 0 | 0 | 0 |

- 2件のCheckout URLは `review-upload/mellojoy-full-backup-2026-12-10T03-25-36-871Z.json` に含まれる。実値は転載しない。
- Cookie / Authorization系の代表的な文字列も限定スキャンでは検出されなかった。
- URLの有効性・失効状態は未確認。公開済みURLは漏えいしたものとして扱い、必要に応じて発行元で無効化する。
- このスキャンは限定的なパターン検査であり、全種類の秘密情報・個人情報・Git履歴を網羅するものではない。GitHub Secret Scanningの結果も未取得。

## 重複ファイル

次の2ファイルはGit blob SHAが同一で、内容が完全一致する。

- `mellojoy-performance-2026-12-10T03-25-28-136Z.csv`
- `mellojoy-performance-2026-12-10T03-25-30-950Z.csv`

同一データの別名保存と判断できるが、ユーザーの元データ保全を優先し、この監査では削除しない。

## Git履歴と対応方針

- `.gitignore` は `/review-upload/*` を除外し、READMEのみを例外にしている。ただし、既に追跡された35ファイルはignoreだけでは非公開にならない。
- 現在のファイルを削除しても過去commitには残る。公開履歴から完全に除くにはGit履歴rewriteとforce pushが必要。
- 履歴rewriteは既存clone・branch・PRへ影響する。RepositoryをPrivateへ変更することも公開範囲の変更である。
- 既存backupの削除・追跡解除・履歴rewrite・visibility変更は、明示承認前には実施しない。
- 今後はraw backup / performance exportをprivate storageまたはローカルに保存し、Public repositoryには匿名化済み集計と再現fixtureのみ追加する。
