import { useEffect, useRef, useState } from "react";
import {
  BookOpen,
  CheckCircle2,
  ClipboardCopy,
  Download,
  FileText,
  HelpCircle,
  ImagePlus,
  NotebookPen,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { GeminiLearningPack, StudyEvent } from "../types/study.js";
import {
  AiTutorBridgePanel,
  type GptBridgeConfig,
} from "./AiTutorBridgePanel.js";
import { AiQuizZonePanel } from "./AiQuizZonePanel.js";

export interface LessonNoteItem {
  id: string;
  kind: "note" | "doubt";
  text: string;
  imageDataUrl?: string;
  createdAt: string;
  aiExplanation?: string;
  aiModel?: string;
  explainedAt?: string;
}

export interface StoredLessonReport {
  title: string;
  markdown: string;
  modelUsed: string;
  source: "chatgpt-plan" | "openai-compatible";
  generatedAt: string;
}

export type AiWorkspaceTab = "tutor" | "quiz" | "notes";

interface AiWorkspaceModalProps {
  open: boolean;
  initialTab?: AiWorkspaceTab;
  event: StudyEvent;
  pack: GeminiLearningPack | null;
  checkedItems: boolean[];
  gptConfig: GptBridgeConfig;
  hasServerOpenAiKey: boolean;
  savedReport: StoredLessonReport | null;
  onClose: () => void;
  onStartOpenRouterOAuth: () => Promise<void>;
  onOpenSettings: () => void;
  onDisconnectGpt: () => void;
  onSaveLessonReport: (eventId: string, report: StoredLessonReport) => void;
  onMarkCourseCompleted: (eventId: string) => void;
}

async function compressPastedImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("读取图片失败"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("解析图片失败"));
      img.onload = () => {
        const maxSide = 1024;
        let { width, height } = img;
        if (width > maxSide || height > maxSide) {
          if (width >= height) {
            height = Math.round((height * maxSide) / width);
            width = maxSide;
          } else {
            width = Math.round((width * maxSide) / height);
            height = maxSide;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("浏览器不支持图片压缩"));
          return;
        }
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", 0.76));
      };
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
}

function getNotesStorageKey(eventId: string): string {
  return `studylaunch_lesson_notes_v1_${eventId}`;
}

