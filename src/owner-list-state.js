export const pageSize = 25;
export function pageNumber(value) {
  return /^[1-9]\d{0,7}$/.test(String(value)) ? Number(value) : 1;
}
export function pageInfo(total, page = 1) {
  total = Math.max(0, Number(total) || 0);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  page = Math.min(pages, pageNumber(page));
  return {total, page, pages, page_size: pageSize};
}
export function resultSummary(info, noun) {
  const first = (info.page - 1) * info.page_size;
  return info.total ? 'Showing ' + (first + 1) + '–' + Math.min(first + info.page_size, info.total) + ' of ' + info.total + ' ' + noun + '.' : 'No ' + noun + ' match these filters.';
}
export function saveListQuery(values, defaults, {clearHash = false} = {}) {
  const url = new URL(location.href);
  for (const [key, value] of Object.entries(values)) {
    if (String(value) === String(defaults[key])) url.searchParams.delete(key);
    else url.searchParams.set(key, value);
  }
  if (clearHash) url.hash = '';
  history.replaceState(history.state, '', url);
}
