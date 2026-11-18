export const graduationDecisionStatuses = ['Accepted', 'Rejected'];

export function canSubmitGraduationDecision({ role, status, busy, responseNote }) {
  return role === 'Coordinator' && status === 'Submitted' && !busy &&
    typeof responseNote === 'string' && responseNote.trim().length > 0 && responseNote.trim().length <= 2000;
}

export function graduationDecisionPayload(plan, status, responseNote) {
  if (!plan || plan.status !== 'Submitted' || !graduationDecisionStatuses.includes(status) ||
      typeof responseNote !== 'string' || !responseNote.trim() || responseNote.trim().length > 2000 ||
      !Number.isSafeInteger(plan.version) || plan.version < 0) return null;
  return { status, responseNote: responseNote.trim(), expectedVersion: plan.version };
}

export function graduationDecisionHistory(plan) {
  return Array.isArray(plan?.decisionHistory) ? plan.decisionHistory : [];
}
