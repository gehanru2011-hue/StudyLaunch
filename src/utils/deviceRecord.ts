import type { DeviceProfile, DeviceType, DpiTier } from "./deviceProfile.js";

const RECORD_STORAGE_KEY = "studylaunch_device_record_v1";
const HISTORY_STORAGE_KEY = "studylaunch_device_history_v1";
const MAX_HISTORY_ITEMS = 6;

export interface DeviceUsageRecord {
  deviceId: string; deviceType: DeviceType; typeLabel: string; label: string; os: string; browser: string;
  dpr: number; dpiTier: DpiTier; estimatedDpi: number; screen: string; viewport: string;
  firstSeenAt: string; lastSeenAt: string; visitCount: number;
  lastStudentId?: string; lastStudentName?: string; lastDate?: string;
  lastEventId?: string; lastEventTitle?: string; lastCloudEmail?: string; lastCloudName?: string;
}

export interface DeviceSessionSnapshot {
  visitedAt: string; deviceType: DeviceType; label: string; screen: string; dpr: number;
  lastStudentName?: string; lastDate?: string; lastEventTitle?: string; lastCloudEmail?: string;
}

export interface DeviceRecordPatch {
  lastStudentId?: string; lastStudentName?: string; lastDate?: string;
  lastEventId?: string | null; lastEventTitle?: string; lastCloudEmail?: string | null; lastCloudName?: string | null;
}

const generateDeviceId = () =>
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

const profileFields = (p: DeviceProfile) => ({
  deviceType: p.type, typeLabel: p.typeLabel, label: p.label, os: p.os, browser: p.browser,
  dpr: p.dpr, dpiTier: p.dpiTier, estimatedDpi: p.estimatedDpi,
  screen: `${p.screenWidth}×${p.screenHeight} @${p.dpr}x`, viewport: `${p.width}×${p.height}`,
});

export function readDeviceRecord(): DeviceUsageRecord | null {
  try {
    const raw = localStorage.getItem(RECORD_STORAGE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<DeviceUsageRecord> & { type?: DeviceType };
    if (!p || typeof p !== "object" || !p.deviceId) return null;
    const deviceType: DeviceType = p.deviceType || p.type || "desktop";
    const now = new Date().toISOString();
    return {
      deviceId: p.deviceId, deviceType,
      typeLabel: p.typeLabel || (deviceType === "phone" ? "手机" : deviceType === "tablet" ? "平板" : "电脑"),
      label: p.label || "未知设备", os: p.os || "未知系统", browser: p.browser || "浏览器",
      dpr: typeof p.dpr === "number" ? p.dpr : 1,
      dpiTier: p.dpiTier || (p.dpr && p.dpr >= 2 ? "2x" : "1x"),
      estimatedDpi: typeof p.estimatedDpi === "number" ? p.estimatedDpi : Math.round(96 * (p.dpr || 1)),
      screen: p.screen || "", viewport: p.viewport || "",
      firstSeenAt: p.firstSeenAt || now, lastSeenAt: p.lastSeenAt || now,
      visitCount: typeof p.visitCount === "number" ? p.visitCount : 1,
      lastStudentId: p.lastStudentId, lastStudentName: p.lastStudentName, lastDate: p.lastDate,
      lastEventId: p.lastEventId, lastEventTitle: p.lastEventTitle,
      lastCloudEmail: p.lastCloudEmail, lastCloudName: p.lastCloudName,
    };
  } catch { return null; }
}

export function readDeviceHistory(): DeviceSessionSnapshot[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(HISTORY_STORAGE_KEY) || "[]");
    return Array.isArray(parsed) ? (parsed as DeviceSessionSnapshot[]) : [];
  } catch { return []; }
}

export function recordDeviceVisit(profile: DeviceProfile, initialPatch: DeviceRecordPatch = {}): { prev: DeviceUsageRecord | null; current: DeviceUsageRecord } {
  const prev = readDeviceRecord();
  const now = new Date().toISOString();
  const current: DeviceUsageRecord = {
    deviceId: prev?.deviceId || generateDeviceId(),
    ...profileFields(profile),
    firstSeenAt: prev?.firstSeenAt || now, lastSeenAt: now, visitCount: (prev?.visitCount || 0) + 1,
    lastStudentId: initialPatch.lastStudentId ?? prev?.lastStudentId,
    lastStudentName: initialPatch.lastStudentName ?? prev?.lastStudentName,
    lastDate: initialPatch.lastDate ?? prev?.lastDate,
    lastEventId: initialPatch.lastEventId === undefined ? prev?.lastEventId : initialPatch.lastEventId || undefined,
    lastEventTitle: initialPatch.lastEventTitle ?? prev?.lastEventTitle,
    lastCloudEmail: initialPatch.lastCloudEmail === undefined ? prev?.lastCloudEmail : initialPatch.lastCloudEmail || undefined,
    lastCloudName: initialPatch.lastCloudName === undefined ? prev?.lastCloudName : initialPatch.lastCloudName || undefined,
  };
  try {
    localStorage.setItem(RECORD_STORAGE_KEY, JSON.stringify(current));
    if (prev) {
      const snap: DeviceSessionSnapshot = {
        visitedAt: prev.lastSeenAt, deviceType: prev.deviceType, label: prev.label, screen: prev.screen, dpr: prev.dpr,
        lastStudentName: prev.lastStudentName, lastDate: prev.lastDate, lastEventTitle: prev.lastEventTitle, lastCloudEmail: prev.lastCloudEmail,
      };
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify([snap, ...readDeviceHistory()].slice(0, MAX_HISTORY_ITEMS)));
    }
  } catch { /* ignore */ }
  return { prev, current };
}

export function updateDeviceRecordState(profile: DeviceProfile, patch: DeviceRecordPatch): DeviceUsageRecord | null {
  const existing = readDeviceRecord();
  if (!existing) return null;
  const updated: DeviceUsageRecord = {
    ...existing, ...profileFields(profile), lastSeenAt: new Date().toISOString(),
    lastStudentId: patch.lastStudentId ?? existing.lastStudentId,
    lastStudentName: patch.lastStudentName ?? existing.lastStudentName,
    lastDate: patch.lastDate ?? existing.lastDate,
    lastEventId: patch.lastEventId === undefined ? existing.lastEventId : patch.lastEventId || undefined,
    lastEventTitle: patch.lastEventTitle === undefined ? existing.lastEventTitle : patch.lastEventTitle || undefined,
    lastCloudEmail: patch.lastCloudEmail === undefined ? existing.lastCloudEmail : patch.lastCloudEmail || existing.lastCloudEmail,
    lastCloudName: patch.lastCloudName === undefined ? existing.lastCloudName : patch.lastCloudName || existing.lastCloudName,
  };
  try { localStorage.setItem(RECORD_STORAGE_KEY, JSON.stringify(updated)); } catch { /* ignore */ }
  return updated;
}

export function clearDeviceRecord(): void {
  try { localStorage.removeItem(RECORD_STORAGE_KEY); localStorage.removeItem(HISTORY_STORAGE_KEY); } catch { /* ignore */ }
}

export function formatRelativeVisitTime(iso: string): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return "刚刚";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "刚刚";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`;
  if (diffSec < 86400 * 7) return `${Math.floor(diffSec / 86400)} 天前`;
  return new Date(ts).toLocaleDateString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
}
