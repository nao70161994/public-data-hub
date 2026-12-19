export interface Company {
  id: string;
  name: string;
  sector: string;
  period: string;
  code: string;
  salary: number;
  employees: number;
  age: number;
  tenure: number;
  change: number | null;
  children?: string[];
  note: string;
  source: string;
  page: number;
}

export const sorts = {
  salary: '平均年収が高い順',
  change: '前年比が高い順',
  age: '平均年齢が低い順',
  tenure: '平均勤続が長い順',
  employees: '従業員数が多い順',
} as const;
export type Sort = keyof typeof sorts;

// Bounds are inclusive on the left and exclusive on the right, before rounding.
export const bins = [
  { min: 12e6, max: Infinity, label: '1,200万以上' },
  { min: 10e6, max: 12e6, label: '1,000〜1,200万' },
  { min: 8e6, max: 10e6, label: '800〜1,000万' },
  { min: 6e6, max: 8e6, label: '600〜800万' },
  { min: 0, max: 6e6, label: '600万未満' },
];

const aliases: Record<string, string> = {
  nri: 'nri のむらそうごうけんきゅうじょ',
  nec: 'にほんでんき エヌイーシー',
  nintendo: 'にんてんどう',
  fujitsu: 'ふじつう',
  lycorp: 'らいんやふー',
  biprogy: 'ビプロジー',
  rakuten: 'らくてん',
  persol: 'パーソルHD',
  'bandai-namco': 'バンダイナムコHD',
  'sega-sammy': 'セガサミーHD',
  'fukui-hd': '福井コンピュータHD',
};

const normalize = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[ぁ-ゖ]/g, (letter) => String.fromCharCode(letter.charCodeAt(0) + 0x60))
    .replace(/[\s・()-]/g, '');

export const yen = (x: number) => x.toLocaleString('ja-JP');
export const man = (x: number) => yen(Math.round(x / 10000));
export const periodName = (date: string) => date.slice(0, 4) + '年' + Number(date.slice(5, 7)) + '月期';
export const pct = (x: number | null) =>
  x === null
    ? '—'
    : (x > 0 ? '+' : '') +
      x.toLocaleString('ja-JP', { minimumFractionDigits: 1, maximumFractionDigits: 2 }) +
      '%';
export const pdf = (c: Company, page = c.page) => c.source + '#page=' + page;
export const inBand = (n: number, i: number) => i < 0 || (n >= bins[i].min && n < bins[i].max);

export function median(items: Company[]) {
  if (!items.length) return null;
  const amounts = items.map((c) => c.salary).sort((a, b) => a - b);
  const mid = Math.floor(amounts.length / 2);
  return amounts.length % 2 ? amounts[mid] : (amounts[mid - 1] + amounts[mid]) / 2;
}

export function filterCompanies(items: Company[], query = '', sector = '', period = '') {
  const q = normalize(query);
  return items.filter(
    (c) =>
      (!sector || c.sector === sector) &&
      (!period || c.period === period) &&
      [c.code, c.name, c.id, aliases[c.id] ?? '', ...(c.children ?? [])].some((v) =>
        normalize(v).includes(q),
      ),
  );
}

export function ranked(items: Company[], key: Sort) {
  return [...items].sort((a, b) => {
    const x = a[key],
      y = b[key];
    if (x === y) return b.salary - a.salary || a.code.localeCompare(b.code);
    if (x === null) return 1;
    if (y === null) return -1;
    return key === 'age' ? x - y : y - x;
  });
}

export function assertValid(items: Company[]) {
  const ids = new Set(),
    codes = new Set();
  if (!items.length) throw new Error('No salary data');
  for (const c of items) {
    if (
      !/^[a-z0-9-]+$/.test(c.id) ||
      !/^[0-9A-Z]{4}$/.test(c.code) ||
      ids.has(c.id) ||
      codes.has(c.code) ||
      !c.name?.trim() ||
      !c.sector?.trim() ||
      !/^https:\/\//.test(c.source) ||
      new URL(c.source).hash ||
      typeof c.note !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(c.period) ||
      new Date(c.period).toISOString().slice(0, 10) !== c.period ||
      ![c.salary, c.page, c.employees].every((x) => Number.isSafeInteger(x) && x > 0) ||
      c.salary < 100000 ||
      !Number.isFinite(c.age) ||
      !Number.isFinite(c.tenure) ||
      c.age < 15 ||
      c.age > 100 ||
      c.tenure < 0 ||
      c.tenure > c.age ||
      (c.change !== null && !Number.isFinite(c.change))
    )
      throw new Error('Invalid record: ' + c.id);
    ids.add(c.id);
    codes.add(c.code);
  }
}
