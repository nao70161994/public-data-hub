import {
  bins,
  filterCompanies,
  inBand,
  man,
  median,
  pct,
  pdf,
  periodName,
  ranked,
  yen,
  type Company,
  type Sort,
} from './stats';

const find = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const select = (id: string) => find<HTMLSelectElement>('#' + id);
const companies: (Company & { children: string[] })[] = JSON.parse(find('#companies').textContent!);
const byId = new Map(companies.map((c) => [c.id, c]));
const rows = find('#rows');
const entries = new Map([...rows.querySelectorAll('li')].map((el) => [el.dataset.id!, el]));
const q = find<HTMLInputElement>('#q');
const sector = select('sector'),
  period = select('period'),
  band = select('band'),
  sort = select('sort');
const details = find<HTMLDialogElement>('#detail');
const comparison = find<HTMLDialogElement>('#comparison');
const addCurrent = find<HTMLButtonElement>('#addCurrent');
const chosen = new Set<string>();
let currentId = '';

function update() {
  const key = sort.value as Sort;
  const base = filterCompanies(companies, q.value, sector.value, period.value);
  const selected = ranked(
    base.filter((c) => inBand(c.salary, Number(band.value))),
    key,
  );
  const midpoint = median(base);
  find('#median').textContent = midpoint === null ? '—' : man(midpoint);
  find('#scope').textContent = '年収帯で絞る前の ' + base.length + ' 社を集計';
  const counts = bins.map((_, i) => base.filter((c) => inBand(c.salary, i)).length);
  const max = Math.max(1, ...counts);
  document.querySelectorAll<HTMLButtonElement>('.bin').forEach((btn, i) => {
    btn.querySelector('b')!.textContent = counts[i] + '社';
    btn.querySelector('i')!.style.width = (counts[i] * 100) / max + '%';
    btn.setAttribute('aria-pressed', String(Number(band.value) === i));
    btn.disabled = !counts[i] && Number(band.value) !== i;
  });
  find('#clear').hidden =
    !q.value && !period.value && !sector.value && band.value === '-1' && key === 'salary';
  find('#count').textContent = String(selected.length);
  find('#none').hidden = !!selected.length;
  find('#lastMetric').textContent = key === 'employees' ? '従業員数' : '平均勤続';
  for (const row of entries.values()) row.hidden = true;
  const list = document.createDocumentFragment();
  let rank = 0;
  selected.forEach((c, i) => {
    const row = entries.get(c.id)!;
    row.hidden = false;
    if (i === 0 || selected[i - 1][key] !== c[key]) rank = i + 1;
    row.classList.toggle('leading', rank <= 3 && c[key] !== null);
    row.querySelector('.rank')!.textContent = c[key] === null ? '—' : String(rank);
    row.querySelector('.tenure .mobile')!.textContent = key === 'employees' ? '従業員 ' : '平均勤続 ';
    row.querySelector('.tenure .value')!.textContent =
      key === 'employees' ? yen(c.employees) + '人' : c.tenure.toFixed(1) + '年';
    list.appendChild(row);
  });
  rows.appendChild(list);
}
function resetAll() {
  q.value = sector.value = period.value = '';
  band.value = '-1';
  sort.value = 'salary';
  update();
}
q.addEventListener('input', update);
find('#query').addEventListener('submit', (e) => {
  e.preventDefault();
  q.blur();
  update();
  find('#ranking').scrollIntoView({ block: 'start' });
});
for (const field of [sector, period, band, sort]) field.addEventListener('change', update);
for (const id of ['#clear', '#retry']) find(id).addEventListener('click', resetAll);
document.querySelectorAll<HTMLButtonElement>('.bin').forEach((btn) => {
  btn.onclick = () => {
    band.value = band.value === btn.dataset.band ? '-1' : btn.dataset.band!;
    update();
    if (window.innerWidth < 940) find('#ranking').scrollIntoView();
  };
});

