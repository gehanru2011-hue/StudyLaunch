import type { EventCategory, StudyEvent, StudySubject } from "../types/study.js";
import { shiftDateTime } from "./timezone.js";

export interface IcsParseResult {
  events: StudyEvent[];
  timezoneFixedCount: number;
  sourceCalendarTz?: string;
}

const ROUTINE_KEYWORDS = [
  "起床",
  "课间",
  "休息",
  "午休",
  "午餐",
  "午饭",
  "茶歇",
  "运动",
  "晚餐",
  "晚饭",
  "睡前",
  "睡觉",
  "早餐",
  "洗漱",
  "放空",
  "散步",
];

const SPECIAL_KEYWORDS = ["FRC", "Robotics", "Kickoff", "竞赛开幕", "发布会", "仪式"];

const REVIEW_KEYWORDS = ["消化日", "复盘", "错题", "周测", "阶段总结", "整理"];

const PRACTICE_KEYWORDS = ["习题", "练习", "刷题", "默写", "晚间强化", "强化训练", "真题", "巩固"];

export function classifyEvent(
  title: string,
  description: string
): { category: EventCategory; subject: StudySubject } {
  const text = `${title} ${description}`;

  if (SPECIAL_KEYWORDS.some((kw) => text.toLowerCase().includes(kw.toLowerCase()))) {
    return { category: "special", subject: "其他" };
  }

  if (ROUTINE_KEYWORDS.some((kw) => title.includes(kw))) {
    return { category: "routine", subject: "其他" };
  }

  const subject = detectSubject(title, description);

  if (REVIEW_KEYWORDS.some((kw) => title.includes(kw))) {
    return { category: "review", subject };
  }

  if (PRACTICE_KEYWORDS.some((kw) => title.includes(kw))) {
    return { category: "practice", subject };
  }

  return { category: "study", subject };
}

export function detectSubject(title: string, description: string): StudySubject {
  const combined = `${title} ${description}`;
  const subjects: Array<{ subject: StudySubject; keywords: string[] }> = [
    { subject: "数学", keywords: ["数学", "函数", "三角", "不等式", "向量", "集合"] },
    { subject: "化学", keywords: ["化学", "离子", "氧化还原", "物质的量", "钠", "氯", "铁", "元素周期"] },
    { subject: "物理", keywords: ["物理", "匀变速", "牛顿", "力学", "相互作用", "运动学", "受力"] },
    { subject: "地理", keywords: ["地理", "大气", "水循环", "地貌", "地球", "植被", "土壤"] },
    { subject: "英语", keywords: ["英语", "单词", "语法", "阅读理解", "完形", "必修一 U", "Unit"] },
    { subject: "语文", keywords: ["语文", "古诗", "文言文", "赤壁赋", "劝学", "现代文", "作文"] },
    { subject: "政治", keywords: ["政治", "思想政治", "中国特色社会主义", "经济与社会"] },
    { subject: "历史", keywords: ["历史", "纲要", "古代史", "近代史", "秦汉", "唐宋"] },
  ];

  // Check if title mixes multiple subjects (e.g. "英语必修一 U1 & 政治必修一")
  const titleHits = subjects.filter((item) =>
    item.keywords.some((kw) => title.includes(kw))
  );
  if (titleHits.length >= 2) {
    return "综合";
  }
  if (titleHits.length === 1) {
    return titleHits[0].subject;
  }

  const descHits = subjects.filter((item) =>
    item.keywords.some((kw) => combined.includes(kw))
  );
  if (descHits.length >= 2) return "综合";
  if (descHits.length === 1) return descHits[0].subject;
  return "综合";
}

function unescapeIcsText(raw: string): string {
  return raw
    .replace(/\\n/gi, "\n")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\")
    .trim();
}

function parseIcsDateTimeToShanghai(
  value: string,
  tzid?: string
): { date: string; time: string; wasUtcPlus9: boolean } | null {
  const clean = value.trim();
  // Format: YYYYMMDDTHHMMSSZ or YYYYMMDDTHHMMSS or YYYYMMDD
  const match = clean.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);
  if (!match) return null;

  const [, y, m, d, hh = "08", mm = "00", , isUtc] = match;
  const dateStr = `${y}-${m}-${d}`;
  const timeStr = `${hh}:${mm}`;

  if (isUtc === "Z") {
    // UTC -> Asia/Shanghai (+8h)
    const shifted = shiftDateTime(dateStr, timeStr, 8 * 60);
    return { ...shifted, wasUtcPlus9: false };
  }

  const normalizedTz = (tzid || "").toUpperCase();
  if (
    normalizedTz.includes("TOKYO") ||
    normalizedTz.includes("SEOUL") ||
    normalizedTz.includes("UTC+9") ||
    normalizedTz.includes("GMT+9")
  ) {
    // Convert UTC+9 to Asia/Shanghai (UTC+8): subtract 1 hour
    const shifted = shiftDateTime(dateStr, timeStr, -60);
    return { ...shifted, wasUtcPlus9: true };
  }

  return { date: dateStr, time: timeStr, wasUtcPlus9: false };
}

