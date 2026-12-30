import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import DeviceWelcome from "./components/DeviceWelcome.js";
import { Calendar, ChevronRight, X } from "lucide-react";
import type { User } from "firebase/auth";
import defaultScheduleData from "../data/schedule.json";
import type {
  BilibiliPickResult, DisplayTimezone, FilterTab, GeminiLearningPack,
  GptBridgeConfig, ScheduleSourceMeta, ServerConfigStatus, StudyEvent,
} from "./types/study.js";
import { HeaderBar } from "./components/HeaderBar.js";
import { MobileZteDrawer } from "./components/MobileZteDrawer.js";
import { ScheduleTimeline } from "./components/ScheduleTimeline.js";
import { LearningPackPanel } from "./components/LearningPackPanel.js";
import { AddTaskModal, SettingsModal } from "./components/Modals.js";
import { DigestReviewPanel } from "./components/DigestReviewPanel.js";
import type { AiWorkspaceTab, ChatMessage, LessonNoteItem, StoredLessonReport } from "./components/AiWorkspaceModal.js";
import { compactChatMapForSync, mergeSm2Maps } from "./utils/syncMerge.js";
import { useStudyFocusTimer } from "./hooks/useStudyFocusTimer.js";
import { useDeviceProfile } from "./hooks/useDeviceProfile.js";
import {
  clearDeviceRecord, readDeviceHistory, recordDeviceVisit, updateDeviceRecordState,
  type DeviceSessionSnapshot, type DeviceUsageRecord,
} from "./utils/deviceRecord.js";
import { parseIcsContent } from "./utils/icsParser.js";
import { buildOfflineFallbackPack } from "./utils/fallbackPack.js";
import { getEventVisual } from "./utils/subjectMeta.js";
import { getNowInShanghai, timeToMinutes } from "./utils/timezone.js";
import { buildDigestReviewQueue, computeNextSm2, type Sm2ReviewCard } from "./utils/spacedRepetition.js";
import { DEFAULT_STUDENTS, type StudentProfile } from "./data/scheduleTemplates.js";
import {
  getStandaloneUrl, isEmbeddedIframe, saveCloudStudyState,
  signInWithGoogle, signOutUser, subscribeAuth, subscribeCloudStudyState,
} from "./services/firebase.js";
import { fetchPrimaryGoogleCalendarEvents, hasValidAccessToken } from "./services/googleAuth.js";

const ParentDashboard = lazy(() => import("./components/ParentDashboard.js").then((m) => ({ default: m.ParentDashboard })));
const ZenFocusOverlay = lazy(() => import("./components/ZenFocusOverlay.js").then((m) => ({ default: m.ZenFocusOverlay })));
const AiScheduleBuilderModal = lazy(() => import("./components/AiScheduleBuilderModal.js").then((m) => ({ default: m.AiScheduleBuilderModal })));
const AiWorkspaceModal = lazy(() => import("./components/AiWorkspaceModal.js").then((m) => ({ default: m.AiWorkspaceModal })));

const STORAGE_KEYS = {
  EVENTS: "studylaunch.events.v2",
  SOURCE_META: "studylaunch.sourceMeta.v2",
  COMPLETED: "studylaunch.completed.v1",
  CHECKLIST: "studylaunch.checklist.v1",
  SM2_CARDS: "studylaunch.sm2.v1",
  STUDENTS: "studylaunch.students.v1",
  ACTIVE_STUDENT: "studylaunch.activeStudent.v1",
  ACTIVITY_LOG: "studylaunch.activityLog.v1",
  PACK_CACHE: "studylaunch.packCache.v1",
  BILI_CACHE: "studylaunch.biliCache.v2",
  LAST_POINTER: "studylaunch.lastPointer.v1",
  LESSON_REPORTS: "studylaunch_lesson_reports_v1",
  LESSON_NOTES: "studylaunch_lesson_notes_map_v1",
  SESSION_GEMINI_KEY: "studylaunch.sessionGeminiKey",
  SESSION_GPT_CONFIG: "studylaunch.sessionGptConfig",
  SESSION_OR_VERIFIER: "studylaunch.openrouterPkceVerifier",
};

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const EMPTY_GPT_CONFIG: GptBridgeConfig = {
  apiKey: "", provider: "openrouter", baseUrl: "", model: "openai/gpt-4o-mini", connectedViaOAuth: false,
};

function readStorage<T>(storage: Storage, key: string, fallback: T): T {
  try {
    const raw = storage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch { return fallback; }
}
const readLocal = <T,>(key: string, fallback: T) => readStorage(localStorage, key, fallback);
const writeLocal = (key: string, value: unknown) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* ignore */ } };
const getStudentKey = (stuId: string, suffix: string) => (stuId === "default" ? suffix : `${suffix}.${stuId}`);
const getDefaultSnapshotEvents = (): StudyEvent[] => (defaultScheduleData.events as StudyEvent[]).map((e) => ({ ...e }));
const getDefaultSourceMeta = (): ScheduleSourceMeta => ({
  type: "snapshot",
  label: `公开示例课表 (${defaultScheduleData.events.length} 节)`,
  updatedAt: new Date().toISOString(),
  eventCount: defaultScheduleData.events.length,
});

