import { useRef, useState } from "react";
import {
  ArrowUpRight,
  Calendar,
  CalendarOff,
  Check,
  CheckCircle2,
  Circle,
  Cloud,
  Eye,
  EyeOff,
  LogOut,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sparkles,
  Upload,
  Wand2,
} from "lucide-react";
import type { User } from "firebase/auth";
import type {
  DisplayTimezone,
  FilterTab,
  ScheduleSourceMeta,
  StudyEvent,
} from "../types/study.js";
import {
  convertFromShanghai,
  getNowInShanghai,
  timeToMinutes,
} from "../utils/timezone.js";
import { getEventVisual } from "../utils/subjectMeta.js";

interface ScheduleTimelineProps {
  selectedDate: string;
  dayLabel?: string;
  events: StudyEvent[];
  selectedEventId: string | null;
  timezone: DisplayTimezone;
  filterTab: FilterTab;
  showRoutines: boolean;
  isPinned?: boolean;
  onTogglePin?: () => void;
  onFilterTabChange: (tab: FilterTab) => void;
  onToggleShowRoutines: () => void;
  onSelectEvent: (event: StudyEvent) => void;
  onLaunchDirectVideo: (event: StudyEvent) => void;
  launchingEventId?: string | null;
  onToggleComplete: (eventId: string) => void;
  onImportIcsFile: (file: File) => void;
  onOpenAddTask: () => void;
  // Moved from HeaderBar into Sidebar Quick Tools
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
  onOpenParentPortal: () => void;
  onOpenSettings: () => void;
}

