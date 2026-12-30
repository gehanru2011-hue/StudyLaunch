import { ChevronLeft, ChevronRight, GraduationCap, Monitor, Play, Smartphone, Tablet } from "lucide-react";
import type { DisplayTimezone } from "../types/study.js";
import type { DeviceProfile } from "../utils/deviceProfile.js";
import { formatChineseDate, TIMEZONE_OPTIONS } from "../utils/timezone.js";

interface HeaderBarProps {
  selectedDate: string; availableDates: string[]; dayLabel?: string; timezone: DisplayTimezone;
  onTimezoneChange: (tz: DisplayTimezone) => void; onSelectDate: (date: string) => void;
  completedCount: number; totalStudyCount: number; onJumpToNow: () => void;
  deviceProfile: DeviceProfile; onOpenSettings?: () => void;
}

export function HeaderBar({
  selectedDate, availableDates, dayLabel, timezone, onTimezoneChange, onSelectDate,
  completedCount, totalStudyCount, onJumpToNow, deviceProfile, onOpenSettings,
}: HeaderBarProps) {
  const idx = availableDates.indexOf(selectedDate);
  const canPrev = idx > 0;
  const canNext = idx >= 0 && idx < availableDates.length - 1;
  const percent = totalStudyCount > 0 ? Math.round((completedCount / totalStudyCount) * 100) : 0;
  const radius = 9;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - percent / 100);
  const DeviceIcon = deviceProfile.type === "phone" ? Smartphone : deviceProfile.type === "tablet" ? Tablet : Monitor;
  const deviceBadgeTitle = `当前识别：${deviceProfile.label} · 视口 ${deviceProfile.width}×${deviceProfile.height} · 屏幕 ${deviceProfile.screenWidth}×${deviceProfile.screenHeight} · DPR ${deviceProfile.dpr}x (${deviceProfile.estimatedDpi} DPI) · 点击查看设备适配与登录记录`;

  return (
    <header className="hig-glass hig-hairline-b sticky top-0 z-20 pt-[env(safe-area-inset-top)]">
      <div className="studylaunch-shell mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2.5 px-3 py-2.5 sm:gap-3 sm:px-6">
        <div className="flex items-center gap-2.5 sm:gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-[11px] bg-gradient-to-b from-[#2C2C2E] to-[#1D1D1F] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_3px_10px_-2px_rgba(0,0,0,0.28)] sm:h-10 sm:w-10 sm:rounded-[12px]">
            <GraduationCap className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-[15px] font-semibold tracking-[-0.02em] text-[#1D1D1F]">StudyLaunch</h1>
              <button type="button" onClick={onOpenSettings} title={deviceBadgeTitle} className="hig-hairline inline-flex h-8 items-center gap-1.5 rounded-full bg-white/90 px-2.5 text-[11px] font-medium text-[#424245] shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition hover:border-[#0071E3]/40 hover:bg-[#F0F7FF] hover:text-[#0071E3]">
                <DeviceIcon className="h-3.5 w-3.5 text-[#0071E3]" aria-hidden="true" />
                <span>{deviceProfile.typeLabel}</span>
                <span className="text-[#86868B] tabular-nums">{deviceProfile.dpiTier}</span>
              </button>
              <span className="hidden text-xs font-normal text-[#6E6E73] xl:inline">· 日历驱动学习导航系统</span>
            </div>
            <p className="hidden text-[11px] tracking-[-0.01em] text-[#86868B] sm:block">Apple HIG 规范 · {deviceProfile.typeLabel}端 DPI 自适应 · 云端自动继续</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="hig-hairline flex items-center rounded-full bg-[#F5F5F7]/90 px-1 py-0.5 shadow-[inset_0_1px_2px_rgba(0,0,0,0.03)]">
            <button type="button" disabled={!canPrev} onClick={() => canPrev && onSelectDate(availableDates[idx - 1])} aria-label="前一天" className="flex h-9 w-9 items-center justify-center rounded-full text-[#1D1D1F] transition hover:bg-white hover:shadow-2xs disabled:cursor-not-allowed disabled:opacity-35"><ChevronLeft className="h-4 w-4" aria-hidden="true" /></button>
            <label className="sr-only" htmlFor="date-selector">选择学习日期</label>
            <select id="date-selector" value={selectedDate} onChange={(e) => onSelectDate(e.target.value)} className="h-9 cursor-pointer bg-transparent px-2 text-sm font-semibold tracking-[-0.01em] text-[#1D1D1F] focus:outline-none">
              {availableDates.map((d) => <option key={d} value={d} className="bg-white text-[#1D1D1F]">{formatChineseDate(d)}</option>)}
            </select>
            {dayLabel && <span className="hidden rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-[#0071E3] shadow-[0_1px_2px_rgba(0,0,0,0.06)] md:inline-block">{dayLabel}</span>}
            <button type="button" disabled={!canNext} onClick={() => canNext && onSelectDate(availableDates[idx + 1])} aria-label="后一天" className="flex h-9 w-9 items-center justify-center rounded-full text-[#1D1D1F] transition hover:bg-white hover:shadow-2xs disabled:cursor-not-allowed disabled:opacity-35"><ChevronRight className="h-4 w-4" aria-hidden="true" /></button>
          </div>

          <button type="button" onClick={onJumpToNow} title="按当前北京时间自动定位正在进行或下一节待学课程" className="hig-hairline hig-touch-target inline-flex items-center gap-1.5 rounded-full bg-white/95 px-3.5 text-xs font-semibold text-[#0071E3] shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition hover:border-[#0071E3]/35 hover:bg-[#F0F7FF]">
            <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" /><span>按当下进度继续</span>
          </button>

          <label className="sr-only" htmlFor="timezone-selector">展示时区</label>
          <select id="timezone-selector" value={timezone} onChange={(e) => onTimezoneChange(e.target.value as DisplayTimezone)} className="hig-hairline hig-touch-target cursor-pointer rounded-full bg-white/95 px-3 text-xs font-medium text-[#424245] shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition hover:border-[#C7C7CC]">
            {TIMEZONE_OPTIONS.map((opt) => <option key={opt.value} value={opt.value} className="bg-white text-[#1D1D1F]">{opt.label}</option>)}
          </select>

          <div className="hig-hairline flex h-9 items-center gap-1.5 rounded-full bg-[#FAFAFC]/95 px-2.5 text-xs font-medium text-[#1D1D1F] shadow-[0_1px_2px_rgba(0,0,0,0.03)] sm:h-11 sm:gap-2 sm:px-3.5" title="当前日期可学习任务打卡进度">
            <svg className="h-4 w-4 -rotate-90 sm:h-5 sm:w-5" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r={radius} fill="none" stroke="#E5E5EA" strokeWidth="3" />
              <circle cx="12" cy="12" r={radius} fill="none" stroke="#0071E3" strokeWidth="3" strokeLinecap="round" strokeDasharray={circumference} strokeDashoffset={dashOffset} className="transition-[stroke-dashoffset] duration-500 ease-out" />
            </svg>
            <span className="tabular-nums"><strong>{percent}%</strong> <span className="text-[#6E6E73]">({completedCount}/{totalStudyCount})</span></span>
          </div>
        </div>
      </div>
    </header>
  );
}
