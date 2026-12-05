/**
 * Bills, EMIs, subscriptions and paychecks: when is the next one due?
 * Pure date math so the UI, alerts and reminders all agree.
 */

export type BillFrequency = 'MONTHLY' | 'QUARTERLY' | 'YEARLY' | 'ONE_TIME' | 'WEEKLY' | 'BI_WEEKLY';

export interface Schedulable {
  frequency: BillFrequency;
  /** 1–31. Clamped to the month's last day (31 in February → 28/29). */
  dueDay: number;
  /** ISO date of the last payment, if any. */
  lastPaidDate?: string | null;
  /** ISO date the schedule started (used for ONE_TIME / quarterly / yearly anchoring). */
  startDate?: string | null;
}

function daysInMonth(y: number, m: number) {
  return new Date(y, m + 1, 0).getDate();
}

function atDay(y: number, m: number, day: number) {
  const d = Math.min(Math.max(1, day), daysInMonth(y, m));
  return new Date(y, m, d);
}

function startOfDay(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

const MONTH_STEP: Partial<Record<BillFrequency, number>> = { MONTHLY: 1, QUARTERLY: 3, YEARLY: 12 };

/**
 * The next date this item is due, on or after `today`, skipping the period already paid.
 * A ONE_TIME item that has been paid returns null.
 */
export function nextDueDate(item: Schedulable, today: Date = new Date()): Date | null {
  const now = startOfDay(today);
  const paid = item.lastPaidDate ? startOfDay(new Date(item.lastPaidDate)) : null;

  if (item.frequency === 'WEEKLY' || item.frequency === 'BI_WEEKLY') {
    const step = item.frequency === 'WEEKLY' ? 7 : 14;
    const anchor = paid ?? (item.startDate ? startOfDay(new Date(item.startDate)) : now);
    const next = new Date(anchor);
    if (paid) next.setDate(next.getDate() + step);
    while (next < now) next.setDate(next.getDate() + step);
    return next;
  }

  if (item.frequency === 'ONE_TIME') {
    if (paid) return null;
    const start = item.startDate ? new Date(item.startDate) : now;
    const candidate = atDay(start.getFullYear(), start.getMonth(), item.dueDay);
    return candidate < startOfDay(start) ? atDay(start.getFullYear(), start.getMonth() + 1, item.dueDay) : candidate;
  }

  const step = MONTH_STEP[item.frequency] ?? 1;
  const anchor = item.startDate ? startOfDay(new Date(item.startDate)) : null;

  // Due dates form a series: dueDay every `step` months, starting from the anchor month (or any month).
  const firstOnOrAfter = (from: Date): Date => {
    let c = atDay(from.getFullYear(), from.getMonth(), item.dueDay);
    if (anchor && step > 1) {
      // Align to the anchor's month cycle.
      const diff = ((from.getFullYear() - anchor.getFullYear()) * 12 + from.getMonth() - anchor.getMonth()) % step;
      const shift = diff === 0 ? 0 : step - ((diff + step) % step);
      c = addMonths(new Date(from.getFullYear(), from.getMonth(), 1), shift, item.dueDay);
    }
    while (c < from) c = addMonths(c, step, item.dueDay);
    return c;
  };

  if (!paid) return firstOnOrAfter(anchor && anchor > now ? anchor : now);

  // A payment covers the first due date on or after it, allowing up to 7 days late.
  const grace = new Date(paid);
  grace.setDate(grace.getDate() - 7);
  const covered = firstOnOrAfter(grace);
  // The next one after the covered due date (may be in the past → overdue).
  return addMonths(covered, step, item.dueDay);
}

function addMonths(d: Date, n: number, day: number) {
  const total = d.getMonth() + n;
  const y = d.getFullYear() + Math.floor(total / 12);
  const m = ((total % 12) + 12) % 12;
  return atDay(y, m, day);
}

/** Whole days from today until `date` (0 = today, negative = overdue). */
export function daysUntil(date: Date, today: Date = new Date()): number {
  const ms = startOfDay(date).getTime() - startOfDay(today).getTime();
  return Math.round(ms / 86_400_000);
}

/** Sum (paise) of items due within the next `days` days. */
export function dueWithin<T extends Schedulable & { amount: bigint }>(items: T[], days: number, today: Date = new Date()): bigint {
  let total = 0n;
  for (const it of items) {
    const next = nextDueDate(it, today);
    if (next && daysUntil(next, today) <= days) total += it.amount;
  }
  return total;
}
