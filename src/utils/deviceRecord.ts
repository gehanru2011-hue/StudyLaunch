import type { DeviceProfile, DeviceType, DpiTier } from "./deviceProfile.js";

const RECORD_STORAGE_KEY = "studylaunch_device_record_v1";
const HISTORY_STORAGE_KEY = "studylaunch_device_history_v1";
const MAX_HISTORY_ITEMS = 6;

export interface DeviceUsageRecord {
  deviceId: string;
  deviceType: DeviceType;
  typeLabel: string;
  label: string;
  os: string;
  browser: string;
  dpr: number;
  dpiTier: DpiTier;
  estimatedDpi: number;
  screen: string;
  viewport: string;
  firstSeenAt: string;
  lastSeenAt: string;
  visitCount: number;
  lastStudentId?: string;
  lastStudentName?: string;
  lastDate?: string;
  lastEventId?: string;
  lastEventTitle?: string;
  /** Non-sensitive hint only (email/displayName). Never stores tokens or passwords. */
  lastCloudEmail?: string;
  lastCloudName?: string;
}

export interface DeviceSessionSnapshot {
  visitedAt: string;
  deviceType: DeviceType;
  label: string;
  screen: string;
  dpr: number;
  lastStudentName?: string;
  lastDate?: string;
  lastEventTitle?: string;
  lastCloudEmail?: string;
}

export interface DeviceRecordPatch {
  lastStudentId?: string;
  lastStudentName?: string;
  lastDate?: string;
  lastEventId?: string | null;
  lastEventTitle?: string;
  lastCloudEmail?: string | null;
  lastCloudName?: string | null;
}

function generateDeviceId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function readDeviceRecord(): DeviceUsageRecord | null {
  try {
    const raw = localStorage.getItem(RECORD_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DeviceUsageRecord> & {
      type?: DeviceType;
    };
    if (!parsed || typeof parsed !== "object" || !parsed.deviceId) return null;
    const deviceType: DeviceType =
      parsed.deviceType || parsed.type || "desktop";
    return {
      deviceId: parsed.deviceId,
      deviceType,
      typeLabel:
        parsed.typeLabel ||
        (deviceType === "phone"
          ? "手机"
          : deviceType === "tablet"
          ? "平板"
          : "电脑"),
      label: parsed.label || "未知设备",
      os: parsed.os || "未知系统",
      browser: parsed.browser || "浏览器",
      dpr: typeof parsed.dpr === "number" ? parsed.dpr : 1,
      dpiTier: parsed.dpiTier || (parsed.dpr && parsed.dpr >= 2 ? "2x" : "1x"),
      estimatedDpi:
        typeof parsed.estimatedDpi === "number"
          ? parsed.estimatedDpi
          : Math.round(96 * (parsed.dpr || 1)),
      screen: parsed.screen || "",
      viewport: parsed.viewport || "",
      firstSeenAt: parsed.firstSeenAt || new Date().toISOString(),
      lastSeenAt: parsed.lastSeenAt || new Date().toISOString(),
      visitCount: typeof parsed.visitCount === "number" ? parsed.visitCount : 1,
      lastStudentId: parsed.lastStudentId,
      lastStudentName: parsed.lastStudentName,
      lastDate: parsed.lastDate,
      lastEventId: parsed.lastEventId,
      lastEventTitle: parsed.lastEventTitle,
      lastCloudEmail: parsed.lastCloudEmail,
      lastCloudName: parsed.lastCloudName,
    };
  } catch {
    return null;
  }
}

export function readDeviceHistory(): DeviceSessionSnapshot[] {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as DeviceSessionSnapshot[]) : [];
  } catch {
    return [];
  }
}

/**
 * Records a new page visit on this device (increments visitCount once per session).
 * Returns both the previous record (for the welcome-back resume card) and the updated record.
 */
