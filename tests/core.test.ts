import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import scheduleData from "../data/schedule.json";
import type { StudyEvent } from "../src/types/study.js";
import { parseIcsContent } from "../src/utils/icsParser.js";
import { convertFromShanghai, formatChineseDate } from "../src/utils/timezone.js";
import { buildOfflineFallbackPack } from "../src/utils/fallbackPack.js";
import {
  buildDigestReviewQueue,
  computeNextSm2,
} from "../src/utils/spacedRepetition.js";
import { generateLocalTextbookSchedule } from "../server/aiScheduleService.js";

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

describe("SM-2 spaced repetition & digest day review queue", () => {
  it("schedules next intervals cleanly and resets on lapse", () => {
    const r1 = computeNextSm2(undefined, "e1", 5, "2026-12-29");
    expect(r1.repetitions).toBe(1);
    expect(r1.intervalDays).toBe(1);
    expect(r1.nextReviewDate).toBe("2026-12-30");

    const r2 = computeNextSm2(r1, "e1", 4, "2026-12-30");
    expect(r2.repetitions).toBe(2);
    expect(r2.intervalDays).toBe(3);
    expect(r2.nextReviewDate).toBe("2027-01-02");

    const lapse = computeNextSm2(r2, "e1", 0, "2027-01-02");
    expect(lapse.repetitions).toBe(0);
    expect(lapse.intervalDays).toBe(1);
  });

  it("queues unchecked courses and checklist gaps automatically for digest day", () => {
    const sampleEvents: StudyEvent[] = [
      {
        id: "ev-unchecked",
        date: "2026-12-29",
        startTime: "08:15",
        endTime: "09:45",
        title: "数学必修一 3.1 函数",
        description: "",
        category: "study",
        subject: "数学",
        completed: false,
      },
      {
        id: "ev-gap",
        date: "2026-12-29",
        startTime: "10:05",
        endTime: "11:35",
        title: "物理必修一 3.1 重力",
        description: "",
        category: "study",
        subject: "物理",
        completed: true,
      },
    ];

    const queue = buildDigestReviewQueue(
      sampleEvents,
      { "ev-unchecked": false, "ev-gap": true },
      { "ev-gap": [true, false, true] },
      {},
      "2026-12-31"
    );
    expect(queue).toHaveLength(2);
    expect(queue[0].reason).toBe("unchecked");
    expect(queue[1].reason).toBe("checklist_gap");
    expect(queue[1].missingChecklistCount).toBe(1);
  });
});

describe("AI textbook schedule local generator", () => {
  it("generates textbook-aligned schedule with custom start/end times and digest day", () => {
    const generated = generateLocalTextbookSchedule({
      textbookEdition: "苏教版",
      grade: "高一",
      subjects: ["数学", "物理"],
      startDate: "2026-12-29",
      endDate: "2026-12-31",
      dailyStartTime: "08:30",
      dailyEndTime: "17:00",
      digestEveryDays: 3,
    });
    expect(generated.length).toBeGreaterThanOrEqual(8);
    expect(generated[0].startTime).toBe("08:30");
    expect(generated.some((e) => e.category === "review" && e.date === "2026-12-31")).toBe(true);
    expect(generated.some((e) => e.title.includes("苏教版"))).toBe(true);
  });
});

describe("Sign in with ChatGPT OAuth non-downgrade guard", () => {
  it("preserves official ChatGPT OAuth PKCE flow and exports in chatgptPlanService.ts", () => {
    const src = readFileSync(
      path.join(process.cwd(), "server/chatgptPlanService.ts"),
      "utf-8"
    );
    expect(src).toContain("auth.openai.com");
    expect(src).toContain("chatgpt.tokens.use.direct");
    expect(src).toContain("export async function beginChatGptPlanSignIn");
    expect(src).toContain("export async function completeChatGptPlanSignIn");
    expect(src).toContain("export async function callChatGptPlanResponses");
  });
});


