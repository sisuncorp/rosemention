import { describe, expect, it } from 'vitest';
import { sortRows, type SortRow } from './sortable-table';

const rows: SortRow[] = [
  { id: 'a', cells: { name: '나', n: 2 } },
  { id: 'b', cells: { name: '가', n: 10 } },
  { id: 'c', cells: { name: '다', n: null } },
  { id: 'd', cells: { name: '라', n: 2 } },
];
const ids = (r: SortRow[]) => r.map((x) => x.id).join('');

describe('sortRows', () => {
  it('keeps server order without a sort', () => {
    expect(ids(sortRows(rows, null))).toBe('abcd');
  });
  it('sorts numbers both ways, stable on ties, nulls last', () => {
    expect(ids(sortRows(rows, { key: 'n', dir: 'desc' }))).toBe('badc');
    expect(ids(sortRows(rows, { key: 'n', dir: 'asc' }))).toBe('adbc');
  });
  it('sorts Korean text', () => {
    expect(ids(sortRows(rows, { key: 'name', dir: 'asc' }))).toBe('bacd');
  });
});
