// The web admin console, for the work the app leaves to it (extend or end a
// trial, delete an account, schedule a demo). Set EXPO_PUBLIC_ADMIN_CONSOLE_URL
// per deployment; the default is a placeholder.
export const ADMIN_CONSOLE_URL = (
  process.env.EXPO_PUBLIC_ADMIN_CONSOLE_URL?.trim() || 'https://admin.finmatrix.pk'
).replace(/\/$/, '');

export const consoleLink = (path: string): string => `${ADMIN_CONSOLE_URL}${path.startsWith('/') ? path : `/${path}`}`;

/** WhatsApp link for a number in any spelling. */
export const waLink = (phone: string): string => `https://wa.me/${phone.replace(/\D/g, '')}`;

/** YYYY-MM-DD in Asia/Karachi (UTC+5, no daylight saving). */
export const pktDate = (d: Date = new Date()): string =>
  new Date(d.getTime() + 5 * 3600_000).toISOString().slice(0, 10);

/** `date` plus `months` calendar months, clamped to the month's last day. */
export const addMonths = (date: string, months: number): string => {
  const [y, m, d] = date.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  return target.toISOString().slice(0, 10);
};
