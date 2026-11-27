import { api } from './api.js';

export async function countDirectoryResults(path, query, isCurrent) {
  const params = new URLSearchParams(query);
  const countParams = new URLSearchParams(params);
  countParams.set('countOnly', 'true');

  let page;
  try {
    page = await api(path + '?' + countParams);
    if (Number.isSafeInteger(page?.total) && page.total >= 0) return page.total;
  } catch (error) {
    // Older advising-student APIs reject unrecognized query parameters.
    if (error.status !== 400) throw error;
    if (!isCurrent()) return null;
    page = await api(path + (params.size ? '?' + params : ''));
  }

  // Older staff endpoints return the first page instead of a total.
  let total = 0;
  const visited = new Set();
  while (isCurrent()) {
    if (!Array.isArray(page?.students)) throw new Error('Invalid student count response.');
    total += page.students.length;
    const cursor = page.nextCursor;
    if (!cursor) return total;
    if (visited.has(cursor)) throw new Error('The student list returned a repeated cursor.');
    visited.add(cursor);
    params.set('cursor', cursor);
    page = await api(path + '?' + params);
  }
  return null;
}
