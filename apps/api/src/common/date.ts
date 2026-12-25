import { AppError } from './errors.js';

/**
 * Parses YYYY-MM-DD as UTC midnight Date to avoid timezone drift.
 */
export function parseIsoDate(dateStr: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    throw new AppError(400, 'INVALID_DATE', `Invalid ISO date: ${dateStr}`);
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    throw new AppError(400, 'INVALID_DATE', `Invalid calendar date: ${dateStr}`);
  }
  return dt;
}

export function formatIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Standard hotel date rule:
 *   check-in date IS INCLUDED
 *   check-out date IS EXCLUDED
 * Example: 2026-01-10 to 2026-01-13 -> ['2026-01-10', '2026-01-11', '2026-01-12'] (3 nights)
 */
export function expandStayNights(checkInStr: string, checkOutStr: string): Date[] {
  const checkIn = parseIsoDate(checkInStr);
  const checkOut = parseIsoDate(checkOutStr);
  if (checkOut.getTime() <= checkIn.getTime()) {
    throw new AppError(400, 'INVALID_DATE_RANGE', 'Check-out date must be after check-in date');
  }
  const nights: Date[] = [];
  const cursor = new Date(checkIn.getTime());
  while (cursor.getTime() < checkOut.getTime()) {
    nights.push(new Date(cursor.getTime()));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  if (nights.length > 365) {
    throw new AppError(400, 'DATE_RANGE_TOO_LONG', 'Stay duration cannot exceed 365 nights');
  }
  return nights;
}

export function isWeekendNight(utcDate: Date): boolean {
  const day = utcDate.getUTCDay(); // 5 = Fri, 6 = Sat
  return day === 5 || day === 6;
}

export function daysFromTodayUtc(dateStr: string): number {
  const target = parseIsoDate(dateStr);
  const now = new Date();
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.round((target.getTime() - todayUtc) / (24 * 60 * 60 * 1000));
}
