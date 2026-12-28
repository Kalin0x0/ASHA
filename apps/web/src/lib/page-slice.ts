export function pageSlice<T>(rows: readonly T[], requested: number, size = 25) {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const page = Math.min(pages, Math.max(1, requested));
  const start = (page - 1) * size;
  return { items: rows.slice(start, start + size), page, pages, start };
}