export function AiWorkspaceModal({
  open,
  initialTab = "tutor",
  event,
  pack,
  checkedItems,
  gptConfig,
  hasServerOpenAiKey,
  savedReport,
  onClose,
  onStartOpenRouterOAuth,
  onOpenSettings,
  onDisconnectGpt,
  onSaveLessonReport,
  onMarkCourseCompleted,
}: AiWorkspaceModalProps) {
  const [activeTab, setActiveTab] = useState<AiWorkspaceTab>(initialTab);
  const [notes, setNotes] = useState<LessonNoteItem[]>([]);
  const [noteKind, setNoteKind] = useState<"note" | "doubt">("doubt");
  const [noteText, setNoteText] = useState("");
  const [pendingImage, setPendingImage] = useState<string | null>(null);
  const [generatingReport, setGeneratingReport] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);
  const [explainingNoteId, setExplainingNoteId] = useState<string | null>(null);
  const [doubtError, setDoubtError] = useState<string | null>(null);
  const [copiedReport, setCopiedReport] = useState(false);
  const imgInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
    }
  }, [open, initialTab]);

  // Load persisted notes for current course
  useEffect(() => {
    try {
      const raw = localStorage.getItem(getNotesStorageKey(event.id));
      const parsed = raw ? (JSON.parse(raw) as LessonNoteItem[]) : [];
      setNotes(Array.isArray(parsed) ? parsed : []);
    } catch {
      setNotes([]);
    }
    setReportError(null);
    setDoubtError(null);
  }, [event.id]);

  const persistNotes = (next: LessonNoteItem[]) => {
    setNotes(next);
    try {
      localStorage.setItem(getNotesStorageKey(event.id), JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  };

  const handleExplainDoubt = async (
    targetNote: LessonNoteItem,
    currentList: LessonNoteItem[]
  ) => {
    setExplainingNoteId(targetNote.id);
    setDoubtError(null);
    try {
      const resp = await fetch("/api/ai/explain-doubt", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          courseTitle: event.title,
          subject: event.subject,
          description: event.description,
          topicSummary: pack?.topicSummary || "",
          doubtText: targetNote.text,
          imageDataUrl: targetNote.imageDataUrl,
          provider: gptConfig.provider,
          apiKey: gptConfig.apiKey,
          baseUrl: gptConfig.baseUrl,
          model: gptConfig.model,
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        result?: { explanation: string; modelUsed: string; explainedAt: string };
        error?: string;
      };
      if (!resp.ok || !data.ok || !data.result) {
        throw new Error(data.error || "AI 详细讲解失败，请先连接 AI 端口。");
      }
      const updated = currentList.map((n) =>
        n.id === targetNote.id
          ? {
              ...n,
              aiExplanation: data.result!.explanation,
              aiModel: data.result!.modelUsed,
              explainedAt: data.result!.explainedAt,
            }
          : n
      );
      persistNotes(updated);
    } catch (err) {
      setDoubtError(err instanceof Error ? err.message : "AI 详细讲解失败");
    } finally {
      setExplainingNoteId(null);
    }
  };

  const handleAddNote = (triggerAiExplain = false) => {
    if (!noteText.trim() && !pendingImage) return;
    const item: LessonNoteItem = {
      id: `note_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      kind: noteKind,
      text: noteText.trim(),
      ...(pendingImage ? { imageDataUrl: pendingImage } : {}),
      createdAt: new Date().toISOString(),
    };
    const nextList = [item, ...notes];
    persistNotes(nextList);
    setNoteText("");
    setPendingImage(null);
    if (triggerAiExplain) {
      void handleExplainDoubt(item, nextList);
    }
  };

  const handlePaste = async (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (item.type.startsWith("image/")) {
        e.preventDefault();
        const file = item.getAsFile();
        if (file) {
          try {
            const compressed = await compressPastedImage(file);
            setPendingImage(compressed);
          } catch {
            // ignore
          }
        }
        break;
      }
    }
  };

  const handleFinishLessonAndGenerateReport = async () => {
    setGeneratingReport(true);
    setReportError(null);
    try {
      const checklistCompleted: string[] = [];
      const checklistPending: string[] = [];
      (pack?.practiceChecklist || []).forEach((item, idx) => {
        if (checkedItems[idx]) checklistCompleted.push(item);
        else checklistPending.push(item);
      });

      const resp = await fetch("/api/ai/lesson-report", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          courseTitle: event.title,
          subject: event.subject,
          description: event.description,
          topicSummary: pack?.topicSummary || "",
          checklistCompleted,
          checklistPending,
          notes,
          provider: gptConfig.provider,
          apiKey: gptConfig.apiKey,
          baseUrl: gptConfig.baseUrl,
          model: gptConfig.model,
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        report?: StoredLessonReport;
        error?: string;
      };
      if (!resp.ok || !data.ok || !data.report) {
        throw new Error(data.error || "生成结课学习报告失败，请先连接 AI 端口。");
      }
      onSaveLessonReport(event.id, data.report);
      if (!event.completed) {
        onMarkCourseCompleted(event.id);
      }
    } catch (err) {
      setReportError(err instanceof Error ? err.message : "生成结课学习报告失败");
    } finally {
      setGeneratingReport(false);
    }
  };

  const handleCopyReport = async () => {
    if (!savedReport) return;
    await navigator.clipboard.writeText(savedReport.markdown);
    setCopiedReport(true);
    window.setTimeout(() => setCopiedReport(false), 2000);
  };

  const handleDownloadReport = () => {
    if (!savedReport) return;
    const blob = new Blob([savedReport.markdown], {
      type: "text/markdown;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${event.title.replace(/[\\/:*?"<>|]/g, "_")}_结课学习报告.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="StudyLaunch AI 专区"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3 backdrop-blur-md sm:p-5"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="hig-panel flex h-[90vh] w-full max-w-5xl flex-col overflow-hidden bg-[#F5F5F7]/95 shadow-2xl"
      >
        {/* Top Modal Header */}
        <div className="hig-glass hig-hairline-b flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-b from-[#0A84FF] to-[#0071E3] text-white shadow-xs">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-semibold tracking-[-0.015em] text-[#1D1D1F]">
                AI 专区 · {event.title}
              </h2>
              <p className="text-[11px] text-[#6E6E73]">
                集中管理 AI 端口连接、讲课答疑、针对性出题与结课学习报告文档
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Apple Segmented Control Tabs */}
            <div className="hig-segmented" role="tablist" aria-label="AI 专区功能切换">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "tutor"}
                onClick={() => setActiveTab("tutor")}
                className="hig-segmented-item inline-flex items-center gap-1"
              >
                <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                <span>AI 讲课与连接</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "quiz"}
                onClick={() => setActiveTab("quiz")}
                className="hig-segmented-item inline-flex items-center gap-1"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>针对性出题</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "notes"}
                onClick={() => setActiveTab("notes")}
                className="hig-segmented-item inline-flex items-center gap-1"
              >
                <NotebookPen className="h-3.5 w-3.5" aria-hidden="true" />
                <span>笔记与结课报告</span>
                {savedReport && (
                  <span className="ml-0.5 h-2 w-2 rounded-full bg-[#10B981]" />
                )}
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="关闭 AI 专区"
              className="hig-hairline flex h-9 w-9 items-center justify-center rounded-full bg-white text-[#515154] transition hover:bg-[#F5F5F7] hover:text-[#1D1D1F]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Scrollable Workspace Body */}
        <div className="hig-scroll flex-1 overflow-y-auto p-5">
          {activeTab === "tutor" && (
            <AiTutorBridgePanel
              event={event}
              pack={pack}
              checkedItems={checkedItems}
              gptConfig={gptConfig}
              hasServerOpenAiKey={hasServerOpenAiKey}
              onStartOpenRouterOAuth={onStartOpenRouterOAuth}
              onOpenSettings={onOpenSettings}
              onDisconnectGpt={onDisconnectGpt}
            />
          )}

          {activeTab === "quiz" && (
            <AiQuizZonePanel
              event={event}
              pack={pack}
              gptConfig={gptConfig}
              onGoConnectAi={() => setActiveTab("tutor")}
            />
          )}

          {activeTab === "notes" && (
            <div className="space-y-4">
              {/* Note / Screenshot / Doubt Capture Box */}
              <div className="hig-card p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-[#1D1D1F]">
                      📝 课堂笔记与「不懂的点」收集区
                    </h3>
                    <p className="mt-0.5 text-[11px] text-[#6E6E73]">
                      支持直接按 <kbd className="rounded bg-[#F2F2F7] px-1.5 py-0.5 font-mono text-[10px]">Ctrl+V</kbd> / <kbd className="rounded bg-[#F2F2F7] px-1.5 py-0.5 font-mono text-[10px]">⌘V</kbd> 粘贴截图、上传图片或输入文字；结课时一键交给 AI 生成专属学习报告文档。
                    </p>
                  </div>
                  <div className="hig-segmented">
                    <button
                      type="button"
                      aria-selected={noteKind === "doubt"}
                      onClick={() => setNoteKind("doubt")}
                      className="hig-segmented-item inline-flex items-center gap-1"
                    >
                      <HelpCircle className="h-3.5 w-3.5 text-[#D97706]" aria-hidden="true" />
                      <span>不懂的点</span>
                    </button>
                    <button
                      type="button"
                      aria-selected={noteKind === "note"}
                      onClick={() => setNoteKind("note")}
                      className="hig-segmented-item inline-flex items-center gap-1"
                    >
                      <NotebookPen className="h-3.5 w-3.5 text-[#0071E3]" aria-hidden="true" />
                      <span>课堂笔记</span>
                    </button>
                  </div>
                </div>

                <div className="mt-3 space-y-2.5">
                  <textarea
                    rows={3}
                    value={noteText}
                    onChange={(e) => setNoteText(e.target.value)}
                    onPaste={(e) => void handlePaste(e)}
                    placeholder={
                      noteKind === "doubt"
                        ? "记录听不懂的推导步骤、概念疑问，或直接 Ctrl+V 粘贴网课截图..."
                        : "记录本节关键公式、老师强调的解题技巧，或直接 Ctrl+V 粘贴板书截图..."
                    }
                    className="hig-hairline w-full rounded-2xl bg-[#FAFAFC] p-3.5 text-xs leading-relaxed text-[#1D1D1F] placeholder:text-[#86868B] focus:border-[#0071E3] focus:bg-white focus:outline-none"
                  />

                  {pendingImage && (
                    <div className="relative inline-block">
                      <img
                        src={pendingImage}
                        alt="待添加的截图"
                        className="h-24 rounded-xl border border-[#E5E5EA] object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => setPendingImage(null)}
                        aria-label="移除待添加截图"
                        className="absolute -top-2 -right-2 flex h-6 w-6 items-center justify-center rounded-full bg-[#1D1D1F] text-white shadow-sm"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <input
                        ref={imgInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            const compressed = await compressPastedImage(file);
                            setPendingImage(compressed);
                            e.target.value = "";
                          }
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => imgInputRef.current?.click()}
                        className="hig-hairline inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-xs font-medium text-[#1D1D1F] transition hover:bg-[#F5F5F7]"
                      >
                        <ImagePlus className="h-3.5 w-3.5 text-[#0071E3]" aria-hidden="true" />
                        <span>上传截图 / 图片</span>
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {noteKind === "doubt" && (
                        <button
                          type="button"
                          disabled={
                            (!noteText.trim() && !pendingImage) ||
                            Boolean(explainingNoteId)
                          }
                          onClick={() => handleAddNote(true)}
                          className="hig-pill-primary inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold disabled:opacity-40"
                        >
                          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>记住并让 AI 详细讲解</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={!noteText.trim() && !pendingImage}
                        onClick={() => handleAddNote(false)}
                        className="rounded-full bg-[#1D1D1F] px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-[#3A3A3C] disabled:opacity-40"
                      >
                        {noteKind === "doubt"
                          ? `仅保存 (${notes.length})`
                          : `添加到本节笔记 (${notes.length})`}
                      </button>
                    </div>
                  </div>
                </div>

                {doubtError && (
                  <div
                    role="alert"
                    className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]"
                  >
                    <span>{doubtError}</span>
                    {doubtError.includes("AI 端口") && (
                      <button
                        type="button"
                        onClick={() => setActiveTab("tutor")}
                        className="shrink-0 rounded-full bg-[#0071E3] px-3 py-1 text-[11px] font-semibold text-white"
                      >
                        前往连接 AI 端口
                      </button>
                    )}
                  </div>
                )}

                {/* Saved Notes List */}
                {notes.length > 0 && (
                  <div className="mt-4 space-y-2.5 border-t border-[#F2F2F7] pt-3.5">
                    {notes.map((n) => {
                      const isExplaining = explainingNoteId === n.id;
                      return (
                        <div
                          key={n.id}
                          className="hig-hairline rounded-2xl bg-[#FAFAFC] p-3.5 text-xs"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0 flex-1 space-y-1.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                    n.kind === "doubt"
                                      ? "bg-[#FEF3C7] text-[#92400E]"
                                      : "bg-[#F0F7FF] text-[#005BB5]"
                                  }`}
                                >
                                  {n.kind === "doubt" ? "❓ 不懂的点" : "📝 课堂笔记"}
                                </span>
                                <span className="text-[10px] text-[#86868B]">
                                  {new Date(n.createdAt).toLocaleTimeString("zh-CN", {
                                    hour12: false,
                                  })}
                                </span>
                              </div>
                              {n.text && (
                                <p className="whitespace-pre-wrap leading-relaxed text-[#1D1D1F]">
                                  {n.text}
                                </p>
                              )}
                              {n.imageDataUrl && (
                                <img
                                  src={n.imageDataUrl}
                                  alt="课堂笔记截图"
                                  className="max-h-44 rounded-lg border border-[#E5E5EA] object-contain"
                                />
                              )}
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                disabled={isExplaining}
                                onClick={() => void handleExplainDoubt(n, notes)}
                                className="inline-flex items-center gap-1 rounded-full bg-[#F0F7FF] px-2.5 py-1 text-[11px] font-semibold text-[#0071E3] transition hover:bg-[#E1F0FF] disabled:opacity-50"
                              >
                                <RefreshCw
                                  className={`h-3 w-3 ${isExplaining ? "animate-spin" : ""}`}
                                  aria-hidden="true"
                                />
                                <span>
                                  {isExplaining
                                    ? "AI 讲解中..."
                                    : n.aiExplanation
                                    ? "重新讲解"
                                    : "AI 详细讲解"}
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  persistNotes(notes.filter((x) => x.id !== n.id))
                                }
                                aria-label="删除此条笔记"
                                className="rounded-lg p-1.5 text-[#86868B] transition hover:bg-[#FEF2F2] hover:text-[#DC2626]"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </div>

                          {/* Fused-Prompt AI Detailed Explanation */}
                          {n.aiExplanation && (
                            <div className="mt-3 rounded-xl border border-[#0071E3]/15 bg-white p-3.5">
                              <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold text-[#0071E3]">
                                <span className="inline-flex items-center gap-1">
                                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>StudyLaunch 内置名师融合提示词 · 深度讲解</span>
                                </span>
                                {n.aiModel && (
                                  <span className="font-normal text-[#86868B]">
                                    {n.aiModel}
                                  </span>
                                )}
                              </div>
                              <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-[#1D1D1F]">
                                {n.aiExplanation}
                              </pre>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Finish Lesson & Generate AI Study Report CTA */}
              <div className="rounded-2xl border border-[#0071E3]/20 bg-gradient-to-b from-[#F5FAFF] to-[#EBF4FF] p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="flex items-center gap-1.5 text-sm font-semibold text-[#1D1D1F]">
                      <CheckCircle2 className="h-4 w-4 text-[#0071E3]" aria-hidden="true" />
                      <span>完成结课 · 生成本节 AI 学习报告文档</span>
                    </h3>
                    <p className="mt-1 text-xs text-[#515154]">
                      AI 将综合你的 {notes.length} 条笔记/截图与本节考点生成专属 Markdown 结课文档，自动归档在本课程卡片内并完成打卡。
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={generatingReport}
                    onClick={() => void handleFinishLessonAndGenerateReport()}
                    className="hig-pill-primary inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-xs font-semibold disabled:opacity-60"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${generatingReport ? "animate-spin" : ""}`}
                      aria-hidden="true"
                    />
                    <span>
                      {generatingReport
                        ? "AI 正在整理结课报告..."
                        : savedReport
                        ? "重新生成结课报告"
                        : "完成结课并生成学习报告"}
                    </span>
                  </button>
                </div>

                {reportError && (
                  <div
                    role="alert"
                    className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]"
                  >
                    <span>{reportError}</span>
                    {reportError.includes("AI 端口") && (
                      <button
                        type="button"
                        onClick={() => setActiveTab("tutor")}
                        className="shrink-0 rounded-full bg-[#0071E3] px-3 py-1 text-[11px] font-semibold text-white"
                      >
                        前往连接 AI 端口
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Saved Course Report Document Viewer */}
              {savedReport && (
                <div className="hig-card p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F2F2F7] pb-3">
                    <div className="flex items-center gap-2">
                      <FileText className="h-4 w-4 text-[#047857]" aria-hidden="true" />
                      <div>
                        <h4 className="text-sm font-semibold text-[#1D1D1F]">
                          {savedReport.title}
                        </h4>
                        <p className="text-[11px] text-[#6E6E73]">
                          已归档至本课程 · 模型：{savedReport.modelUsed} ·{" "}
                          {new Date(savedReport.generatedAt).toLocaleString("zh-CN", {
                            hour12: false,
                          })}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleCopyReport()}
                        className="hig-hairline inline-flex items-center gap-1 rounded-full bg-white px-3 py-1.5 text-xs font-medium text-[#1D1D1F] hover:bg-[#F5F5F7]"
                      >
                        <ClipboardCopy className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{copiedReport ? "已复制" : "复制文档"}</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadReport}
                        className="hig-hairline inline-flex items-center gap-1 rounded-full bg-white px-3 py-1.5 text-xs font-medium text-[#0071E3] hover:bg-[#F0F7FF]"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>导出 .md</span>
                      </button>
                    </div>
                  </div>
                  <pre className="mt-3.5 whitespace-pre-wrap font-sans text-xs leading-relaxed text-[#1D1D1F]">
                    {savedReport.markdown}
                  </pre>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
