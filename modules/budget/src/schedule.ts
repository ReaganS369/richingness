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
  /**
   * ISO date of the due date the last payment covered. Written when a payment is recorded, so a late
   * payment covers the cycle it was late for instead of silently skipping the next one. Older items
   * only have `lastPaidDate`; for those the covered due date is inferred.
   */
  paidThroughDate?: string | null;
  /**
   * ISO date the schedule started. Anchors ONE_TIME, quarterly and yearly cycles and weekly series;
   * a never-paid item is next due on the first due date on or after both it and today.
   */
  startDate?: string | null;
}

/** How many days after a due date a payment still counts for it (legacy items without paidThroughDate). */
const EARLY_WINDOW_DAYS = 7;
const DAY_MS = 86_400_000;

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

function addDays(d: Date, n: number) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

function parseDay(iso?: string | null): Date | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : startOfDay(d);
}

const MONTH_STEP: Partial<Record<BillFrequency, number>> = { MONTHLY: 1, QUARTERLY: 3, YEARLY: 12 };

const monthIndex = (d: Date) => d.getFullYear() * 12 + d.getMonth();

/** Month-based due series (monthly / quarterly / yearly): dueDay every `step` months, aligned to an anchor month. */
interface MonthSeries {
  firstOnOrAfter(d: Date): Date;
  lastOnOrBefore(d: Date): Date;
  nextAfter(d: Date): Date;
}

function monthSeries(item: Schedulable, today: Date): MonthSeries {
  const step = MONTH_STEP[item.frequency] ?? 1;
  const dueIn = (mi: number) => atDay(Math.floor(mi / 12), ((mi % 12) + 12) % 12, item.dueDay);

  // Quarterly / yearly need an anchor month. Prefer the start date; older items without one are
  // anchored on their last payment, else on the next dueDay occurrence (never "every month").
  let anchorMi: number | null = null;
  if (step > 1) {
    const anchor = parseDay(item.startDate) ?? parseDay(item.paidThroughDate) ?? parseDay(item.lastPaidDate);
    if (anchor) anchorMi = monthIndex(anchor);
    else {
      const now = startOfDay(today);
      const thisMonth = dueIn(monthIndex(now));
      anchorMi = thisMonth >= now ? monthIndex(now) : monthIndex(now) + 1;
    }
  }
  const inCycle = (mi: number) => step === 1 || anchorMi === null || (((mi - anchorMi) % step) + step) % step === 0;

  const firstOnOrAfter = (d: Date) => {
    const from = startOfDay(d);
    for (let mi = monthIndex(from); ; mi++) {
      if (!inCycle(mi)) continue;
      const c = dueIn(mi);
      if (c >= from) return c;
    }
  };
  const lastOnOrBefore = (d: Date) => {
    const from = startOfDay(d);
    for (let mi = monthIndex(from); ; mi--) {
      if (!inCycle(mi)) continue;
      const c = dueIn(mi);
      if (c <= from) return c;
    }
  };
  return { firstOnOrAfter, lastOnOrBefore, nextAfter: (d: Date) => firstOnOrAfter(addDays(d, 1)) };
}

/**
 * The due date the item's last recorded payment covered, or null if it was never paid.
 * Uses `paidThroughDate` when present; otherwise infers it from `lastPaidDate`: a payment up to
 * 7 days before a due date is an early payment for it, anything else pays the most recent due date
 * on or before the payment (a late payment), never one before the schedule started.
 */
function lastCoveredDue(item: Schedulable, series: MonthSeries): Date | null {
  const explicit = parseDay(item.paidThroughDate);
  if (explicit) return explicit;
  const paid = parseDay(item.lastPaidDate);
  if (!paid) return null;
  const upcoming = series.firstOnOrAfter(paid);
  if ((upcoming.getTime() - paid.getTime()) / DAY_MS <= EARLY_WINDOW_DAYS) return upcoming;
  const prev = series.lastOnOrBefore(paid);
  const start = parseDay(item.startDate);
  if (start && prev < start) return upcoming;
  return prev;
}

/** First unpaid due date of a month-based item, which may be in the past (overdue). */
function firstUnpaidMonthly(item: Schedulable, today: Date): Date {
  const series = monthSeries(item, today);
  const covered = lastCoveredDue(item, series);
  if (covered) return series.nextAfter(covered);
  // Never paid: the first due date on or after both the start date and today (a schedule that was
  // never paid through the app isn't shown as overdue).
  const now = startOfDay(today);
  const start = parseDay(item.startDate);
  return series.firstOnOrAfter(start && start > now ? start : now);
}

