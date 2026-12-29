import { describe, expect, it } from "vitest";
import scheduleData from "../data/schedule.json";
import type { StudyEvent } from "../src/types/study.js";
import { parseIcsContent } from "../src/utils/icsParser.js";
import { convertFromShanghai, formatChineseDate } from "../src/utils/timezone.js";
import { buildOfflineFallbackPack } from "../src/utils/fallbackPack.js";

describe("timezone utilities", () => {
  it("converts Asia/Shanghai to Asia/Tokyo (+1h) and UTC (-8h) accurately", () => {
    expect(convertFromShanghai("2026-12-29", "18:00", "Asia/Shanghai")).toEqual({
      date: "2026-12-29",
      time: "18:00",
      dayDelta: 0,
    });
    expect(convertFromShanghai("2026-12-29", "23:30", "Asia/Tokyo")).toEqual({
      date: "2026-12-30",
      time: "00:30",
      dayDelta: 1,
    });
    expect(convertFromShanghai("2026-12-29", "07:30", "UTC")).toEqual({
      date: "2026-12-28",
      time: "23:30",
      dayDelta: -1,
    });
  });

  it("formats Chinese date with correct weekday", () => {
    expect(formatChineseDate("2026-12-29")).toBe("2026年12月29日 星期二");
  });
});

describe("ICS parser & UTC+9 offset fix", () => {
  it("parses VEVENTs, fixes Asia/Tokyo (UTC+9) 1-hour offset to UTC+8, and classifies events", () => {
    const sampleIcs = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "X-WR-TIMEZONE:Asia/Tokyo",
      "BEGIN:VEVENT",
      "UID:math-1",
      "DTSTART;TZID=Asia/Tokyo:20261229T190000",
      "DTEND;TZID=Asia/Tokyo:20261229T201500",
      "SUMMARY:[Day 1] 数学必修一 3.1 函数概念与表示",
      "DESCRIPTION:函数三要素与定义域求法",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:rest-1",
      "DTSTART;TZID=Asia/Tokyo:20261229T201500",
      "DTEND;TZID=Asia/Tokyo:20261229T203000",
      "SUMMARY:☕ 课间休息 1",
      "DESCRIPTION:补水拉伸",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:frc-1",
      "DTSTART;TZID=Asia/Shanghai:20270109T200000",
      "DTEND;TZID=Asia/Shanghai:20270109T223000",
      "SUMMARY:FRC 2027 Robotics Kickoff",
      "DESCRIPTION:赛季发布会",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    const result = parseIcsContent(sampleIcs);
    expect(result.events).toHaveLength(3);
    expect(result.timezoneFixedCount).toBe(2);

    const math = result.events[0];
    expect(math.date).toBe("2026-12-29");
    expect(math.startTime).toBe("18:00");
    expect(math.endTime).toBe("19:15");
    expect(math.category).toBe("study");
    expect(math.subject).toBe("数学");

    const rest = result.events[1];
    expect(rest.category).toBe("routine");

    const frc = result.events[2];
    expect(frc.category).toBe("special");
    expect(frc.specialUrl).toContain("firstinspires.org");
  });
});

describe("built-in schedule.json invariants", () => {
  const events = scheduleData.events as StudyEvent[];

  it("covers 2026-12-29 through 2027-01-11 with real synced events", () => {
    const dates = Array.from(new Set(events.map((e) => e.date))).sort();
    expect(dates[0]).toBe("2026-12-29");
    expect(dates[dates.length - 1]).toBe("2027-01-11");
    expect(dates).toHaveLength(14);
    expect(events.length).toBeGreaterThanOrEqual(100);
  });

  it("has properly normalized Asia/Shanghai HH:mm times across all events", () => {
    for (const ev of events) {
      expect(ev.startTime).toMatch(/^\d{2}:\d{2}$/);
      expect(ev.endTime).toMatch(/^\d{2}:\d{2}$/);
    }
  });
});

describe("offline fallback learning pack", () => {
  it("never fabricates grounded_verified links for academic offline fallback", () => {
    const mathEvent = (scheduleData.events as StudyEvent[]).find(
      (e) => e.category === "study" && e.subject === "数学"
    )!;
    const pack = buildOfflineFallbackPack(mathEvent);
    expect(pack.directResources.length).toBeGreaterThanOrEqual(3);
    expect(
      pack.directResources.every((r) => r.sourceType === "search_redirect")
    ).toBe(true);
    expect(pack.practiceChecklist.length).toBeGreaterThanOrEqual(2);
  });
});
