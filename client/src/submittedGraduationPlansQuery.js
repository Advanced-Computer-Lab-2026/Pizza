export const submittedPlanStatuses = ['Submitted', 'Accepted'];
export const submittedPlanSearchLimit = 100;

export function submittedPlansPath({ role, page = 1, filters = {}, search = '' } = {}) {
  const params = new URLSearchParams({ page: String(page) });
  if (role === 'Coordinator') {
    for (const key of ['status', 'advisor', 'from', 'through']) {
      if (filters[key]) params.set(key, filters[key]);
    }
    const normalizedSearch = String(search).trim().slice(0, submittedPlanSearchLimit);
    if (normalizedSearch) params.set('search', normalizedSearch);
  }
  return `/submitted-graduation-plans?${params}`;
}

export function submittedPlanDetailPath(planId) {
  return `/submitted-graduation-plans/${encodeURIComponent(planId)}`;
}
