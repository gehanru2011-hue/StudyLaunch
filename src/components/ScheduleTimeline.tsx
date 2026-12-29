import { useRef, useState } from "react";
import {
  ArrowUpRight,
  CalendarOff,
  CheckCircle2,
  Circle,
  Eye,
  EyeOff,
  Pin,
  PinOff,
  Plus,
  Sparkles,
  Upload,
} from "lucide-react";
import type {
  DisplayTimezone,
  FilterTab,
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
}

const FILTER_TABS: Array<{ id: FilterTab; label: string }> = [
  { id: "all", label: "全部" },
  { id: "study", label: "学科课" },
  { id: "review", label: "复习消化" },
  { id: "routine", label: "日常作息" },
];

export function ScheduleTimeline({
  selectedDate,
  dayLabel,
  events,
  selectedEventId,
  timezone,
  filterTab,
  showRoutines,
  isPinned,
  onTogglePin,
  onFilterTabChange,
  onToggleShowRoutines,
  onSelectEvent,
  onLaunchDirectVideo,
  launchingEventId,
  onToggleComplete,
  onImportIcsFile,
  onOpenAddTask,
}: ScheduleTimelineProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const nowSh = getNowInShanghai();

  const actionableEvents = events.filter((e) => e.category !== "routine");
  const isStudyEmptyDay = actionableEvents.length === 0;

  const visibleEvents = events.filter((event) => {
    if (filterTab === "study") {
      return event.category === "study" || event.category === "special";
    }
    if (filterTab === "review") {
      return event.category === "review" || event.category === "practice";
    }
    if (filterTab === "routine") {
      return event.category === "routine";
    }
    // "all" tab respects showRoutines toggle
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
            {filterTab === "all" && (
              <button
                type="button"
                onClick={onToggleShowRoutines}
                className="hig-hairline inline-flex items-center gap-1 rounded-full bg-[#F5F5F7]/85 px-2.5 py-1 text-xs font-medium text-[#515154] transition hover:bg-[#EBEBF0] hover:text-[#1D1D1F]"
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
            )}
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
                    : "hig-hairline bg-[#F5F5F7]/85 text-[#515154] hover:bg-[#EBEBF0] hover:text-[#1D1D1F]"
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

        {/* Apple Segmented Control Category Filter */}
        <div
          role="tablist"
          aria-label="日程分类筛选"
          className="hig-segmented mt-3.5 flex w-full flex-wrap"
        >
          {FILTER_TABS.map((tab) => {
            const active = filterTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => onFilterTabChange(tab.id)}
                className="hig-segmented-item flex-1 text-center"
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Timeline Content */}
      <div className="hig-scroll flex-1 space-y-3 overflow-y-auto px-5 py-4 lg:max-h-[calc(100vh-260px)]">
        {/* Empty Study Day Banner (e.g. 2027-01-10, 2027-01-11 with only routines) */}
        {isStudyEmptyDay && filterTab !== "routine" && (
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
