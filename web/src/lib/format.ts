export const ng = (n: number): string => '₦' + Math.round(n).toLocaleString('en-NG');
export const num = (n: number): string => Math.round(n).toLocaleString('en-NG');
export const initials = (name: string): string =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p.charAt(0).toUpperCase()).join('');
const d = (iso: string) => new Date(iso);
export const dayNum = (iso: string): string => String(d(iso).getDate());
export const monthShort = (iso: string): string => d(iso).toLocaleString('en', { month: 'short' });
export const shortDate = (iso: string): string => d(iso).toLocaleDateString('en', { month: 'short', day: 'numeric' });
export const timeOfDay = (iso: string): string => d(iso).toLocaleTimeString('en', { hour: 'numeric', minute: '2-digit' });
export const weekdayTime = (iso: string): string =>
  d(iso).toLocaleDateString('en', { weekday: 'long' }) + ', ' + timeOfDay(iso);
export const timeAgo = (iso: string): string => {
  const s = Math.max(0, (Date.now() - d(iso).getTime()) / 1000);
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} hours ago`;
  if (s < 172800) return 'Yesterday';
  return shortDate(iso);
};
export const greeting = (): string => {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};
export const pct = (part: number, total: number): number => (total ? Math.round((part / total) * 100) : 0);
export const sum = (xs: { amount: number }[]): number => xs.reduce((a, x) => a + x.amount, 0);
