import {
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Cloud,
  GraduationCap,
  LogOut,
  Play,
  RefreshCw,
  Settings,
  ShieldCheck,
  Wand2,
} from "lucide-react";
import type { User } from "firebase/auth";
import type {
  DisplayTimezone,
  ScheduleSourceMeta,
} from "../types/study.js";
import { formatChineseDate, TIMEZONE_OPTIONS } from "../utils/timezone.js";

interface HeaderBarProps {
  selectedDate: string;
  availableDates: string[];
  dayLabel?: string;
  timezone: DisplayTimezone;
  onTimezoneChange: (tz: DisplayTimezone) => void;
  onSelectDate: (date: string) => void;
  completedCount: number;
  totalStudyCount: number;
  sourceMeta: ScheduleSourceMeta;
  activeStudentName?: string;
  currentUser: User | null;
  cloudSyncStatus: "idle" | "syncing" | "synced" | "error";
  manualSyncStatus: "idle" | "syncing" | "success" | "error";
  lastManualSyncAt: string | null;
  syncingGoogleCal: boolean;
  onManualSyncProgress: () => void;
  onOpenScheduleBuilder: () => void;
  onConnectGoogleCalendar: () => void;
  onSignInGoogle: () => void;
  onSignOut: () => void;
  onJumpToNow: () => void;
  onOpenParentPortal: () => void;
  onOpenSettings: () => void;
}

