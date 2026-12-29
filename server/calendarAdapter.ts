import type { StudyEvent } from "../src/types/study.js";
import { classifyEvent, parseIcsContent } from "../src/utils/icsParser.js";

export interface CalendarSyncResult {
  configured: boolean;
  mode: "api" | "ics_url" | "none";
  events?: StudyEvent[];
  timezoneFixedCount?: number;
  message: string;
}

interface GoogleCalendarApiItem {
  id?: string;
  summary?: string;
  description?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
}

function isoToShanghaiDateTime(iso: string): { date: string; time: string } {
  // Handle date-only strings YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    return { date: iso, time: "08:00" };
  }
  const dt = new Date(iso);
  const shanghaiMs = dt.getTime() + 8 * 3600 * 1000;
  const s = new Date(shanghaiMs);
  const y = s.getUTCFullYear();
  const m = String(s.getUTCMonth() + 1).padStart(2, "0");
  const d = String(s.getUTCDate()).padStart(2, "0");
  const hh = String(s.getUTCHours()).padStart(2, "0");
  const mm = String(s.getUTCMinutes()).padStart(2, "0");
  return { date: `${y}-${m}-${d}`, time: `${hh}:${mm}` };
}

export function getCalendarAdapterStatus(): {
  googleCalendarConfigured: boolean;
  googleCalendarMode: "api" | "ics_url" | "none";
} {
  if (process.env.GOOGLE_CALENDAR_API_KEY && process.env.GOOGLE_CALENDAR_ID) {
    return { googleCalendarConfigured: true, googleCalendarMode: "api" };
  }
  if (process.env.GOOGLE_CALENDAR_ICS_URL) {
    return { googleCalendarConfigured: true, googleCalendarMode: "ics_url" };
  }
  return { googleCalendarConfigured: false, googleCalendarMode: "none" };
}

/**
 * Read-only Google Calendar sync adapter (enabled via environment variables; no forced login).
 */
export async function syncReadOnlyGoogleCalendar(): Promise<CalendarSyncResult> {
  const apiKey = process.env.GOOGLE_CALENDAR_API_KEY;
  const calendarId = process.env.GOOGLE_CALENDAR_ID;
  const icsUrl = process.env.GOOGLE_CALENDAR_ICS_URL;

  if (apiKey && calendarId) {
    const params = new URLSearchParams({
      key: apiKey,
      singleEvents: "true",
      orderBy: "startTime",
      timeZone: "Asia/Shanghai",
      maxResults: "250",
    });
    const url = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
      calendarId
    )}/events?${params.toString()}`;

    const resp = await fetch(url);
    if (!resp.ok) {
      throw new Error(`Google Calendar API 请求失败 (HTTP ${resp.status})`);
    }
    const data = (await resp.json()) as { items?: GoogleCalendarApiItem[] };
    const events: StudyEvent[] = [];

    for (const [idx, item] of (data.items ?? []).entries()) {
      const startIso = item.start?.dateTime || item.start?.date;
      const endIso = item.end?.dateTime || item.end?.date;
      if (!startIso) continue;
      const start = isoToShanghaiDateTime(startIso);
      const end = endIso ? isoToShanghaiDateTime(endIso) : start;
      const title = (item.summary || "未命名日程").trim();
      const description = (item.description || title).trim();
      const { category, subject } = classifyEvent(title, description);
      const dayMatch = title.match(/\[?(Day\s*\d+(?:\s*消化日\d*)?)\]?/i);

      events.push({
        id: `gcal-${item.id || idx}`,
        dayLabel: dayMatch ? dayMatch[1].trim() : undefined,
        date: start.date,
        startTime: start.time,
        endTime: end.time,
        title,
        description,
        category,
        subject,
        completed: false,
      });
    }

    return {
      configured: true,
      mode: "api",
      events,
      timezoneFixedCount: 0,
      message: `已通过 Google Calendar 只读 API 同步 ${events.length} 条日程（Asia/Shanghai）。`,
    };
  }

  if (icsUrl) {
    const resp = await fetch(icsUrl);
    if (!resp.ok) {
      throw new Error(`只读 .ics 订阅地址拉取失败 (HTTP ${resp.status})`);
    }
    const icsText = await resp.text();
    const parsed = parseIcsContent(icsText);
    return {
      configured: true,
      mode: "ics_url",
      events: parsed.events,
      timezoneFixedCount: parsed.timezoneFixedCount,
      message: `已通过只读 .ics 订阅同步 ${parsed.events.length} 条日程。`,
    };
  }

  return {
    configured: false,
    mode: "none",
    message:
      "未配置 Google Calendar 只读同步环境变量（GOOGLE_CALENDAR_API_KEY + GOOGLE_CALENDAR_ID 或 GOOGLE_CALENDAR_ICS_URL）。当前可直接使用内置快照或导入本地 .ics 文件。",
  };
}
