"""Extract an unpublished salary draft from one EDINET annual report."""
import argparse
import csv
from datetime import date
from decimal import Decimal, ROUND_HALF_UP
import http.client
import io
import json
import os
from pathlib import Path
import re
from urllib.parse import urlencode
import zipfile
import zlib

MAX_ARCHIVE = 32 * 1024 * 1024
MAX_CSV = 96 * 1024 * 1024
REPORT = re.compile(r"XBRL_TO_CSV/jpcrp030000-asr-[^/]+\.csv")
CONTEXT = "CurrentYearInstant_NonConsolidatedMember"
SUFFIX = "InformationAboutReportingCompanyInformationAboutEmployees"
FACTS = {
    "jpcrp_cor:AverageAnnualSalary" + SUFFIX: "salary",
    "jpcrp_cor:AverageAgeYears" + SUFFIX: "age",
    "jpcrp_cor:AverageAgeMonths" + SUFFIX: "ageMonths",
    "jpcrp_cor:AverageLengthOfServiceYears" + SUFFIX: "tenure",
    "jpcrp_cor:AverageLengthOfServiceMonths" + SUFFIX: "tenureMonths",
    "jpcrp_cor:NumberOfEmployees": "employees",
}
DEI = {
    "jpdei_cor:FilerNameInJapaneseDEI": "name",
    "jpdei_cor:SecurityCodeDEI": "code",
    "jpdei_cor:CurrentFiscalYearEndDateDEI": "period",
}
HEADINGS = ["要素ID", "項目名", "コンテキストID", "相対年度", "連結・個別",
            "期間・時点", "ユニットID", "単位", "値"]


def download(doc_id):
    """Request one type 5 ZIP. Never forward a key to a redirect or log a URL."""
    if not re.fullmatch(r"S[A-Z0-9]{7}", doc_id):
        raise ValueError("書類IDは S で始まる英大文字と数字の8文字です")
    key = os.getenv("EDINET_API_KEY")
    if not key:
        raise ValueError("環境変数 EDINET_API_KEY が必要です")
    params = urlencode({"type": 5, "Subscription-Key": key})
    conn = http.client.HTTPSConnection("api.edinet-fsa.go.jp", timeout=30)
    try:
        conn.request("GET", f"/api/v2/documents/{doc_id}?{params}")
        with conn.getresponse() as response:
            if response.status != 200:
                raise ValueError(f"書類取得に失敗しました (HTTP {response.status})")
            raw = response.read(MAX_ARCHIVE + 1)
    except (OSError, http.client.HTTPException):
        raise ValueError("EDINETへの接続に失敗しました") from None
    finally:
        conn.close()
    # EDINET may return a JSON error even with HTTP 200.
    if not raw.startswith(b"PK\x03\x04"):
        raise ValueError("CSV ZIPを取得できません。書類ID・APIキー・CSV有無を確認してください")
    return raw


def numeric(key, raw, unit_id, unit):
    if key == "salary":
        if unit_id != "JPY" or unit not in ("円", "JPY", ""):
            raise ValueError("平均年間給与の単位を確認してください")
    elif unit_id != "pure":
        raise ValueError(f"{key} のユニットIDを確認してください")
    if not re.fullmatch(r"[0-9]{1,12}(?:\.[0-9]{1,10})?", raw):
        raise ValueError(f"{key} の値は数値が必要です")
    value = Decimal(raw)
    if key in ("salary", "employees"):
        if not value or value != int(value):
            raise ValueError(f"{key} の値は正の整数が必要です")
        return int(value)
    return value


def years(facts, key):
    value = facts[key]
    months = facts.get(key + "Months", Decimal(0))
    if months and (months != int(months) or months >= 12 or value != int(value)):
        raise ValueError(f"{key} の年・月を確認してください")
    return float((value + months / 12).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP))


def read_rows(lines):
    reader = csv.reader(lines, delimiter="\t", strict=True)
    if next(reader, None) != HEADINGS:
        raise ValueError("EDINET CSV のヘッダーが一致しません")
    facts = {}
    for row in reader:
        if not row:
            continue
        if len(row) != len(HEADINGS):
            raise ValueError(f"不正な列数です (行 {reader.line_num})")
        tag, _, context, _, scope, _, unit_id, unit, raw = row
        raw = raw.strip()
        if tag in DEI and context == "FilingDateInstant":
            key = DEI[tag]
            value = raw
        elif tag in FACTS and context == CONTEXT:
            if scope not in ("個別", ""):
                raise ValueError("個別のコンテキストと連結・個別欄が矛盾しています")
            key = FACTS[tag]
            if not raw and key.endswith("Months"):
                continue
            value = numeric(key, raw, unit_id, unit)
        else:
            continue
        if key in facts and facts[key] != value:
            raise ValueError(f"{key} に異なる値が複数あります")
        facts[key] = value
    for key in ("period", "name", "salary", "employees", "age", "tenure"):
        if key not in facts or facts[key] == "":
            raise ValueError(f"{key} がありません。提出会社の有報を確認してください")
    code = facts.get("code", "")
    return {
        "name": facts["name"],
        "code": code[:4] if re.fullmatch(r"[0-9A-Z]{4}0?", code) else None,
        "period": date.fromisoformat(facts["period"]).isoformat(),
        "salary": facts["salary"], "change": None,
        "age": years(facts, "age"), "tenure": years(facts, "tenure"),
        "employees": facts["employees"],
    }


def extract(raw):
    if len(raw) > MAX_ARCHIVE:
        raise ValueError("ZIPが32 MiBを超えています")
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        reports = [f for f in archive.infolist() if REPORT.fullmatch(f.filename)]
        if len(reports) != 1:
            raise ValueError("有価証券報告書の本文CSVが1ファイル必要です")
        report = reports[0]
        if report.file_size > MAX_CSV or report.flag_bits & 1:
            raise ValueError("96 MiBを超えるCSVまたは暗号化ZIPは対象外です")
        # Some narrative fields exceed the standard CSV reader's 128 KiB limit.
        old_limit = csv.field_size_limit(8 * 1024 * 1024)
        try:
            with archive.open(report) as stream:
                if stream.read(2) != b"\xff\xfe":
                    stream.seek(0)
                with io.TextIOWrapper(stream, encoding="utf-16-le", newline="") as text:
                    return {"csv": report.filename, "draft": read_rows(text)}
        finally:
            csv.field_size_limit(old_limit)


def main():
    parser = argparse.ArgumentParser(description="EDINET 有報から提出会社の照合用JSONを出力")
    inputs = parser.add_mutually_exclusive_group(required=True)
    inputs.add_argument("archive", nargs="?", type=Path, help="type=5 のZIP")
    inputs.add_argument("--doc-id", help="EDINET 書類ID。APIキーは EDINET_API_KEY から取得")
    args = parser.parse_args()
    try:
        if args.doc_id:
            raw = download(args.doc_id)
        else:
            with args.archive.open("rb") as file:
                raw = file.read(MAX_ARCHIVE + 1)
        result = extract(raw)
    except (OSError, csv.Error, EOFError, zipfile.BadZipFile, zlib.error, NotImplementedError):
        parser.error("CSV ZIPを読み取れません。形式・破損・ファイルパスを確認してください")
    except ValueError as error:
        parser.error(str(error))
    print(json.dumps({"docId": args.doc_id, **result}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
