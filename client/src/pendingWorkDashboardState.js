export function pendingWorkViewState({ loading, error, data }) {
  if (!data && loading) return 'loading';
  if (!data && error) return 'error';
  if (!data || data.totals?.students === 0) return 'empty';
  return 'ready';
}

export function localDateLabel(value) {
  if (!value) return 'Not recorded';
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString() : 'Not recorded';
}

export function workflowStatusLabel(status) {
  return ({
    'Not Started': 'Not started',
    Draft: 'Advisor draft',
    ReadyForReview: 'Ready for student review',
    ChangeRequestPending: 'Change request pending',
    PendingApproval: 'Pending approval',
    AwaitingPaymentChoice: 'Awaiting payment choice',
    ReadyToProcess: 'Ready to process',
    Processed: 'Processed',
    Reopened: 'Reopened',
    Deferred: 'Deferred to next installment',
    ScheduleAssigned: 'Schedule assigned',
    SwapRequestOpen: 'Swap request open',
    SwapCompleted: 'Swap completed',
    SwapWithdrawn: 'Swap withdrawn',
    SwapExpired: 'Swap expired'
  })[status] || status || 'Not recorded';
}

export function requestTypeLabel(type) {
  return ({ WholeSwap: 'Group swap', SlotChange: 'Slot change', ExtraHour: 'Extra hours',
    MandatoryRemoval: 'Mandatory course removal', ExitExam: 'Exit exam',
    GraduationPlan: 'Graduation plan' })[type] || type || 'Request';
}
