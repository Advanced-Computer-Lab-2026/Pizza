let pendingReads = 0;
const listeners = new Set();

export function subscribeToApiReads(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function hasPendingApiReads() {
  return pendingReads > 0;
}

export function startApiRead() {
  pendingReads += 1;
  if (pendingReads === 1) listeners.forEach(listener => listener());

  return () => {
    pendingReads -= 1;
    if (pendingReads === 0) listeners.forEach(listener => listener());
  };
}
