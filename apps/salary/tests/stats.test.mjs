import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import {
  assertValid,
  bins,
  filterCompanies,
  inBand,
  man,
  median,
  pct,
  pdf,
  ranked,
} from '../src/lib/stats.ts';

const dir = new URL('../src/data/', import.meta.url);
const read = (file) => JSON.parse(readFileSync(new URL(file, dir), 'utf8'));
const companies = readdirSync(dir)
  .filter((file) => file.endsWith('.json') && file !== 'subsidiaries.json')
  .flatMap(read);

test('全ファイルを通して企業IDと証券コードが一意で、金額・決算日・出典が有効', () => {
  assertValid(companies);
});

test('子会社の参照先は実在する提出会社で、該当ページを親の報告書から開ける', () => {
  for (const child of read('subsidiaries.json')) {
    const parent = companies.find((c) => c.id === child.parent);
    assert.ok(parent, child.parent);
    assert.ok(Number.isSafeInteger(child.page) && child.page > 0);
    assert.ok(Number.isSafeInteger(child.salary) && child.salary > 0);
    assert.equal(pdf(parent, child.page), parent.source + '#page=' + child.page);
  }
});

test('不正な入力を拒否し、前年比の未開示は許容する', () => {
  const row = { ...companies[0], change: null };
  assertValid([row]);
  assert.throws(() => assertValid([]));
  assert.throws(() => assertValid([row, { ...row, code: '0000' }]));
  assert.throws(() => assertValid([row, { ...row, id: 'other' }]));
  for (const invalid of [
    { salary: null },
    { salary: 8000 },
    { change: NaN },
    { page: 0 },
    { period: '2025-02-29' },
    { source: 'http://example.org' },
    { source: 'https://example.org/report.pdf#page=2' },
  ]) {
    assert.throws(() => assertValid([{ ...row, ...invalid }]));
  }
});

test('検索では全角英数字・記号・かな・別名を吸収し、業種と決算期はAND条件にする', () => {
  const rows = [
    { id: 'nri', name: '野村総合研究所', code: '4307', sector: '情報サービス', period: '2026-03-31' },
    { id: 'sample', name: 'サンプル・テック', code: '1234', sector: '情報サービス', period: '2025-12-31' },
  ];
  for (const term of ['Ｎ Ｒ Ｉ', '４３０７', 'ノムラ', '野村総合']) {
    assert.deepEqual(filterCompanies(rows, term), [rows[0]]);
  }
  assert.deepEqual(filterCompanies(rows, 'さんぷる-てっく'), [rows[1]]);
  assert.deepEqual(filterCompanies(rows, '', '情報サービス', '2026-03-31'), [rows[0]]);
  assert.deepEqual(filterCompanies(rows, 'NRI', 'ゲーム'), []);
  assert.deepEqual(filterCompanies(rows, 'NRI', '', '2025-12-31'), []);
});

test('並べ替えは未開示を末尾、年齢のみ昇順、同値なら給与降順・コード昇順', () => {
  const rows = Object.freeze([
    { code: '2222', salary: 9e6, change: null, age: 42, tenure: 10, employees: 10 },
    { code: '3333', salary: 8e6, change: -1, age: 30, tenure: 6, employees: 20 },
    { code: '1111', salary: 9e6, change: 0, age: 30, tenure: 15, employees: 5 },
  ]);
  const codes = (key) => ranked(rows, key).map((c) => c.code);
  assert.deepEqual(codes('salary'), ['1111', '2222', '3333']);
  assert.deepEqual(codes('change'), ['1111', '3333', '2222']);
  assert.deepEqual(codes('age'), ['1111', '3333', '2222']);
  assert.deepEqual(codes('tenure'), ['1111', '2222', '3333']);
  assert.deepEqual(codes('employees'), ['3333', '2222', '1111']);
});

test('中央値は偶数・奇数・空集合を区別し、円単位で求める', () => {
  const rows = [12_000_000, 6_000_000, 8_000_001].map((salary) => ({ salary }));
  assert.equal(median([]), null);
  assert.equal(median(rows), 8_000_001);
  assert.equal(median([...rows, { salary: 10_000_000 }]), 9_000_000.5);
});

test('万円表記に丸める前の1円差で年収帯を区切り、重複や漏れを防ぐ', () => {
  const matches = (n) => bins.filter((_, i) => inBand(n, i)).map((b) => b.min);
  assert.ok(inBand(7_000_000, -1));
  for (const [boundary, lower] of [
    [6e6, 0],
    [8e6, 6e6],
    [10e6, 8e6],
    [12e6, 10e6],
  ]) {
    assert.deepEqual(matches(boundary - 1), [lower]);
    assert.deepEqual(matches(boundary), [boundary]);
    assert.equal(man(boundary - 1), man(boundary));
  }
});

test('前年比の表示は未開示・ゼロ・微増・減少を識別する', () => {
  assert.equal(pct(null), '—');
  assert.equal(pct(0), '0.0%');
  assert.equal(pct(0.02), '+0.02%');
  assert.equal(pct(-5.9), '-5.9%');
});
