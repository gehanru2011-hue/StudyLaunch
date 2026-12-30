import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Camera,
  CheckCircle2,
  ExternalLink,
  FileText,
  Link2,
  Maximize2,
  Pause,
  Pin,
  Play,
  RefreshCw,
  Rocket,
  ShieldCheck,
  Sparkles,
  Timer,
} from "lucide-react";
import type {
  BilibiliPickResult,
  DistractionRecord,
  GeminiLearningPack,
  StudyEvent,
} from "../types/study.js";
import { getEventVisual } from "../utils/subjectMeta.js";
import { formatHhMmSs, formatMmSs } from "../hooks/useStudyFocusTimer.js";
import type {
  AiWorkspaceTab,
  StoredLessonReport,
} from "./AiWorkspaceModal.js";

interface LearningPackPanelProps {
  event: StudyEvent | null;
  pack: GeminiLearningPack | null;
  biliPick: BilibiliPickResult | null;
  biliLoading: boolean;
  focusRecord: DistractionRecord;
  isTimerRunning: boolean;
  screenCaptureSupported: boolean;
  screenCaptureActive: boolean;
  onToggleScreenCapture: () => void;
  onToggleTimer: () => void;
  onEnterZen: () => void;
  loading: boolean;
  error: string | null;
  checkedItems: boolean[];
  savedReport: StoredLessonReport | null;
  onOpenAiWorkspace: (tab?: AiWorkspaceTab) => void;
  onLaunchDirectVideo: (event: StudyEvent) => void;
  onRefreshBiliPick: () => void;
  onToggleChecklistItem: (index: number) => void;
  onRefresh: () => void;
  onUseFallback: () => void;
  onOpenSettings: () => void;
  onToggleComplete: (eventId: string) => void;
}

function formatTimeShort(iso: string): string {
  try {
    const d = new Date(iso);
    const shanghai = new Date(d.getTime() + 8 * 3600 * 1000);
    const y = shanghai.getUTCFullYear();
    const m = String(shanghai.getUTCMonth() + 1).padStart(2, "0");
    const day = String(shanghai.getUTCDate()).padStart(2, "0");
    const hh = String(shanghai.getUTCHours()).padStart(2, "0");
    const mm = String(shanghai.getUTCMinutes()).padStart(2, "0");
    return `${y}-${m}-${day} ${hh}:${mm}`;
  } catch {
    return iso;
  }
}

