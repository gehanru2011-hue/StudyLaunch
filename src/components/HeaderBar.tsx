import {
  ChevronLeft,
  ChevronRight,
  GraduationCap,
  Play,
} from "lucide-react";
import type { DisplayTimezone } from "../types/study.js";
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
  onJumpToNow: () => void;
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
  onJumpToNow,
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

        {/* Right: Date Switcher, Jump-to-Now, Timezone & Progress Pill (Single Clean Row) */}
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
        </div>
      </div>
    </header>
  );
}
