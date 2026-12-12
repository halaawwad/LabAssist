const listeners = new Set<() => void>();
export const reportImported = () => listeners.forEach((fn) => fn());
export const onReportImported = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
