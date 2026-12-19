# EDINET 有報の照合用データ

Python 3.10 以上の標準ライブラリで、有価証券報告書1件の提出会社データを確認する。サイトへの書き込みは行わない。リポジトリのルートから実行する。

```sh
python3 pipelines/edinet/extract.py /path/to/report.zip
python3 -m unittest discover -s pipelines/edinet
```

ZIP は EDINET の「CSV」または書類取得 API v2 の `type=5`。環境変数 `EDINET_API_KEY` を設定した環境では、書類 ID を指定して直接取得できる。キーをリポジトリやブラウザー用のコードに含めない。

```sh
python3 pipelines/edinet/extract.py --doc-id S100XXXX
```

## 照合手順

1. `docId` と `csv` を記録し、`draft` の社名、証券コード、決算期が対象と一致することを確認する。訂正報告書や取り下げの有無も確認する。
2. PDF「従業員の状況」の提出会社欄と突き合わせる。平均年間給与は円単位。平均年齢・勤続年数の月は12で割り、年単位で小数第1位に丸める。従業員は臨時雇用人員を含めない。
3. `change` は初期値を `null` とし、有報に掲載された前年比だけをパーセント表示の数値で記録する。2026年3月期以降、持株会社の有報には主要子会社の平均給与も載ることがある。提出会社と混ぜない。人員移管など平均に影響する事情は `note` に追記する。
4. 公開用に `id`、`sector`、安定した原典PDFの `source`、PDF先頭から数えた1始まりの `page` を付け、社名表記を整える。利用条件に従って出典と加工者を明記する。

## 対象と制限

`XBRL_TO_CSV/jpcrp030000-asr-*.csv` が1件あるZIPを想定。UTF-16LEのタブ区切りを読み、`jpcrp_cor` の標準要素と `CurrentYearInstant_NonConsolidatedMember` のみを採用する。識別情報は `jpdei_cor` の `FilingDateInstant` から取得する。タグの欠損や値の競合、単位違いでは処理を停止する。個社拡張タグ、他のコンテキスト、訂正報告書の自動反映には未対応。テストは合成ZIPと通信モックを使う。運用前に実際のZIPと原典を照合すること。

- [EDINET API 仕様書](https://disclosure2dl.edinet-fsa.go.jp/guide/static/disclosure/download/ESE140206.pdf)
- [書類閲覧操作ガイド](https://disclosure2dl.edinet-fsa.go.jp/guide/static/disclosure/download/ESE140133.pdf)
- [報告書インスタンス作成ガイドライン](https://www.fsa.go.jp/search/20251111/2b-1_InstanceGuide.pdf)
- [金融庁の人的資本開示に関する制度見直し](https://www.fsa.go.jp/news/r7/shouken/20260220/20260220.html)
