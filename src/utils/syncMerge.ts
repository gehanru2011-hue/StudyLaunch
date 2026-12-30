import type { DistractionRecord } from "../types/study.js";
import type { Sm2ReviewCard } from "./spacedRepetition.js";

/**
 * Lossless merge for focus & distraction stats: never lets focusSec or awayCount go backward.
 */
export function mergeDistractionMaps(
  local: Record<string, DistractionRecord>,
  remote?: Record<string, DistractionRecord>
): Record<string, DistractionRecord> {
  if (!remote) return local;
  const merged: Record<string, DistractionRecord> = { ...local };
  for (const [id, r] of Object.entries(remote)) {
    const l = merged[id];
    merged[id] = l
      ? {
          focusSec: Math.max(l.focusSec || 0, r.focusSec || 0),
          awayCount: Math.max(l.awayCount || 0, r.awayCount || 0),
          awaySec: Math.max(l.awaySec || 0, r.awaySec || 0),
        }
      : { focusSec: r.focusSec || 0, awayCount: r.awayCount || 0, awaySec: r.awaySec || 0 };
  }
  return merged;
}

/**
 * Lossless merge for SM-2 spaced repetition cards: keeps the card with the newer review timestamp.
 */
export function mergeSm2Maps(
  local: Record<string, Sm2ReviewCard>,
  remote?: Record<string, Sm2ReviewCard>
): Record<string, Sm2ReviewCard> {
  if (!remote) return local;
  const merged: Record<string, Sm2ReviewCard> = { ...local };
  for (const [id, r] of Object.entries(remote)) {
    const l = merged[id];
    if (!l) { merged[id] = r; continue; }
    const lTs = l.lastReviewedAt || "";
    const rTs = r.lastReviewedAt || "";
    if (rTs > lTs || (rTs === lTs && (r.repetitions || 0) >= (l.repetitions || 0))) {
      merged[id] = r;
    }
  }
  return merged;
}

/**
 * Trim AI chat history for compact cross-device sync (keeps last 20 messages per course, strips heavy base64 images).
 */
export function compactChatMapForSync<T extends { role: string; content: string; model?: string }>(
  chatMap: Record<string, T[]>
): Record<string, Array<{ role: string; content: string; model?: string }>> {
  const out: Record<string, Array<{ role: string; content: string; model?: string }>> = {};
  for (const [evId, msgs] of Object.entries(chatMap)) {
    if (!Array.isArray(msgs) || msgs.length === 0) continue;
    out[evId] = msgs.slice(-20).map((m) => ({
      role: m.role,
      content: String(m.content || "").slice(0, 6000),
      ...(m.model ? { model: m.model } : {}),
    }));
  }
  return out;
}