export function ScheduleTimeline({
  selectedDate,
  dayLabel,
  events,
  selectedEventId,
  timezone,
  showRoutines,
  isPinned,
  onTogglePin,
  onToggleShowRoutines,
  onSelectEvent,
  onLaunchDirectVideo,
  launchingEventId,
  onToggleComplete,
  onImportIcsFile,
  onOpenAddTask,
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
  onOpenParentPortal,
  onOpenSettings,
}: ScheduleTimelineProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const nowSh = getNowInShanghai();

  const actionableEvents = events.filter((e) => e.category !== "routine");
  const isStudyEmptyDay = actionableEvents.length === 0;

  const visibleEvents = events.filter((event) => {
    if (!showRoutines && event.category === "routine") {
      return false;
    }
    return true;
  });

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file && file.name.toLowerCase().endsWith(".ics")) {
      onImportIcsFile(file);
    }
  };

  const getStatusBadge = (event: StudyEvent) => {
    if (event.completed) {
      return {
        label: "已完成",
        className: "bg-[#ECFDF5] text-[#047857]",
      };
    }
    if (event.date === nowSh.date) {
      const startM = timeToMinutes(event.startTime);
      const endM = timeToMinutes(event.endTime);
      if (nowSh.minutesOfDay >= startM && nowSh.minutesOfDay < endM) {
        return {
          label: "正在进行 (NOW)",
          className: "bg-[#EBF4FF] text-[#005BB5]",
        };
      }
    }
    const displayStart = convertFromShanghai(event.date, event.startTime, timezone);
    return {
      label: `${displayStart.time} 启动`,
      className: "bg-[#F2F2F7] text-[#515154]",
    };
  };

  return (
    <section
      aria-label="今日学习日程"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={handleDrop}
      className={`relative flex flex-col rounded-[22px] bg-transparent transition ${
        isDragging
          ? "border-2 border-dashed border-[#0071E3] bg-[#F0F7FF]/80"
          : ""
      }`}
    >
      {/* Drag overlay */}
      {isDragging && (
        <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center rounded-[20px] bg-[#0071E3]/10 backdrop-blur-[2px]">
          <Upload className="mb-2 h-8 w-8 text-[#0071E3]" aria-hidden="true" />
          <p className="text-sm font-semibold text-[#005BB5]">
            松开即可解析并导入 .ics 日历文件
          </p>
        </div>
      )}

      {/* Panel header */}
      <div className="hig-hairline-b px-5 pt-5 pb-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-[#1D1D1F]">
            📅 今日学习日程{" "}
            {dayLabel && (
              <span className="font-normal text-[#86868B]">({dayLabel})</span>
            )}
          </h2>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleShowRoutines}
              className="hig-hairline inline-flex items-center gap-1 rounded-full bg-white/80 px-2.5 py-1 text-xs font-medium text-[#515154] transition hover:bg-white hover:text-[#1D1D1F]"
              aria-pressed={showRoutines}
            >
              {showRoutines ? (
                <>
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>显示作息</span>
                </>
              ) : (
                <>
                  <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>隐藏作息</span>
                </>
              )}
            </button>
            {onTogglePin && (
              <button
                type="button"
                onClick={onTogglePin}
                title={
                  isPinned
                    ? "当前已固定展开，点击恢复鼠标移开自动折叠"
                    : "当前为自动折叠模式（鼠标移开自动收起），点击可固定侧边栏"
                }
                aria-pressed={Boolean(isPinned)}
                className={`hidden items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium transition lg:inline-flex ${
                  isPinned
                    ? "border border-[#0071E3]/35 bg-[#F0F7FF] text-[#0071E3]"
                    : "hig-hairline bg-white/80 text-[#515154] hover:bg-white hover:text-[#1D1D1F]"
                }`}
              >
                {isPinned ? (
                  <>
                    <Pin className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>已固定</span>
                  </>
                ) : (
                  <>
                    <PinOff className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>自动折叠</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {/* Apple Liquid Glass Quick Tools (Moved from HeaderBar) */}
        <div className="mt-3.5 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            {/* Manual Sync Progress */}
            <button
              type="button"
              disabled={manualSyncStatus === "syncing"}
              onClick={onManualSyncProgress}
              title={
                lastManualSyncAt
                  ? `上次手动同步：${new Date(lastManualSyncAt).toLocaleTimeString(
                      "zh-CN",
                      { hour12: false }
                    )}`
                  : "手动立即提交当前学习进度至云端与家长后台"
              }
              className={`hig-hairline inline-flex h-9 items-center justify-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold transition disabled:cursor-wait disabled:opacity-70 ${
                manualSyncStatus === "success"
                  ? "border-[#16A34A]/35 bg-[#F0FDF4] text-[#15803D]"
                  : manualSyncStatus === "error"
                  ? "border-[#DC2626]/35 bg-[#FEF2F2] text-[#B91C1C]"
                  : "bg-white/85 text-[#0071E3] hover:bg-white hover:shadow-2xs"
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
              <span className="truncate">
                {manualSyncStatus === "syncing"
                  ? "同步中..."
                  : manualSyncStatus === "success"
                  ? "已同步"
                  : manualSyncStatus === "error"
                  ? "重试同步"
                  : "同步进度"}
              </span>
            </button>

            {/* AI Schedule Builder & Templates */}
            <button
              type="button"
              onClick={onOpenScheduleBuilder}
              title="AI 教材自动排课、提示词工坊、教材模板与多学生档案"
              className="hig-hairline inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-white/85 px-2.5 text-xs font-semibold text-[#1D1D1F] transition hover:border-[#0071E3]/35 hover:bg-white hover:text-[#0071E3] hover:shadow-2xs"
            >
              <Wand2 className="h-3.5 w-3.5 shrink-0 text-[#0071E3]" aria-hidden="true" />
              <span className="truncate">
                {activeStudentName && activeStudentName !== "默认学生"
                  ? `${activeStudentName} · AI排课`
                  : "AI 排课·模板"}
              </span>
            </button>

            {/* Google Calendar Sync */}
            <button
              type="button"
              disabled={syncingGoogleCal}
              onClick={onConnectGoogleCalendar}
              title={`当前数据源：${sourceMeta.label}`}
              className="hig-hairline inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-white/85 px-2.5 text-xs font-medium text-[#1D1D1F] transition hover:bg-white hover:shadow-2xs disabled:opacity-50"
            >
              <Calendar className="h-3.5 w-3.5 shrink-0 text-[#0071E3]" aria-hidden="true" />
              <span className="truncate">
                {syncingGoogleCal ? "同步日历中..." : "同步 Google 日历"}
              </span>
            </button>

            {/* Parent Portal */}
            <button
              type="button"
              onClick={onOpenParentPortal}
              className="hig-hairline inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-white/85 px-2.5 text-xs font-semibold text-[#1D1D1F] transition hover:border-[#0071E3]/35 hover:bg-white hover:text-[#0071E3] hover:shadow-2xs"
            >
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#0071E3]" aria-hidden="true" />
              <span>后台管理</span>
            </button>
          </div>

          {/* Account + Settings compact row */}
          <div className="flex items-center gap-2">
            {currentUser ? (
              <div className="hig-hairline flex h-9 min-w-0 flex-1 items-center justify-between gap-2 rounded-xl bg-white/85 pl-3 pr-1.5 text-xs">
                <div className="flex min-w-0 items-center gap-1.5">
                  <Cloud
                    className={`h-3.5 w-3.5 shrink-0 ${
                      cloudSyncStatus === "error"
                        ? "text-[#DC2626]"
                        : cloudSyncStatus === "syncing"
                        ? "animate-pulse text-[#0071E3]"
                        : "text-[#16A34A]"
                    }`}
                    aria-hidden="true"
                  />
                  <span className="truncate font-medium text-[#1D1D1F]">
                    {currentUser.displayName || currentUser.email}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onSignOut}
                  aria-label="退出云端同步账号"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#6E6E73] transition hover:bg-[#F5F5F7] hover:text-[#DC2626]"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={onSignInGoogle}
                className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#1D1D1F] px-3 text-xs font-medium text-white transition hover:bg-[#3A3A3C]"
              >
                <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
                <span>云端保存进度</span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="打开应用设置"
              title="应用设置"
              className="hig-hairline inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-white/85 px-3 text-xs font-medium text-[#424245] transition hover:bg-white hover:text-[#1D1D1F] hover:shadow-2xs"
            >
              <Settings className="h-3.5 w-3.5" aria-hidden="true" />
              <span>设置</span>
            </button>
          </div>
        </div>
      </div>

      {/* Timeline Content */}
      <div className="hig-scroll flex-1 space-y-3 overflow-y-auto px-5 py-4 lg:max-h-[calc(100vh-260px)]">
        {/* Empty Study Day Banner (e.g. 2027-01-10, 2027-01-11 with only routines) */}
        {isStudyEmptyDay && (
          <div className="rounded-xl border border-dashed border-[#D2D2D7] bg-[#FAFAFC] p-5 text-center">
            <CalendarOff
              className="mx-auto mb-2.5 h-8 w-8 text-[#86868B]"
              aria-hidden="true"
            />
            <h3 className="text-sm font-semibold text-[#1D1D1F]">
              当日暂无学科课程安排
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-[#6E6E73]">
              {selectedDate} 仅包含日常作息事件。你可以导入最新的本地{" "}
              <code className="rounded bg-[#EFEFF4] px-1 py-0.5 text-[11px]">
                .ics
              </code>{" "}
              课表，或手动添加今日自主学习任务。
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D2D2D7] bg-white px-3 py-1.5 text-xs font-medium text-[#1D1D1F] transition hover:bg-[#F5F5F7]"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                导入 .ics 日历
              </button>
              <button
                type="button"
                onClick={onOpenAddTask}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0071E3] px-3 py-1.5 text-xs font-medium text-white transition hover:bg-[#0062C4]"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                手动添加学习任务
              </button>
            </div>
          </div>
        )}

        {visibleEvents.length === 0 && !isStudyEmptyDay && (
          <div className="rounded-xl border border-[#F2F2F7] bg-[#FAFAFC] p-6 text-center text-xs text-[#6E6E73]">
            当前筛选分类下暂无日程，切换「全部」查看完整安排。
          </div>
        )}

        {visibleEvents.map((event) => {
          const displayStart = convertFromShanghai(event.date, event.startTime, timezone);
          const displayEnd = convertFromShanghai(event.date, event.endTime, timezone);
          const isSelected = event.id === selectedEventId;

          // Routine event: low-distraction timeline divider (no Gemini trigger)
          if (event.category === "routine") {
            return (
              <div
                key={event.id}
                className="grid grid-cols-[54px_16px_1fr] items-center gap-2.5 py-0.5"
              >
                <div className="text-right text-[11px] tabular-nums text-[#86868B]">
                  <div>{displayStart.time}</div>
                  <div className="text-[10px] opacity-75">{displayEnd.time}</div>
                </div>
                <div className="flex justify-center">
                  <span className="h-2 w-2 rounded-full border border-[#C7C7CC] bg-white" />
                </div>
                <div className="flex items-center justify-between rounded-xl border border-[#EFEFF4] bg-[#FAFAFC] px-3.5 py-2 text-xs text-[#6E6E73]">
                  <span className="truncate">{event.title}</span>
                  <span className="ml-2 shrink-0 text-[10px] text-[#86868B]">
                    作息
                  </span>
                </div>
              </div>
            );
          }

          const visual = getEventVisual(event);
          const status = getStatusBadge(event);

          return (
            <div
              key={event.id}
              className="grid grid-cols-[54px_16px_1fr] items-start gap-2.5"
            >
              {/* Time column */}
              <div className="pt-3 text-right tabular-nums">
                <div className="text-xs font-semibold text-[#1D1D1F]">
                  {displayStart.time}
                </div>
                <div className="text-[11px] text-[#86868B]">{displayEnd.time}</div>
                {displayStart.dayDelta !== 0 && (
                  <div className="text-[10px] text-[#0071E3]">
                    {displayStart.dayDelta > 0 ? "+1日" : "-1日"}
                  </div>
                )}
              </div>

              {/* Timeline dot */}
              <div className="flex flex-col items-center pt-4">
                <span
                  className={`h-2.5 w-2.5 rounded-full ${
                    isSelected
                      ? "bg-[#0071E3] ring-4 ring-[#0071E3]/15"
                      : visual.dotColor
                  }`}
                />
              </div>

              {/* Study / Practice / Review / Special Card */}
              <article
                onClick={() => onSelectEvent(event)}
                className={`group cursor-pointer rounded-2xl border border-l-[3.5px] p-4 transition-all duration-200 ${
                  visual.accentBorder
                } ${
                  isSelected
                    ? "border-[#0071E3]/60 bg-[#F6FAFF] shadow-[0_6px_20px_-8px_rgba(0,113,227,0.28)] ring-1 ring-[#0071E3]/20"
                    : "border-[#E5E5EA]/90 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.025)] hover:-translate-y-[1px] hover:border-[#D2D2D7] hover:shadow-[0_6px_18px_-8px_rgba(0,0,0,0.1)]"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${visual.badgeBg} ${visual.badgeText}`}
                      >
                        <span aria-hidden="true">{visual.emoji}</span>
                        {visual.label}
                      </span>
                      {event.category === "special" && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#4F46E5] px-2 py-0.5 text-[10px] font-medium text-white">
                          <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
                          专属直达
                        </span>
                      )}
                    </div>

                    <h3
                      className={`mt-1.5 text-sm font-semibold leading-snug tracking-[-0.01em] ${
                        event.completed
                          ? "text-[#86868B] line-through"
                          : "text-[#1D1D1F]"
                      }`}
                    >
                      {event.title}
                    </h3>
                    <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[#6E6E73]">
                      {event.description}
                    </p>
                  </div>

                  <span
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${status.className}`}
                  >
                    {status.label}
                  </span>
                </div>

                {/* Action row */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectEvent(event);
                      onLaunchDirectVideo(event);
                    }}
                    className={`inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-2 text-xs font-semibold transition ${
                      isSelected
                        ? "hig-pill-primary"
                        : "hig-hairline bg-[#F5F5F7]/85 text-[#1D1D1F] hover:border-[#0071E3]/40 hover:bg-[#F0F7FF] hover:text-[#0071E3]"
                    }`}
                  >
                    <span>
                      {launchingEventId === event.id
                        ? "正在直达视频..."
                        : event.category === "special"
                        ? "直达活动入口"
                        : "直达 B 站视频"}
                    </span>
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleComplete(event.id);
                    }}
                    aria-pressed={event.completed}
                    title={
                      event.completed
                        ? "点击可取消本次打卡（后台将实时同步）"
                        : "点击确认完成打卡（后台将实时同步）"
                    }
                    className={`group/chk inline-flex items-center gap-1 rounded-full border px-3 py-2 text-xs font-medium transition ${
                      event.completed
                        ? "border-[#10B981]/30 bg-[#ECFDF5] text-[#047857] hover:border-[#FCA5A5] hover:bg-[#FEF2F2] hover:text-[#DC2626]"
                        : "border-[#E5E5EA] bg-white text-[#515154] hover:border-[#10B981]/40 hover:bg-[#ECFDF5]/60 hover:text-[#047857]"
                    }`}
                  >
                    {event.completed ? (
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <Circle className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span className={event.completed ? "group-hover/chk:hidden" : ""}>
                      {event.completed ? "已打卡" : "确认打卡"}
                    </span>
                    {event.completed && (
                      <span className="hidden group-hover/chk:inline">取消打卡</span>
                    )}
                  </button>
                </div>
              </article>
            </div>
          );
        })}
      </div>

      {/* Bottom Footer Actions */}
      <div className="hig-hairline-t grid grid-cols-2 gap-2.5 px-5 py-3.5">
        <input
          ref={fileInputRef}
          type="file"
          accept=".ics,text/calendar"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) {
              onImportIcsFile(file);
              e.target.value = "";
            }
          }}
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="hig-hairline inline-flex items-center justify-center gap-1.5 rounded-full bg-white px-3 py-2 text-xs font-medium text-[#1D1D1F] shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition hover:bg-[#F5F5F7]"
        >
          <Upload className="h-3.5 w-3.5 text-[#515154]" aria-hidden="true" />
          导入 .ics 日历
        </button>
        <button
          type="button"
          onClick={onOpenAddTask}
          className="hig-hairline inline-flex items-center justify-center gap-1.5 rounded-full bg-white px-3 py-2 text-xs font-medium text-[#1D1D1F] shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition hover:bg-[#F5F5F7]"
        >
          <Plus className="h-3.5 w-3.5 text-[#515154]" aria-hidden="true" />
          手动添加任务
        </button>
      </div>
    </section>
  );
}