/**
 * The next date this item is due: the earliest due date not yet covered by a payment. It can be in
 * the past (overdue). A ONE_TIME item that has been paid returns null, and so does a weekly or
 * bi-weekly item with no start date or payment to anchor it (its payday is unknown).
 */
export function nextDueDate(item: Schedulable, today: Date = new Date()): Date | null {
  const now = startOfDay(today);
  const paid = parseDay(item.lastPaidDate);

  if (item.frequency === 'WEEKLY' || item.frequency === 'BI_WEEKLY') {
    const step = item.frequency === 'WEEKLY' ? 7 : 14;
    const start = parseDay(item.startDate);
    const anchor = paid ?? start;
    if (!anchor) return null;
    let next = paid ? addDays(paid, step) : anchor;
    while (next < now) next = addDays(next, step);
    return next;
  }

  if (item.frequency === 'ONE_TIME') {
    if (paid) return null;
    const start = parseDay(item.startDate) ?? now;
    const candidate = atDay(start.getFullYear(), start.getMonth(), item.dueDay);
    return candidate < start ? atDay(start.getFullYear(), start.getMonth() + 1, item.dueDay) : candidate;
  }

  return firstUnpaidMonthly(item, today);
}

/**
 * The due date a payment made on `paymentDate` covers: the earliest unpaid one (overdue or
 * upcoming). Store it as `paidThroughDate` together with `lastPaidDate`. Null for weekly items.
 */
export function dueDateCoveredBy(item: Schedulable, paymentDate: Date = new Date()): Date | null {
  if (item.frequency === 'WEEKLY' || item.frequency === 'BI_WEEKLY') return null;
  return nextDueDate(item, paymentDate);
}

/**
 * True when the due date of the current cycle (the first one on or after today) is already paid —
 * i.e. the item was paid early. Derived from dates, so it turns off by itself when the next cycle starts.
 */
export function isPaidThisCycle(item: Schedulable, today: Date = new Date()): boolean {
  if (item.frequency === 'ONE_TIME') return !!parseDay(item.lastPaidDate);
  if (item.frequency === 'WEEKLY' || item.frequency === 'BI_WEEKLY') return false;
  const series = monthSeries(item, today);
  const covered = lastCoveredDue(item, series);
  if (!covered) return false;
  return covered >= series.firstOnOrAfter(today);
}

/** Whole days from today until `date` (0 = today, negative = overdue). */
export function daysUntil(date: Date, today: Date = new Date()): number {
  const ms = startOfDay(date).getTime() - startOfDay(today).getTime();
  return Math.round(ms / DAY_MS);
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

export interface PaydaySource {
  frequency: 'ONE_TIME' | 'MONTHLY' | 'BI_WEEKLY' | 'WEEKLY';
  dayOfMonth?: number;
  /** When the income rule was created (anchors weekly / bi-weekly paydays). */
  startDate?: string | null;
  /** When money from this rule last landed. */
  lastProcessedDate?: string | null;
}

/**
 * Next payday of an income rule, or null if unknown. Monthly paydays fall on dayOfMonth. Weekly and
 * bi-weekly paydays repeat from the rule's start date (or its last deposit for older rules); a rule
 * with neither has no known payday, rather than claiming it is today.
 */
export function nextPayday(src: PaydaySource, today: Date = new Date()): Date | null {
  if (src.frequency === 'ONE_TIME') return null;
  if (src.frequency === 'WEEKLY' || src.frequency === 'BI_WEEKLY') {
    const anchor = src.startDate || src.lastProcessedDate;
    if (!anchor) return null;
    return nextDueDate({ frequency: src.frequency, dueDay: 1, startDate: anchor }, today);
  }
  const now = startOfDay(today);
  return monthSeries({ frequency: 'MONTHLY', dueDay: src.dayOfMonth ?? 1 }, now).firstOnOrAfter(now);
}

/**
 * What to persist for an older bill that has no start date, so quarterly / yearly cycles stop
 * behaving monthly. Paid items are anchored on the due date their last payment covered (also
 * returned as paidThroughDate); never-paid items on the next dueDay occurrence on or after today.
 */
export function legacyScheduleAnchor(item: Schedulable, today: Date = new Date()): { startDate: string; paidThroughDate?: string } {
  if (item.frequency === 'WEEKLY' || item.frequency === 'BI_WEEKLY' || item.frequency === 'ONE_TIME') {
    return { startDate: (parseDay(item.lastPaidDate) ?? startOfDay(today)).toISOString() };
  }
  const series = monthSeries(item, today);
  const covered = lastCoveredDue(item, series);
  if (covered) return { startDate: covered.toISOString(), paidThroughDate: covered.toISOString() };
  return { startDate: series.firstOnOrAfter(today).toISOString() };
}