function base64UrlEncode(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function generatePkcePair(): Promise<{ verifier: string; challenge: string }> {
  const randomBytes = new Uint8Array(32);
  crypto.getRandomValues(randomBytes);
  const verifier = base64UrlEncode(randomBytes);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return { verifier, challenge: base64UrlEncode(new Uint8Array(digest)) };
}

function buildAuthoritativeMap(rawEvents: StudyEvent[], ids?: string[], keys?: string[]): Record<string, boolean> {
  const idSet = new Set(ids || []);
  const keySet = new Set(keys || []);
  const map: Record<string, boolean> = {};
  for (const ev of rawEvents) map[ev.id] = idSet.has(ev.id) || keySet.has(`${ev.date}|${ev.title}`);
  return map;
}

type ActivityEntry = { eventId: string; title: string; subject: string; date: string; action: "completed" | "unchecked" | "studied"; timestamp: string };
type AdminPolicy = { allowStudentCheck: boolean; allowStudentUncheck: boolean; requireProctorReminder: boolean };

export function App() {
  const [completedMap, setCompletedMap] = useState<Record<string, boolean>>(() => readLocal(STORAGE_KEYS.COMPLETED, {}));
  const [checklistMap, setChecklistMap] = useState<Record<string, boolean[]>>(() => readLocal(STORAGE_KEYS.CHECKLIST, {}));
  const [packCache, setPackCache] = useState<Record<string, GeminiLearningPack>>(() => readLocal(STORAGE_KEYS.PACK_CACHE, {}));
  const [biliPickCache, setBiliPickCache] = useState<Record<string, BilibiliPickResult>>(() => readLocal(STORAGE_KEYS.BILI_CACHE, {}));
  const [biliLoading, setBiliLoading] = useState(false);
  const [launchingEventId, setLaunchingEventId] = useState<string | null>(null);
  const isPollutedTestSchedule = (list: StudyEvent[] | null | undefined) =>
    Array.isArray(list) && list.length === 1 && list[0]?.id === "ev-sync-1";

  const [rawEvents, setRawEvents] = useState<StudyEvent[]>(() => {
    const saved = readLocal<StudyEvent[] | null>(STORAGE_KEYS.EVENTS, null);
    if (saved && saved.length > 0 && !isPollutedTestSchedule(saved)) return saved;
    return getDefaultSnapshotEvents();
  });
  const [sourceMeta, setSourceMeta] = useState<ScheduleSourceMeta>(() => {
    const saved = readLocal<ScheduleSourceMeta | null>(STORAGE_KEYS.SOURCE_META, null);
    if (saved && typeof saved.label === "string" && !saved.label.includes("跨端测试课表")) return saved;
    return getDefaultSourceMeta();
  });
  const [timezone, setTimezone] = useState<DisplayTimezone>("Asia/Shanghai");
  const [filterTab, setFilterTab] = useState<FilterTab>("all");
  const [showRoutines, setShowRoutines] = useState(true);
  const [serverConfig, setServerConfig] = useState<ServerConfigStatus | null>(null);
  const [sessionApiKey, setSessionApiKey] = useState<string>(() => { try { return sessionStorage.getItem(STORAGE_KEYS.SESSION_GEMINI_KEY) || ""; } catch { return ""; } });
  const [gptConfig, setGptConfig] = useState<GptBridgeConfig>(() => readStorage(sessionStorage, STORAGE_KEYS.SESSION_GPT_CONFIG, EMPTY_GPT_CONFIG));
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [cloudSyncStatus, setCloudSyncStatus] = useState<"idle" | "syncing" | "synced" | "error">("idle");
  const [manualSyncStatus, setManualSyncStatus] = useState<"idle" | "syncing" | "success" | "error">("idle");
  const [lastManualSyncAt, setLastManualSyncAt] = useState<string | null>(null);
  const [authBannerError, setAuthBannerError] = useState<string | null>(null);
  const [syncingGoogleCal, setSyncingGoogleCal] = useState(false);
  const [viewMode, setViewMode] = useState<"study" | "parent">("study");
  const [zenOpen, setZenOpen] = useState(false);
  const {
    distractionMap, activeTimerEventId, screenCaptureSupported, screenCaptureActive,
    enableScreenCapture, disableScreenCapture, toggleTimer, getRecord, mergeRemoteDistractionMap,
  } = useStudyFocusTimer(rawEvents);
  const [activityLog, setActivityLog] = useState<ActivityEntry[]>(() => readLocal(STORAGE_KEYS.ACTIVITY_LOG, []));
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [addTaskOpen, setAddTaskOpen] = useState(false);
  const [scheduleBuilderOpen, setScheduleBuilderOpen] = useState(false);
  const [students, setStudents] = useState<StudentProfile[]>(() => readLocal(STORAGE_KEYS.STUDENTS, DEFAULT_STUDENTS));
  const [activeStudentId, setActiveStudentId] = useState<string>(() => { try { return localStorage.getItem(STORAGE_KEYS.ACTIVE_STUDENT) || "default"; } catch { return "default"; } });
  const [sm2Map, setSm2Map] = useState<Record<string, Sm2ReviewCard>>(() => readLocal(STORAGE_KEYS.SM2_CARDS, {}));
  const [toast, setToast] = useState<string | null>(null);
  const [syncingCalendar, setSyncingCalendar] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [adminPolicy, setAdminPolicy] = useState<AdminPolicy>({ allowStudentCheck: true, allowStudentUncheck: true, requireProctorReminder: false });

  const hydratedFromCloudRef = useRef(false);
  const adminRevisionRef = useRef(0);
  const hasSyncedAdminRevRef = useRef(false);
  const initialSyncDoneRef = useRef(false);
  const lastRemoteUpdatedAtRef = useRef("");
  const [initialSyncing, setInitialSyncing] = useState(true);
  const [lastCrossDeviceSyncAt, setLastCrossDeviceSyncAt] = useState<string | null>(null);

  const deviceProfile = useDeviceProfile();
  const [mobileScheduleOpen, setMobileScheduleOpen] = useState(false);
  const [devicePrevRecord, setDevicePrevRecord] = useState<DeviceUsageRecord | null>(null);
  const [deviceCurrentRecord, setDeviceCurrentRecord] = useState<DeviceUsageRecord | null>(null);
  const [deviceHistory, setDeviceHistory] = useState<DeviceSessionSnapshot[]>([]);
  const [deviceWelcomeDismissed, setDeviceWelcomeDismissed] = useState(false);
  const deviceVisitRecordedRef = useRef(false);

  const [sidebarHovered, setSidebarHovered] = useState(false);
  const [sidebarPinned, setSidebarPinned] = useState(false);
  const [aiWorkspaceOpen, setAiWorkspaceOpen] = useState(false);
  const [aiWorkspaceTab, setAiWorkspaceTab] = useState<AiWorkspaceTab>("tutor");
  const [lessonReportsMap, setLessonReportsMap] = useState<Record<string, StoredLessonReport>>(() => readLocal(STORAGE_KEYS.LESSON_REPORTS, {}));
  const [lessonNotesMap, setLessonNotesMap] = useState<Record<string, LessonNoteItem[]>>(() => readLocal(STORAGE_KEYS.LESSON_NOTES, {}));
  const [aiChatMap, setAiChatMap] = useState<Record<string, ChatMessage[]>>(() => readLocal("studylaunch.aiChatMap.v1", {}));
  const sidebarLeaveTimerRef = useRef<number | null>(null);
  const sidebarExpanded = sidebarHovered || sidebarPinned;

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 4500);
  }, []);

  const handleSaveChatHistory = (eventId: string, nextMessages: ChatMessage[]) => {
    setAiChatMap((prev) => {
      const next = { ...prev, [eventId]: nextMessages };
      writeLocal("studylaunch.aiChatMap.v1", compactChatMapForSync(next));
      return next;
    });
  };

  const handleSaveLessonNotes = (eventId: string, nextNotes: LessonNoteItem[]) => {
    setLessonNotesMap((prev) => {
      const next = { ...prev, [eventId]: nextNotes };
      writeLocal(STORAGE_KEYS.LESSON_NOTES, next);
      return next;
    });
  };

  const handleSaveLessonReport = (eventId: string, report: StoredLessonReport) => {
    setLessonReportsMap((prev) => {
      const next = { ...prev, [eventId]: report };
      writeLocal(STORAGE_KEYS.LESSON_REPORTS, next);
      return next;
    });
    showToast("结课学习报告已生成并归档至本课程！");
  };

  const handleSidebarMouseEnter = () => {
    if (deviceProfile.type !== "desktop") return;
    if (sidebarLeaveTimerRef.current !== null) { window.clearTimeout(sidebarLeaveTimerRef.current); sidebarLeaveTimerRef.current = null; }
    setSidebarHovered(true);
  };
  const handleSidebarMouseLeave = () => {
    if (deviceProfile.type !== "desktop" || sidebarPinned) return;
    if (sidebarLeaveTimerRef.current !== null) window.clearTimeout(sidebarLeaveTimerRef.current);
    sidebarLeaveTimerRef.current = window.setTimeout(() => { setSidebarHovered(false); sidebarLeaveTimerRef.current = null; }, 180);
  };

  const events = useMemo(() => rawEvents.map((ev) => ({ ...ev, completed: Boolean(completedMap[ev.id] ?? ev.completed) })), [rawEvents, completedMap]);
  const availableDates = useMemo(() => Array.from(new Set(events.map((e) => e.date))).sort(), [events]);
  const savedPointer = useMemo(() => readLocal<{ date?: string; eventId?: string }>(STORAGE_KEYS.LAST_POINTER, {}), []);

  const [selectedDate, setSelectedDate] = useState<string>(() => {
    if (savedPointer.date && availableDates.includes(savedPointer.date)) return savedPointer.date;
    const todaySh = getNowInShanghai().date;
    return availableDates.includes(todaySh) ? todaySh : availableDates[0] || "2026-12-29";
  });
  useEffect(() => { if (availableDates.length > 0 && !availableDates.includes(selectedDate)) setSelectedDate(availableDates[0]); }, [availableDates, selectedDate]);

  const dayEvents = useMemo(() => events.filter((e) => e.date === selectedDate).sort((a, b) => a.startTime.localeCompare(b.startTime)), [events, selectedDate]);
  const dayLabel = useMemo(() => dayEvents.find((e) => e.dayLabel)?.dayLabel, [dayEvents]);
  const actionableDayEvents = useMemo(() => dayEvents.filter((e) => e.category !== "routine"), [dayEvents]);
  const completedTodayCount = useMemo(() => actionableDayEvents.filter((e) => e.completed).length, [actionableDayEvents]);

  const [selectedEventId, setSelectedEventId] = useState<string | null>(() => savedPointer.eventId || null);
  const [packLoading, setPackLoading] = useState(false);
  const [packError, setPackError] = useState<string | null>(null);

  useEffect(() => {
    if (actionableDayEvents.length === 0) { setSelectedEventId(null); setPackError(null); return; }
    if (!actionableDayEvents.some((e) => e.id === selectedEventId)) {
      setSelectedEventId((actionableDayEvents.find((e) => !e.completed) || actionableDayEvents[0]).id);
    }
  }, [actionableDayEvents, selectedEventId]);

  const selectedEvent = useMemo(() => events.find((e) => e.id === selectedEventId) || null, [events, selectedEventId]);

  // OpenRouter OAuth PKCE callback (?code=...)
  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("code");
    const verifier = code ? sessionStorage.getItem(STORAGE_KEYS.SESSION_OR_VERIFIER) : null;
    if (!code || !verifier) return;
    const cleanUrl = new URL(window.location.href);
    cleanUrl.searchParams.delete("code");
    window.history.replaceState({}, "", cleanUrl.toString());
    sessionStorage.removeItem(STORAGE_KEYS.SESSION_OR_VERIFIER);

    fetch("/api/gpt/openrouter-exchange", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, codeVerifier: verifier }),
    })
      .then((r) => r.json())
      .then((data: { key?: string; error?: string }) => {
        if (!data.key) throw new Error(data.error || "OpenRouter OAuth 换取密钥失败");
        const next: GptBridgeConfig = { apiKey: data.key, provider: "openrouter", baseUrl: "https://openrouter.ai/api/v1", model: "openai/gpt-4o-mini", connectedViaOAuth: true };
        setGptConfig(next);
        sessionStorage.setItem(STORAGE_KEYS.SESSION_GPT_CONFIG, JSON.stringify(next));
        showToast("已通过 OpenRouter OAuth 成功连接 GPT 桥接课堂！");
      })
      .catch((err) => showToast(err instanceof Error ? err.message : "OpenRouter OAuth 连接失败"));
  }, [showToast]);

  useEffect(() => {
    fetch("/api/config").then((r) => (r.ok ? r.json() : null)).then((d: ServerConfigStatus | null) => { if (d) setServerConfig(d); }).catch(() => {});
  }, []);

  // Firebase Auth & Firestore cloud sync
  useEffect(() => {
    let unsubCloud: (() => void) | null = null;
    const unsubAuth = subscribeAuth((user) => {
      setCurrentUser(user);
      unsubCloud?.(); unsubCloud = null; hydratedFromCloudRef.current = false;
      if (!user) { setCloudSyncStatus("idle"); return; }
      setCloudSyncStatus("syncing");
      unsubCloud = subscribeCloudStudyState(
        user.uid,
        (cs) => {
          if (cs && !hydratedFromCloudRef.current) {
            setCompletedMap((prev) => {
              const merged = { ...prev };
              for (const id of cs.completedIds || []) if (merged[id] === undefined) merged[id] = true;
              return merged;
            });
            if (cs.checklistJson) { try { setChecklistMap((prev) => ({ ...prev, ...(JSON.parse(cs.checklistJson!) as Record<string, boolean[]>) })); } catch { /* ignore */ } }
            if (cs.customEventsJson) {
              try {
                const parsed = JSON.parse(cs.customEventsJson) as StudyEvent[];
                if (Array.isArray(parsed) && parsed.length > 0) {
                  setRawEvents(parsed);
                  if (cs.sourceLabel) setSourceMeta({ type: "google_calendar", label: cs.sourceLabel, updatedAt: cs.updatedAt, eventCount: parsed.length });
                }
              } catch { /* ignore */ }
            }
            if (cs.lastDate) setSelectedDate(cs.lastDate);
            if (cs.lastEventId) setSelectedEventId(cs.lastEventId);
            if (cs.timezone) setTimezone(cs.timezone);
          }
          hydratedFromCloudRef.current = true;
          setCloudSyncStatus("synced");
        },
        () => setCloudSyncStatus("error")
      );
    });
    return () => { unsubCloud?.(); unsubAuth(); };
  }, []);

  const persistCloudState = useCallback((overrideCompleted?: Record<string, boolean>) => {
    if (!currentUser) return Promise.resolve(true);
    setCloudSyncStatus("syncing");
    return saveCloudStudyState(currentUser.uid, {
      lastDate: selectedDate,
      lastEventId: selectedEventId || undefined,
      timezone,
      completedMap: overrideCompleted ?? completedMap,
      checklistMap,
      customEvents: sourceMeta.type !== "snapshot" ? rawEvents : null,
      sourceLabel: sourceMeta.label,
    }).then(() => { setCloudSyncStatus("synced"); return true; }).catch(() => { setCloudSyncStatus("error"); return false; });
  }, [currentUser, selectedDate, selectedEventId, timezone, completedMap, checklistMap, sourceMeta, rawEvents]);

  useEffect(() => {
    if (!currentUser || !hydratedFromCloudRef.current) return;
    const timer = window.setTimeout(() => { void persistCloudState(); }, 900);
    return () => window.clearTimeout(timer);
  }, [currentUser, persistCloudState]);

  // Persist local state slices
  useEffect(() => { writeLocal(STORAGE_KEYS.LAST_POINTER, { date: selectedDate, eventId: selectedEventId }); }, [selectedDate, selectedEventId]);
  useEffect(() => { writeLocal(STORAGE_KEYS.COMPLETED, completedMap); }, [completedMap]);
  useEffect(() => { writeLocal(STORAGE_KEYS.CHECKLIST, checklistMap); }, [checklistMap]);
  useEffect(() => { writeLocal(STORAGE_KEYS.PACK_CACHE, packCache); }, [packCache]);
  useEffect(() => { writeLocal(STORAGE_KEYS.BILI_CACHE, biliPickCache); }, [biliPickCache]);
  useEffect(() => { writeLocal(STORAGE_KEYS.ACTIVITY_LOG, activityLog); }, [activityLog]);
  useEffect(() => { writeLocal(STORAGE_KEYS.SM2_CARDS, sm2Map); }, [sm2Map]);
  useEffect(() => { writeLocal(STORAGE_KEYS.STUDENTS, students); }, [students]);
  useEffect(() => { try { localStorage.setItem(STORAGE_KEYS.ACTIVE_STUDENT, activeStudentId); } catch { /* ignore */ } }, [activeStudentId]);

  const rawEventsRef = useRef(rawEvents);
  useEffect(() => { rawEventsRef.current = rawEvents; }, [rawEvents]);
  const suppressAutoPushRef = useRef(false);

  const distractionMapRef = useRef(distractionMap);
  useEffect(() => { distractionMapRef.current = distractionMap; }, [distractionMap]);

  const syncProgressToParentPortalNow = useCallback(
    async (overrides?: {
      completedMap?: Record<string, boolean>;
      checklistMap?: Record<string, boolean[]>;
      activityLog?: ActivityEntry[];
      lessonNotesMap?: Record<string, LessonNoteItem[]>;
      lessonReportsMap?: Record<string, StoredLessonReport>;
      sm2Map?: Record<string, Sm2ReviewCard>;
    }) => {
      const nextCompleted = overrides?.completedMap ?? completedMap;
      const nextChecklist = overrides?.checklistMap ?? checklistMap;
      const nextLog = overrides?.activityLog ?? activityLog;
      const nextNotes = overrides?.lessonNotesMap ?? lessonNotesMap;
      const nextReports = overrides?.lessonReportsMap ?? lessonReportsMap;
      const nextSm2 = overrides?.sm2Map ?? sm2Map;
      const completedIds: string[] = [];
      const completedKeys: string[] = [];
      for (const ev of rawEvents) {
        if (nextCompleted[ev.id] ?? ev.completed) { completedIds.push(ev.id); completedKeys.push(`${ev.date}|${ev.title}`); }
      }
      for (const [id, done] of Object.entries(nextCompleted)) if (done && !completedIds.includes(id)) completedIds.push(id);

      try {
        const resp = await fetch("/api/parent/report-sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            completedIds, completedKeys, checklistMap: nextChecklist, distractionMap: distractionMapRef.current,
            lessonNotesMap: nextNotes, lessonReportsMap: nextReports, sm2Map: nextSm2,
            aiChatMap: compactChatMapForSync(aiChatMap),
            customEvents: rawEvents, sourceMeta, students, activeStudentId, timezone,
            lastDate: selectedDate, lastEventId: selectedEventId || undefined, lastEventTitle: selectedEvent?.title,
            sourceLabel: sourceMeta.label, activityLog: nextLog.slice(0, 60),
            updatedAt: new Date().toISOString(), baseAdminRevision: adminRevisionRef.current,
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          ok?: boolean; code?: string; storage?: "firestore" | "local"; updatedAt?: string;
          completedCount?: number; adminRevision?: number; error?: string;
          serverProgress?: { completedIds?: string[]; completedKeys?: string[] }; policy?: AdminPolicy;
        };
        if (resp.status === 409 && data.code === "ADMIN_OVERRIDE_CONFLICT" && data.serverProgress) {
          if (typeof data.adminRevision === "number") { adminRevisionRef.current = data.adminRevision; hasSyncedAdminRevRef.current = true; }
          if (data.policy) setAdminPolicy(data.policy);
          setCompletedMap(buildAuthoritativeMap(rawEvents, data.serverProgress.completedIds, data.serverProgress.completedKeys));
          showToast(data.error || "后台管理员已更新学习进度，已同步最新状态。");
          return { ok: true, storage: "firestore" as const, updatedAt: data.updatedAt || new Date().toISOString(), completedCount: (data.serverProgress.completedIds || []).length };
        }
        if (!resp.ok || !data.ok) return { ok: false, error: data.error || `服务器返回状态 ${resp.status}` };
        if (typeof data.adminRevision === "number") { adminRevisionRef.current = data.adminRevision; hasSyncedAdminRevRef.current = true; }
        const syncedAt = data.updatedAt || new Date().toISOString();
        lastRemoteUpdatedAtRef.current = syncedAt;
        setLastCrossDeviceSyncAt(syncedAt);
        return { ok: true, storage: data.storage, updatedAt: syncedAt, completedCount: typeof data.completedCount === "number" ? data.completedCount : completedIds.length };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : "网络连接失败" };
      }
    },
    [completedMap, checklistMap, activityLog, rawEvents, sourceMeta, students, activeStudentId, timezone, lessonNotesMap, lessonReportsMap, sm2Map, aiChatMap, selectedDate, selectedEventId, selectedEvent?.title, showToast]
  );

  // Cross-device full-state sync: pull ALL data before entering page, plus 8s / focus / visibility polling
  useEffect(() => {
    if (viewMode !== "study") return;
    let cancelled = false;
    const pullCrossDeviceState = async () => {
      const isInitial = !initialSyncDoneRef.current;
      try {
        const resp = await fetch("/api/student/sync-state", { cache: "no-store" });
        if (!resp.ok || cancelled) return;
        const data = (await resp.json()) as {
          policy?: AdminPolicy; adminRevision?: number; completedIds?: string[]; completedKeys?: string[];
          checklistMap?: Record<string, boolean[]>; distractionMap?: Record<string, { awayCount: number; awaySec: number; focusSec: number }>;
          lessonNotesMap?: Record<string, LessonNoteItem[]>; lessonReportsMap?: Record<string, StoredLessonReport>;
          sm2Map?: Record<string, Sm2ReviewCard>; aiChatMap?: Record<string, ChatMessage[]>;
          customEvents?: StudyEvent[]; sourceMeta?: ScheduleSourceMeta | null;
          students?: StudentProfile[]; activeStudentId?: string; timezone?: DisplayTimezone;
          activityLog?: ActivityEntry[]; lastDate?: string; lastEventId?: string; updatedAt?: string;
        };
        if (cancelled) return;
        if (data.policy) setAdminPolicy(data.policy);
        const remoteRev = typeof data.adminRevision === "number" ? data.adminRevision : 0;
        const remoteUpdatedAt = typeof data.updatedAt === "string" ? data.updatedAt : "";
        const hasRemoteData = Boolean(
          remoteUpdatedAt && (
            data.completedIds?.length || data.completedKeys?.length ||
            (data.checklistMap && Object.keys(data.checklistMap).length) ||
            (data.lessonNotesMap && Object.keys(data.lessonNotesMap).length) ||
            (data.lessonReportsMap && Object.keys(data.lessonReportsMap).length) ||
            (data.sm2Map && Object.keys(data.sm2Map).length) ||
            (data.aiChatMap && Object.keys(data.aiChatMap).length) ||
            (data.customEvents && data.customEvents.length) ||
            (data.students && data.students.length) ||
            data.lastDate || remoteRev > 0
          )
        );
        const isAdminOverride = (hasSyncedAdminRevRef.current && remoteRev > adminRevisionRef.current) || (!hasSyncedAdminRevRef.current && remoteRev > 0);
        const isNewer = hasRemoteData && (isInitial || (remoteUpdatedAt !== "" && remoteUpdatedAt > lastRemoteUpdatedAtRef.current));

        if (isAdminOverride || isNewer) {
          suppressAutoPushRef.current = true;
          const currentEvents = rawEventsRef.current;
          const remoteEventsValid = Array.isArray(data.customEvents) && data.customEvents.length > 0 && !isPollutedTestSchedule(data.customEvents);
          const effectiveEvents = remoteEventsValid ? data.customEvents! : currentEvents;
          if (remoteEventsValid && JSON.stringify(data.customEvents) !== JSON.stringify(currentEvents)) {
            setRawEvents(data.customEvents!);
            writeLocal(STORAGE_KEYS.EVENTS, data.customEvents!);
          }
          if (data.sourceMeta && typeof data.sourceMeta === "object" && !(typeof data.sourceMeta.label === "string" && data.sourceMeta.label.includes("跨端测试课表"))) {
            setSourceMeta(data.sourceMeta);
            writeLocal(STORAGE_KEYS.SOURCE_META, data.sourceMeta);
          }
          if (Array.isArray(data.students) && data.students.length > 0 && !(data.students.length === 1 && data.students[0]?.name === "测试同学")) {
            setStudents(data.students);
            writeLocal(STORAGE_KEYS.STUDENTS, data.students);
          }
          if (data.activeStudentId) {
            setActiveStudentId(data.activeStudentId);
            try { localStorage.setItem(STORAGE_KEYS.ACTIVE_STUDENT, data.activeStudentId); } catch { /* ignore */ }
          }
          if (data.timezone) setTimezone(data.timezone);
          if (Array.isArray(data.activityLog) && data.activityLog.length > 0) {
            setActivityLog(data.activityLog);
            writeLocal(STORAGE_KEYS.ACTIVITY_LOG, data.activityLog);
          }
          if (data.distractionMap && Object.keys(data.distractionMap).length) {
            mergeRemoteDistractionMap(data.distractionMap);
          }
          setCompletedMap(buildAuthoritativeMap(effectiveEvents, data.completedIds, data.completedKeys));
          if (data.checklistMap && Object.keys(data.checklistMap).length) setChecklistMap((prev) => ({ ...prev, ...data.checklistMap }));
          if (data.lessonNotesMap && Object.keys(data.lessonNotesMap).length) {
            setLessonNotesMap((prev) => {
              const m = { ...prev, ...data.lessonNotesMap };
              writeLocal(STORAGE_KEYS.LESSON_NOTES, m);
              for (const [evId, list] of Object.entries(data.lessonNotesMap!)) writeLocal(`studylaunch_lesson_notes_v1_${evId}`, list);
              return m;
            });
          }
          if (data.lessonReportsMap && Object.keys(data.lessonReportsMap).length) {
            setLessonReportsMap((prev) => { const m = { ...prev, ...data.lessonReportsMap }; writeLocal(STORAGE_KEYS.LESSON_REPORTS, m); return m; });
          }
          if (data.sm2Map && Object.keys(data.sm2Map).length) {
            setSm2Map((prev) => { const m = mergeSm2Maps(prev, data.sm2Map); writeLocal(STORAGE_KEYS.SM2_CARDS, m); return m; });
          }
          if (data.aiChatMap && Object.keys(data.aiChatMap).length) {
            setAiChatMap((prev) => { const m = { ...prev, ...data.aiChatMap }; writeLocal("studylaunch.aiChatMap.v1", m); return m; });
          }
          if (isInitial) {
            if (data.lastDate && effectiveEvents.some((e) => e.date === data.lastDate)) setSelectedDate(data.lastDate);
            if (data.lastEventId && effectiveEvents.some((e) => e.id === data.lastEventId)) setSelectedEventId(data.lastEventId);
          }
          if (remoteUpdatedAt) { lastRemoteUpdatedAtRef.current = remoteUpdatedAt; setLastCrossDeviceSyncAt(remoteUpdatedAt); }
          if (hasSyncedAdminRevRef.current) showToast(isAdminOverride ? "后台管理员已调整学习进度，当前页面已实时同步。" : "检测到另一台设备更新了课表、进度、笔记或错题，已自动同步。");
          window.setTimeout(() => { suppressAutoPushRef.current = false; }, 120);
        } else if (remoteUpdatedAt) {
          lastRemoteUpdatedAtRef.current = remoteUpdatedAt; setLastCrossDeviceSyncAt(remoteUpdatedAt);
        }
        adminRevisionRef.current = remoteRev;
        hasSyncedAdminRevRef.current = true;
      } catch { /* non-fatal */ } finally {
        if (!cancelled && !initialSyncDoneRef.current) { initialSyncDoneRef.current = true; setInitialSyncing(false); }
      }
    };

    const initialTimeout = window.setTimeout(() => {
      if (!cancelled && !initialSyncDoneRef.current) { initialSyncDoneRef.current = true; setInitialSyncing(false); }
    }, 2500);
    void pullCrossDeviceState();
    const timer = window.setInterval(() => void pullCrossDeviceState(), 8000);
    const onVis = () => { if (document.visibilityState === "visible") void pullCrossDeviceState(); };
    const onFocus = () => void pullCrossDeviceState();
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("focus", onFocus);
    return () => { cancelled = true; window.clearTimeout(initialTimeout); window.clearInterval(timer); document.removeEventListener("visibilitychange", onVis); window.removeEventListener("focus", onFocus); };
  }, [viewMode, showToast, mergeRemoteDistractionMap]);

  const handleManualSyncProgress = useCallback(async () => {
    setManualSyncStatus("syncing");
    const resetAfter = (status: "success" | "error", ms: number) =>
      window.setTimeout(() => setManualSyncStatus((curr) => (curr === status ? "idle" : curr)), ms);
    try {
      const [parentResult, cloudOk] = await Promise.all([syncProgressToParentPortalNow(), persistCloudState()]);
      if (!parentResult.ok) {
        setManualSyncStatus("error");
        showToast(`进度同步失败：${parentResult.error || "请检查网络后重试"}`);
        resetAfter("error", 4000);
        return;
      }
      setLastManualSyncAt(parentResult.updatedAt || new Date().toISOString());
      setManualSyncStatus("success");
      showToast(`已手动同步至${parentResult.storage === "firestore" ? "云端后台" : "服务端后台"}（累计已完成 ${parentResult.completedCount ?? 0} 节）${currentUser && !cloudOk ? "（个人 Firebase 同步异常）" : ""}`);
      resetAfter("success", 3000);
    } catch {
      setManualSyncStatus("error");
      showToast("进度同步异常，请稍后重试。");
      resetAfter("error", 4000);
    }
  }, [syncProgressToParentPortalNow, persistCloudState, currentUser, showToast]);

  useEffect(() => {
    if (!initialSyncDoneRef.current || suppressAutoPushRef.current) return;
    const timer = window.setTimeout(() => void syncProgressToParentPortalNow(), 400);
    return () => window.clearTimeout(timer);
  }, [syncProgressToParentPortalNow]);

  const fetchBiliPick = useCallback(async (event: StudyEvent, forceRefresh = false): Promise<BilibiliPickResult | null> => {
    if (event.category === "routine" || event.category === "special") return null;
    const cached = biliPickCache[event.id];
    if (!forceRefresh && cached && Date.now() - new Date(cached.fetchedAt).getTime() < CACHE_TTL_MS) return cached;
    setBiliLoading(true);
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (gptConfig.apiKey) headers["x-gpt-api-key"] = gptConfig.apiKey;
      const resp = await fetch("/api/bilibili/pick", {
        method: "POST", headers,
        body: JSON.stringify({ event, provider: gptConfig.provider, baseUrl: gptConfig.baseUrl || undefined, model: gptConfig.model || undefined }),
      });
      if (!resp.ok) return null;
      const result = (await resp.json()) as BilibiliPickResult;
      if (!result?.bestVideo?.url) return null;
      setBiliPickCache((prev) => ({ ...prev, [event.id]: result }));
      return result;
    } catch { return null; } finally { setBiliLoading(false); }
  }, [biliPickCache, gptConfig]);

  const handleDirectLaunchVideo = useCallback(async (event: StudyEvent) => {
    if (event.category === "routine") return;
    if (event.category === "special") {
      window.open(event.specialUrl || `https://search.bilibili.com/all?keyword=${encodeURIComponent(event.title)}`, "_blank", "noopener,noreferrer");
      return;
    }
    const cached = biliPickCache[event.id];
    if (cached && Date.now() - new Date(cached.fetchedAt).getTime() < CACHE_TTL_MS) {
      window.open(cached.bestVideo.url, "_blank", "noopener,noreferrer");
      showToast(`已直达 ${cached.bestVideo.author} 的 B 站视频：${cached.bestVideo.title}`);
      return;
    }
    const popup = window.open("", "_blank");
    if (popup) {
      popup.document.title = "StudyLaunch · 正在直达 B 站口碑视频...";
      popup.document.body.innerHTML = `<div style="font-family:-apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;background:#F5F5F7;color:#1D1D1F;margin:0;"><div style="text-align:center;padding:32px;background:#fff;border-radius:18px;box-shadow:0 8px 24px rgba(0,0,0,0.06);max-width:420px;"><div style="font-size:16px;font-weight:600;">正在匹配 B 站高口碑 UP 主视频...</div><div style="margin-top:8px;font-size:13px;color:#6E6E73;">${event.title}</div><div style="margin-top:12px;font-size:12px;color:#0071E3;">匹配完成后将自动跳转至视频播放页，无需再次点击</div></div></div>`;
    }
    setLaunchingEventId(event.id);
    try {
      const picked = await fetchBiliPick(event, false);
      const targetUrl = picked?.bestVideo.url || `https://search.bilibili.com/all?keyword=${encodeURIComponent(event.title)}`;
      if (popup && !popup.closed) popup.location.replace(targetUrl);
      else window.open(targetUrl, "_blank", "noopener,noreferrer");
      if (picked) showToast(`已直达 ${picked.bestVideo.author}（${picked.selectedBy === "gpt" ? "GPT 优选" : "口碑排序"}）：${picked.bestVideo.title}`);
    } finally { setLaunchingEventId(null); }
  }, [biliPickCache, fetchBiliPick, showToast]);

  const loadLearningPack = useCallback(async (event: StudyEvent, forceRefresh = false) => {
    if (event.category === "routine") return;
    if (event.category === "special") {
      setPackError(null); setPackLoading(false);
      setPackCache((prev) => ({ ...prev, [event.id]: buildOfflineFallbackPack(event, "此日程为特殊活动事件，已提供专属外部直达入口，不混入普通学科 Gemini 检索。") }));
      return;
    }
    const cached = packCache[event.id];
    if (!forceRefresh && cached && Date.now() - new Date(cached.fetchedAt).getTime() < CACHE_TTL_MS) { setPackError(null); return; }
    const offlineMsg = "当前服务端未配置 GEMINI_API_KEY，已自动启用「离线站内精准检索模式」：所有链接均为平台真实搜索直达链接（search_redirect），绝不伪造直链。配置密钥后点击「重新检索」即可启用 Gemini + Google Search Grounding。";
    if (serverConfig && !serverConfig.hasServerGeminiKey && !sessionApiKey) {
      setPackCache((prev) => ({ ...prev, [event.id]: buildOfflineFallbackPack(event, offlineMsg) }));
      setPackError(null);
      return;
    }
    setPackLoading(true); setPackError(null);
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (sessionApiKey) headers["x-gemini-api-key"] = sessionApiKey;
      const resp = await fetch("/api/learning-pack", { method: "POST", headers, body: JSON.stringify({ event }) });
      const rawBody = await resp.text();
      let data: { pack?: GeminiLearningPack; code?: string; error?: string } = {};
      try { data = rawBody ? (JSON.parse(rawBody) as typeof data) : {}; } catch { /* non-JSON */ }
      if (!resp.ok || !data.pack) {
        if (data.code === "MISSING_API_KEY") {
          setPackCache((prev) => ({ ...prev, [event.id]: buildOfflineFallbackPack(event, offlineMsg) }));
          setPackError(null);
          return;
        }
        throw new Error(data.error || `请求失败 (HTTP ${resp.status})`);
      }
      setPackCache((prev) => ({ ...prev, [event.id]: data.pack! }));
    } catch (err) {
      setPackError(err instanceof Error ? err.message : "网络或服务异常");
    } finally { setPackLoading(false); }
  }, [packCache, sessionApiKey, serverConfig]);

  useEffect(() => {
    if (selectedEvent) { void loadLearningPack(selectedEvent, false); void fetchBiliPick(selectedEvent, false); }
  }, [selectedEvent, loadLearningPack, fetchBiliPick]);

  const handleJumpToNow = () => {
    const nowSh = getNowInShanghai();
    const targetDate = availableDates.includes(nowSh.date) ? nowSh.date : availableDates.find((d) => d >= nowSh.date) || availableDates[0];
    if (!targetDate) return;
    setSelectedDate(targetDate);
    const dayList = events.filter((e) => e.date === targetDate && e.category !== "routine").sort((a, b) => a.startTime.localeCompare(b.startTime));
    const currentOrNext = dayList.find((e) => timeToMinutes(e.endTime) > nowSh.minutesOfDay && !e.completed) || dayList.find((e) => !e.completed) || dayList[0];
    if (currentOrNext) { setSelectedEventId(currentOrNext.id); showToast(`已按当下进度定位至：${currentOrNext.title}`); }
    else showToast(`已跳转至 ${targetDate}（当日暂无待学学科任务）`);
  };

  const handleSignInGoogle = async () => {
    setAuthBannerError(null);
    try {
      await signInWithGoogle({ includeCalendarScope: false });
      showToast("已登录 Google 账号，进度将自动云端同步并跨设备继续。");
    } catch (err) {
      setAuthBannerError(err instanceof Error ? err.message : String(err));
      showToast("Google 登录弹窗未完成，若在嵌入预览中请在新标签页打开。");
    }
  };

  const handleConnectGoogleCalendar = async () => {
    setSyncingGoogleCal(true); setAuthBannerError(null);
    try {
      if (!hasValidAccessToken()) await signInWithGoogle({ includeCalendarScope: true });
      const calEvents = await fetchPrimaryGoogleCalendarEvents();
      if (calEvents.length === 0) { showToast("已连接 Google 日历，但近 4 周内未查到日程事件。"); return; }
      const meta: ScheduleSourceMeta = { type: "google_calendar", label: `Google 日历 OAuth 实时同步 (${calEvents.length} 节)`, updatedAt: new Date().toISOString(), eventCount: calEvents.length };
      setRawEvents(calEvents); setSourceMeta(meta);
      writeLocal(STORAGE_KEYS.EVENTS, calEvents); writeLocal(STORAGE_KEYS.SOURCE_META, meta);
      const todaySh = getNowInShanghai().date;
      const dates = Array.from(new Set(calEvents.map((e) => e.date))).sort();
      const pickDate = dates.find((d) => d >= todaySh) || dates[dates.length - 1];
      if (pickDate) setSelectedDate(pickDate);
      showToast(`已通过 Google OAuth 实时同步 ${calEvents.length} 条个人日历日程！`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Google 日历授权失败";
      setAuthBannerError(msg); showToast(msg);
    } finally { setSyncingGoogleCal(false); }
  };

  const handleStartOpenRouterOAuth = async () => {
    const { verifier, challenge } = await generatePkcePair();
    sessionStorage.setItem(STORAGE_KEYS.SESSION_OR_VERIFIER, verifier);
    const callbackUrl = `${window.location.origin}${window.location.pathname}`;
    window.location.href = `https://openrouter.ai/auth?callback_url=${encodeURIComponent(callbackUrl)}&code_challenge=${encodeURIComponent(challenge)}&code_challenge_method=S256`;
  };

  const handleSaveGptConfig = (next: GptBridgeConfig) => {
    setGptConfig(next);
    try {
      if (next.apiKey) { sessionStorage.setItem(STORAGE_KEYS.SESSION_GPT_CONFIG, JSON.stringify(next)); showToast("已保存 GPT 桥接会话配置，可直接在右侧向 GPT 提问。"); }
      else { sessionStorage.removeItem(STORAGE_KEYS.SESSION_GPT_CONFIG); showToast("已断开并清除 GPT 桥接配置。"); }
    } catch { /* ignore */ }
  };

  const handleToggleComplete = (eventId: string) => {
    const ev = events.find((e) => e.id === eventId);
    const nextDone = !Boolean(ev ? ev.completed : completedMap[eventId]);
    if (nextDone && !adminPolicy.allowStudentCheck) { showToast("后台管理员已设为「仅管理员可确认打卡」，请联系管理员操作。"); return; }
    if (!nextDone && !adminPolicy.allowStudentUncheck) { showToast("后台管理员已锁定已完成项，无法自行取消，请联系管理员。"); return; }

    const nextCompletedMap = { ...completedMap, [eventId]: nextDone };
    setCompletedMap(nextCompletedMap);
    let nextLog = activityLog;
    if (ev) {
      nextLog = [{ eventId: ev.id, title: ev.title, subject: ev.subject, date: ev.date, action: nextDone ? "completed" : "unchecked", timestamp: new Date().toISOString() }, ...activityLog.slice(0, 59)];
      setActivityLog(nextLog);
      showToast(nextDone ? `已确认打卡：${ev.title}（已实时同步后台）` : `已取消打卡：${ev.title}（已实时同步后台）`);
    }
    void syncProgressToParentPortalNow({ completedMap: nextCompletedMap, activityLog: nextLog });
    if (currentUser && hydratedFromCloudRef.current) void persistCloudState(nextCompletedMap);
  };

  const handleToggleChecklistItem = (index: number) => {
    if (!selectedEvent) return;
    const current = [...(checklistMap[selectedEvent.id] || [])];
    current[index] = !current[index];
    const nextChecklistMap = { ...checklistMap, [selectedEvent.id]: current };
    setChecklistMap(nextChecklistMap);
    void syncProgressToParentPortalNow({ checklistMap: nextChecklistMap });
  };

  const handleImportIcsFile = async (file: File) => {
    try {
      const parsed = parseIcsContent(await file.text());
      if (parsed.events.length === 0) { showToast("未在 .ics 文件中解析到有效日程，请检查文件格式。"); return; }
      const meta: ScheduleSourceMeta = { type: "ics", label: `已导入本地 .ics (${parsed.events.length} 节)`, updatedAt: new Date().toISOString(), eventCount: parsed.events.length, timezoneFixedCount: parsed.timezoneFixedCount };
      setRawEvents(parsed.events); setSourceMeta(meta);
      writeLocal(STORAGE_KEYS.EVENTS, parsed.events); writeLocal(STORAGE_KEYS.SOURCE_META, meta);
      setSelectedDate(parsed.events[0].date);
      showToast(parsed.timezoneFixedCount > 0 ? `成功导入 ${parsed.events.length} 条日程，已自动校准 ${parsed.timezoneFixedCount} 条 UTC+9 → UTC+8 偏移。` : `成功导入 ${parsed.events.length} 条日程（Asia/Shanghai）。`);
    } catch { showToast("读取 .ics 文件失败，请确认文件编码为 UTF-8。"); }
  };

  const handleAddTask = (newEvent: StudyEvent) => {
    const next = [...rawEvents, newEvent];
    setRawEvents(next); writeLocal(STORAGE_KEYS.EVENTS, next);
    setSelectedDate(newEvent.date); setSelectedEventId(newEvent.id);
    showToast(`已添加任务「${newEvent.title}」`);
  };

  const handleSaveSessionApiKey = (key: string) => {
    setSessionApiKey(key);
    try {
      if (key) { sessionStorage.setItem(STORAGE_KEYS.SESSION_GEMINI_KEY, key); showToast("会话级临时密钥已保存至 sessionStorage。"); }
      else { sessionStorage.removeItem(STORAGE_KEYS.SESSION_GEMINI_KEY); showToast("已清除 Gemini 会话密钥。"); }
    } catch { /* ignore */ }
  };

  const handleSyncGoogleCalendar = async () => {
    setSyncingCalendar(true); setSyncMessage(null);
    try {
      const resp = await fetch("/api/calendar/sync");
      const data = (await resp.json()) as { configured?: boolean; events?: StudyEvent[]; message?: string; error?: string };
      if (!resp.ok) { setSyncMessage(data.error || "同步失败"); return; }
      if (!data.configured || !data.events) { setSyncMessage(data.message || "未配置 Google Calendar 环境变量。"); return; }
      const meta: ScheduleSourceMeta = { type: "google_calendar", label: `Google Calendar 只读同步 (${data.events.length} 节)`, updatedAt: new Date().toISOString(), eventCount: data.events.length };
      setRawEvents(data.events); setSourceMeta(meta);
      writeLocal(STORAGE_KEYS.EVENTS, data.events); writeLocal(STORAGE_KEYS.SOURCE_META, meta);
      setSyncMessage(data.message || "同步成功"); showToast(data.message || "Google Calendar 同步成功");
    } catch { setSyncMessage("无法连接后端同步接口。"); } finally { setSyncingCalendar(false); }
  };

  const handleResetToSnapshot = () => {
    setRawEvents(getDefaultSnapshotEvents()); setSourceMeta(getDefaultSourceMeta());
    localStorage.removeItem(STORAGE_KEYS.EVENTS); localStorage.removeItem(STORAGE_KEYS.SOURCE_META);
    setSelectedDate("2026-12-29");
    showToast("已恢复内置课表快照（2026-12-29 至 2027-01-11）。");
  };

  const handleClearPackCache = () => {
    setPackCache({}); setBiliPickCache({});
    localStorage.removeItem(STORAGE_KEYS.PACK_CACHE); localStorage.removeItem(STORAGE_KEYS.BILI_CACHE);
    showToast("已清除所有学习直达包与 B 站视频缓存。");
  };

  const activePack = selectedEvent ? packCache[selectedEvent.id] || null : null;
  const activeBiliPick = selectedEvent ? biliPickCache[selectedEvent.id] || null : null;
  const activeStudent = students.find((s) => s.id === activeStudentId) || students[0] || DEFAULT_STUDENTS[0];
  const digestReviewQueue = useMemo(() => buildDigestReviewQueue(events, completedMap, checklistMap, sm2Map, selectedDate), [events, completedMap, checklistMap, sm2Map, selectedDate]);

  useEffect(() => {
    try {
      window.postMessage({
        type: "STUDYLAUNCH_EXTENSION_SYNC", studentId: activeStudentId, focusMode: Boolean(activeTimerEventId),
        activeEventId: activeTimerEventId || selectedEvent?.id || "", activeCourseTitle: selectedEvent?.title || "",
        activeSubject: selectedEvent?.subject || "综合", activeDate: selectedEvent?.date || selectedDate,
      }, "*");
    } catch { /* non-fatal */ }
  }, [activeStudentId, activeTimerEventId, selectedEvent, selectedDate]);

  const handleRateSm2 = (eventId: string, quality: 0 | 2 | 4 | 5) => {
    const nextCard = computeNextSm2(sm2Map[eventId], eventId, quality, selectedDate);
    const nextSm2 = { ...sm2Map, [eventId]: nextCard };
    setSm2Map(nextSm2);
    if (quality >= 4) {
      const nextCompleted = { ...completedMap, [eventId]: true };
      setCompletedMap(nextCompleted);
      void syncProgressToParentPortalNow({ completedMap: nextCompleted, sm2Map: nextSm2 });
    } else {
      void syncProgressToParentPortalNow({ sm2Map: nextSm2 });
    }
    showToast(`SM-2 复盘已记录：下次复习安排在 ${nextCard.nextReviewDate}（间隔 ${nextCard.intervalDays} 天）`);
  };

  const handleSwitchStudent = (nextStudentId: string) => {
    if (nextStudentId === activeStudentId) return;
    writeLocal(getStudentKey(activeStudentId, STORAGE_KEYS.EVENTS), rawEvents);
    writeLocal(getStudentKey(activeStudentId, STORAGE_KEYS.COMPLETED), completedMap);
    writeLocal(getStudentKey(activeStudentId, STORAGE_KEYS.CHECKLIST), checklistMap);
    writeLocal(getStudentKey(activeStudentId, STORAGE_KEYS.SM2_CARDS), sm2Map);
    const nextEvents = readLocal<StudyEvent[] | null>(getStudentKey(nextStudentId, STORAGE_KEYS.EVENTS), null);
    setActiveStudentId(nextStudentId);
    setRawEvents(nextEvents && nextEvents.length > 0 ? nextEvents : getDefaultSnapshotEvents());
    setCompletedMap(readLocal(getStudentKey(nextStudentId, STORAGE_KEYS.COMPLETED), {}));
    setChecklistMap(readLocal(getStudentKey(nextStudentId, STORAGE_KEYS.CHECKLIST), {}));
    setSm2Map(readLocal(getStudentKey(nextStudentId, STORAGE_KEYS.SM2_CARDS), {}));
    showToast(`已切换至学生档案：${students.find((s) => s.id === nextStudentId)?.name || nextStudentId}`);
  };

  const handleAddStudent = (profile: Omit<StudentProfile, "id" | "createdAt">) => {
    const created: StudentProfile = { ...profile, id: `stu-${Date.now()}`, createdAt: new Date().toISOString() };
    setStudents((prev) => [...prev, created]);
    handleSwitchStudent(created.id);
  };

  const handleDeleteStudent = (studentId: string) => {
    if (studentId === "default") return;
    setStudents((prev) => prev.filter((s) => s.id !== studentId));
    if (activeStudentId === studentId) handleSwitchStudent("default");
  };

  const handleApplyGeneratedSchedule = (nextEvents: StudyEvent[], label: string) => {
    const meta: ScheduleSourceMeta = { type: "ics", label, updatedAt: new Date().toISOString(), eventCount: nextEvents.length };
    setRawEvents(nextEvents); setSourceMeta(meta);
    writeLocal(getStudentKey(activeStudentId, STORAGE_KEYS.EVENTS), nextEvents);
    writeLocal(STORAGE_KEYS.EVENTS, nextEvents); writeLocal(STORAGE_KEYS.SOURCE_META, meta);
    if (nextEvents[0]?.date) setSelectedDate(nextEvents[0].date);
    showToast(`已应用课表：${label}`);
  };

  const buildDevicePayload = useCallback(() => ({
    lastStudentId: activeStudentId, lastStudentName: activeStudent?.name, lastDate: selectedDate,
    lastEventId: selectedEventId, lastEventTitle: selectedEvent?.title,
    lastCloudEmail: currentUser?.email ?? undefined, lastCloudName: currentUser?.displayName ?? undefined,
  }), [activeStudentId, activeStudent?.name, selectedDate, selectedEventId, selectedEvent?.title, currentUser?.email, currentUser?.displayName]);

  useEffect(() => {
    if (deviceVisitRecordedRef.current) return;
    deviceVisitRecordedRef.current = true;
    const { prev, current } = recordDeviceVisit(deviceProfile, buildDevicePayload());
    setDevicePrevRecord(prev); setDeviceCurrentRecord(current); setDeviceHistory(readDeviceHistory());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!deviceVisitRecordedRef.current) return;
    const updated = updateDeviceRecordState(deviceProfile, buildDevicePayload());
    if (updated) setDeviceCurrentRecord(updated);
  }, [deviceProfile, buildDevicePayload]);

  const handleResumeLastDeviceSession = () => {
    if (!devicePrevRecord) return;
    if (devicePrevRecord.lastStudentId && devicePrevRecord.lastStudentId !== activeStudentId && students.some((s) => s.id === devicePrevRecord.lastStudentId)) {
      handleSwitchStudent(devicePrevRecord.lastStudentId);
    }
    if (devicePrevRecord.lastDate) setSelectedDate(devicePrevRecord.lastDate);
    if (devicePrevRecord.lastEventId) setSelectedEventId(devicePrevRecord.lastEventId);
    setDeviceWelcomeDismissed(true);
    showToast(`已恢复本设备上次进度：${devicePrevRecord.lastEventTitle || devicePrevRecord.lastDate || "最近课程"}`);
  };

  const handleClearDeviceRecord = () => {
    clearDeviceRecord();
    setDevicePrevRecord(null); setDeviceCurrentRecord(null); setDeviceHistory([]); setDeviceWelcomeDismissed(true);
    showToast("已清除本设备的本地使用记录。");
  };

  const openAiWorkspace = (tab: AiWorkspaceTab = "tutor") => { setMobileScheduleOpen(false); setAiWorkspaceTab(tab); setAiWorkspaceOpen(true); };
  const openParentPortal = () => { setMobileScheduleOpen(false); void syncProgressToParentPortalNow().finally(() => setViewMode("parent")); };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const key = e.key.toLowerCase();
      if (key === "a" && selectedEvent) { e.preventDefault(); setAiWorkspaceOpen((v) => !v); }
      else if (key === "z" && selectedEvent) { e.preventDefault(); setZenOpen((v) => !v); }
      else if (key === "t" && selectedEvent) { e.preventDefault(); toggleTimer(selectedEvent.id); }
      else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        const i = availableDates.indexOf(selectedDate);
        const nextIdx = e.key === "ArrowLeft" ? i - 1 : i + 1;
        if (nextIdx >= 0 && nextIdx < availableDates.length) { e.preventDefault(); setSelectedDate(availableDates[nextIdx]); }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedEvent, availableDates, selectedDate, toggleTimer]);

  const useCompactMobileSchedule = deviceProfile.type === "phone" || (deviceProfile.type === "tablet" && deviceProfile.orientation === "portrait" && deviceProfile.width < 900);

  const scheduleTimelineElement = (
    <ScheduleTimeline
      selectedDate={selectedDate} dayLabel={dayLabel} events={dayEvents} selectedEventId={selectedEventId}
      timezone={timezone} filterTab={filterTab} showRoutines={showRoutines} isPinned={sidebarPinned}
      onTogglePin={() => { setSidebarPinned((v) => !v); if (deviceProfile.isTouch) setSidebarHovered(false); }}
      onFilterTabChange={setFilterTab} onToggleShowRoutines={() => setShowRoutines((v) => !v)}
      onSelectEvent={(ev) => { setSelectedEventId(ev.id); if (useCompactMobileSchedule) setMobileScheduleOpen(false); }}
      onLaunchDirectVideo={(ev) => { if (useCompactMobileSchedule) setMobileScheduleOpen(false); void handleDirectLaunchVideo(ev); }}
      launchingEventId={launchingEventId} onToggleComplete={handleToggleComplete}
      onImportIcsFile={(file) => void handleImportIcsFile(file)}
      onOpenAddTask={() => { setMobileScheduleOpen(false); setAddTaskOpen(true); }}
      sourceMeta={sourceMeta} activeStudentName={activeStudent?.name} currentUser={currentUser}
      cloudSyncStatus={cloudSyncStatus} manualSyncStatus={manualSyncStatus} lastManualSyncAt={lastManualSyncAt}
      syncingGoogleCal={syncingGoogleCal} onManualSyncProgress={() => void handleManualSyncProgress()}
      onOpenScheduleBuilder={() => openAiWorkspace("tutor")} onConnectGoogleCalendar={() => void handleConnectGoogleCalendar()}
      onSignInGoogle={() => void handleSignInGoogle()} onSignOut={() => void signOutUser()}
      onOpenParentPortal={openParentPortal} onOpenSettings={() => { setMobileScheduleOpen(false); setSettingsOpen(true); }}
    />
  );

  if (viewMode === "parent") {
    return (
      <Suspense fallback={<div className="flex min-h-screen items-center justify-center bg-[#F5F5F7] text-xs text-[#6E6E73]">正在加载家长监督后台...</div>}>
        <ParentDashboard allEvents={events} onBackToStudy={() => setViewMode("study")} />
      </Suspense>
    );
  }

  if (initialSyncing) {
    return (
      <div role="status" aria-live="polite" className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[#F5F5F7] px-6 text-center text-[#1D1D1F]">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white shadow-sm">
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-[#0071E3] border-t-transparent" />
        </div>
        <div className="text-sm font-semibold">正在同步手机与电脑全部数据...</div>
        <p className="max-w-xs text-xs text-[#6E6E73]">正在核对课表、打卡进度、笔记、错题、结课报告与 SM-2 复盘状态，确保各端完全一致</p>
      </div>
    );
  }

  return (
    <div className={`min-h-screen bg-[#F5F5F7] text-[#1D1D1F] ${deviceProfile.type === "phone" ? "pt-[calc(env(safe-area-inset-top)+56px)]" : ""}`}>
      {deviceProfile.type === "phone" ? (
        <MobileZteDrawer
          selectedDate={selectedDate} availableDates={availableDates} dayLabel={dayLabel}
          timezone={timezone} onTimezoneChange={setTimezone} onSelectDate={setSelectedDate}
          completedCount={completedTodayCount} totalStudyCount={actionableDayEvents.length}
          onJumpToNow={handleJumpToNow} deviceProfile={deviceProfile} initialSyncing={initialSyncing}
          lastCrossDeviceSyncAt={lastCrossDeviceSyncAt} manualSyncing={manualSyncStatus === "syncing"}
          onManualSync={() => void handleManualSyncProgress()} onOpenScheduleDrawer={() => setMobileScheduleOpen(true)}
          onOpenAiWorkspace={() => openAiWorkspace("tutor")} onOpenParentPortal={openParentPortal}
          onOpenSettings={() => setSettingsOpen(true)} isSignedIn={Boolean(currentUser)}
          userEmail={currentUser?.email} onSignInGoogle={() => void handleSignInGoogle()}
        />
      ) : (
        <HeaderBar
          selectedDate={selectedDate} availableDates={availableDates} dayLabel={dayLabel}
          timezone={timezone} onTimezoneChange={setTimezone} onSelectDate={setSelectedDate}
          completedCount={completedTodayCount} totalStudyCount={actionableDayEvents.length}
          onJumpToNow={handleJumpToNow} deviceProfile={deviceProfile} onOpenSettings={() => setSettingsOpen(true)}
        />
      )}

      <DeviceWelcome
        deviceProfile={deviceProfile} previousRecord={devicePrevRecord} currentRecord={deviceCurrentRecord}
        isSignedIn={Boolean(currentUser)} currentUserEmail={currentUser?.email} dismissed={deviceWelcomeDismissed}
        onDismiss={() => setDeviceWelcomeDismissed(true)} onResumeLastSession={handleResumeLastDeviceSession}
        onQuickSignIn={() => void handleSignInGoogle()} onOpenSettings={() => setSettingsOpen(true)}
      />

      {authBannerError && (
        <div role="alert" className="studylaunch-shell mx-auto mt-3 flex max-w-[1440px] flex-wrap items-center justify-between gap-2 px-4 sm:px-6">
          <div className="hig-hairline flex w-full flex-wrap items-center justify-between gap-2 rounded-xl bg-[#FFFBEB] px-4 py-2.5 text-xs text-[#92400E]">
            <span>Google 登录 / 授权提示：{authBannerError}</span>
            {isEmbeddedIframe() && (
              <a href={getStandaloneUrl()} target="_blank" rel="noopener noreferrer" className="rounded-lg bg-[#0071E3] px-3 py-1 font-medium text-white">
                Open in Browser to Sign In
              </a>
            )}
          </div>
        </div>
      )}

      {adminPolicy.requireProctorReminder && screenCaptureSupported && !screenCaptureActive && (
        <div className="studylaunch-shell hig-fade-up mx-auto mt-3 max-w-[1440px] px-4 sm:px-6">
          <div className="hig-hairline flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#F0F7FF] px-4 py-2.5 text-xs text-[#005BB5]">
            <span>管理员已开启「专注监考提醒」：开始专注学习前，建议点击下方「开启监考截屏」完成透明授权。</span>
            <button type="button" onClick={() => void enableScreenCapture()} className="rounded-lg bg-[#0071E3] px-3 py-1 text-xs font-semibold text-white transition hover:bg-[#0062C4]">
              立即开启监考截屏
            </button>
          </div>
        </div>
      )}

      {toast && (
        <div role="status" aria-live="polite" className="hig-fade-up fixed right-4 bottom-5 z-40 max-w-[calc(100vw-32px)] rounded-full border border-white/15 bg-[#1D1D1F]/88 px-5 py-3 text-xs font-medium text-white shadow-[0_16px_40px_-8px_rgba(0,0,0,0.35)] backdrop-blur-xl sm:right-5 sm:max-w-sm">
          {toast}
        </div>
      )}

      <main className="studylaunch-shell mx-auto flex max-w-[1440px] flex-col gap-5 px-4 py-5 sm:px-6 lg:flex-row lg:items-start">
        {useCompactMobileSchedule ? (
          <section aria-label="今日课程快捷切换栏" className="hig-panel w-full p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#0071E3]/10 text-[#0071E3]">
                  <Calendar className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="leading-tight">
                  <div className="text-xs font-semibold text-[#1D1D1F]">今日课表 · {completedTodayCount}/{actionableDayEvents.length} 已打卡</div>
                  <div className="text-[11px] text-[#6E6E73]">左右滑动切课，或展开完整日历与云端工具</div>
                </div>
              </div>
              <button type="button" onClick={() => setMobileScheduleOpen(true)} className="hig-hairline hig-touch-target inline-flex shrink-0 items-center gap-1 rounded-full bg-[#F5F5F7] px-3 text-xs font-semibold text-[#0071E3] transition active:bg-[#EBF5FF]">
                <span>完整课表</span>
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            {actionableDayEvents.length > 0 && (
              <div className="hig-scroll-x mt-2.5 flex items-center gap-2 pb-0.5">
                {actionableDayEvents.map((ev) => {
                  const vis = getEventVisual(ev);
                  const active = ev.id === selectedEventId;
                  return (
                    <button
                      key={ev.id} type="button" onClick={() => setSelectedEventId(ev.id)}
                      className={`hig-touch-target inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition ${
                        active ? "bg-[#0071E3] text-white shadow-xs" : ev.completed ? "border border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]" : "hig-hairline bg-[#FAFAFC] text-[#1D1D1F]"
                      }`}
                    >
                      <span aria-hidden="true">{vis.emoji}</span>
                      <span className="tabular-nums opacity-80">{ev.startTime}</span>
                      <span className="max-w-[130px] truncate">{ev.title}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {mobileScheduleOpen && (
              <div role="dialog" aria-modal="true" aria-label="今日完整课表与工具" onClick={() => setMobileScheduleOpen(false)} className="motion-backdrop-in fixed inset-0 z-50 flex items-end justify-center bg-black/45 backdrop-blur-xs sm:items-center sm:p-4">
                <div onClick={(e) => e.stopPropagation()} className="motion-sheet-up hig-scroll flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-[#F5F5F7] shadow-2xl sm:rounded-3xl">
                  <div className="hig-glass hig-hairline-b flex items-center justify-between px-4 py-3">
                    <span className="text-sm font-semibold text-[#1D1D1F]">今日完整课表与云端工具</span>
                    <button type="button" onClick={() => setMobileScheduleOpen(false)} aria-label="关闭课表抽屉" className="hig-touch-target flex items-center justify-center rounded-full bg-white/80 text-[#515154]">
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                  <div className="hig-scroll overflow-y-auto p-3 pb-[calc(16px+env(safe-area-inset-bottom))]">{scheduleTimelineElement}</div>
                </div>
              </div>
            )}
          </section>
        ) : (
          <aside
            aria-label="自动折叠日历侧边栏" data-expanded={sidebarExpanded ? "true" : "false"}
            onMouseEnter={handleSidebarMouseEnter} onMouseLeave={handleSidebarMouseLeave} onFocus={handleSidebarMouseEnter}
            className={`apple-sidebar-shell relative w-full shrink-0 lg:sticky lg:top-[84px] lg:z-30 lg:overflow-hidden ${sidebarExpanded ? "lg:w-[420px]" : "lg:w-[76px]"}`}
          >
            <div
              onClick={() => (deviceProfile.type !== "desktop" ? setSidebarPinned((v) => !v) : setSidebarHovered(true))}
              aria-hidden={sidebarExpanded} data-expanded={sidebarExpanded ? "true" : "false"}
              title={deviceProfile.type !== "desktop" ? "点击展开或收起今日日历" : "鼠标移入或点击自动展开今日日历"}
              className={`apple-sidebar-rail hidden cursor-pointer flex-col items-center gap-3 py-4 lg:flex lg:w-[76px] ${
                sidebarExpanded ? "pointer-events-none opacity-0 scale-90 lg:absolute lg:top-0 lg:left-0 lg:z-10" : "pointer-events-auto relative z-10 opacity-100 scale-100"
              }`}
            >
              <div className="flex h-10 w-10 items-center justify-center rounded-[14px] bg-gradient-to-b from-[#0A84FF]/18 to-[#0071E3]/10 text-[#0071E3] shadow-[inset_0_1px_0_rgba(255,255,255,0.8)]">
                <Calendar className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="text-center leading-tight">
                <div className="text-[11px] font-bold tabular-nums text-[#1D1D1F]">{selectedDate.slice(5)}</div>
                <div className="mt-0.5 text-[10px] font-semibold text-[#0071E3]">{completedTodayCount}/{actionableDayEvents.length}</div>
              </div>
              <div className="hig-hairline-t w-8" />
              <div className="hig-scroll flex max-h-[52vh] flex-col items-center gap-2 overflow-y-auto px-1 py-0.5">
                {actionableDayEvents.map((ev) => {
                  const vis = getEventVisual(ev);
                  const active = ev.id === selectedEventId;
                  return (
                    <button
                      key={ev.id} type="button" tabIndex={sidebarExpanded ? -1 : 0}
                      onClick={(e) => { e.stopPropagation(); setSelectedEventId(ev.id); }}
                      title={`${ev.startTime} ${ev.title}${ev.completed ? "（已打卡）" : ""}`}
                      className={`relative flex h-9 w-9 items-center justify-center rounded-xl text-sm transition ${
                        active ? "bg-[#0071E3] text-white shadow-xs ring-2 ring-[#0071E3]/25" : ev.completed ? "bg-[#ECFDF5]/90 text-[#047857]" : "bg-white/75 text-[#1D1D1F] hover:bg-white"
                      }`}
                    >
                      <span aria-hidden="true">{vis.emoji}</span>
                      {ev.completed && <span className="absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-[#10B981]" />}
                    </button>
                  );
                })}
              </div>
              <div className="mt-1 flex flex-col items-center gap-1 text-[10px] font-medium text-[#6E6E73]">
                <ChevronRight className="h-4 w-4 text-[#0071E3]" aria-hidden="true" />
                <span className="tracking-tight">日历</span>
              </div>
            </div>

            <div
              aria-hidden={!sidebarExpanded} data-expanded={sidebarExpanded ? "true" : "false"}
              className={`apple-sidebar-content z-[1] w-full lg:w-[420px] ${
                sidebarExpanded ? "pointer-events-auto relative opacity-100 translate-x-0 scale-100" : "lg:pointer-events-none lg:absolute lg:top-0 lg:left-0 lg:opacity-0 lg:-translate-x-5 lg:scale-[0.96]"
              }`}
            >
              {scheduleTimelineElement}
            </div>
          </aside>
        )}

        <div className="min-w-0 flex-1">
          <LearningPackPanel
            event={selectedEvent} pack={activePack} biliPick={activeBiliPick} biliLoading={biliLoading}
            focusRecord={selectedEvent ? getRecord(selectedEvent.id) : { awayCount: 0, awaySec: 0, focusSec: 0 }}
            isTimerRunning={Boolean(selectedEvent && activeTimerEventId === selectedEvent.id)}
            screenCaptureSupported={screenCaptureSupported} screenCaptureActive={screenCaptureActive}
            onToggleScreenCapture={() => {
              if (screenCaptureActive) {
                disableScreenCapture();
                showToast("已停止透明监考截屏，切屏将继续以纯时间轴方式记录。");
              } else {
                void enableScreenCapture().then((ok) =>
                  showToast(ok ? "已开启透明监考截屏（请同时点击「开始专注」计时），切屏时将截取压缩缩略图供家长后台查看。" : "未授权屏幕共享，当前保持纯切屏时间轴模式。")
                );
              }
            }}
            onToggleTimer={() => selectedEvent && toggleTimer(selectedEvent.id)}
            onEnterZen={() => { if (!selectedEvent) return; if (activeTimerEventId !== selectedEvent.id) toggleTimer(selectedEvent.id); setZenOpen(true); }}
            loading={packLoading} error={packError} checkedItems={selectedEvent ? checklistMap[selectedEvent.id] || [] : []}
            savedReport={selectedEvent ? lessonReportsMap[selectedEvent.id] || null : null}
            onOpenAiWorkspace={(tab = "tutor") => openAiWorkspace(tab)}
            onLaunchDirectVideo={(ev) => void handleDirectLaunchVideo(ev)}
            onRefreshBiliPick={() => selectedEvent && void fetchBiliPick(selectedEvent, true)}
            onToggleChecklistItem={handleToggleChecklistItem}
            onRefresh={() => selectedEvent && void loadLearningPack(selectedEvent, true)}
            onUseFallback={() => { if (!selectedEvent) return; setPackCache((prev) => ({ ...prev, [selectedEvent.id]: buildOfflineFallbackPack(selectedEvent) })); setPackError(null); }}
            onOpenSettings={() => setSettingsOpen(true)} onToggleComplete={handleToggleComplete}
          />

          {(digestReviewQueue.length > 0 || selectedEvent?.category === "review" || Boolean(dayLabel && dayLabel.includes("消化"))) && (
            <div className="mt-5">
              <DigestReviewPanel
                selectedDate={selectedDate} queue={digestReviewQueue} onRateSm2={handleRateSm2}
                onSelectEvent={(ev) => { setSelectedDate(ev.date); setSelectedEventId(ev.id); }}
              />
            </div>
          )}
        </div>
      </main>

      {zenOpen && selectedEvent && (
        <Suspense fallback={null}>
          <ZenFocusOverlay
            event={selectedEvent} pack={activePack} biliPick={activeBiliPick} record={getRecord(selectedEvent.id)}
            isTimerRunning={activeTimerEventId === selectedEvent.id} checkedItems={checklistMap[selectedEvent.id] || []}
            onToggleTimer={() => toggleTimer(selectedEvent.id)} onToggleChecklistItem={handleToggleChecklistItem}
            onToggleComplete={handleToggleComplete} onLaunchDirectVideo={(ev) => void handleDirectLaunchVideo(ev)}
            onExitZen={() => setZenOpen(false)}
          />
        </Suspense>
      )}

      <SettingsModal
        open={settingsOpen} onClose={() => setSettingsOpen(false)} onOpenAiConnect={() => openAiWorkspace("connect")}
        onConnectGoogleCalendar={() => void handleConnectGoogleCalendar()} onSyncGoogleCalendar={handleSyncGoogleCalendar}
        syncingCalendar={syncingCalendar} syncMessage={syncMessage} onResetToSnapshot={handleResetToSnapshot}
        onClearPackCache={handleClearPackCache} deviceProfile={deviceProfile} deviceRecord={deviceCurrentRecord}
        deviceHistory={deviceHistory} isSignedIn={Boolean(currentUser)} onSignInGoogle={() => void handleSignInGoogle()}
        onClearDeviceRecord={handleClearDeviceRecord}
      />

      <AddTaskModal open={addTaskOpen} defaultDate={selectedDate} onClose={() => setAddTaskOpen(false)} onAddTask={handleAddTask} />

      {scheduleBuilderOpen && (
        <Suspense fallback={null}>
          <AiScheduleBuilderModal
            open={scheduleBuilderOpen} onClose={() => setScheduleBuilderOpen(false)} currentEvents={rawEvents}
            students={students} activeStudentId={activeStudentId} gptConfig={gptConfig}
            onSwitchStudent={handleSwitchStudent} onAddStudent={handleAddStudent}
            onDeleteStudent={handleDeleteStudent} onApplySchedule={handleApplyGeneratedSchedule}
          />
        </Suspense>
      )}

      {aiWorkspaceOpen && selectedEvent && (
        <Suspense fallback={null}>
          <AiWorkspaceModal
            open={aiWorkspaceOpen} initialTab={aiWorkspaceTab} event={selectedEvent} pack={activePack}
            checkedItems={checklistMap[selectedEvent.id] || []} gptConfig={gptConfig}
            hasServerOpenAiKey={Boolean(serverConfig?.hasServerOpenAiKey)} hasServerGeminiKey={Boolean(serverConfig?.hasServerGeminiKey)}
            sessionGeminiKey={sessionApiKey} onSaveSessionGeminiKey={handleSaveSessionApiKey}
            savedReport={lessonReportsMap[selectedEvent.id] || null} syncedNotes={lessonNotesMap[selectedEvent.id]}
            onSaveLessonNotes={handleSaveLessonNotes} syncedChat={aiChatMap[selectedEvent.id]}
            onSaveChatHistory={handleSaveChatHistory} studentName={activeStudent?.name}
            onClose={() => setAiWorkspaceOpen(false)} onSaveGptConfig={handleSaveGptConfig}
            onStartOpenRouterOAuth={handleStartOpenRouterOAuth} onOpenSettings={() => setSettingsOpen(true)}
            onOpenScheduleBuilder={() => setScheduleBuilderOpen(true)}
            onDisconnectGpt={() => handleSaveGptConfig(EMPTY_GPT_CONFIG)}
            onSaveLessonReport={handleSaveLessonReport}
            onMarkCourseCompleted={(eventId) => { if (!completedMap[eventId]) handleToggleComplete(eventId); }}
          />
        </Suspense>
      )}
    </div>
  );
}

export default App;
