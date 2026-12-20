/**
 * Generates sequential physiotherapy session dates using a configurable day gap
 * and optional Sunday skip rule.
 */
export function buildSessionDates(
  startDateStr: string,
  count: number,
  gapDays: number,
  skipSundays: boolean
): Date[] {
  const dates: Date[] = [];
  const cursor = new Date(`${startDateStr.slice(0, 10)}T00:00:00.000Z`);
  for (let i = 0; i < count; i++) {
    if (i > 0) {
      cursor.setUTCDate(cursor.getUTCDate() + gapDays);
    }
    if (skipSundays && cursor.getUTCDay() === 0) {
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    dates.push(new Date(cursor));
  }
  return dates;
}
