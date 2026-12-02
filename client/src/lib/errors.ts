/** Send unexpected browser errors to the server so site admins get alerted. */
const sent = new Set<string>();

export function reportClientError(err: unknown, extra?: string) {
  try {
    const e = err instanceof Error ? err : new Error(typeof err === 'string' ? err : JSON.stringify(err));
    const key = `${e.message}|${(e.stack || '').split('\n')[1] ?? ''}`;
    if (sent.has(key) || sent.size > 20) return; // once per error per page load
    sent.add(key);
    const body = JSON.stringify({ message: e.message, stack: [e.stack, extra].filter(Boolean).join('\n\n'), path: location.pathname });
    fetch('/api/client-errors', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, credentials: 'same-origin', keepalive: true }).catch(() => {});
  } catch {
    /* never let error reporting break the page */
  }
}

export function installErrorReporting() {
  window.addEventListener('error', (ev) => {
    if (ev.error || ev.message) reportClientError(ev.error ?? ev.message);
  });
  window.addEventListener('unhandledrejection', (ev) => {
    // API errors are shown to the user already; only report real bugs.
    if (ev.reason?.name === 'ApiError' || typeof ev.reason?.status === 'number') return;
    reportClientError(ev.reason);
  });
}
