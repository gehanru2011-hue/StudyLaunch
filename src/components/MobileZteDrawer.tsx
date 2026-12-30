import { useEffect, useRef, useState } from "react";
import {
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Cloud,
  GraduationCap,
  LogIn,
  Menu,
  Play,
  RefreshCw,
  Settings,
  ShieldCheck,
  Smartphone,
  Sparkles,
  X,
} from "lucide-react";
import type { DisplayTimezone } from "../types/study.js";
import type { DeviceProfile } from "../utils/deviceProfile.js";
import { formatChineseDate, TIMEZONE_OPTIONS } from "../utils/timezone.js";

interface MobileZteDrawerProps {
  selectedDate: string;
  availableDates: string[];
  dayLabel?: string;
  timezone: DisplayTimezone;
  onTimezoneChange: (tz: DisplayTimezone) => void;
  onSelectDate: (date: string) => void;
  completedCount: number;
  totalStudyCount: number;
  onJumpToNow: () => void;
  deviceProfile: DeviceProfile;
  initialSyncing: boolean;
  lastCrossDeviceSyncAt: string | null;
  manualSyncing: boolean;
  onManualSync: () => void;
  onOpenScheduleDrawer: () => void;
  onOpenAiWorkspace: () => void;
  onOpenParentPortal: () => void;
  onOpenSettings: () => void;
  isSignedIn: boolean;
  userEmail?: string | null;
  onSignInGoogle: () => void;
}

/**
 * ZTE Portable WiFi (中兴随身WiFi) mobile admin-style collapsible left navigation drawer.
 * Eliminates the bulky top header bar on phones and folds all controls (date, timezone,
 * cross-device sync, schedule, AI Studio, parent portal, settings) into a clean slide-over
 * accordion drawer triggered by a compact floating handle or left-edge swipe gesture.
 */
