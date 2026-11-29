/** Month helpers for the Home month picker. A month is keyed as "YYYY-MM" in local time. */

export function monthKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function monthRange(key: string): { start: number; end: number } {
  const [y, m] = key.split('-').map(Number);
  const start = new Date(y, m - 1, 1).getTime();
  const end = new Date(y, m, 1).getTime(); // exclusive
  return { start, end };
}

export function monthLabel(key: string): string {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
}

/** Every month from the first ledger entry up to this month, newest first. Always includes this month. */
export function monthOptions(dates: Array<Date | string | number | undefined | null>): string[] {
  const now = new Date();
  let earliest = new Date(now.getFullYear(), now.getMonth(), 1);
  for (const raw of dates) {
    if (raw == null) continue;
    const d = new Date(raw);
    if (!isNaN(d.getTime()) && d < earliest) earliest = new Date(d.getFullYear(), d.getMonth(), 1);
  }
  const keys: string[] = [];
  for (let d = new Date(now.getFullYear(), now.getMonth(), 1); d >= earliest; d = new Date(d.getFullYear(), d.getMonth() - 1, 1)) {
    keys.push(monthKey(d));
  }
  return keys;
}

export function opTime(date: Date | string | number | undefined | null): number {
  return date == null ? 0 : new Date(date).getTime();
}
