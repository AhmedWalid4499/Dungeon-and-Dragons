export function relativeDay(iso: string): { label: string; soon: boolean; past: boolean } {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { label: iso, soon: false, past: false };
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((start(d) - start(new Date())) / 86400_000);
  const time = iso.includes('T') ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
  if (days < 0) return { label: 'Date has passed', soon: false, past: true };
  if (days === 0) return { label: `Today${time ? ` at ${time}` : ''}! 🎲`, soon: true, past: false };
  if (days === 1) return { label: `Tomorrow${time ? ` at ${time}` : ''}`, soon: true, past: false };
  return { label: `In ${days} days`, soon: days <= 3, past: false };
}

export function formatDate(iso?: string, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }) {
  if (!iso) return '';
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(undefined, opts);
}

export function formatDateTime(iso?: string) {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString(undefined, { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });
}

export function timeAgo(iso: string) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
