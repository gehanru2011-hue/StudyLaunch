import type { DisplayTimezone } from "../types/study.js";

export const TIMEZONE_OPTIONS: Array<{ value: DisplayTimezone; label: string; offsetHours: number }> = [
  { value: "Asia/Shanghai", label: "Asia/Shanghai (UTC+8)", offsetHours: 8 },
  { value: "Asia/Tokyo", label: "Asia/Tokyo (UTC+9)", offsetHours: 9 },
  { value: "UTC", label: "UTC (UTC+0)", offsetHours: 0 },
];

const pad2 = (n: number) => String(n).padStart(2, "0");
const formatUtcParts = (d: Date) => ({
  date: `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`,
  time: `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`,
});

export function convertFromShanghai(dateStr: string, timeStr: string, targetTz: DisplayTimezone): { date: string; time: string; dayDelta: number } {
  if (targetTz === "Asia/Shanghai") return { date: dateStr, time: timeStr, dayDelta: 0 };
  const [year, month, day] = dateStr.split("-").map(Number);
  const [hour, minute] = timeStr.split(":").map(Number);
  const targetOffset = TIMEZONE_OPTIONS.find((t) => t.value === targetTz)?.offsetHours ?? 8;
  const shifted = new Date(Date.UTC(year, month - 1, day, hour - 8 + targetOffset, minute));
  const outMid = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate());
  const dayDelta = Math.round((outMid - Date.UTC(year, month - 1, day)) / 86400_000);
  return { ...formatUtcParts(shifted), dayDelta };
}

export function shiftDateTime(dateStr: string, timeStr: string, deltaMinutes: number): { date: string; time: string } {
  const [year, month, day] = dateStr.split("-").map(Number);
  const [hour, minute] = timeStr.split(":").map(Number);
  return formatUtcParts(new Date(Date.UTC(year, month - 1, day, hour, minute + deltaMinutes)));
}

export function formatChineseDate(dateStr: string): string {
  const [year, month, day] = dateStr.split("-").map(Number);
  const weekdays = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];
  return `${year}年${month}月${day}日 ${weekdays[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]}`;
}

export function getNowInShanghai(): { date: string; time: string; minutesOfDay: number } {
  const d = new Date(Date.now() + 8 * 3600 * 1000);
  return { ...formatUtcParts(d), minutesOfDay: d.getUTCHours() * 60 + d.getUTCMinutes() };
}

export function timeToMinutes(timeStr: string): number {
  const [h, m] = timeStr.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}
