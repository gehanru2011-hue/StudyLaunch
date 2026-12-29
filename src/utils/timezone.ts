import type { DisplayTimezone } from "../types/study.js";

export const TIMEZONE_OPTIONS: Array<{
  value: DisplayTimezone;
  label: string;
  offsetHours: number;
}> = [
  { value: "Asia/Shanghai", label: "Asia/Shanghai (UTC+8)", offsetHours: 8 },
  { value: "Asia/Tokyo", label: "Asia/Tokyo (UTC+9)", offsetHours: 9 },
  { value: "UTC", label: "UTC (UTC+0)", offsetHours: 0 },
];

/**
 * Convert a base Asia/Shanghai (UTC+8) date + HH:mm into the target display timezone.
 * Uses pure arithmetic on UTC timestamps to avoid browser-local DST/timezone drift.
 */
export function convertFromShanghai(
  dateStr: string,
  timeStr: string,
  targetTz: DisplayTimezone
): { date: string; time: string; dayDelta: number } {
  if (targetTz === "Asia/Shanghai") {
    return { date: dateStr, time: timeStr, dayDelta: 0 };
  }

  const [year, month, day] = dateStr.split("-").map(Number);
  const [hour, minute] = timeStr.split(":").map(Number);

  // Base timestamp in UTC representing Asia/Shanghai (UTC+8)
  const utcMs = Date.UTC(year, month - 1, day, hour - 8, minute);
  const targetOffset =
    TIMEZONE_OPTIONS.find((t) => t.value === targetTz)?.offsetHours ?? 8;
  const shifted = new Date(utcMs + targetOffset * 3600 * 1000);

  const outYear = shifted.getUTCFullYear();
  const outMonth = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const outDay = String(shifted.getUTCDate()).padStart(2, "0");
  const outHour = String(shifted.getUTCHours()).padStart(2, "0");
  const outMin = String(shifted.getUTCMinutes()).padStart(2, "0");

  const outDate = `${outYear}-${outMonth}-${outDay}`;
  const baseMid = Date.UTC(year, month - 1, day);
  const outMid = Date.UTC(outYear, shifted.getUTCMonth(), shifted.getUTCDate());
  const dayDelta = Math.round((outMid - baseMid) / (24 * 3600 * 1000));

  return { date: outDate, time: `${outHour}:${outMin}`, dayDelta };
}

/**
 * Shift a date+time pair by deltaMinutes (e.g. -60 to fix UTC+9 -> UTC+8 1-hour offset).
 */
export function shiftDateTime(
  dateStr: string,
  timeStr: string,
  deltaMinutes: number
): { date: string; time: string } {
  const [year, month, day] = dateStr.split("-").map(Number);
  const [hour, minute] = timeStr.split(":").map(Number);
  const dt = new Date(Date.UTC(year, month - 1, day, hour, minute + deltaMinutes));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  const hh = String(dt.getUTCHours()).padStart(2, "0");
  const mm = String(dt.getUTCMinutes()).padStart(2, "0");
  return { date: `${y}-${m}-${d}`, time: `${hh}:${mm}` };
}

/**
 * Format YYYY-MM-DD into Chinese date label with weekday: e.g. "2026年12月29日 星期二"
 */
export function formatChineseDate(dateStr: string): string {
  const [year, month, day] = dateStr.split("-").map(Number);
  const d = new Date(Date.UTC(year, month - 1, day));
  const weekdays = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];
  const weekday = weekdays[d.getUTCDay()];
  return `${year}年${month}月${day}日 ${weekday}`;
}

/**
 * Get current date and HH:mm in Asia/Shanghai (UTC+8).
 */
export function getNowInShanghai(): { date: string; time: string; minutesOfDay: number } {
  const now = new Date();
  const shanghaiMs = now.getTime() + 8 * 3600 * 1000;
  const d = new Date(shanghaiMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  const hh = d.getUTCHours();
  const mm = d.getUTCMinutes();
  return {
    date: `${y}-${m}-${day}`,
    time: `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`,
    minutesOfDay: hh * 60 + mm,
  };
}

export function timeToMinutes(timeStr: string): number {
  const [h, m] = timeStr.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}
