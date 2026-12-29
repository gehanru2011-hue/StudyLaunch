import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  BarChart3,
  BookOpen,
  Camera,
  CheckCircle2,
  Clock,
  KeyRound,
  Lock,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Trash2,
  TrendingUp,
  X,
} from "lucide-react";
import type { StudyEvent } from "../types/study.js";
import { formatChineseDate, getNowInShanghai } from "../utils/timezone.js";
import { getEventVisual } from "../utils/subjectMeta.js";
import { formatHhMmSs, formatMmSs } from "../hooks/useStudyFocusTimer.js";

interface ParentSwitchEvent {
  id: string;
  eventId: string;
  courseTitle: string;
  subject: string;
  awayAt: string;
  returnAt?: string;
  durationSec?: number;
  screenshotDataUrl?: string;
}

interface ParentAnswerPhoto {
  id: string;
  eventId: string;
  courseTitle: string;
  subject: string;
  difficulty: string;
  questionCount: number;
  quizSummary: string;
  submittedAt: string;
  photoDataUrl: string;
}

interface ParentActivityEntry {
  eventId: string;
  title: string;
  subject: string;
  date: string;
  action: "completed" | "unchecked" | "studied";
  timestamp: string;
}

interface ParentDistractionRecord {
  awayCount: number;
  awaySec: number;
  focusSec: number;
}

interface ParentAdminPolicy {
  allowStudentCheck: boolean;
  allowStudentUncheck: boolean;
  requireProctorReminder: boolean;
  updatedAt?: string;
}

interface ParentProgressSnapshot {
  completedIds: string[];
  completedKeys?: string[];
  checklistMap: Record<string, boolean[]>;
  distractionMap?: Record<string, ParentDistractionRecord>;
  lastDate: string;
  lastEventId?: string;
  lastEventTitle?: string;
  sourceLabel?: string;
  activityLog: ParentActivityEntry[];
  updatedAt: string;
  adminRevision?: number;
  lastModifiedBy?: "student" | "admin";
}

interface ParentDashboardProps {
  allEvents: StudyEvent[];
  onBackToStudy: () => void;
}

function formatBeijingTime(iso: string): string {
  try {
    const d = new Date(iso);
    const sh = new Date(d.getTime() + 8 * 3600 * 1000);
    const m = String(sh.getUTCMonth() + 1).padStart(2, "0");
    const day = String(sh.getUTCDate()).padStart(2, "0");
    const hh = String(sh.getUTCHours()).padStart(2, "0");
    const mm = String(sh.getUTCMinutes()).padStart(2, "0");
    return `${m}-${day} ${hh}:${mm}`;
  } catch {
    return iso;
  }
}

