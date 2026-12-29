import {
  ArrowUpRight,
  CheckCircle2,
  EyeOff,
  Info,
  Minimize2,
  Pause,
  Play,
  Timer,
} from "lucide-react";
import type {
  BilibiliPickResult,
  DistractionRecord,
  GeminiLearningPack,
  StudyEvent,
} from "../types/study.js";
import { formatHhMmSs, formatMmSs } from "../hooks/useStudyFocusTimer.js";

interface ZenFocusOverlayProps {
  event: StudyEvent;
  pack: GeminiLearningPack | null;
  biliPick: BilibiliPickResult | null;
  record: DistractionRecord;
  isTimerRunning: boolean;
  checkedItems: boolean[];
  onToggleTimer: () => void;
  onToggleChecklistItem: (idx: number) => void;
  onToggleComplete: (eventId: string) => void;
  onLaunchDirectVideo: (event: StudyEvent) => void;
  onExitZen: () => void;
}

export function ZenFocusOverlay({
  event,
  pack,
  biliPick,
  record,
  isTimerRunning,
  checkedItems,
  onToggleTimer,
  onToggleChecklistItem,
  onToggleComplete,
  onLaunchDirectVideo,
  onExitZen,
}: ZenFocusOverlayProps) {
  const summaryLines = (pack?.topicSummary || "")
    .split("\n")
    .map((l) => l.replace(/^[•\-*\d.)\s]+/, "").trim())
    .filter(Boolean);

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#F5F5F7] text-[#1D1D1F]">
      {/* Minimal Apple HIG Top Bar */}
      <header className="hig-glass hig-hairline-b flex items-center justify-between px-5 py-3">
        <div className="flex items-center gap-2.5">
          <Timer className="h-4 w-4 text-[#0071E3]" aria-hidden="true" />
          <span className="text-sm font-semibold">沉浸学习空间 · Zen Mode</span>
          <span className="hidden rounded-full bg-[#EBF4FF] px-2.5 py-0.5 text-[11px] font-medium text-[#005BB5] sm:inline">
            {event.subject} · {event.date} {event.startTime}-{event.endTime}
          </span>
        </div>
        <button
          type="button"
          onClick={onExitZen}
          className="hig-hairline hig-touch-target inline-flex items-center gap-1.5 rounded-full bg-white px-4 text-xs font-medium text-[#1D1D1F] transition hover:bg-[#EFEFF4]"
        >
          <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>退出沉浸空间</span>
        </button>
      </header>

      {/* Main Split: Center Focus Timer + Side Review Sidebar */}
      <div className="mx-auto grid w-full max-w-[1280px] flex-1 grid-cols-1 gap-5 overflow-y-auto p-5 lg:grid-cols-[1fr_360px]">
        {/* Center Focus Area */}
        <div className="hig-panel flex flex-col items-center justify-center p-8 text-center">
          <p className="text-xs font-medium text-[#6E6E73]">当前专注课程</p>
          <h1 className="mt-2 max-w-xl text-xl font-bold tracking-tight text-[#1D1D1F] sm:text-2xl">
            {event.title}
          </h1>
          <p className="mt-2 max-w-lg text-xs leading-relaxed text-[#6E6E73]">
            {event.description}
          </p>

          {/* Big Focus Timer Display */}
          <div className="mt-8 font-mono text-6xl font-semibold tracking-tight tabular-nums text-[#1D1D1F]">
            {formatHhMmSs(record.focusSec)}
          </div>

          {/* Gentle distraction line directly under timer (no warning popups) */}
          <p className="mt-3 text-xs text-[#6E6E73]">
            切出 <strong className="text-[#1D1D1F]">{record.awayCount}</strong> 次 (
            <span className="tabular-nums">{formatMmSs(record.awaySec)}</span>)
            {isTimerRunning ? " · 计时运行中（本地静默记录）" : " · 已暂停（切屏不计入）"}
          </p>

          {/* Controls */}
          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onToggleTimer}
              className={`hig-touch-target inline-flex items-center gap-2 rounded-full px-6 text-sm font-semibold text-white shadow-sm transition ${
                isTimerRunning
                  ? "bg-[#1D1D1F] hover:bg-[#3A3A3C]"
                  : "bg-[#0071E3] hover:bg-[#0062C4]"
              }`}
            >
              {isTimerRunning ? (
                <>
                  <Pause className="h-4 w-4" aria-hidden="true" />
                  <span>暂停计时</span>
                </>
              ) : (
                <>
                  <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                  <span>开始专注计时</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => onLaunchDirectVideo(event)}
              className="hig-hairline hig-touch-target inline-flex items-center gap-1.5 rounded-full bg-white px-5 text-xs font-semibold text-[#0071E3] transition hover:bg-[#F0F7FF]"
            >
              <span>直达 B 站视频播放</span>
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            {biliPick?.smartEduVideo && (
              <a
                href={biliPick.smartEduVideo.url}
                target="_blank"
                rel="noopener noreferrer"
                className="hig-hairline hig-touch-target inline-flex items-center gap-1.5 rounded-full bg-white px-5 text-xs font-semibold text-[#047857] transition hover:bg-[#ECFDF5]"
              >
                <span>直达智慧教育平台播放</span>
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            )}
          </div>
        </div>

        {/* Right Side Review Sidebar (沉浸空间侧边复盘栏) */}
        <aside className="hig-panel flex flex-col gap-4 p-5 text-xs">
          <div className="hig-hairline-b pb-3">
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-[#1D1D1F]">
              <EyeOff className="h-4 w-4 text-[#0071E3]" aria-hidden="true" />
              <span>侧边温和复盘栏</span>
            </h2>
            <div className="mt-3 grid grid-cols-2 gap-2.5">
              <div className="hig-hairline rounded-xl bg-[#FAFAFC] p-3">
                <div className="text-[11px] text-[#6E6E73]">本节专注时长</div>
                <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#1D1D1F]">
                  {formatHhMmSs(record.focusSec)}
                </div>
              </div>
              <div className="hig-hairline rounded-xl bg-[#FAFAFC] p-3">
                <div className="text-[11px] text-[#6E6E73]">静默切屏复盘</div>
                <div className="mt-1 text-sm font-semibold tabular-nums text-[#1D1D1F]">
                  切出 {record.awayCount} 次 ({formatMmSs(record.awaySec)})
                </div>
              </div>
            </div>
          </div>

          {summaryLines.length > 0 && (
            <div>
              <h3 className="font-semibold text-[#1D1D1F]">核心考点速览</h3>
              <ul className="mt-2 space-y-1.5 text-[#424245]">
                {summaryLines.map((line, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#0071E3]" />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {pack?.practiceChecklist && pack.practiceChecklist.length > 0 && (
            <div>
              <div className="flex items-center justify-between">
                <h3 className="font-semibold text-[#1D1D1F]">本节自测清单</h3>
                <button
                  type="button"
                  onClick={() => onToggleComplete(event.id)}
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium ${
                    event.completed
                      ? "bg-[#ECFDF5] text-[#047857]"
                      : "bg-[#F5F5F7] text-[#424245]"
                  }`}
                >
                  <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                  <span>{event.completed ? "已完成打卡" : "标记完成"}</span>
                </button>
              </div>
              <ul className="mt-2 space-y-1.5">
                {pack.practiceChecklist.map((item, idx) => (
                  <li key={idx}>
                    <label className="flex cursor-pointer items-start gap-2 rounded-lg p-1.5 hover:bg-[#F5F5F7]">
                      <input
                        type="checkbox"
                        checked={Boolean(checkedItems[idx])}
                        onChange={() => onToggleChecklistItem(idx)}
                        className="mt-0.5 h-4 w-4 rounded border-[#C7C7CC] text-[#0071E3]"
                      />
                      <span
                        className={
                          checkedItems[idx] ? "text-[#86868B] line-through" : ""
                        }
                      >
                        {item}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Honest technical limitation note */}
          <div className="mt-auto rounded-xl bg-[#F5F5F7] p-3 text-[11px] leading-relaxed text-[#6E6E73]">
            <div className="flex items-center gap-1 font-medium text-[#424245]">
              <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>温和复盘与技术边界说明</span>
            </div>
            <p className="mt-1">
              切屏记录完全在本地静默运行且仅在计时器启动时生效，绝不弹警告框。若在电脑上分屏并排（如左侧 ChatGPT、右侧本页且未被完全遮挡或最小化），或使用桌面置顶画中画浮窗，浏览器不会将主标签页判定为{" "}
              <code>hidden</code>，此时不计入切出。
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
