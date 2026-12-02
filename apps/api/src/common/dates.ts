/** Date helpers. School days are counted in Bangladesh time (UTC+6, no daylight saving). */

export const SCHOOL_TZ = 'Asia/Dhaka';
const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;

/** YYYY-MM-DD for an instant, in Dhaka time. */
export function dhakaDateString(at: Date = new Date()): string {
  return new Date(at.getTime() + DHAKA_OFFSET_MS).toISOString().slice(0, 10);
}

/** HH:MM for an instant, in Dhaka time. */
export function dhakaTime(at: Date): string {
  return new Date(at.getTime() + DHAKA_OFFSET_MS).toISOString().slice(11, 16);
}

/** A YYYY-MM-DD string as the Date Prisma stores in a DATE column (UTC midnight). */
export function dateOnly(value: string): Date {
  const d = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) throw new Error(`Invalid date: ${value}`);
  return d;
}

/** A DATE column value back to YYYY-MM-DD. */
export const dateKey = (d: Date): string => d.toISOString().slice(0, 10);

/** Every YYYY-MM-DD from `from` to `to` inclusive. */
export function eachDay(from: string, to: string): string[] {
  const days: string[] = [];
  for (let d = dateOnly(from); dateKey(d) <= to; d = new Date(d.getTime() + 86_400_000)) days.push(dateKey(d));
  return days;
}

/** First and last day of a YYYY-MM month. */
export function monthRange(month: string): { from: string; to: string } {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new Error(`Invalid month: ${month}`);
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}

/** Device time: ISO-8601. Without an offset it is taken as Dhaka local time. */
export function parseDeviceTime(value: string): Date | null {
  const s = value.trim().replace(' ', 'T');
  const hasOffset = /([zZ]|[+-]\d{2}:?\d{2})$/.test(s);
  const d = new Date(hasOffset ? s : `${s}+06:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}
