import { it, expect } from 'vitest';
import { pageSlice } from './page-slice';
it('paginates without gaps, clamping after a filter or refresh', () => {
  const rows = Array.from({ length: 500 }, (_, i) => i);
  expect(Array.from({ length: 20 }, (_, i) => pageSlice(rows, i + 1).items).flat()).toEqual(rows);
  expect(pageSlice(rows.slice(0, 26), 20).items).toEqual([25]);
  expect(pageSlice([], 4)).toMatchObject({ page: 1, items: [] });
});