export function MobileZteDrawer({
  selectedDate,
  availableDates,
  dayLabel,
  timezone,
  onTimezoneChange,
  onSelectDate,
  completedCount,
  totalStudyCount,
  onJumpToNow,
  deviceProfile,
  initialSyncing,
  lastCrossDeviceSyncAt,
  manualSyncing,
  onManualSync,
  onOpenScheduleDrawer,
  onOpenAiWorkspace,
  onOpenParentPortal,
  onOpenSettings,
  isSignedIn,
  userEmail,
  onSignInGoogle,
}: MobileZteDrawerProps) {
  const [open, setOpen] = useState(false);
  const [dateGroupOpen, setDateGroupOpen] = useState(true);
  const [toolsGroupOpen, setToolsGroupOpen] = useState(true);
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);

  // Native iOS-style left-edge swipe right to open, swipe left to close
  useEffect(() => {
    const onTouchStart = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t) return;
      if (!open && t.clientX <= 26) {
        swipeStartRef.current = { x: t.clientX, y: t.clientY };
      } else if (open) {
        swipeStartRef.current = { x: t.clientX, y: t.clientY };
      } else {
        swipeStartRef.current = null;
      }
    };
    const onTouchEnd = (e: TouchEvent) => {
      const start = swipeStartRef.current;
      swipeStartRef.current = null;
      const t = e.changedTouches[0];
      if (!start || !t) return;
      const dx = t.clientX - start.x;
      const dy = Math.abs(t.clientY - start.y);
      if (dy > 60) return;
      if (!open && dx > 55) {
        setOpen(true);
      } else if (open && dx < -55) {
        setOpen(false);
      }
    };
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    return () => {
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchend", onTouchEnd);
    };
  }, [open]);

  const idx = availableDates.indexOf(selectedDate);
  const canPrev = idx > 0;
  const canNext = idx >= 0 && idx < availableDates.length - 1;
  const percent =
    totalStudyCount > 0 ? Math.round((completedCount / totalStudyCount) * 100) : 0;

  return (
    <>
      {/* Floating ZTE-style Collapsible Menu Handle (No full-width top header bar) */}
      <div className="pointer-events-none fixed top-[calc(env(safe-area-inset-top)+10px)] left-3 z-40 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="展开折叠导航菜单"
          aria-expanded={open}
          className="pointer-events-auto hig-glass hig-hairline hig-touch-target inline-flex items-center gap-2 rounded-full px-3.5 text-xs font-semibold text-[#1D1D1F] shadow-[0_8px_24px_-6px_rgba(0,0,0,0.18)] transition active:scale-95"
        >
          <Menu className="h-4 w-4 text-[#0071E3]" aria-hidden="true" />
          <span>菜单</span>
          <span className="h-3.5 w-[1px] bg-black/10" aria-hidden="true" />
          <span className="tabular-nums text-[#0071E3]">
            {completedCount}/{totalStudyCount}
          </span>
          {(initialSyncing || manualSyncing) && (
            <RefreshCw
              className="h-3 w-3 animate-spin text-[#0071E3]"
              aria-hidden="true"
            />
          )}
        </button>
      </div>

      {/* Left Slide-Over Collapsible Drawer (ZTE Admin Panel Style + Apple Spring Motion) */}
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="手机端折叠导航栏"
          onClick={() => setOpen(false)}
          className="motion-backdrop-in fixed inset-0 z-50 flex bg-black/45 backdrop-blur-xs"
        >
          <nav
            onClick={(e) => e.stopPropagation()}
            className="motion-drawer-left hig-scroll flex h-full w-[84vw] max-w-[330px] flex-col overflow-y-auto bg-[#F5F5F7] pt-[env(safe-area-inset-top)] pb-[calc(16px+env(safe-area-inset-bottom))] shadow-2xl"
          >
            {/* Top Brand & Status Card (ZTE-style dark/blue status summary block) */}
            <div className="bg-gradient-to-br from-[#1D1D1F] via-[#2C2C2E] to-[#005BB5] px-4 py-4 text-white">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/15 backdrop-blur-md">
                    <GraduationCap className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div>
                    <div className="text-sm font-semibold tracking-tight">
                      StudyLaunch
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] text-white/75">
                      <Smartphone className="h-3 w-3" aria-hidden="true" />
                      <span>
                        {deviceProfile.typeLabel} · {deviceProfile.dpiTier} ({deviceProfile.estimatedDpi} DPI)
                      </span>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="收起折叠菜单"
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-white/12 text-white transition active:bg-white/20"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              {/* Progress + Cross-Device Sync Status */}
              <div className="mt-3.5 rounded-2xl bg-white/10 p-3 backdrop-blur-md">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-white/80">今日学习进度</span>
                  <span className="font-bold tabular-nums">
                    {percent}% ({completedCount}/{totalStudyCount})
                  </span>
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/20">
                  <div
                    className="h-full rounded-full bg-[#34D399] transition-all duration-500"
                    style={{ width: `${percent}%` }}
                  />
                </div>
                <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px]">
                  <span className="inline-flex items-center gap-1 text-white/85">
                    <Cloud className="h-3.5 w-3.5 text-[#34D399]" aria-hidden="true" />
                    <span>
                      {initialSyncing
                        ? "正在同步跨端数据..."
                        : lastCrossDeviceSyncAt
                        ? "手机与电脑进度已同步"
                        : "跨端实时同步已就绪"}
                    </span>
                  </span>
                  <button
                    type="button"
                    disabled={manualSyncing}
                    onClick={onManualSync}
                    className="inline-flex items-center gap-1 rounded-full bg-white/18 px-2.5 py-1 text-[10px] font-semibold text-white transition active:bg-white/25 disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${manualSyncing ? "animate-spin" : ""}`}
                      aria-hidden="true"
                    />
                    <span>立即同步</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Accordion Section 1: Date & Timezone */}
            <div className="p-3">
              <div className="hig-hairline overflow-hidden rounded-2xl bg-white">
                <button
                  type="button"
                  aria-expanded={dateGroupOpen}
                  onClick={() => setDateGroupOpen((v) => !v)}
                  className="flex w-full items-center justify-between px-3.5 py-3 text-left text-xs font-semibold text-[#1D1D1F]"
                >
                  <span className="inline-flex items-center gap-2">
                    <Calendar className="h-4 w-4 text-[#0071E3]" aria-hidden="true" />
                    <span>学习日期与时区</span>
                    {dayLabel && (
                      <span className="rounded-full bg-[#F0F7FF] px-2 py-0.5 text-[10px] text-[#0071E3]">
                        {dayLabel}
                      </span>
                    )}
                  </span>
                  <ChevronDown
                    className={`h-4 w-4 text-[#86868B] transition-transform duration-200 ${
                      dateGroupOpen ? "rotate-180" : ""
                    }`}
                    aria-hidden="true"
                  />
                </button>

                <div className="motion-accordion" data-open={dateGroupOpen ? "true" : "false"}>
                  <div className="motion-accordion-inner">
                    <div className="hig-hairline-t space-y-2.5 px-3.5 py-3">
                      <div className="hig-hairline flex items-center justify-between rounded-xl bg-[#F5F5F7] px-1 py-0.5">
                        <button
                          type="button"
                          disabled={!canPrev}
                          onClick={() => canPrev && onSelectDate(availableDates[idx - 1])}
                          aria-label="前一天"
                          className="flex h-9 w-9 items-center justify-center rounded-lg text-[#1D1D1F] disabled:opacity-35"
                        >
                          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <select
                          value={selectedDate}
                          onChange={(e) => onSelectDate(e.target.value)}
                          aria-label="选择学习日期"
                          className="h-9 min-w-0 flex-1 bg-transparent text-center text-xs font-semibold text-[#1D1D1F] focus:outline-none"
                        >
                          {availableDates.map((d) => (
                            <option key={d} value={d}>
                              {formatChineseDate(d)}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={!canNext}
                          onClick={() => canNext && onSelectDate(availableDates[idx + 1])}
                          aria-label="后一天"
                          className="flex h-9 w-9 items-center justify-center rounded-lg text-[#1D1D1F] disabled:opacity-35"
                        >
                          <ChevronRight className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            onJumpToNow();
                            setOpen(false);
                          }}
                          className="hig-pill-primary inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl text-xs font-semibold text-white"
                        >
                          <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                          <span>按当下进度继续</span>
                        </button>
                      </div>

                      <select
                        value={timezone}
                        onChange={(e) =>
                          onTimezoneChange(e.target.value as DisplayTimezone)
                        }
                        aria-label="展示时区"
                        className="hig-hairline h-10 w-full rounded-xl bg-[#FAFAFC] px-3 text-xs font-medium text-[#424245]"
                      >
                        {TIMEZONE_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              </div>

              {/* Accordion Section 2: Main Navigation Entries */}
              <div className="hig-hairline mt-3 overflow-hidden rounded-2xl bg-white">
                <button
                  type="button"
                  aria-expanded={toolsGroupOpen}
                  onClick={() => setToolsGroupOpen((v) => !v)}
                  className="flex w-full items-center justify-between px-3.5 py-3 text-left text-xs font-semibold text-[#1D1D1F]"
                >
                  <span>快捷功能导航</span>
                  <ChevronDown
                    className={`h-4 w-4 text-[#86868B] transition-transform duration-200 ${
                      toolsGroupOpen ? "rotate-180" : ""
                    }`}
                    aria-hidden="true"
                  />
                </button>

                <div className="motion-accordion" data-open={toolsGroupOpen ? "true" : "false"}>
                  <div className="motion-accordion-inner">
                    <div className="hig-hairline-t divide-y divide-black/[0.05]">
                    <button
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        onOpenScheduleDrawer();
                      }}
                      className="flex w-full items-center justify-between px-3.5 py-3 text-left text-xs font-medium text-[#1D1D1F] active:bg-[#F5F5F7]"
                    >
                      <span className="inline-flex items-center gap-2.5">
                        <Calendar className="h-4 w-4 text-[#0071E3]" aria-hidden="true" />
                        <span>今日完整课表与云端工具</span>
                      </span>
                      <ChevronRight className="h-4 w-4 text-[#C7C7CC]" aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        onOpenAiWorkspace();
                      }}
                      className="flex w-full items-center justify-between px-3.5 py-3 text-left text-xs font-medium text-[#1D1D1F] active:bg-[#F5F5F7]"
                    >
                      <span className="inline-flex items-center gap-2.5">
                        <Sparkles className="h-4 w-4 text-[#0071E3]" aria-hidden="true" />
                        <span>进入 AI 智学空间</span>
                      </span>
                      <ChevronRight className="h-4 w-4 text-[#C7C7CC]" aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        onOpenParentPortal();
                      }}
                      className="flex w-full items-center justify-between px-3.5 py-3 text-left text-xs font-medium text-[#1D1D1F] active:bg-[#F5F5F7]"
                    >
                      <span className="inline-flex items-center gap-2.5">
                        <ShieldCheck className="h-4 w-4 text-[#10B981]" aria-hidden="true" />
                        <span>家长监督与后台管理</span>
                      </span>
                      <ChevronRight className="h-4 w-4 text-[#C7C7CC]" aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        onOpenSettings();
                      }}
                      className="flex w-full items-center justify-between px-3.5 py-3 text-left text-xs font-medium text-[#1D1D1F] active:bg-[#F5F5F7]"
                    >
                      <span className="inline-flex items-center gap-2.5">
                        <Settings className="h-4 w-4 text-[#6E6E73]" aria-hidden="true" />
                        <span>应用设置与本设备记录</span>
                      </span>
                      <ChevronRight className="h-4 w-4 text-[#C7C7CC]" aria-hidden="true" />
                    </button>
                  </div>
                  </div>
                </div>
              </div>

              {/* Cloud Account Quick Sign-In Footer */}
              <div className="hig-hairline mt-3 rounded-2xl bg-white p-3.5 text-xs">
                {isSignedIn ? (
                  <div className="flex items-center justify-between gap-2 text-[#047857]">
                    <span className="truncate font-medium">
                      已登录：{userEmail || "Google 账号"}
                    </span>
                    <span className="shrink-0 rounded-full bg-[#ECFDF5] px-2 py-0.5 text-[10px] font-semibold">
                      云端同步中
                    </span>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onSignInGoogle();
                    }}
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#F0F7FF] py-2.5 font-semibold text-[#0071E3] active:bg-[#E0F0FF]"
                  >
                    <LogIn className="h-4 w-4" aria-hidden="true" />
                    <span>登录 Google 账号（跨设备云端备份）</span>
                  </button>
                )}
              </div>
            </div>
          </nav>
        </div>
      )}
    </>
  );
}