export function recordDeviceVisit(
  profile: DeviceProfile,
  initialPatch: DeviceRecordPatch = {}
): { prev: DeviceUsageRecord | null; current: DeviceUsageRecord } {
  const prev = readDeviceRecord();
  const now = new Date().toISOString();

  const current: DeviceUsageRecord = {
    deviceId: prev?.deviceId || generateDeviceId(),
    deviceType: profile.type,
    typeLabel: profile.typeLabel,
    label: profile.label,
    os: profile.os,
    browser: profile.browser,
    dpr: profile.dpr,
    dpiTier: profile.dpiTier,
    estimatedDpi: profile.estimatedDpi,
    screen: `${profile.screenWidth}×${profile.screenHeight} @${profile.dpr}x`,
    viewport: `${profile.width}×${profile.height}`,
    firstSeenAt: prev?.firstSeenAt || now,
    lastSeenAt: now,
    visitCount: (prev?.visitCount || 0) + 1,
    lastStudentId: initialPatch.lastStudentId ?? prev?.lastStudentId,
    lastStudentName: initialPatch.lastStudentName ?? prev?.lastStudentName,
    lastDate: initialPatch.lastDate ?? prev?.lastDate,
    lastEventId:
      initialPatch.lastEventId === undefined
        ? prev?.lastEventId
        : initialPatch.lastEventId || undefined,
    lastEventTitle: initialPatch.lastEventTitle ?? prev?.lastEventTitle,
    lastCloudEmail:
      initialPatch.lastCloudEmail === undefined
        ? prev?.lastCloudEmail
        : initialPatch.lastCloudEmail || undefined,
    lastCloudName:
      initialPatch.lastCloudName === undefined
        ? prev?.lastCloudName
        : initialPatch.lastCloudName || undefined,
  };

  try {
    localStorage.setItem(RECORD_STORAGE_KEY, JSON.stringify(current));
    if (prev) {
      const history = readDeviceHistory();
      const snapshot: DeviceSessionSnapshot = {
        visitedAt: prev.lastSeenAt,
        deviceType: prev.deviceType,
        label: prev.label,
        screen: prev.screen,
        dpr: prev.dpr,
        lastStudentName: prev.lastStudentName,
        lastDate: prev.lastDate,
        lastEventTitle: prev.lastEventTitle,
        lastCloudEmail: prev.lastCloudEmail,
      };
      const nextHistory = [snapshot, ...history].slice(0, MAX_HISTORY_ITEMS);
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(nextHistory));
    }
  } catch {
    // ignore storage quota errors
  }

  return { prev, current };
}

/**
 * Updates the current device record in place as the user switches lessons, students,
 * or signs in with their cloud account (does NOT increment visitCount).
 */
export function updateDeviceRecordState(
  profile: DeviceProfile,
  patch: DeviceRecordPatch
): DeviceUsageRecord | null {
  const existing = readDeviceRecord();
  if (!existing) return null;

  const updated: DeviceUsageRecord = {
    ...existing,
    deviceType: profile.type,
    typeLabel: profile.typeLabel,
    label: profile.label,
    os: profile.os,
    browser: profile.browser,
    dpr: profile.dpr,
    dpiTier: profile.dpiTier,
    estimatedDpi: profile.estimatedDpi,
    screen: `${profile.screenWidth}×${profile.screenHeight} @${profile.dpr}x`,
    viewport: `${profile.width}×${profile.height}`,
    lastSeenAt: new Date().toISOString(),
    lastStudentId: patch.lastStudentId ?? existing.lastStudentId,
    lastStudentName: patch.lastStudentName ?? existing.lastStudentName,
    lastDate: patch.lastDate ?? existing.lastDate,
    lastEventId:
      patch.lastEventId === undefined
        ? existing.lastEventId
        : patch.lastEventId || undefined,
    lastEventTitle:
      patch.lastEventTitle === undefined
        ? existing.lastEventTitle
        : patch.lastEventTitle || undefined,
    lastCloudEmail:
      patch.lastCloudEmail === undefined
        ? existing.lastCloudEmail
        : patch.lastCloudEmail || existing.lastCloudEmail,
    lastCloudName:
      patch.lastCloudName === undefined
        ? existing.lastCloudName
        : patch.lastCloudName || existing.lastCloudName,
  };

  try {
    localStorage.setItem(RECORD_STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // ignore
  }
  return updated;
}

export function clearDeviceRecord(): void {
  try {
    localStorage.removeItem(RECORD_STORAGE_KEY);
    localStorage.removeItem(HISTORY_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function formatRelativeVisitTime(iso: string): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return "刚刚";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "刚刚";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`;
  if (diffSec < 86400 * 7) return `${Math.floor(diffSec / 86400)} 天前`;
  return new Date(ts).toLocaleDateString("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
