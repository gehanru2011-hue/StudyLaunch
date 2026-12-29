import type { StudyEvent } from "../types/study.js";

export interface Sm2ReviewCard {
  eventId: string;
  easiness: number; // default 2.5, floor 1.3
  intervalDays: number;
  repetitions: number;
  nextReviewDate: string; // "YYYY-MM-DD"
  lastQuality?: number;
  lastReviewedAt?: string;
}

export type DigestQueueReason =
  | "unchecked"
  | "checklist_gap"
  | "sm2_due"
  | "incomplete";

export interface DigestReviewItem {
  event: StudyEvent;
  reason: DigestQueueReason;
  reasonLabel: string;
  priority: number;
  missingChecklistCount: number;
  card?: Sm2ReviewCard;
}

export function addDaysIso(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return dateStr;
  d.setUTCDate(d.getUTCDate() + Math.max(0, Math.round(days)));
  return d.toISOString().slice(0, 10);
}

/**
 * Standard SuperMemo-2 (SM-2) interval scheduling update.
 * quality: 0 = 完全忘记, 2 = 模糊卡壳, 4 = 基本掌握, 5 = 熟练精通
 */
export function computeNextSm2(
  prev: Sm2ReviewCard | undefined,
  eventId: string,
  quality: 0 | 2 | 4 | 5,
  todayDate: string
): Sm2ReviewCard {
  const prevEf = prev?.easiness ?? 2.5;
  const prevReps = prev?.repetitions ?? 0;
  const prevInterval = prev?.intervalDays ?? 0;

  let repetitions: number;
  let intervalDays: number;

  if (quality < 3) {
    repetitions = 0;
    intervalDays = 1;
  } else {
    repetitions = prevReps + 1;
    if (repetitions === 1) {
      intervalDays = 1;
    } else if (repetitions === 2) {
      intervalDays = 3;
    } else {
      intervalDays = Math.max(4, Math.round(prevInterval * prevEf));
    }
  }

  const nextEf = Math.max(
    1.3,
    Number(
      (prevEf + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02))).toFixed(2)
    )
  );

  return {
    eventId,
    easiness: nextEf,
    intervalDays,
    repetitions,
    nextReviewDate: addDaysIso(todayDate, intervalDays),
    lastQuality: quality,
    lastReviewedAt: new Date().toISOString(),
  };
}

/**
 * Dynamically builds the Digest Day (消化日) review queue from:
 * 1) Courses whose check-in was explicitly cancelled (completedMap[id] === false)
 * 2) Courses with unchecked practice checklist items
 * 3) Courses whose SM-2 nextReviewDate <= targetDate
 * 4) Past incomplete study/practice courses (ev.date < targetDate && !ev.completed)
 */
export function buildDigestReviewQueue(
  events: StudyEvent[],
  completedMap: Record<string, boolean>,
  checklistMap: Record<string, boolean[]>,
  sm2Map: Record<string, Sm2ReviewCard>,
  targetDate: string
): DigestReviewItem[] {
  const queue: DigestReviewItem[] = [];

  for (const ev of events) {
    if (ev.category !== "study" && ev.category !== "practice") continue;
    if (ev.date > targetDate) continue;

    const card = sm2Map[ev.id];
    const checklist = checklistMap[ev.id];
    const missingChecklistCount = Array.isArray(checklist)
      ? checklist.filter((v) => !v).length
      : 0;
    const explicitlyUnchecked = completedMap[ev.id] === false;
    const isCompleted = Boolean(completedMap[ev.id] ?? ev.completed);

    if (explicitlyUnchecked) {
      queue.push({
        event: ev,
        reason: "unchecked",
        reasonLabel: "取消打卡 · 需重新巩固",
        priority: 1,
        missingChecklistCount,
        card,
      });
      continue;
    }

    if (missingChecklistCount > 0) {
      queue.push({
        event: ev,
        reason: "checklist_gap",
        reasonLabel: `自测清单缺 ${missingChecklistCount} 项`,
        priority: 2,
        missingChecklistCount,
        card,
      });
      continue;
    }

    if (card && card.nextReviewDate <= targetDate) {
      queue.push({
        event: ev,
        reason: "sm2_due",
        reasonLabel: `SM-2 复习到期 (间隔 ${card.intervalDays} 天)`,
        priority: 3,
        missingChecklistCount: 0,
        card,
      });
      continue;
    }

    if (!isCompleted && ev.date < targetDate) {
      queue.push({
        event: ev,
        reason: "incomplete",
        reasonLabel: "往日未打卡待补齐",
        priority: 4,
        missingChecklistCount: 0,
        card,
      });
    }
  }

  return queue.sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    return a.event.date.localeCompare(b.event.date);
  });
}