export function ParentDashboard({
  allEvents,
  onBackToStudy,
}: ParentDashboardProps) {
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [initialized, setInitialized] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);

  // Auth form states
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Dashboard data
  const [snapshot, setSnapshot] = useState<ParentProgressSnapshot | null>(null);
  const [policy, setPolicy] = useState<ParentAdminPolicy>({
    allowStudentCheck: true,
    allowStudentUncheck: true,
    requireProctorReminder: false,
  });
  const [switches, setSwitches] = useState<ParentSwitchEvent[]>([]);
  const [answerPhotos, setAnswerPhotos] = useState<ParentAnswerPhoto[]>([]);
  const [previewAnswerPhoto, setPreviewAnswerPhoto] =
    useState<ParentAnswerPhoto | null>(null);
  const [previewSwitch, setPreviewSwitch] = useState<ParentSwitchEvent | null>(null);
  const [clearingSwitches, setClearingSwitches] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [togglingEventId, setTogglingEventId] = useState<string | null>(null);
  const [adminToast, setAdminToast] = useState<string | null>(null);
  const [adminDateFilter, setAdminDateFilter] = useState<string>(() => {
    const dates = Array.from(
      new Set(allEvents.filter((e) => e.category !== "routine").map((e) => e.date))
    ).sort();
    const today = getNowInShanghai().date;
    return dates.includes(today) ? today : dates[0] || "2026-12-29";
  });

  // Change password panel
  const [showChangePwd, setShowChangePwd] = useState(false);
  const [oldPwd, setOldPwd] = useState("");
  const [newPwd, setNewPwd] = useState("");
  const [pwdFeedback, setPwdFeedback] = useState<string | null>(null);

  const showAdminToast = useCallback((msg: string) => {
    setAdminToast(msg);
    window.setTimeout(() => {
      setAdminToast((curr) => (curr === msg ? null : curr));
    }, 3500);
  }, []);

  const loadDashboardData = useCallback(async (silent = false) => {
    if (!silent) setRefreshing(true);
    try {
      const [dashResp, swResp, photoResp] = await Promise.all([
        fetch("/api/parent/dashboard"),
        fetch("/api/parent/switches"),
        fetch("/api/parent/answer-photos"),
      ]);
      if (dashResp.status === 401 || swResp.status === 401) {
        setAuthenticated(false);
        return;
      }
      if (dashResp.ok) {
        const data = (await dashResp.json()) as {
          progress: ParentProgressSnapshot;
          policy?: ParentAdminPolicy;
        };
        setSnapshot(data.progress);
        if (data.policy) setPolicy(data.policy);
      }
      if (swResp.ok) {
        const swData = (await swResp.json()) as { switches?: ParentSwitchEvent[] };
        setSwitches(Array.isArray(swData.switches) ? swData.switches : []);
      }
      if (photoResp.ok) {
        const photoData = (await photoResp.json()) as {
          photos?: ParentAnswerPhoto[];
        };
        setAnswerPhotos(Array.isArray(photoData.photos) ? photoData.photos : []);
      }
    } finally {
      if (!silent) setRefreshing(false);
    }
  }, []);

  // Real-time 5s live refresh while Parent Dashboard is open
  useEffect(() => {
    if (!authenticated) return;
    const timer = window.setInterval(() => {
      void loadDashboardData(true);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [authenticated, loadDashboardData]);

  const handleUpdatePolicy = async (patch: Partial<ParentAdminPolicy>) => {
    setSavingPolicy(true);
    try {
      const resp = await fetch("/api/parent/policy", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (resp.ok) {
        const data = (await resp.json()) as { policy: ParentAdminPolicy };
        setPolicy(data.policy);
        showAdminToast("管理员权限策略已即时生效。");
      }
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleAdminToggleEvent = async (ev: StudyEvent, nextCompleted: boolean) => {
    setTogglingEventId(ev.id);
    try {
      const resp = await fetch("/api/parent/admin-override-progress", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "toggle",
          eventId: ev.id,
          date: ev.date,
          title: ev.title,
          subject: ev.subject,
          completed: nextCompleted,
        }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as { progress: ParentProgressSnapshot };
        setSnapshot(data.progress);
        showAdminToast(
          nextCompleted
            ? `管理员已核销完成：${ev.title}`
            : `管理员已取消完成：${ev.title}`
        );
      }
    } finally {
      setTogglingEventId(null);
    }
  };

  const handleAdminResetAll = async () => {
    if (
      !window.confirm(
        "确认行使管理员最高权限，一键重置全部学习打卡进度与自测清单吗？学生端也将实时同步清空。"
      )
    ) {
      return;
    }
    setRefreshing(true);
    try {
      const resp = await fetch("/api/parent/admin-override-progress", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "reset" }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as { progress: ParentProgressSnapshot };
        setSnapshot(data.progress);
        showAdminToast("已重置全部学习进度并下发至学生端。");
      }
    } finally {
      setRefreshing(false);
    }
  };

  const handleClearSwitches = async () => {
    if (!window.confirm("确认清空全部切屏记录与截图吗？此操作不可撤销。")) return;
    setClearingSwitches(true);
    try {
      const resp = await fetch("/api/parent/switches", { method: "DELETE" });
      if (resp.ok) {
        setSwitches([]);
        setPreviewSwitch(null);
        showAdminToast("已清空全部切屏记录与截图。");
      }
    } finally {
      setClearingSwitches(false);
    }
  };

  useEffect(() => {
    fetch("/api/parent/status")
      .then((r) => r.json())
      .then((data: { initialized?: boolean; authenticated?: boolean }) => {
        setInitialized(Boolean(data.initialized));
        setAuthenticated(Boolean(data.authenticated));
        if (data.authenticated) {
          void loadDashboardData();
        }
      })
      .catch(() => {})
      .finally(() => setLoadingStatus(false));
  }, [loadDashboardData]);

  const handleSetupPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (password.length < 6) {
      setAuthError("请设置至少 6 位家长管理密码。");
      return;
    }
    if (password !== confirmPassword) {
      setAuthError("两次输入的密码不一致，请重新确认。");
      return;
    }
    setSubmitting(true);
    try {
      const resp = await fetch("/api/parent/setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = (await resp.json()) as { error?: string };
      if (!resp.ok) throw new Error(data.error || "设置密码失败");
      setInitialized(true);
      setAuthenticated(true);
      setPassword("");
      setConfirmPassword("");
      await loadDashboardData();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "设置失败");
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setSubmitting(true);
    try {
      const resp = await fetch("/api/parent/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = (await resp.json()) as { error?: string };
      if (!resp.ok) throw new Error(data.error || "登录失败");
      setAuthenticated(true);
      setPassword("");
      await loadDashboardData();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "登录失败");
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = async () => {
    await fetch("/api/parent/logout", { method: "POST" }).catch(() => {});
    setAuthenticated(false);
    setSnapshot(null);
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdFeedback(null);
    try {
      const resp = await fetch("/api/parent/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword: oldPwd, newPassword: newPwd }),
      });
      const data = (await resp.json()) as { error?: string };
      if (!resp.ok) throw new Error(data.error || "修改失败");
      setOldPwd("");
      setNewPwd("");
      setPwdFeedback("家长后台密码已更新（已重新加盐哈希保存）。");
    } catch (err) {
      setPwdFeedback(err instanceof Error ? err.message : "修改失败");
    }
  };

  // Compute analytics from allEvents + cloud snapshot (dual-key matching by id OR date|title)
  const analytics = useMemo(() => {
    const completedSet = new Set(snapshot?.completedIds || []);
    const completedKeySet = new Set(snapshot?.completedKeys || []);
    const isCompleted = (ev: StudyEvent) =>
      completedSet.has(ev.id) || completedKeySet.has(`${ev.date}|${ev.title}`);

    const studyEvents = allEvents.filter((e) => e.category !== "routine");
    const totalStudy = studyEvents.length;
    const completedStudy = studyEvents.filter(isCompleted).length;
    const overallPercent =
      totalStudy > 0 ? Math.round((completedStudy / totalStudy) * 100) : 0;

    const todaySh = getNowInShanghai().date;
    const todayStudy = studyEvents.filter((e) => e.date === todaySh);
    const todayCompleted = todayStudy.filter(isCompleted).length;

    // Checklist stats
    const checklistEntries = Object.values(snapshot?.checklistMap || {});
    let checklistDone = 0;
    let checklistTotal = 0;
    for (const arr of checklistEntries) {
      for (const flag of arr) {
        checklistTotal += 1;
        if (flag) checklistDone += 1;
      }
    }

    // Focus & gentle distraction review stats
    let totalFocusSec = 0;
    let totalAwayCount = 0;
    let totalAwaySec = 0;
    for (const rec of Object.values(snapshot?.distractionMap || {})) {
      totalFocusSec += rec.focusSec || 0;
      totalAwayCount += rec.awayCount || 0;
      totalAwaySec += rec.awaySec || 0;
    }

    // Daily trend
    const dateMap = new Map<string, { date: string; total: number; done: number; label?: string }>();
    for (const ev of studyEvents) {
      const curr = dateMap.get(ev.date) || {
        date: ev.date,
        total: 0,
        done: 0,
        label: ev.dayLabel,
      };
      curr.total += 1;
      if (isCompleted(ev)) curr.done += 1;
      if (!curr.label && ev.dayLabel) curr.label = ev.dayLabel;
      dateMap.set(ev.date, curr);
    }
    const dailyStats = Array.from(dateMap.values()).sort((a, b) =>
      a.date.localeCompare(b.date)
    );

    // Subject breakdown
    const subjMap = new Map<string, { subject: string; total: number; done: number }>();
    for (const ev of studyEvents) {
      const curr = subjMap.get(ev.subject) || {
        subject: ev.subject,
        total: 0,
        done: 0,
      };
      curr.total += 1;
      if (isCompleted(ev)) curr.done += 1;
      subjMap.set(ev.subject, curr);
    }
    const subjectStats = Array.from(subjMap.values()).sort(
      (a, b) => b.total - a.total
    );

    const completedEventsList = studyEvents.filter(isCompleted);

    return {
      totalStudy,
      completedStudy,
      overallPercent,
      todaySh,
      todayTotal: todayStudy.length,
      todayCompleted,
      checklistDone,
      checklistTotal,
      totalFocusSec,
      totalAwayCount,
      totalAwaySec,
      dailyStats,
      subjectStats,
      completedEventsList,
    };
  }, [allEvents, snapshot]);

  return (
    <div className="min-h-screen bg-[#F5F5F7] text-[#1D1D1F]">
      {/* Top Bar */}
      <header className="hig-glass hig-hairline-b sticky top-0 z-20">
        <div className="mx-auto flex max-w-[1280px] items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBackToStudy}
              className="hig-hairline hig-touch-target inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 text-xs font-medium text-[#1D1D1F] transition hover:bg-[#F5F5F7]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>返回学习主页</span>
            </button>
            <div>
              <h1 className="text-base font-semibold text-[#1D1D1F]">
                StudyLaunch · 家长管理员最高权限后台
              </h1>
              <p className="text-[11px] text-[#6E6E73]">
                跨设备实时同步（每 5 秒自动刷新）· 管理员最高控制权 · scrypt 加盐哈希保护
              </p>
            </div>
          </div>

          {authenticated && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={refreshing}
                onClick={() => void loadDashboardData()}
                className="hig-hairline hig-touch-target inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 text-xs font-medium text-[#1D1D1F] transition hover:bg-[#F5F5F7]"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
                <span>刷新进度</span>
              </button>
              <button
                type="button"
                onClick={() => setShowChangePwd((v) => !v)}
                className="hig-hairline hig-touch-target inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 text-xs font-medium text-[#424245] transition hover:bg-[#F5F5F7]"
              >
                <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                <span>改密码</span>
              </button>
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="hig-hairline hig-touch-target inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 text-xs font-medium text-[#DC2626] transition hover:bg-[#FEF2F2]"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span>退出后台</span>
              </button>
            </div>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-[1280px] px-4 py-6 sm:px-6">
        {loadingStatus ? (
          <div className="hig-panel mx-auto max-w-md p-8 text-center text-xs text-[#6E6E73]">
            正在检查家长后台安全状态...
          </div>
        ) : !authenticated ? (
          /* First-Time Password Setup OR Password Login Gate */
          <div className="hig-panel mx-auto mt-6 max-w-md p-6 sm:p-8">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#1D1D1F] text-white">
              <Lock className="h-6 w-6" aria-hidden="true" />
            </div>
            <h2 className="mt-4 text-center text-lg font-semibold text-[#1D1D1F]">
              {initialized ? "家长后台管理登录" : "首次使用 · 设置家长后台密码"}
            </h2>
            <p className="mt-1.5 text-center text-xs leading-relaxed text-[#6E6E73]">
              {initialized
                ? "请输入家长管理密码，查看跨设备实时同步的学习情况、每日打卡趋势与各学科进度。"
                : "首次进入后台管理需设置访问密码。密码将以 scrypt 随机加盐哈希安全存至云端（绝不存明文），之后家长在任意手机或电脑打开同一链接点击「后台管理」输入此密码即可查看进度。"}
            </p>

            <form
              onSubmit={initialized ? handleLogin : handleSetupPassword}
              className="mt-6 space-y-4 text-xs"
            >
              <div>
                <label
                  htmlFor="parent-password"
                  className="mb-1.5 block font-medium text-[#1D1D1F]"
                >
                  {initialized ? "家长管理密码" : "设置管理密码（至少 6 位）"}
                </label>
                <input
                  id="parent-password"
                  type="password"
                  required
                  minLength={6}
                  autoFocus
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="请输入密码"
                  className="hig-hairline hig-touch-target w-full rounded-xl bg-[#FAFAFC] px-3.5 text-sm focus:border-[#0071E3] focus:bg-white focus:outline-none"
                />
              </div>

              {!initialized && (
                <div>
                  <label
                    htmlFor="parent-password-confirm"
                    className="mb-1.5 block font-medium text-[#1D1D1F]"
                  >
                    再次确认密码
                  </label>
                  <input
                    id="parent-password-confirm"
                    type="password"
                    required
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="请再次输入密码"
                    className="hig-hairline hig-touch-target w-full rounded-xl bg-[#FAFAFC] px-3.5 text-sm focus:border-[#0071E3] focus:bg-white focus:outline-none"
                  />
                </div>
              )}

              {authError && (
                <div
                  role="alert"
                  className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]"
                >
                  {authError}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="hig-touch-target w-full rounded-xl bg-[#0071E3] text-sm font-semibold text-white transition hover:bg-[#0062C4] disabled:opacity-50"
              >
                {submitting
                  ? "验证中..."
                  : initialized
                  ? "验证并进入家长看板"
                  : "设置密码并进入家长看板"}
              </button>
            </form>
          </div>
        ) : (
          /* Authenticated Parent Analytics Dashboard */
          <div className="space-y-5">
            {showChangePwd && (
              <form
                onSubmit={(e) => void handleChangePassword(e)}
                className="hig-panel flex flex-wrap items-end gap-3 p-4 text-xs"
              >
                <div className="min-w-[180px] flex-1">
                  <label className="mb-1 block font-medium text-[#1D1D1F]">
                    当前密码
                  </label>
                  <input
                    type="password"
                    required
                    value={oldPwd}
                    onChange={(e) => setOldPwd(e.target.value)}
                    className="hig-hairline w-full rounded-lg px-3 py-2"
                  />
                </div>
                <div className="min-w-[180px] flex-1">
                  <label className="mb-1 block font-medium text-[#1D1D1F]">
                    新密码（至少 6 位）
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={newPwd}
                    onChange={(e) => setNewPwd(e.target.value)}
                    className="hig-hairline w-full rounded-lg px-3 py-2"
                  />
                </div>
                <button
                  type="submit"
                  className="rounded-lg bg-[#1D1D1F] px-4 py-2 font-medium text-white hover:bg-[#3A3A3C]"
                >
                  确认修改
                </button>
                {pwdFeedback && (
                  <p className="w-full text-[11px] text-[#047857]">{pwdFeedback}</p>
                )}
              </form>
            )}

            {/* KPI Row */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="hig-panel p-5">
                <div className="flex items-center justify-between text-xs text-[#6E6E73]">
                  <span>寒假冲刺总进度</span>
                  <TrendingUp className="h-4 w-4 text-[#0071E3]" aria-hidden="true" />
                </div>
                <div className="mt-2 text-3xl font-bold tracking-tight text-[#1D1D1F]">
                  {analytics.overallPercent}%
                </div>
                <p className="mt-1 text-xs text-[#6E6E73]">
                  已完成 {analytics.completedStudy} / {analytics.totalStudy} 节课程
                </p>
              </div>

              <div className="hig-panel p-5">
                <div className="flex items-center justify-between text-xs text-[#6E6E73]">
                  <span>今日打卡完成度</span>
                  <CheckCircle2 className="h-4 w-4 text-[#16A34A]" aria-hidden="true" />
                </div>
                <div className="mt-2 text-3xl font-bold tracking-tight text-[#1D1D1F]">
                  {analytics.todayCompleted}
                  <span className="text-lg font-medium text-[#86868B]">
                    /{analytics.todayTotal}
                  </span>
                </div>
                <p className="mt-1 text-xs text-[#6E6E73]">
                  {formatChineseDate(analytics.todaySh)}
                </p>
              </div>

              <div className="hig-panel p-5">
                <div className="flex items-center justify-between text-xs text-[#6E6E73]">
                  <span>自测清单勾选</span>
                  <ShieldCheck className="h-4 w-4 text-[#8B5CF6]" aria-hidden="true" />
                </div>
                <div className="mt-2 text-3xl font-bold tracking-tight text-[#1D1D1F]">
                  {analytics.checklistDone}
                  <span className="text-lg font-medium text-[#86868B]">
                    /{analytics.checklistTotal}
                  </span>
                </div>
                <p className="mt-1 text-xs text-[#6E6E73]">
                  已完成自测项 / 已展开自测总数
                </p>
              </div>

              <div className="hig-panel p-5">
                <div className="flex items-center justify-between text-xs text-[#6E6E73]">
                  <span>最近学习节点</span>
                  <Clock className="h-4 w-4 text-[#F59E0B]" aria-hidden="true" />
                </div>
                <div className="mt-2 truncate text-sm font-semibold text-[#1D1D1F]">
                  {snapshot?.lastEventTitle || "暂无记录"}
                </div>
                <p className="mt-1 text-xs text-[#6E6E73]">
                  累计专注 {formatHhMmSs(analytics.totalFocusSec)} · 切出{" "}
                  {analytics.totalAwayCount} 次 ({formatMmSs(analytics.totalAwaySec)})
                </p>
                <p className="mt-0.5 text-[11px] text-[#86868B]">
                  最后同步：{snapshot ? formatBeijingTime(snapshot.updatedAt) : "--"}
                </p>
              </div>
            </div>

            {/* Charts Grid */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              {/* 14-day Daily Trend */}
              <div className="hig-panel p-5">
                <div className="flex items-center justify-between">
                  <h2 className="flex items-center gap-1.5 text-sm font-semibold text-[#1D1D1F]">
                    <BarChart3 className="h-4 w-4 text-[#0071E3]" aria-hidden="true" />
                    <span>14 天每日打卡趋势</span>
                  </h2>
                  <span className="text-[11px] text-[#6E6E73]">
                    {analytics.dailyStats[0]?.date} ~{" "}
                    {analytics.dailyStats[analytics.dailyStats.length - 1]?.date}
                  </span>
                </div>

                <div className="mt-5 grid grid-cols-7 gap-2 sm:grid-cols-14">
                  {analytics.dailyStats.map((day) => {
                    const pct =
                      day.total > 0 ? Math.round((day.done / day.total) * 100) : 0;
                    return (
                      <div
                        key={day.date}
                        className="flex flex-col items-center gap-1.5"
                        title={`${day.date}：${day.done}/${day.total} 节 (${pct}%)`}
                      >
                        <span className="text-[10px] font-medium tabular-nums text-[#6E6E73]">
                          {day.done}/{day.total}
                        </span>
                        <div className="flex h-28 w-full max-w-[26px] items-end overflow-hidden rounded-lg bg-[#EFEFF4]">
                          <div
                            className={`w-full rounded-t-md transition-all ${
                              pct === 100
                                ? "bg-[#16A34A]"
                                : pct > 0
                                ? "bg-[#0071E3]"
                                : "bg-transparent"
                            }`}
                            style={{ height: `${Math.max(pct, pct > 0 ? 12 : 0)}%` }}
                          />
                        </div>
                        <span className="text-[10px] tabular-nums text-[#86868B]">
                          {day.date.slice(5)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Subject Breakdown */}
              <div className="hig-panel p-5">
                <h2 className="flex items-center gap-1.5 text-sm font-semibold text-[#1D1D1F]">
                  <BookOpen className="h-4 w-4 text-[#10B981]" aria-hidden="true" />
                  <span>各学科完成度分布</span>
                </h2>
                <div className="mt-4 space-y-3">
                  {analytics.subjectStats.map((s) => {
                    const pct = s.total > 0 ? Math.round((s.done / s.total) * 100) : 0;
                    return (
                      <div key={s.subject} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-[#1D1D1F]">{s.subject}</span>
                          <span className="tabular-nums text-[#6E6E73]">
                            {s.done}/{s.total} 节 ({pct}%)
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-[#EFEFF4]">
                          <div
                            className="h-full rounded-full bg-[#0071E3] transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Completed Courses & Activity Log */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <div className="hig-panel p-5">
                <h2 className="text-sm font-semibold text-[#1D1D1F]">
                  近期打卡与学习动态
                </h2>
                {snapshot && snapshot.activityLog.length > 0 ? (
                  <ul className="mt-3 divide-y divide-[#F2F2F7] text-xs">
                    {snapshot.activityLog.slice(0, 12).map((item, i) => (
                      <li
                        key={`${item.eventId}-${i}`}
                        className="flex items-center justify-between gap-2 py-2.5"
                      >
                        <div className="min-w-0 flex-1">
                          <span className="font-medium text-[#1D1D1F]">
                            {item.title}
                          </span>
                          <div className="mt-0.5 text-[11px] text-[#6E6E73]">
                            {item.subject} · 课程日期 {item.date}
                          </div>
                        </div>
                        <div className="shrink-0 text-right">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                              item.action === "completed"
                                ? "bg-[#ECFDF5] text-[#047857]"
                                : "bg-[#F2F2F7] text-[#515154]"
                            }`}
                          >
                            {item.action === "completed"
                              ? "完成打卡"
                              : item.action === "unchecked"
                              ? "取消打卡"
                              : "正在学习"}
                          </span>
                          <div className="mt-0.5 text-[10px] tabular-nums text-[#86868B]">
                            {formatBeijingTime(item.timestamp)}
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-4 text-xs text-[#6E6E73]">
                    尚无学习打卡记录。学生在学习主页点击「本地打卡」或切换课程后，此处将自动同步更新。
                  </p>
                )}
              </div>

              <div className="hig-panel p-5">
                <h2 className="text-sm font-semibold text-[#1D1D1F]">
                  已完成课程清单 ({analytics.completedEventsList.length} 节)
                </h2>
                {analytics.completedEventsList.length > 0 ? (
                  <ul className="mt-3 max-h-80 space-y-2 overflow-y-auto text-xs">
                    {analytics.completedEventsList.map((ev) => {
                      const vis = getEventVisual(ev);
                      return (
                        <li
                          key={ev.id}
                          className="hig-hairline flex items-center justify-between gap-2 rounded-xl bg-[#FAFAFC] px-3 py-2"
                        >
                          <div className="min-w-0 flex-1">
                            <span className="mr-1.5" aria-hidden="true">
                              {vis.emoji}
                            </span>
                            <span className="font-medium text-[#1D1D1F]">
                              {ev.title}
                            </span>
                          </div>
                          <span className="shrink-0 text-[11px] tabular-nums text-[#6E6E73]">
                            {ev.date}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="mt-4 text-xs text-[#6E6E73]">
                    目前已完成 0 节课程。
                  </p>
                )}
              </div>
            </div>

            {/* Admin Master Authority Control Center */}
            <div className="hig-panel p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-[#0071E3]" aria-hidden="true" />
                    <h2 className="text-sm font-semibold text-[#1D1D1F]">
                      后台管理员最高权限控制中心
                    </h2>
                    <span className="rounded-full bg-[#EBF4FF] px-2 py-0.5 text-[10px] font-semibold text-[#005BB5]">
                      权威版本 v{snapshot?.adminRevision ?? 0}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-[#6E6E73]">
                    管理员拥有最高裁决权：可直接核销/取消任意课程进度、控制学生端打卡权限或重置进度，修改后学生端将自动同步且无法以旧缓存覆盖。
                  </p>
                </div>

                <button
                  type="button"
                  disabled={refreshing}
                  onClick={() => void handleAdminResetAll()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-1.5 text-xs font-medium text-[#B91C1C] transition hover:bg-[#FEE2E2] disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>一键重置全部进度</span>
                </button>
              </div>

              {adminToast && (
                <div
                  role="status"
                  className="mt-3 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] px-3.5 py-2 text-xs font-medium text-[#15803D]"
                >
                  {adminToast}
                </div>
              )}

              {/* Policy toggles */}
              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="hig-hairline flex cursor-pointer items-center justify-between gap-2 rounded-xl bg-[#FAFAFC] px-3.5 py-3 text-xs">
                  <div>
                    <div className="font-semibold text-[#1D1D1F]">允许学生自行打卡</div>
                    <div className="text-[11px] text-[#6E6E73]">
                      关闭后仅管理员可核销完成
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    disabled={savingPolicy}
                    checked={policy.allowStudentCheck}
                    onChange={(e) =>
                      void handleUpdatePolicy({ allowStudentCheck: e.target.checked })
                    }
                    className="h-4 w-4 accent-[#0071E3]"
                  />
                </label>

                <label className="hig-hairline flex cursor-pointer items-center justify-between gap-2 rounded-xl bg-[#FAFAFC] px-3.5 py-3 text-xs">
                  <div>
                    <div className="font-semibold text-[#1D1D1F]">允许学生取消打卡</div>
                    <div className="text-[11px] text-[#6E6E73]">
                      关闭后已完成课程将被锁定
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    disabled={savingPolicy}
                    checked={policy.allowStudentUncheck}
                    onChange={(e) =>
                      void handleUpdatePolicy({ allowStudentUncheck: e.target.checked })
                    }
                    className="h-4 w-4 accent-[#0071E3]"
                  />
                </label>

                <label className="hig-hairline flex cursor-pointer items-center justify-between gap-2 rounded-xl bg-[#FAFAFC] px-3.5 py-3 text-xs">
                  <div>
                    <div className="font-semibold text-[#1D1D1F]">专注监考强提醒</div>
                    <div className="text-[11px] text-[#6E6E73]">
                      学生端提示开启屏幕监考
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    disabled={savingPolicy}
                    checked={policy.requireProctorReminder}
                    onChange={(e) =>
                      void handleUpdatePolicy({
                        requireProctorReminder: e.target.checked,
                      })
                    }
                    className="h-4 w-4 accent-[#0071E3]"
                  />
                </label>
              </div>

              {/* Direct Course Progress Control */}
              <div className="mt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#1D1D1F]">
                    按日期直接核销 / 取消课程进度
                  </span>
                  <select
                    value={adminDateFilter}
                    onChange={(e) => setAdminDateFilter(e.target.value)}
                    className="hig-hairline rounded-lg bg-[#FAFAFC] px-2.5 py-1.5 text-xs font-medium text-[#1D1D1F]"
                  >
                    {analytics.dailyStats.map((d) => (
                      <option key={d.date} value={d.date}>
                        {formatChineseDate(d.date)} {d.label ? `(${d.label})` : ""} ·{" "}
                        {d.done}/{d.total}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {allEvents
                    .filter(
                      (ev) => ev.category !== "routine" && ev.date === adminDateFilter
                    )
                    .sort((a, b) => a.startTime.localeCompare(b.startTime))
                    .map((ev) => {
                      const done =
                        (snapshot?.completedIds || []).includes(ev.id) ||
                        (snapshot?.completedKeys || []).includes(
                          `${ev.date}|${ev.title}`
                        );
                      const busy = togglingEventId === ev.id;
                      return (
                        <div
                          key={ev.id}
                          className={`hig-hairline flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-xs transition ${
                            done ? "bg-[#F0FDF4]/70" : "bg-white"
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="tabular-nums text-[11px] text-[#6E6E73]">
                                {ev.startTime}
                              </span>
                              <span className="truncate font-medium text-[#1D1D1F]">
                                {ev.title}
                              </span>
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleAdminToggleEvent(ev, !done)}
                            className={`shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition disabled:opacity-50 ${
                              done
                                ? "border border-[#FCA5A5] bg-white text-[#DC2626] hover:bg-[#FEF2F2]"
                                : "bg-[#0071E3] text-white hover:bg-[#0062C4]"
                            }`}
                          >
                            {busy ? "更新中..." : done ? "取消完成" : "核销完成"}
                          </button>
                        </div>
                      );
                    })}
                </div>
              </div>
            </div>

            {/* Proctoring Switch Events & Screenshots Gallery (最近 15 条) */}
            <div className="hig-panel p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="flex items-center gap-1.5 text-sm font-semibold text-[#1D1D1F]">
                    <Camera className="h-4 w-4 text-[#0071E3]" aria-hidden="true" />
                    <span>切屏监考记录与截图（保留最近 15 条）</span>
                  </h2>
                  <p className="mt-0.5 text-[11px] text-[#6E6E73]">
                    学生端在计时运行时主动授权屏幕共享即自动附带切屏缩略图；未授权或手机端则保留纯时间轴记录。
                  </p>
                </div>

                {switches.length > 0 && (
                  <button
                    type="button"
                    disabled={clearingSwitches}
                    onClick={() => void handleClearSwitches()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-1.5 text-xs font-medium text-[#B91C1C] transition hover:bg-[#FEE2E2] disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{clearingSwitches ? "清空中..." : "一键清空全部截图"}</span>
                  </button>
                )}
              </div>

              {switches.length === 0 ? (
                <p className="mt-4 text-xs text-[#6E6E73]">
                  暂无切屏记录。学生在学习主页点击「开始专注」（可选点击「开启监考截屏」）后，若发生切屏将实时记录在此。
                </p>
              ) : (
                <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {switches.map((sw) => (
                    <div
                      key={sw.id}
                      className="hig-hairline flex flex-col overflow-hidden rounded-xl bg-[#FAFAFC]"
                    >
                      {sw.screenshotDataUrl ? (
                        <button
                          type="button"
                          onClick={() => setPreviewSwitch(sw)}
                          className="group relative aspect-video w-full overflow-hidden bg-[#1D1D1F]"
                          title="点击查看大图"
                        >
                          <img
                            src={sw.screenshotDataUrl}
                            alt={`切屏截图：${sw.courseTitle}`}
                            className="h-full w-full object-cover transition group-hover:scale-[1.02]"
                          />
                          <span className="absolute right-2 bottom-2 rounded-md bg-black/65 px-2 py-0.5 text-[10px] font-medium text-white">
                            点击查看大图
                          </span>
                        </button>
                      ) : (
                        <div className="flex aspect-video w-full flex-col items-center justify-center bg-[#EFEFF4] px-4 text-center text-[11px] text-[#6E6E73]">
                          <Camera
                            className="mb-1.5 h-5 w-5 text-[#86868B]"
                            aria-hidden="true"
                          />
                          <span>仅时间轴记录（当时未开启屏幕共享）</span>
                        </div>
                      )}

                      <div className="p-3 text-xs">
                        <div className="truncate font-semibold text-[#1D1D1F]">
                          {sw.courseTitle}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-[11px] text-[#6E6E73]">
                          <span>切出：{formatBeijingTime(sw.awayAt)}</span>
                          <span className="font-medium text-[#1D1D1F]">
                            {typeof sw.durationSec === "number"
                              ? `离开 ${formatMmSs(sw.durationSec)}`
                              : "尚未返回"}
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Student Handwritten Answer Photos Gallery (AI Quiz Zone) */}
            <div className="hig-panel p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-[#1D1D1F]">
                    📷 学生手写作答照片（AI 专区拍照交卷记录）
                  </h2>
                  <p className="mt-0.5 text-xs text-[#6E6E73]">
                    学生在「AI 专区」完成针对性题目并拍照上传解锁解析后，作答照片会自动同步至此供家长批阅核查。
                  </p>
                </div>
                {answerPhotos.length > 0 && (
                  <button
                    type="button"
                    onClick={async () => {
                      const resp = await fetch("/api/parent/answer-photos", {
                        method: "DELETE",
                      });
                      if (resp.ok) {
                        setAnswerPhotos([]);
                        showAdminToast("已清空全部学生作答照片记录");
                      }
                    }}
                    className="hig-hairline rounded-full bg-white px-3 py-1.5 text-xs font-medium text-[#DC2626] transition hover:bg-[#FEF2F2]"
                  >
                    清空作答照片 ({answerPhotos.length})
                  </button>
                )}
              </div>

              {answerPhotos.length === 0 ? (
                <div className="mt-4 rounded-xl border border-dashed border-[#D2D2D7] bg-[#FAFAFC] p-6 text-center text-xs text-[#6E6E73]">
                  暂无学生手写作答照片。学生在课程「AI 专区」生成题目并拍照上传后，照片将实时显示在这里。
                </div>
              ) : (
                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {answerPhotos.map((item) => (
                    <div
                      key={item.id}
                      className="hig-hairline overflow-hidden rounded-2xl bg-[#FAFAFC] transition hover:shadow-sm"
                    >
                      <button
                        type="button"
                        onClick={() => setPreviewAnswerPhoto(item)}
                        className="block w-full overflow-hidden bg-[#1D1D1F]"
                        title="点击查看大图"
                      >
                        <img
                          src={item.photoDataUrl}
                          alt={`学生作答：${item.courseTitle}`}
                          className="h-44 w-full object-cover transition hover:scale-[1.02]"
                        />
                      </button>
                      <div className="p-3 text-xs">
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="truncate font-semibold text-[#1D1D1F]">
                            {item.courseTitle}
                          </span>
                          <span className="shrink-0 rounded-full bg-[#F0F7FF] px-2 py-0.5 text-[10px] font-medium text-[#005BB5]">
                            {item.subject} · {item.difficulty}
                          </span>
                        </div>
                        {item.quizSummary && (
                          <p className="mt-1 line-clamp-1 text-[11px] text-[#515154]">
                            考点：{item.quizSummary}
                          </p>
                        )}
                        <div className="mt-1.5 flex items-center justify-between text-[11px] text-[#6E6E73]">
                          <span>共 {item.questionCount} 题</span>
                          <span>提交：{formatBeijingTime(item.submittedAt)}</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Student Answer Photo Lightbox Preview */}
            {previewAnswerPhoto && (
              <div
                role="dialog"
                aria-modal="true"
                aria-label="学生作答照片大图预览"
                onClick={() => setPreviewAnswerPhoto(null)}
                className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
              >
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="max-w-4xl overflow-hidden rounded-2xl bg-white shadow-2xl"
                >
                  <div className="hig-hairline-b flex items-center justify-between gap-3 px-4 py-3 text-xs">
                    <div>
                      <span className="font-semibold text-[#1D1D1F]">
                        {previewAnswerPhoto.courseTitle}
                      </span>
                      <span className="ml-2 text-[#6E6E73]">
                        {previewAnswerPhoto.subject} · {previewAnswerPhoto.difficulty} ·{" "}
                        {formatBeijingTime(previewAnswerPhoto.submittedAt)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPreviewAnswerPhoto(null)}
                      aria-label="关闭预览"
                      className="rounded-full p-1.5 text-[#6E6E73] hover:bg-[#F5F5F7]"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                  <img
                    src={previewAnswerPhoto.photoDataUrl}
                    alt={`学生作答大图：${previewAnswerPhoto.courseTitle}`}
                    className="max-h-[78vh] w-full bg-[#1D1D1F] object-contain"
                  />
                </div>
              </div>
            )}

            {/* Screenshot Lightbox Preview */}
            {previewSwitch && previewSwitch.screenshotDataUrl && (
              <div
                role="dialog"
                aria-modal="true"
                aria-label="切屏截图大图预览"
                onClick={() => setPreviewSwitch(null)}
                className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
              >
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="max-w-4xl overflow-hidden rounded-2xl bg-white shadow-2xl"
                >
                  <div className="hig-hairline-b flex items-center justify-between px-4 py-3 text-xs">
                    <div>
                      <span className="font-semibold text-[#1D1D1F]">
                        {previewSwitch.courseTitle}
                      </span>
                      <span className="ml-2 text-[#6E6E73]">
                        切出时间：{formatBeijingTime(previewSwitch.awayAt)}
                        {typeof previewSwitch.durationSec === "number"
                          ? ` · 离开 ${formatMmSs(previewSwitch.durationSec)}`
                          : ""}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPreviewSwitch(null)}
                      aria-label="关闭预览"
                      className="rounded-full p-1.5 text-[#6E6E73] hover:bg-[#F5F5F7]"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                  <img
                    src={previewSwitch.screenshotDataUrl}
                    alt={`切屏截图大图：${previewSwitch.courseTitle}`}
                    className="max-h-[75vh] w-full object-contain bg-[#1D1D1F]"
                  />
                </div>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
