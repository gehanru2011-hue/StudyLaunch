import { Brain, CheckCircle2, RotateCcw, Sparkles } from "lucide-react";
import type { DigestReviewItem } from "../utils/spacedRepetition.js";
import type { StudyEvent } from "../types/study.js";
import { getEventVisual } from "../utils/subjectMeta.js";

interface DigestReviewPanelProps {
  selectedDate: string;
  queue: DigestReviewItem[];
  onRateSm2: (eventId: string, quality: 0 | 2 | 4 | 5) => void;
  onSelectEvent: (event: StudyEvent) => void;
}

const QUALITY_BUTTONS: Array<{
  quality: 0 | 2 | 4 | 5;
  label: string;
  hint: string;
  className: string;
}> = [
  {
    quality: 0,
    label: "忘记",
    hint: "明天重测",
    className: "border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C] hover:bg-[#FEE2E2]",
  },
  {
    quality: 2,
    label: "模糊",
    hint: "1天后复盘",
    className: "border-[#FDE68A] bg-[#FFFBEB] text-[#B45309] hover:bg-[#FEF3C7]",
  },
  {
    quality: 4,
    label: "掌握",
    hint: "拉长间隔",
    className: "border-[#BFDBFE] bg-[#EFF6FF] text-[#1D4ED8] hover:bg-[#DBEAFE]",
  },
  {
    quality: 5,
    label: "精通",
    hint: "深度巩固",
    className: "border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D] hover:bg-[#DCFCE7]",
  },
];

export function DigestReviewPanel({
  selectedDate,
  queue,
  onRateSm2,
  onSelectEvent,
}: DigestReviewPanelProps) {
  return (
    <section
      aria-label="SM-2 消化日间隔重复复盘队列"
      className="hig-panel p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#ECFDF5] text-[#047857]">
            <Brain className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-[#1D1D1F]">
              消化日 · SM-2 间隔重复与错题复盘队列
            </h3>
            <p className="text-[11px] text-[#6E6E73]">
              自动收录「取消打卡」「自测清单有漏项」与「遗忘曲线到期」课程（截至 {selectedDate}）
            </p>
          </div>
        </div>
        <span className="rounded-full bg-[#F5F5F7] px-2.5 py-1 text-xs font-semibold text-[#1D1D1F]">
          待复盘 {queue.length} 项
        </span>
      </div>

      {queue.length === 0 ? (
        <div className="mt-4 flex items-center gap-2.5 rounded-xl bg-[#F0FDF4] px-4 py-3 text-xs text-[#15803D]">
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            太棒了！截至 {selectedDate} 暂无未清零的错题或到期 SM-2 复习项。
          </span>
        </div>
      ) : (
        <div className="mt-4 space-y-2.5">
          {queue.slice(0, 8).map((item) => {
            const vis = getEventVisual(item.event);
            return (
              <div
                key={item.event.id}
                className="hig-hairline flex flex-col gap-2.5 rounded-xl bg-[#FAFAFC] p-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-medium ${vis.badgeBg} ${vis.badgeText}`}
                    >
                      {vis.emoji} {vis.label}
                    </span>
                    <span className="rounded-full bg-[#FFF7ED] px-2 py-0.5 text-[10px] font-semibold text-[#C2410C]">
                      {item.reasonLabel}
                    </span>
                    <span className="text-[10px] tabular-nums text-[#86868B]">
                      原计划 {item.event.date}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSelectEvent(item.event)}
                    className="mt-1.5 block text-left text-xs font-semibold text-[#1D1D1F] transition hover:text-[#0071E3]"
                  >
                    {item.event.title}
                  </button>
                  {item.card && (
                    <div className="mt-1 flex items-center gap-2 text-[10px] text-[#6E6E73]">
                      <RotateCcw className="h-3 w-3" aria-hidden="true" />
                      <span>
                        已复习 {item.card.repetitions} 次 · 记忆因子 EF {item.card.easiness} · 下次复习 {item.card.nextReviewDate}
                      </span>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {QUALITY_BUTTONS.map((btn) => (
                    <button
                      key={btn.quality}
                      type="button"
                      title={btn.hint}
                      onClick={() => onRateSm2(item.event.id, btn.quality)}
                      className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition ${btn.className}`}
                    >
                      {btn.label}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}

          {queue.length > 8 && (
            <p className="flex items-center gap-1 text-[11px] text-[#6E6E73]">
              <Sparkles className="h-3 w-3 text-[#0071E3]" aria-hidden="true" />
              还有 {queue.length - 8} 项待复盘，完成上方项目后将自动顺次补入。
            </p>
          )}
        </div>
      )}
    </section>
  );
}