function GoogleGIcon() {
  return (
    <svg
      version="1.1"
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 48 48"
      className="h-4 w-4 shrink-0"
      aria-hidden="true"
    >
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}

export function HeaderBar({
  selectedDate,
  availableDates,
  dayLabel,
  timezone,
  onTimezoneChange,
  onSelectDate,
  completedCount,
  totalStudyCount,
  sourceMeta,
  activeStudentName,
  currentUser,
  cloudSyncStatus,
  manualSyncStatus,
  lastManualSyncAt,
  syncingGoogleCal,
  onManualSyncProgress,
  onOpenScheduleBuilder,
  onConnectGoogleCalendar,
  onSignInGoogle,
  onSignOut,
  onJumpToNow,
  onOpenParentPortal,
  onOpenSettings,
}: HeaderBarProps) {
  const idx = availableDates.indexOf(selectedDate);
  const canPrev = idx > 0;
  const canNext = idx >= 0 && idx < availableDates.length - 1;
  const percent =
    totalStudyCount > 0 ? Math.round((completedCount / totalStudyCount) * 100) : 0;

  const radius = 9;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - percent / 100);

  return (
    <header className="hig-glass hig-hairline-b sticky top-0 z-20">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
        {/* Left: Brand */}
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-[12px] bg-gradient-to-b from-[#2C2C2E] to-[#1D1D1F] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_3px_10px_-2px_rgba(0,0,0,0.28)]">
            <GraduationCap className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-[15px] font-semibold tracking-[-0.02em] text-[#1D1D1F]">
                StudyLaunch
              </h1>
              <span className="hidden text-xs font-normal text-[#6E6E73] sm:inline">
                · 日历驱动学习导航系统
              </span>
            </div>
            <p className="text-[11px] tracking-[-0.01em] text-[#86868B]">
              Apple HIG 规范 · 云端自动继续 · AI 讲课桥接
            </p>
          </div>
        </div>

        {/* Center: Date Switcher, Jump-to-Now & Timezone */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="hig-hairline flex items-center rounded-full bg-[#F5F5F7]/90 px-1 py-0.5 shadow-[inset_0_1px_2px_rgba(0,0,0,0.03)]">
            <button
              type="button"
              disabled={!canPrev}
              onClick={() => canPrev && onSelectDate(availableDates[idx - 1])}
              aria-label="前一天"
              className="flex h-9 w-9 items-center justify-center rounded-full text-[#1D1D1F] transition hover:bg-white hover:shadow-2xs disabled:cursor-not-allowed disabled:opacity-35"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>

            <label className="sr-only" htmlFor="date-selector">
              选择学习日期
            </label>
            <select
              id="date-selector"
              value={selectedDate}
              onChange={(e) => onSelectDate(e.target.value)}
              className="h-9 bg-transparent px-2 text-sm font-semibold tracking-[-0.01em] text-[#1D1D1F] focus:outline-none"
            >
              {availableDates.map((d) => (
                <option key={d} value={d}>
                  {formatChineseDate(d)}
                </option>
              ))}
            </select>

            {dayLabel && (
              <span className="hidden rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-[#0071E3] shadow-[0_1px_2px_rgba(0,0,0,0.06)] md:inline-block">
                {dayLabel}
              </span>
            )}

            <button
              type="button"
              disabled={!canNext}
              onClick={() => canNext && onSelectDate(availableDates[idx + 1])}
              aria-label="后一天"
              className="flex h-9 w-9 items-center justify-center rounded-full text-[#1D1D1F] transition hover:bg-white hover:shadow-2xs disabled:cursor-not-allowed disabled:opacity-35"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <button
            type="button"
            onClick={onJumpToNow}
            title="按当前北京时间自动定位正在进行或下一节待学课程"
            className="hig-hairline hig-touch-target inline-flex items-center gap-1.5 rounded-full bg-white/95 px-3.5 text-xs font-semibold text-[#0071E3] shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition hover:border-[#0071E3]/35 hover:bg-[#F0F7FF]"
          >
            <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            <span>按当下进度继续</span>
          </button>

          <label className="sr-only" htmlFor="timezone-selector">
            展示时区
          </label>
          <select
            id="timezone-selector"
            value={timezone}
            onChange={(e) => onTimezoneChange(e.target.value as DisplayTimezone)}
            className="hig-hairline hig-touch-target rounded-full bg-white/95 px-3 text-xs font-medium text-[#424245] shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition hover:border-[#C7C7CC]"
          >
            {TIMEZONE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {/* Right: Progress, Google Calendar OAuth, Cloud Account, Settings */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Today's progress pill */}
          <div
            className="hig-hairline flex h-11 items-center gap-2 rounded-full bg-[#FAFAFC]/95 px-3.5 text-xs font-medium text-[#1D1D1F] shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
            title="当前日期可学习任务打卡进度"
          >
            <svg className="h-5 w-5 -rotate-90" viewBox="0 0 24 24" aria-hidden="true">
              <circle
                cx="12"
                cy="12"
                r={radius}
                fill="none"
                stroke="#E5E5EA"
                strokeWidth="3"
              />
              <circle
                cx="12"
                cy="12"
                r={radius}
                fill="none"
                stroke="#0071E3"
                strokeWidth="3"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                className="transition-[stroke-dashoffset] duration-500 ease-out"
              />
            </svg>
            <span className="tabular-nums">
              <strong>{percent}%</strong>{" "}
              <span className="text-[#6E6E73]">
                ({completedCount}/{totalStudyCount})
              </span>
            </span>
          </div>

          {/* Manual Progress Sync Button */}
          <button
            type="button"
            disabled={manualSyncStatus === "syncing"}
            onClick={onManualSyncProgress}
            title={
              lastManualSyncAt
                ? `手动立即提交当前全部学习打卡、自测清单与专注切屏数据至云端与家长后台（上次手动同步：${new Date(
                    lastManualSyncAt
                  ).toLocaleTimeString("zh-CN", { hour12: false })}）`
                : "手动立即提交当前全部学习打卡、自测清单与专注切屏数据至云端与家长后台"
            }
            className={`hig-hairline hig-touch-target inline-flex items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition disabled:cursor-wait disabled:opacity-70 ${
              manualSyncStatus === "success"
                ? "border-[#16A34A]/35 bg-[#F0FDF4] text-[#15803D]"
                : manualSyncStatus === "error"
                ? "border-[#DC2626]/35 bg-[#FEF2F2] text-[#B91C1C]"
                : "bg-white text-[#0071E3] hover:border-[#0071E3]/40 hover:bg-[#F0F7FF]"
            }`}
          >
            {manualSyncStatus === "success" ? (
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <RefreshCw
                className={`h-3.5 w-3.5 ${
                  manualSyncStatus === "syncing" ? "animate-spin" : ""
                }`}
                aria-hidden="true"
              />
            )}
            <span>
              {manualSyncStatus === "syncing"
                ? "同步中..."
                : manualSyncStatus === "success"
                ? "已同步"
                : manualSyncStatus === "error"
                ? "重试同步"
                : "同步进度"}
            </span>
          </button>

          {/* AI Schedule Builder + Templates + Multi-Student Switcher */}
          <button
            type="button"
            onClick={onOpenScheduleBuilder}
            title="AI 教材自动排课、整合排课提示词、切换教材模板与多学生档案"
            className="hig-hairline hig-touch-target inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 text-xs font-semibold text-[#1D1D1F] transition hover:border-[#0071E3]/40 hover:bg-[#F0F7FF] hover:text-[#0071E3]"
          >
            <Wand2 className="h-3.5 w-3.5 text-[#0071E3]" aria-hidden="true" />
            <span>
              {activeStudentName && activeStudentName !== "默认学生"
                ? `${activeStudentName} · AI排课`
                : "AI 排课·模板"}
            </span>
          </button>

          {/* Google Calendar One-Click OAuth Sync */}
          <button
            type="button"
            disabled={syncingGoogleCal}
            onClick={onConnectGoogleCalendar}
            className="gsi-material-button hig-hairline hig-touch-target inline-flex items-center gap-2 rounded-full bg-white px-3.5 text-xs font-medium text-[#1D1D1F] transition hover:bg-[#F5F5F7] disabled:opacity-50"
            title={`当前数据源：${sourceMeta.label}。点击通过 Google OAuth 实时拉取个人日历`}
          >
            <GoogleGIcon />
            <Calendar className="h-3.5 w-3.5 text-[#0071E3]" aria-hidden="true" />
            <span className="max-w-[150px] truncate">
              {syncingGoogleCal ? "同步日历中..." : "同步 Google 日历"}
            </span>
          </button>

          {/* Cloud Auth / Sync Badge */}
          {currentUser ? (
            <div className="hig-hairline flex h-11 items-center gap-2 rounded-full bg-white pl-3 pr-1.5 text-xs">
              <Cloud
                className={`h-3.5 w-3.5 ${
                  cloudSyncStatus === "error"
                    ? "text-[#DC2626]"
                    : cloudSyncStatus === "syncing"
                    ? "animate-pulse text-[#0071E3]"
                    : "text-[#16A34A]"
                }`}
                aria-hidden="true"
              />
              <span className="max-w-[110px] truncate font-medium text-[#1D1D1F]">
                {currentUser.displayName || currentUser.email}
              </span>
              <button
                type="button"
                onClick={onSignOut}
                aria-label="退出云端同步账号"
                className="flex h-8 w-8 items-center justify-center rounded-full text-[#6E6E73] transition hover:bg-[#F5F5F7] hover:text-[#DC2626]"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onSignInGoogle}
              className="gsi-material-button hig-touch-target inline-flex items-center gap-2 rounded-full bg-[#1D1D1F] px-3.5 text-xs font-medium text-white transition hover:bg-[#3A3A3C]"
            >
              <GoogleGIcon />
              <span>云端保存进度</span>
            </button>
          )}

          {/* Parent Portal (后台管理) trigger */}
          <button
            type="button"
            onClick={onOpenParentPortal}
            className="hig-hairline hig-touch-target inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 text-xs font-semibold text-[#1D1D1F] transition hover:border-[#0071E3]/40 hover:bg-[#F0F7FF] hover:text-[#0071E3]"
          >
            <ShieldCheck className="h-4 w-4 text-[#0071E3]" aria-hidden="true" />
            <span>后台管理</span>
          </button>

          {/* Settings trigger */}
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="打开应用设置"
            className="hig-hairline hig-touch-target flex items-center justify-center rounded-full bg-white text-[#424245] transition hover:bg-[#F5F5F7] hover:text-[#1D1D1F]"
          >
            <Settings className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </header>
  );
}
