"""Network-free checks using synthetic EDINET CSV archives."""
import contextlib
import csv
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import zipfile

import extract


PATH = "XBRL_TO_CSV/jpcrp030000-asr-001_E00000-000_2026-03-31_01_2026-06-20.csv"
INSTANT = "CurrentYearInstant_NonConsolidatedMember"
SUFFIX = "InformationAboutReportingCompanyInformationAboutEmployees"


def fact(name, value, context=INSTANT, unit="pure"):
    return ["jpcrp_cor:" + name, "", context, "当期末", "個別", "時点",
            unit, "円" if unit == "JPY" else "", value]


def dei(name, value):
    return ["jpdei_cor:" + name, "", "FilingDateInstant", "", "", "", "", "", value]


def rows():
    return [
        ["要素ID", "項目名", "コンテキストID", "相対年度", "連結・個別",
         "期間・時点", "ユニットID", "単位", "値"],
        dei("FilerNameInJapaneseDEI", "テスト株式会社"),
        dei("SecurityCodeDEI", "123A0"),
        dei("CurrentFiscalYearEndDateDEI", "2026-03-31"),
        fact("NumberOfEmployees", 312),
        fact("AverageAgeYears" + SUFFIX, "37.2"),
        fact("AverageLengthOfServiceYears" + SUFFIX, 8),
        fact("AverageLengthOfServiceMonths" + SUFFIX, 7),
        fact("AverageAnnualSalary" + SUFFIX, 7076000, unit="JPY"),
    ]


def archive(data, bom=True, paths=(PATH,)):
    raw = io.BytesIO()
    text = io.StringIO(newline="")
    csv.writer(text, delimiter="\t", quoting=csv.QUOTE_ALL).writerows(data)
    with zipfile.ZipFile(raw, "w", zipfile.ZIP_DEFLATED) as z:
        for name in paths:
            z.writestr(name, (b"\xff\xfe" if bom else b"") + text.getvalue().encode("utf-16-le"))
        z.writestr("XBRL_TO_CSV/jpaud-aai.csv", b"ignored")
    return raw.getvalue()


class TestAnnualReport(unittest.TestCase):
    def test_local_cli(self):
        data = rows() + [fact("TextBlock", "長い説明\t" + "あ" * 140000 + '\n"終了"')]
        with tempfile.TemporaryDirectory() as tmp:
            file = Path(tmp) / "test.zip"
            file.write_bytes(archive(data))
            output = io.StringIO()
            with patch("sys.argv", ["extract.py", str(file)]), contextlib.redirect_stdout(output):
                extract.main()
            result = json.loads(output.getvalue())
            self.assertEqual(result["draft"], {
                "code": "123A", "period": "2026-03-31", "name": "テスト株式会社",
                "salary": 7076000, "change": None, "age": 37.2, "tenure": 8.6, "employees": 312,
            })
            self.assertEqual(result["csv"], PATH)

    def test_scope_and_year_must_be_exact(self):
        extra = [fact("NumberOfEmployees", 9000, "CurrentYearInstant")]
        for context in ["Prior1YearInstant_NonConsolidatedMember",
                        INSTANT + "_SubsidiaryMember", "CurrentYearInstant"]:
            extra.append(fact("AverageAnnualSalary" + SUFFIX, 9000000, context, "JPY"))
        result = extract.extract(archive(rows() + extra, bom=False))["draft"]
        self.assertEqual((result["employees"], result["salary"]), (312, 7076000))
        with self.assertRaisesRegex(ValueError, "salary"):
            extract.extract(archive(rows()[:-1] + extra))

    def test_invalid_unit_scope_or_value(self):
        for index, value in [(6, "USD"), (7, "千円"), (4, "連結"), (8, "NaN"), (8, "0")]:
            with self.subTest(value=value), self.assertRaises(ValueError):
                data = rows()
                data[-1][index] = value
                extract.extract(archive(data))

    def test_conflicting_facts(self):
        with self.assertRaisesRegex(ValueError, "異なる値"):
            extract.extract(archive(rows() + [fact("NumberOfEmployees", 901)]))

    def test_reject_other_or_multiple_reports(self):
        for paths in [(PATH.replace("asr", "qsr"),), (PATH, PATH.replace("001", "002"))]:
            with self.subTest(paths=paths), self.assertRaises(ValueError):
                extract.extract(archive(rows(), paths=paths))

    @patch("extract.http.client.HTTPSConnection")
    @patch.dict("os.environ", {"EDINET_API_KEY": "test-secret"})
    def test_no_secret_in_api_errors(self, https):
        conn = https.return_value
        response = conn.getresponse.return_value.__enter__.return_value
        response.status = 200
        response.read.return_value = b'{"message": "test-secret"}'
        with self.assertRaisesRegex(ValueError, "CSV ZIP") as error:
            extract.download("S100TEST")
        self.assertNotIn("test-secret", str(error.exception))
        self.assertIn("/api/v2/documents/S100TEST?type=5&", conn.request.call_args.args[1])
        conn.close.assert_called_once()

    @patch("extract.http.client.HTTPSConnection")
    @patch.dict("os.environ", {}, clear=True)
    def test_missing_key_or_invalid_id(self, https):
        for doc in ("S100TEST", "X?abc"):
            with self.assertRaises(ValueError):
                extract.download(doc)
        https.assert_not_called()


if __name__ == "__main__":
    unittest.main()