/**
 * Detect if the description explicitly states a UTC+8 / Beijing clock time that is
 * 1 hour earlier than a UTC+9-recorded DTSTART (account timezone mismatch bug).
 */
function hasOneHourDescriptionMismatch(
  parsedTime: string,
  description: string
): boolean {
  const match = description.match(/(?:北京时间|UTC\+8|实际时间)?\s*(\d{1,2}:\d{2})\s*[-–~]/);
  if (!match) return false;
  const [dh, dm] = match[1].split(":").map(Number);
  const [ph, pm] = parsedTime.split(":").map(Number);
  return ph * 60 + pm - (dh * 60 + dm) === 60;
}

/**
 * Parse RFC 5545 .ics calendar content into StudyEvent[].
 * Supports automatic Asia/Shanghai (UTC+8) normalization and UTC+9 1-hour offset repair.
 */
export function parseIcsContent(
  icsText: string,
  options?: { forceFixUtc9Offset?: boolean }
): IcsParseResult {
  // Unfold folded lines per RFC 5545 (CRLF/LF followed by space or tab)
  const unfolded = icsText.replace(/\r\n/g, "\n").replace(/\n[ \t]/g, "");
  const lines = unfolded.split("\n");

  let calendarTz: string | undefined;
  const events: StudyEvent[] = [];
  let timezoneFixedCount = 0;

  let inEvent = false;
  let current: Record<string, { value: string; tzid?: string }> = {};

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (!inEvent && line.startsWith("X-WR-TIMEZONE:")) {
      calendarTz = line.slice("X-WR-TIMEZONE:".length).trim();
    }

    if (line === "BEGIN:VEVENT") {
      inEvent = true;
      current = {};
      continue;
    }

    if (line === "END:VEVENT" && inEvent) {
      inEvent = false;
      const summary = unescapeIcsText(current["SUMMARY"]?.value || "未命名日程");
      const description = unescapeIcsText(current["DESCRIPTION"]?.value || "");
      const uid = current["UID"]?.value || `ics-${events.length + 1}`;
      const startRaw = current["DTSTART"];
      const endRaw = current["DTEND"];

      if (startRaw) {
        const startTz = startRaw.tzid || calendarTz;
        const endTz = endRaw?.tzid || startTz;
        let parsedStart = parseIcsDateTimeToShanghai(startRaw.value, startTz);
        let parsedEnd = endRaw
          ? parseIcsDateTimeToShanghai(endRaw.value, endTz)
          : null;

        if (parsedStart) {
          if (parsedStart.wasUtcPlus9) {
            timezoneFixedCount += 1;
          } else if (
            options?.forceFixUtc9Offset ||
            hasOneHourDescriptionMismatch(parsedStart.time, description)
          ) {
            const fixedStart = shiftDateTime(parsedStart.date, parsedStart.time, -60);
            parsedStart = { ...fixedStart, wasUtcPlus9: true };
            if (parsedEnd) {
              const fixedEnd = shiftDateTime(parsedEnd.date, parsedEnd.time, -60);
              parsedEnd = { ...fixedEnd, wasUtcPlus9: true };
            }
            timezoneFixedCount += 1;
          }

          if (!parsedEnd) {
            const fallbackEnd = shiftDateTime(parsedStart.date, parsedStart.time, 60);
            parsedEnd = { ...fallbackEnd, wasUtcPlus9: false };
          }

          const { category, subject } = classifyEvent(summary, description);
          const dayMatch = summary.match(/\[?(Day\s*\d+(?:\s*消化日\d*)?)\]?/i);

          events.push({
            id: `ics-${uid.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24)}-${events.length}`,
            dayLabel: dayMatch ? dayMatch[1].trim() : undefined,
            date: parsedStart.date,
            startTime: parsedStart.time,
            endTime: parsedEnd.time,
            title: summary,
            description: description || summary,
            category,
            subject,
            completed: false,
            ...(category === "special" && summary.toUpperCase().includes("FRC")
              ? {
                  specialUrl: "https://www.firstinspires.org/robotics/frc/game-and-season",
                  specialUrlLabel: "前往 FIRST Robotics Competition 官方赛季入口",
                }
              : {}),
          });
        }
      }
      continue;
    }

    if (inEvent) {
      const colonIdx = line.indexOf(":");
      if (colonIdx === -1) continue;
      const keyPart = line.slice(0, colonIdx);
      const value = line.slice(colonIdx + 1);
      const [propName, ...params] = keyPart.split(";");
      const tzParam = params.find((p) => p.toUpperCase().startsWith("TZID="));
      const tzid = tzParam ? tzParam.slice(5) : undefined;
      current[propName.toUpperCase()] = { value, tzid };
    }
  }

  events.sort((a, b) =>
    a.date !== b.date
      ? a.date.localeCompare(b.date)
      : a.startTime.localeCompare(b.startTime)
  );

  return {
    events,
    timezoneFixedCount,
    sourceCalendarTz: calendarTz,
  };
}