function syncList() {
  for (const [id, row] of entries) {
    const button = row.querySelector<HTMLButtonElement>('.add')!;
    const active = chosen.has(id);
    button.setAttribute('aria-pressed', String(active));
    button.disabled = !active && chosen.size >= 3;
    button.title = active ? '比較から外す' : button.disabled ? '比較は3社までです' : '比較リストに追加';
  }
  find('#badge').textContent = String(chosen.size);
  find('.tray').hidden = chosen.size === 0;
  find('#selection').textContent = chosen.size + ' / 3 社を選択中';
  addCurrent.disabled = chosen.size >= 3 && !chosen.has(currentId);
  addCurrent.textContent = chosen.has(currentId)
    ? '比較から外す'
    : addCurrent.disabled
      ? '比較は3社までです'
      : '＋ 比較リストに追加';
  try {
    sessionStorage.setItem('salary.compared', JSON.stringify([...chosen]));
  } catch {
    /* Storage is optional. */
  }
}
function toggle(id: string) {
  if (!chosen.delete(id) && chosen.size < 3) chosen.add(id);
  syncList();
}
for (const [id, row] of entries) {
  row.querySelector<HTMLButtonElement>('.add')!.onclick = () => toggle(id);
  row.querySelector<HTMLAnchorElement>('.company')!.onclick = (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    currentId = id;
    const tpl = find<HTMLTemplateElement>('#report-' + id);
    find('#detailContent').replaceChildren(tpl.content.cloneNode(true));
    syncList();
    details.showModal();
    details.scrollTop = 0;
  };
}
addCurrent.onclick = () => {
  toggle(currentId);
  details.close();
};

function renderComparison() {
  const container = find('#compareContent');
  container.replaceChildren();
  find('#resetList').hidden = !chosen.size;
  const info = document.createElement('p');
  info.textContent = chosen.size
    ? '提出会社単体の数値です。決算期や集計条件の違いにご注意ください。'
    : '企業一覧の「＋」を押すと、ここで最大3社のデータを比較できます。';
  container.append(info);
  if (!chosen.size) return;
  const roster = [...chosen].map((id) => byId.get(id)!);
  const table = document.createElement('table');
  const header = table.createTHead().insertRow();
  header.append(document.createElement('th'));
  for (const c of roster) {
    const col = document.createElement('th');
    col.scope = 'col';
    col.textContent = c.name;
    const remove = document.createElement('button');
    remove.textContent = '外す';
    remove.setAttribute('aria-label', c.name + 'を外す');
    remove.className = 'link';
    remove.onclick = () => {
      toggle(c.id);
      renderComparison();
    };
    col.append(remove);
    header.append(col);
  }
  const fields: [string, (c: Company) => string][] = [
    ['平均年収', (c) => man(c.salary) + '万円'],
    ['前年比', (c) => pct(c.change)],
    ['平均年齢', (c) => c.age.toFixed(1) + '歳'],
    ['平均勤続', (c) => c.tenure.toFixed(1) + '年'],
    ['従業員数', (c) => yen(c.employees) + '人'],
    ['決算期', (c) => periodName(c.period)],
  ];
  const body = table.createTBody();
  for (const [label, format] of fields) {
    const row = body.insertRow();
    const heading = document.createElement('th');
    heading.textContent = label;
    heading.scope = 'row';
    row.append(heading);
    for (const c of roster) row.insertCell().textContent = format(c);
  }
  const source = body.insertRow();
  const label = document.createElement('th');
  label.scope = 'row';
  label.textContent = '有報';
  source.append(label);
  for (const c of roster) {
    const anchor = document.createElement('a');
    anchor.href = pdf(c);
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.textContent = 'p.' + c.page + ' ↗';
    source.insertCell().append(anchor);
  }
  container.append(table);
  for (const c of roster.filter((c) => c.note)) {
    const p = document.createElement('p');
    p.className = 'fine';
    p.textContent = c.name + '　' + c.note;
    container.append(p);
  }
}
find('#resetList').onclick = () => {
  chosen.clear();
  syncList();
  renderComparison();
};
for (const id of ['#compare', '#show', '#openCompare'])
  find(id).onclick = () => {
    renderComparison();
    comparison.showModal();
    comparison.scrollTop = 0;
  };
try {
  const list = JSON.parse(sessionStorage.getItem('salary.compared') || '[]');
  if (Array.isArray(list)) for (const id of list.slice(0, 3)) if (byId.has(id)) chosen.add(id);
} catch {
  /* Retain an in-memory list in privacy mode. */
}
syncList();
update();