export function LearningPackPanel({
  event,
  pack,
  biliPick,
  biliLoading,
  focusRecord,
  isTimerRunning,
  screenCaptureSupported,
  screenCaptureActive,
  onToggleScreenCapture,
  onToggleTimer,
  onEnterZen,
  loading,
  error,
  checkedItems,
  savedReport,
  onOpenAiWorkspace,
  onLaunchDirectVideo,
  onRefreshBiliPick,
  onToggleChecklistItem,
  onRefresh,
  onUseFallback,
  onOpenSettings,
  onToggleComplete,
}: LearningPackPanelProps) {
  if (!event) {
    return (
      <section
        aria-label="Gemini 智能检索学习直达包"
        className="hig-panel flex min-h-[540px] flex-col items-center justify-center p-10 text-center"
      >
        <div className="flex h-14 w-14 items-center justify-center rounded-[16px] bg-gradient-to-b from-[#F0F7FF] to-[#E1F0FF] text-[#0071E3] shadow-[inset_0_1px_0_rgba(255,255,255,0.8)]">
          <BookOpen className="h-6 w-6" aria-hidden="true" />
        </div>
        <h2 className="mt-4 text-base font-semibold tracking-[-0.015em] text-[#1D1D1F]">
          点击左侧任意学习任务开启直达学习
        </h2>
        <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[#6E6E73]">
          选择任意学科课、习题巩固或消化复盘任务后，系统将实时调用 Gemini（启用
          Google Search Grounding）为你整理核心考点、权威学习链接与本节自测打卡清单。
        </p>
      </section>
    );
  }

  const visual = getEventVisual(event);
  const primaryResource = pack?.directResources?.[0];
  const summaryLines = (pack?.topicSummary || "")
    .split("\n")
    .map((line) => line.replace(/^[•\-*\d.)\s]+/, "").trim())
    .filter(Boolean);

  const isOfflinePack = pack?.modelUsed === "offline-fallback";
  const isSpecial = event.category === "special";

  // Automatically start the focus timer whenever the student clicks any external learning link
  const ensureTimerStarted = () => {
    if (!isTimerRunning) {
      onToggleTimer();
    }
  };

  return (
    <section
      aria-label="Gemini 智能检索学习直达包"
      className="hig-panel flex flex-col overflow-hidden"
    >
      {/* Top Header */}
      <div className="hig-hairline-b px-6 pt-5 pb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#0071E3]" aria-hidden="true" />
            <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-[#1D1D1F]">
              {isSpecial
                ? "特殊活动 · 专属外部直达"
                : "Gemini 智能检索 · 学习直达包"}
            </h2>
          </div>

          {!isSpecial && (
            <button
              type="button"
              disabled={loading}
              onClick={onRefresh}
              className="hig-hairline inline-flex items-center gap-1.5 rounded-full bg-[#F5F5F7]/85 px-3.5 py-1.5 text-xs font-medium text-[#424245] transition hover:border-[#0071E3]/40 hover:bg-[#F0F7FF] hover:text-[#0071E3] disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              <span>{loading ? "检索中..." : "重新检索"}</span>
            </button>
          )}
        </div>

        {/* Course title + status chip */}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${visual.badgeBg} ${visual.badgeText}`}
          >
            <span aria-hidden="true">{visual.emoji}</span>
            {visual.label}
          </span>
          <h3 className="text-lg font-semibold tracking-[-0.02em] text-[#1D1D1F]">
            {event.title}
          </h3>
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
              isSpecial
                ? "bg-[#EEF2FF] text-[#3730A3]"
                : isOfflinePack
                ? "bg-[#FEF3C7] text-[#92400E]"
                : "bg-[#F0F7FF] text-[#005BB5]"
            }`}
          >
            {isSpecial
              ? "特殊活动 · 独立直达（不混入普通学科检索）"
              : isOfflinePack
              ? "离线降级 · 站内精准检索模式"
              : "Gemini AI + Google Search Grounding 实时检索"}
          </span>
        </div>
      </div>

      {/* Main Body */}
      <div className="flex-1 space-y-4 px-3.5 py-4 sm:px-6 sm:py-5">
        {/* TOP PROMINENT FOCUS TIMER BAR (Always at the very top, auto-starts on any link jump) */}
        <div
          className={`flex flex-col gap-3.5 rounded-2xl border px-4 py-3.5 transition-all sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-4 sm:px-5 sm:py-4 ${
            isTimerRunning
              ? "border-[#0071E3]/35 bg-gradient-to-r from-[#EBF5FF] via-white to-[#ECFDF5]/80 shadow-[0_8px_24px_-12px_rgba(0,113,227,0.28)]"
              : "border-black/[0.08] bg-gradient-to-r from-[#F5F5F7] via-white to-[#F5FAFF] shadow-2xs"
          }`}
        >
          <div className="flex items-start gap-3 sm:items-center sm:gap-3.5">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl sm:h-11 sm:w-11 ${
                isTimerRunning
                  ? "bg-[#0071E3] text-white shadow-sm"
                  : "bg-[#1D1D1F] text-white"
              }`}
            >
              <Timer className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
                <span className="text-xs font-semibold tracking-wide text-[#515154]">
                  学习专注计时
                </span>
                <span className="font-mono text-2xl font-bold leading-none tracking-tight tabular-nums text-[#1D1D1F] sm:text-[28px]">
                  {formatHhMmSs(focusRecord.focusSec)}
                </span>
                {isTimerRunning ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0071E3] px-2.5 py-0.5 text-[11px] font-semibold text-white">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />
                    <span>专注计时中</span>
                  </span>
                ) : (
                  <span className="rounded-full bg-[#E5E5EA]/80 px-2.5 py-0.5 text-[11px] font-medium text-[#515154]">
                    点击学习跳转链接自动开始
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-[#6E6E73]">
                切出 <strong className="text-[#1D1D1F]">{focusRecord.awayCount}</strong>{" "}
                次 (
                <span className="tabular-nums font-medium text-[#1D1D1F]">
                  {formatMmSs(focusRecord.awaySec)}
                </span>
                ) · 仅计时运行时静默记录
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onToggleTimer}
              className={`hig-touch-target inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full px-4 text-xs font-semibold text-white transition sm:flex-none sm:px-5 ${
                isTimerRunning
                  ? "bg-[#1D1D1F] hover:bg-[#3A3A3C]"
                  : "hig-pill-primary shadow-sm"
              }`}
            >
              {isTimerRunning ? (
                <>
                  <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>暂停计时</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  <span>开始专注</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onEnterZen}
              className="hig-hairline inline-flex h-10 items-center gap-1.5 rounded-full bg-white px-4 text-xs font-medium text-[#1D1D1F] shadow-2xs transition hover:bg-[#F5F5F7]"
            >
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>沉浸空间</span>
            </button>
            {screenCaptureSupported && (
              <button
                type="button"
                onClick={onToggleScreenCapture}
                title="需本人手动同意浏览器屏幕共享弹窗，切屏时截取压缩缩略图供家长后台查看，浏览器顶部全程提示且随时可停"
                className={`inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-xs font-medium transition ${
                  screenCaptureActive
                    ? "border border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]"
                    : "hig-hairline bg-white text-[#515154] shadow-2xs hover:bg-[#F5F5F7]"
                }`}
              >
                <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{screenCaptureActive ? "监考截屏中" : "开启监考截屏"}</span>
              </button>
            )}
          </div>
        </div>

        {/* Loading Skeleton */}
        {loading && (
          <div className="space-y-4" aria-live="polite" aria-busy="true">
            <div className="rounded-2xl border border-[#D6E8FF] bg-gradient-to-b from-[#F5F9FF] to-[#EBF4FF] p-6">
              <div className="hig-shimmer mx-auto h-4 w-48 rounded-full" />
              <div className="hig-shimmer mx-auto mt-3.5 h-11 w-72 rounded-full" />
              <p className="mt-3.5 text-center text-xs text-[#005BB5]">
                正在调用 Gemini + Google Search Grounding 检索权威学习资源与核心考点...
              </p>
            </div>
            <div className="hig-hairline space-y-2.5 rounded-2xl bg-[#FAFAFC] p-5">
              <div className="hig-shimmer h-4 w-40 rounded-full" />
              <div className="hig-shimmer h-3 w-full rounded-full" />
              <div className="hig-shimmer h-3 w-5/6 rounded-full" />
              <div className="hig-shimmer h-3 w-4/6 rounded-full" />
            </div>
          </div>
        )}

        {/* Error Alert (with retry & fallback actions) */}
        {!loading && error && (
          <div
            role="alert"
            className="rounded-2xl border border-[#FECACA] bg-[#FEF2F2] p-4 text-xs text-[#991B1B]"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]"
                aria-hidden="true"
              />
              <div className="flex-1">
                <p className="font-semibold">实时检索未完成</p>
                <p className="mt-1 leading-relaxed text-[#7F1D1D]">{error}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={onRefresh}
                    className="rounded-full bg-[#DC2626] px-3.5 py-1.5 font-medium text-white transition hover:bg-[#B91C1C]"
                  >
                    重试实时检索
                  </button>
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="rounded-full border border-[#FCA5A5] bg-white px-3.5 py-1.5 font-medium text-[#991B1B] transition hover:bg-[#FEE2E2]"
                  >
                    在设置中配置会话密钥
                  </button>
                  {!pack && (
                    <button
                      type="button"
                      onClick={onUseFallback}
                      className="rounded-full border border-[#D2D2D7] bg-white px-3.5 py-1.5 font-medium text-[#1D1D1F] transition hover:bg-[#F5F5F7]"
                    >
                      使用离线站内检索包
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Pack Content — Apple Two-Column Left / Right Split Layout */}
        {!loading && pack && (
          <>
            {/* Caveats Banner (compact full-width notice if offline fallback) */}
            {pack.caveats && (
              <div className="flex items-start gap-2 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-4 py-2.5 text-xs leading-relaxed text-[#92400E]">
                <AlertTriangle
                  className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]"
                  aria-hidden="true"
                />
                <span>{pack.caveats}</span>
              </div>
            )}

            <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
              {/* LEFT COLUMN (7 cols): Video Launch Hub + Direct Resources + Archived Study Report */}
              <div className="space-y-4 lg:col-span-7">
                {/* Hero Primary Launch CTA: Direct Bilibili Video (GPT + Reputed Creator) */}
                {!isSpecial ? (
                  <div className="rounded-[18px] border border-[#0071E3]/15 bg-gradient-to-b from-[#F5FAFF] via-[#EEF6FF] to-[#E6F2FF] px-5 py-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)]">
                    <div className="flex flex-wrap items-center gap-2 text-sm font-semibold tracking-[-0.01em] text-[#1D1D1F]">
                      <Rocket className="h-4 w-4 text-[#0071E3]" aria-hidden="true" />
                      <span>
                        {biliPick
                          ? `B 站口碑 UP 主直达视频 · ${biliPick.bestVideo.author}`
                          : "一键直达 B 站口碑 UP 主视频播放页"}
                      </span>
                      {biliPick?.bestVideo.isReputedCreator && (
                        <span className="rounded-full bg-[#FEF3C7] px-2.5 py-0.5 text-[10px] font-semibold text-[#92400E]">
                          口碑 UP 主
                        </span>
                      )}
                      {biliPick && (
                        <span className="rounded-full bg-[#ECFDF5] px-2.5 py-0.5 text-[10px] font-semibold text-[#047857]">
                          {biliPick.selectedBy === "gpt"
                            ? `GPT 优选 (${biliPick.gptModel || "ChatGPT"})`
                            : "口碑排序直链"}
                        </span>
                      )}
                    </div>

                    <div className="mt-3.5 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          ensureTimerStarted();
                          onLaunchDirectVideo(event);
                        }}
                        className="hig-pill-primary inline-flex max-w-full items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold"
                      >
                        <span className="truncate">
                          {biliLoading
                            ? "正在匹配 B 站口碑视频并准备直达..."
                            : biliPick
                            ? `直达播放：${biliPick.bestVideo.title}`
                            : "立即匹配并直达 B 站视频播放页"}
                        </span>
                        <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={biliLoading}
                        onClick={onRefreshBiliPick}
                        title="重新让 GPT 从真实 B 站候选中优选视频"
                        className="hig-hairline inline-flex items-center gap-1 rounded-full bg-white/90 px-3.5 py-2.5 text-xs font-medium text-[#424245] shadow-2xs transition hover:bg-white disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${biliLoading ? "animate-spin" : ""}`}
                          aria-hidden="true"
                        />
                        <span>换一个</span>
                      </button>
                      {biliPick?.smartEduVideo && (
                        <a
                          href={biliPick.smartEduVideo.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={ensureTimerStarted}
                          className="inline-flex max-w-full items-center justify-center gap-1.5 rounded-full bg-[#047857] px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-[#065F46]"
                          title={`${biliPick.smartEduVideo.materialTitle} · ${biliPick.smartEduVideo.title}`}
                        >
                          <span className="truncate">
                            直达智慧教育平台播放：{biliPick.smartEduVideo.title}
                          </span>
                          <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        </a>
                      )}
                    </div>

                    {biliPick ? (
                      <p className="mt-2.5 text-[11px] leading-relaxed text-[#424245]">
                        <strong>UP 主：{biliPick.bestVideo.author}</strong>
                        {biliPick.bestVideo.duration ? ` · 时长 ${biliPick.bestVideo.duration}` : ""}
                        {biliPick.bestVideo.play > 0
                          ? ` · 播放 ${biliPick.bestVideo.play.toLocaleString()}`
                          : ""}
                        {" — "}
                        {biliPick.reason}
                      </p>
                    ) : (
                      <p className="mt-2.5 flex items-center gap-1.5 text-[11px] text-[#424245]">
                        <ShieldCheck
                          className="h-3.5 w-3.5 shrink-0 text-[#047857]"
                          aria-hidden="true"
                        />
                        <span>
                          真实 B 站视频直链（点击跳转时顶部专注计时器会自动开始记录）
                        </span>
                      </p>
                    )}

                    {biliPick && biliPick.alternatives.length > 0 && (
                      <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-[#D6E8FF] pt-3">
                        <span className="text-[11px] text-[#6E6E73]">更多口碑直达：</span>
                        {biliPick.alternatives.map((alt) => (
                          <a
                            key={alt.bvid}
                            href={alt.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={ensureTimerStarted}
                            className="hig-hairline inline-flex max-w-[230px] items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-medium text-[#1D1D1F] transition hover:border-[#0071E3] hover:text-[#0071E3]"
                            title={`${alt.author} · ${alt.title}`}
                          >
                            <span className="truncate">
                              {alt.author}: {alt.title}
                            </span>
                            <ArrowUpRight className="h-3 w-3 shrink-0" aria-hidden="true" />
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  primaryResource && (
                    <div className="rounded-2xl border border-[#CFE3FF] bg-gradient-to-b from-[#F4F9FF] to-[#EBF4FF] px-5 py-5">
                      <div className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#1D1D1F]">
                        <Rocket className="h-4 w-4 text-[#0071E3]" aria-hidden="true" />
                        <span>点击直达专属活动官方入口</span>
                      </div>

                      <div className="mt-3">
                        <a
                          href={primaryResource.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={ensureTimerStarted}
                          className="inline-flex max-w-full items-center justify-center gap-2 rounded-full bg-[#0071E3] px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#0062C4]"
                        >
                          <span className="truncate">
                            前往 {primaryResource.platform} · {primaryResource.title}
                          </span>
                          <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                        </a>
                      </div>

                      <p className="mt-2.5 flex items-center gap-1.5 text-[11px] text-[#424245]">
                        <ShieldCheck
                          className="h-3.5 w-3.5 text-[#4F46E5]"
                          aria-hidden="true"
                        />
                        <span>
                          官方活动既定入口（点击跳转自动开启顶部专注计时）
                        </span>
                      </p>
                    </div>
                  )
                )}

                {/* Direct Resources List */}
                <div className="hig-card p-4.5">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="flex items-center gap-1.5 text-sm font-semibold tracking-[-0.01em] text-[#1D1D1F]">
                      <Link2 className="h-4 w-4 text-[#0071E3]" aria-hidden="true" />
                      <span>权威跳转资源 (点击直达学习 · 自动计时)</span>
                    </h4>
                    <span className="text-[11px] text-[#86868B]">
                      共 {pack.directResources.length} 项
                    </span>
                  </div>

                  <ul className="mt-3 divide-y divide-[#F2F2F7]">
                    {pack.directResources.map((rawRes, idx) => {
                      let res = rawRes;
                      if (
                        rawRes.platform.includes("智慧教育") &&
                        biliPick?.smartEduVideo
                      ) {
                        res = {
                          ...rawRes,
                          title: `${biliPick.smartEduVideo.title}（${biliPick.smartEduVideo.materialTitle}）`,
                          url: biliPick.smartEduVideo.url,
                          sourceType: "grounded_verified",
                          reason: "教育部国家中小学智慧教育平台官方同步微课，点击直接进入视频播放页。",
                        };
                      } else if (
                        rawRes.platform === "Bilibili" &&
                        rawRes.sourceType === "search_redirect" &&
                        biliPick?.bestVideo
                      ) {
                        res = {
                          ...rawRes,
                          title: `${biliPick.bestVideo.author}：${biliPick.bestVideo.title}`,
                          url: biliPick.bestVideo.url,
                          sourceType: "grounded_verified",
                          reason: biliPick.reason,
                        };
                      }
                      return (
                        <li
                          key={`${res.url}-${idx}`}
                          className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs font-semibold text-[#1D1D1F]">
                                [{res.platform}]
                              </span>
                              <span className="text-xs text-[#1D1D1F]">
                                {res.title}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                                  res.sourceType === "grounded_verified"
                                    ? "bg-[#ECFDF5] text-[#047857]"
                                    : "bg-[#F0F7FF] text-[#005BB5]"
                                }`}
                              >
                                {res.sourceType === "grounded_verified"
                                  ? "视频直达播放"
                                  : "站内精准检索"}
                              </span>
                            </div>
                            <p className="mt-0.5 text-[11px] text-[#6E6E73]">
                              {res.reason}
                            </p>
                          </div>

                          <a
                            href={res.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={ensureTimerStarted}
                            className="inline-flex shrink-0 items-center justify-center gap-1 rounded-full bg-[#0071E3] px-3.5 py-1.5 text-xs font-medium text-white shadow-2xs transition hover:bg-[#0077ED]"
                          >
                            <span>
                              {res.sourceType === "grounded_verified"
                                ? "直达播放"
                                : "点击直达"}
                            </span>
                            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </a>
                        </li>
                      );
                    })}
                  </ul>
                </div>

                {/* Saved End-of-Lesson AI Study Report Document (Attached Inside Completed Course) */}
                {savedReport && (
                  <div className="rounded-2xl border border-[#A7F3D0] bg-[#ECFDF5]/60 p-4.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <FileText className="h-4 w-4 text-[#047857]" aria-hidden="true" />
                        <div>
                          <h4 className="text-sm font-semibold text-[#065F46]">
                            📄 {savedReport.title}
                          </h4>
                          <p className="text-[11px] text-[#047857]">
                            已结课归档文档 · {savedReport.modelUsed} ·{" "}
                            {formatTimeShort(savedReport.generatedAt)}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenAiWorkspace("notes")}
                        className="rounded-full bg-[#047857] px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-[#065F46]"
                      >
                        打开完整学习报告文档
                      </button>
                    </div>
                    <p className="mt-2.5 line-clamp-3 whitespace-pre-wrap text-xs leading-relaxed text-[#065F46]/90">
                      {savedReport.markdown}
                    </p>
                  </div>
                )}

                {/* Grounding Queries Trace (if live) */}
                {pack.searchQueries && pack.searchQueries.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#6E6E73]">
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    <span>本次 Google Search 检索词：</span>
                    {pack.searchQueries.map((q, i) => (
                      <span
                        key={i}
                        className="rounded-full bg-[#F2F2F7] px-2.5 py-0.5 text-[#424245]"
                      >
                        {q}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* RIGHT COLUMN (5 cols): Core Concept Insights + Practice Checklist + AI Workspace Entry */}
              <div className="space-y-4 lg:col-span-5">
                {/* Core Concept Insights */}
                <div className="hig-hairline rounded-2xl bg-[#FAFAFC] p-4.5">
                  <h4 className="flex items-center gap-1.5 text-sm font-semibold tracking-[-0.01em] text-[#1D1D1F]">
                    <Pin className="h-4 w-4 text-[#E11D48]" aria-hidden="true" />
                    <span>
                      {isSpecial
                        ? "活动要点与准备清单"
                        : "Gemini 检索核心考点 (Core Concept Insights)"}
                    </span>
                  </h4>
                  <ul className="mt-2.5 space-y-2 text-xs leading-relaxed text-[#3A3A3C]">
                    {summaryLines.map((line, i) => (
                      <li key={i} className="flex items-start gap-2.5">
                        <span
                          className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#0071E3]"
                          aria-hidden="true"
                        />
                        <span>{line}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Practice Checklist */}
                <div className="hig-card p-4.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="flex items-center gap-1.5 text-sm font-semibold tracking-[-0.01em] text-[#1D1D1F]">
                      <CheckCircle2
                        className="h-4 w-4 text-[#16A34A]"
                        aria-hidden="true"
                      />
                      <span>本节自测打卡任务</span>
                    </h4>
                    <button
                      type="button"
                      onClick={() => onToggleComplete(event.id)}
                      className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                        event.completed
                          ? "bg-[#ECFDF5] text-[#047857]"
                          : "bg-[#F5F5F7] text-[#424245] hover:bg-[#E5E5EA]"
                      }`}
                    >
                      {event.completed ? "✓ 本节已完成打卡" : "标记本节已完成"}
                    </button>
                  </div>

                  <ul className="mt-3 space-y-1.5">
                    {pack.practiceChecklist.map((item, idx) => {
                      const checked = Boolean(checkedItems[idx]);
                      return (
                        <li key={idx}>
                          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl px-2.5 py-2 text-xs transition hover:bg-[#F5F5F7]">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => onToggleChecklistItem(idx)}
                              className="mt-0.5 h-4 w-4 rounded border-[#C7C7CC] text-[#0071E3] focus:ring-[#0071E3]"
                            />
                            <span
                              className={
                                checked
                                  ? "text-[#86868B] line-through"
                                  : "text-[#1D1D1F]"
                              }
                            >
                              {item}
                            </span>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                </div>

                {/* Compact Entry Card to Dedicated AI Workspace */}
                <div className="hig-card space-y-3 bg-gradient-to-br from-[#F5FAFF] via-white to-[#F5FAFF] p-4.5">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-b from-[#0A84FF] to-[#0071E3] text-white shadow-xs">
                      <Sparkles className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div>
                      <h4 className="text-sm font-semibold tracking-[-0.01em] text-[#1D1D1F]">
                        本节专属 AI 智学空间
                      </h4>
                      <p className="mt-0.5 text-[11px] text-[#6E6E73]">
                        AI 讲课 · 结课报告 · 针对性出题 · 错题解析 · 连接中心
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenAiWorkspace("tutor")}
                      className="hig-pill-primary inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold"
                    >
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>进入 AI 讲课</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenAiWorkspace("quiz")}
                      className="hig-hairline inline-flex items-center gap-1 rounded-full bg-white px-3 py-2 text-xs font-medium text-[#1D1D1F] transition hover:bg-[#F5F5F7]"
                    >
                      <span>针对性出题</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenAiWorkspace("notes")}
                      className="hig-hairline inline-flex items-center gap-1 rounded-full bg-white px-3 py-2 text-xs font-medium text-[#0071E3] transition hover:bg-[#F0F7FF]"
                    >
                      <span>错题 & 报告</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenAiWorkspace("connect")}
                      className="hig-hairline inline-flex items-center gap-1 rounded-full bg-white px-3 py-2 text-xs font-medium text-[#515154] transition hover:bg-[#F5F5F7] hover:text-[#1D1D1F]"
                    >
                      <span>连接中心</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Footer Metadata Bar */}
      <footer className="hig-hairline-t flex flex-wrap items-center justify-between gap-2 bg-[#FAFAFC]/80 px-6 py-3 text-[11px] text-[#86868B]">
        <span>
          检索机制：
          {isSpecial
            ? "特殊活动专属入口"
            : pack?.modelUsed === "offline-fallback"
            ? "离线站内精准检索降级（未调用 Gemini）"
            : `${pack?.modelUsed || "gemini-helium"}（Google Search Grounding）`}
        </span>
        <span>
          {pack
            ? `缓存状态：${formatTimeShort(pack.fetchedAt)} 生成（24h 本地有效）`
            : "等待检索"}
        </span>
      </footer>
    </section>
  );
}
