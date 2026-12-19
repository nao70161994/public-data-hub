import { assertValid, ranked, type Company } from './stats';
import subsidiaries from '../data/subsidiaries.json';

const files = import.meta.glob<Company[]>(['../data/*.json', '!../data/subsidiaries.json'], {
  import: 'default',
  eager: true,
});
export const companies = ranked(Object.values(files).flat(), 'salary');
assertValid(companies);
export const sectors = [...new Set(companies.map((c) => c.sector))].sort();
export const periods = [...new Set(companies.map((c) => c.period))].sort().reverse();
export const groupFor = (id: string) => subsidiaries.filter((c) => c.parent === id);