import {
  classifyDevice,
  computeDeviceScale,
} from "../src/utils/deviceProfile.js";

describe("deviceProfile", () => {
  it("classifies phone, tablet (including iPadOS desktop UA & Android tablet), and desktop", () => {
    expect(
      classifyDevice({ ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", width: 390, height: 844, touchPoints: 5, coarse: true })
    ).toBe("phone");
    expect(
      classifyDevice({ ua: "Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile", width: 412, height: 915, touchPoints: 5, coarse: true })
    ).toBe("phone");
    expect(
      classifyDevice({ ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", width: 820, height: 1180, touchPoints: 5, coarse: true })
    ).toBe("tablet");
    expect(
      classifyDevice({ ua: "Mozilla/5.0 (Linux; Android 14; SM-X910) AppleWebKit/537.36", width: 1024, height: 768, touchPoints: 5, coarse: true })
    ).toBe("tablet");
    expect(
      classifyDevice({ ua: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)", width: 1440, height: 900, touchPoints: 0, coarse: false })
    ).toBe("desktop");
  });

  it("computes DPI tier, estimated DPI, root font size, and touch target size per device", () => {
    const phone3x = computeDeviceScale("phone", 3, 390);
    expect(phone3x.dpiTier).toBe("3x");
    expect(phone3x.estimatedDpi).toBe(288);
    expect(phone3x.tapMinPx).toBe(44);

    const tablet2x = computeDeviceScale("tablet", 2, 820);
    expect(tablet2x.dpiTier).toBe("2x");
    expect(tablet2x.estimatedDpi).toBe(192);
    expect(tablet2x.tapMinPx).toBe(44);

    const desktop4k = computeDeviceScale("desktop", 2, 2560);
    expect(desktop4k.dpiTier).toBe("2x");
    expect(desktop4k.fontBasePx).toBeGreaterThan(16);
  });
});

import {
  loadParentProgressSnapshot,
  saveParentProgressSnapshot,
  validateStrongPassword,
} from "../server/parentPortalService.js";

describe("parentPortal password security", () => {
  it("rejects short, single-class, and common weak passwords; accepts strong ones", () => {
    expect(validateStrongPassword("123456")).not.toBeNull();
    expect(validateStrongPassword("12345678")).not.toBeNull();
    expect(validateStrongPassword("abcdefgh")).not.toBeNull();
    expect(validateStrongPassword("password1")).not.toBeNull();
    expect(validateStrongPassword("Study2026!")).toBeNull();
  });
});

describe("cross-device full-state sync", () => {
  it("round-trips progress, notes, mistakes, reports, SM-2, custom events, students, and timezone across devices", async () => {
    const before = await loadParentProgressSnapshot();
    try {
      const payload = {
        completedIds: ["ev-sync-1"],
        completedKeys: ["2026-12-29|数学函数单调性"],
        checklistMap: { "ev-sync-1": [true, false, true] },
        distractionMap: { "ev-sync-1": { awayCount: 1, awaySec: 12, focusSec: 900 } },
        lessonNotesMap: {
          "ev-sync-1": [
            { id: "n-1", kind: "doubt", text: "定义域边界开闭区间容易弄混", createdAt: "2026-12-29T10:00:00.000Z" },
            { id: "n-2", kind: "note", text: "先求定义域再判单调性", createdAt: "2026-12-29T10:05:00.000Z" },
          ],
        },
        lessonReportsMap: {
          "ev-sync-1": { title: "函数单调性结课报告", markdown: "# 总结\n已掌握", modelUsed: "gpt-4o-mini", source: "openai-compatible", generatedAt: "2026-12-29T10:30:00.000Z" },
        },
        sm2Map: {
          "ev-sync-1": { eventId: "ev-sync-1", easiness: 2.6, intervalDays: 3, repetitions: 2, nextReviewDate: "2027-01-01" },
        },
        customEvents: [{ id: "ev-sync-1", date: "2026-12-29", startTime: "08:30", endTime: "09:45", title: "数学函数单调性", description: "测试", category: "study", subject: "数学", completed: true }],
        sourceMeta: { type: "ics", label: "跨端测试课表 (1 节)", updatedAt: "2026-12-29T10:00:00.000Z", eventCount: 1 },
        students: [{ id: "default", name: "测试同学", grade: "高一", textbookEdition: "人教A版", createdAt: "2026-12-29T00:00:00.000Z" }],
        activeStudentId: "default",
        timezone: "Asia/Tokyo",
        lastDate: "2026-12-29",
        lastEventId: "ev-sync-1",
        lastEventTitle: "数学函数单调性",
        activityLog: [{ eventId: "ev-sync-1", title: "数学函数单调性", subject: "数学", date: "2026-12-29", action: "completed" as const, timestamp: "2026-12-29T10:30:00.000Z" }],
        updatedAt: new Date().toISOString(),
      };
      const saved = await saveParentProgressSnapshot(payload, { isAdmin: true });
      expect(saved.completedCount).toBe(1);

      const loaded = await loadParentProgressSnapshot();
      expect(loaded.completedIds).toEqual(payload.completedIds);
      expect(loaded.checklistMap).toEqual(payload.checklistMap);
      expect(loaded.distractionMap).toEqual(payload.distractionMap);
      expect(loaded.lessonNotesMap).toEqual(payload.lessonNotesMap);
      expect(loaded.lessonReportsMap).toEqual(payload.lessonReportsMap);
      expect(loaded.sm2Map).toEqual(payload.sm2Map);
      expect(loaded.customEvents).toEqual(payload.customEvents);
      expect(loaded.sourceMeta).toEqual(payload.sourceMeta);
      expect(loaded.students).toEqual(payload.students);
      expect(loaded.activeStudentId).toBe("default");
      expect(loaded.timezone).toBe("Asia/Tokyo");
    } finally {
      await saveParentProgressSnapshot(before, { isAdmin: true });
    }
  });
});


import {
  compactChatMapForSync,
  mergeDistractionMaps,
  mergeSm2Maps,
} from "../src/utils/syncMerge.js";

describe("lossless cross-device sync merge", () => {
  it("never lets focusSec or awayCount regress when merging two devices", () => {
    const merged = mergeDistractionMaps(
      { ev1: { focusSec: 600, awayCount: 1, awaySec: 15 } },
      { ev1: { focusSec: 420, awayCount: 3, awaySec: 40 }, ev2: { focusSec: 300, awayCount: 0, awaySec: 0 } }
    );
    expect(merged.ev1).toEqual({ focusSec: 600, awayCount: 3, awaySec: 40 });
    expect(merged.ev2.focusSec).toBe(300);
  });

  it("keeps the newer SM-2 review card and compacts AI chat history safely", () => {
    const sm2 = mergeSm2Maps(
      { ev1: { eventId: "ev1", easiness: 2.5, intervalDays: 1, repetitions: 1, nextReviewDate: "2026-12-30", lastReviewedAt: "2026-12-29T08:00:00.000Z" } },
      { ev1: { eventId: "ev1", easiness: 2.6, intervalDays: 3, repetitions: 2, nextReviewDate: "2027-01-01", lastReviewedAt: "2026-12-29T10:00:00.000Z" } }
    );
    expect(sm2.ev1.repetitions).toBe(2);

    const compacted = compactChatMapForSync({
      ev1: Array.from({ length: 25 }, (_, i) => ({ role: "user", content: `msg-${i}`, imageDataUrls: ["data:image/jpeg;base64,AAA"] })),
    });
    expect(compacted.ev1).toHaveLength(20);
    expect(compacted.ev1[0].content).toBe("msg-5");
    expect("imageDataUrls" in compacted.ev1[0]).toBe(false);
  });
});
