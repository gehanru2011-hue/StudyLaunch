import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp,
  BookOpen,
  Bot,
  CheckCircle2,
  ClipboardCopy,
  Download,
  FileText,
  HelpCircle,
  ImagePlus,
  Loader2,
  NotebookPen,
  Plug,
  RefreshCw,
  Sparkles,
  Trash2,
  User as UserIcon,
  X,
} from "lucide-react";
import type { GeminiLearningPack, StudyEvent } from "../types/study.js";
import type { GptBridgeConfig } from "./AiTutorBridgePanel.js";
import {
  AiQuizZonePanel,
  type LearnerProfilePayload,
} from "./AiQuizZonePanel.js";
import {
  AiConnectionHubPanel,
  type ChatGptPlanClientStatus,
  type ChatGptPlanModelItem,
} from "./AiConnectionHubPanel.js";
import {
  buildCourseTutorPrompt,
  TUTOR_STYLES,
  type TutorStyle,
} from "../utils/tutorPrompt.js";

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

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  model?: string;
  imageDataUrls?: string[];
}

export type AiWorkspaceTab = "tutor" | "quiz" | "notes" | "connect";

interface AiWorkspaceModalProps {
  open: boolean;
  initialTab?: AiWorkspaceTab;
  event: StudyEvent;
  pack: GeminiLearningPack | null;
  checkedItems: boolean[];
  gptConfig: GptBridgeConfig;
  hasServerOpenAiKey: boolean;
  hasServerGeminiKey?: boolean;
  sessionGeminiKey?: string;
  onSaveSessionGeminiKey?: (key: string) => void;
  savedReport: StoredLessonReport | null;
  syncedNotes?: LessonNoteItem[];
  onSaveLessonNotes?: (eventId: string, notes: LessonNoteItem[]) => void;
  studentName?: string;
  onClose: () => void;
  onSaveGptConfig: (config: GptBridgeConfig) => void;
  onStartOpenRouterOAuth: () => Promise<void>;
  onOpenSettings: () => void;
  onOpenScheduleBuilder?: () => void;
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

function buildPersonalizedSystemPrompt(
  event: StudyEvent,
  profile: LearnerProfilePayload
): string {
  const blocks: string[] = [
    `你是 StudyLaunch 内置的中国重点高中${event.subject}金牌一对一 AI 导师，正在站内主对话框为学生辅导《${event.title}》。`,
    `严格遵守事实准确性，绝不编造教材页码与公式；回复清晰、分步、有互动感。`,
    `=== StudyLaunch 个性化学习档案（系统自动标注，必须参考）===`,
  ];
  if (profile.studentName) {
    blocks.push(`- 学生：${profile.studentName}`);
  }
  if (profile.pastDoubts && profile.pastDoubts.length > 0) {
    blocks.push(
      `【标注·用户曾经有疑问的点（高优先级突破）】\n` +
        profile.pastDoubts.map((d, i) => `  ${i + 1}. [曾有疑问] ${d}`).join("\n")
    );
  }
  if (profile.unmasteredItems && profile.unmasteredItems.length > 0) {
    blocks.push(
      `【标注·用户尚未掌握的自测薄弱项】\n` +
        profile.unmasteredItems.map((u, i) => `  ${i + 1}. [待掌握] ${u}`).join("\n")
    );
  }
  if (profile.masteredItems && profile.masteredItems.length > 0) {
    blocks.push(
      `【标注·用户已经掌握的点（可直接作为类比跳板，避免啰嗦重复）】\n` +
        profile.masteredItems.map((m, i) => `  ${i + 1}. [已掌握] ${m}`).join("\n")
    );
  }
  if (profile.personalNotes && profile.personalNotes.length > 0) {
    blocks.push(
      `【标注·用户亲手记录的课堂笔记】\n` +
        profile.personalNotes.map((n, i) => `  ${i + 1}. [个人笔记] ${n}`).join("\n")
    );
  }
  return blocks.join("\n");
}

export function AiWorkspaceModal({
  open,
  initialTab = "tutor",
  event,
  pack,
  checkedItems,
  gptConfig,
  hasServerOpenAiKey,
  hasServerGeminiKey,
  sessionGeminiKey,
  onSaveSessionGeminiKey,
  savedReport,
  syncedNotes,
  onSaveLessonNotes,
  studentName,
  onClose,
  onSaveGptConfig,
  onStartOpenRouterOAuth,
  onOpenScheduleBuilder,
  onDisconnectGpt,
  onSaveLessonReport,
  onMarkCourseCompleted,
}: AiWorkspaceModalProps) {
  const [activeTab, setActiveTab] = useState<AiWorkspaceTab>(initialTab);

  // Unified AI Connection State (shared across Tutor, Quiz, Doubt Explain, Report, and Connection Hub)
  const [planStatus, setPlanStatus] = useState<ChatGptPlanClientStatus>({
    state: "disconnected",
    usageSettingsUrl: "https://chatgpt.com/settings/usage",
  });
  const [planModels, setPlanModels] = useState<ChatGptPlanModelItem[]>([]);
  const [selectedPlanModel, setSelectedPlanModel] = useState<string>("");

  // Codex-style Tutor Chat State (with SSE streaming + multimodal vision)
  const [tutorStyle, setTutorStyle] = useState<TutorStyle>("feynman");
  const [chatByEvent, setChatByEvent] = useState<Record<string, ChatMessage[]>>({});
  const [draft, setDraft] = useState("");
  const [chatPendingImage, setChatPendingImage] = useState<string | null>(null);
  const chatFileInputRef = useRef<HTMLInputElement>(null);
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);

  // Notes, Doubts & End-of-Lesson Report State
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
      // Refresh ChatGPT Plan connection status whenever opening AI Workspace
      fetch("/api/chatgpt-plan/status")
        .then((r) => (r.ok ? r.json() : null))
        .then((data: ChatGptPlanClientStatus | null) => {
          if (!data) return;
          setPlanStatus(data);
          if (data.models && data.models.length > 0) {
            setPlanModels(data.models);
            setSelectedPlanModel((prev) => prev || data.models![0].id);
          }
        })
        .catch(() => {});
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
    setChatError(null);
  }, [event.id]);

  const messages = chatByEvent[event.id] || [];

  useEffect(() => {
    if (activeTab === "tutor") {
      chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages.length, sending, activeTab]);

  const isChatGptPlanConnected = planStatus.state === "connected";
  const isApiKeyReady = Boolean(
    gptConfig.apiKey ||
      hasServerOpenAiKey ||
      gptConfig.provider === "ollama" ||
      (gptConfig.baseUrl || "").includes("11434")
  );
  const isAiConnected = isChatGptPlanConnected || isApiKeyReady;

  // Build structured, clearly-annotated Learner Profile Context for all AI features
  const learnerProfile = useMemo<LearnerProfilePayload>(() => {
    const masteredItems: string[] = [];
    const unmasteredItems: string[] = [];
    (pack?.practiceChecklist || []).forEach((item, idx) => {
      if (checkedItems[idx]) masteredItems.push(item);
      else unmasteredItems.push(item);
    });
    const pastDoubts = notes
      .filter((n) => n.kind === "doubt" && n.text.trim())
      .map((n) => n.text.trim());
    const personalNotes = notes
      .filter((n) => n.kind === "note" && n.text.trim())
      .map((n) => n.text.trim());

    return {
      studentName: studentName && studentName !== "默认学生" ? studentName : undefined,
      masteredItems,
      unmasteredItems,
      pastDoubts,
      personalNotes,
      pastReportSummary: savedReport?.markdown?.slice(0, 300),
    };
  }, [pack, checkedItems, notes, studentName, savedReport]);

  const tutorPrompt = useMemo(
    () => buildCourseTutorPrompt(event, pack, checkedItems, tutorStyle),
    [event, pack, checkedItems, tutorStyle]
  );

  // Hydrate notes from cross-device syncedNotes when available
  useEffect(() => {
    if (syncedNotes && syncedNotes.length > 0) {
      setNotes(syncedNotes);
    }
  }, [syncedNotes]);

  const persistNotes = (next: LessonNoteItem[]) => {
    setNotes(next);
    try {
      localStorage.setItem(getNotesStorageKey(event.id), JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
    onSaveLessonNotes?.(event.id, next);
  };

  // Send chat message inside Codex-style AI Tutor (SSE live streaming + multimodal vision)
  const sendMessageToTutor = async (
    userContent: string,
    displayLabel?: string,
    attachedImages?: string[]
  ) => {
    const trimmed = userContent.trim();
    const imagesToSend =
      attachedImages && attachedImages.length > 0
        ? attachedImages
        : chatPendingImage
        ? [chatPendingImage]
        : [];
    const effectiveText =
      trimmed || (imagesToSend.length > 0 ? "请结合我的学习档案，看图详细讲解这道题或截图内容。" : "");
    if (!effectiveText || sending) return;

    if (!isAiConnected) {
      setChatError("尚未连接 AI 端口，请先前往「AI 连接中心」完成连接。");
      return;
    }

    const userMsg: ChatMessage = {
      role: "user",
      content: displayLabel || effectiveText,
      ...(imagesToSend.length > 0 ? { imageDataUrls: imagesToSend } : {}),
    };
    const nextVisible = [...messages, userMsg];
    // Append an empty assistant placeholder that fills token-by-token as SSE arrives
    setChatByEvent((prev) => ({
      ...prev,
      [event.id]: [...nextVisible, { role: "assistant", content: "" }],
    }));
    setDraft("");
    setChatPendingImage(null);
    setSending(true);
    setChatError(null);

    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (gptConfig.apiKey) {
        headers["x-gpt-api-key"] = gptConfig.apiKey;
      }

      const systemPrompt = buildPersonalizedSystemPrompt(event, learnerProfile);
      const apiMessages = [
        { role: "system" as const, content: systemPrompt },
        ...messages.map((m) => ({
          role: m.role,
          content: m.content,
          ...(m.imageDataUrls?.length ? { imageDataUrls: m.imageDataUrls } : {}),
        })),
        {
          role: "user" as const,
          content: effectiveText,
          ...(imagesToSend.length > 0 ? { imageDataUrls: imagesToSend } : {}),
        },
      ];

      const primaryProvider = isChatGptPlanConnected
        ? "chatgpt-plan"
        : gptConfig.provider || "auto";

      const resp = await fetch("/api/gpt/chat/stream", {
        method: "POST",
        headers,
        body: JSON.stringify({
          provider: primaryProvider,
          baseUrl: gptConfig.baseUrl || undefined,
          model: isChatGptPlanConnected
            ? selectedPlanModel || undefined
            : gptConfig.model || undefined,
          chatGptModel: selectedPlanModel || undefined,
          fallbackProvider: gptConfig.provider || undefined,
          fallbackBaseUrl: gptConfig.baseUrl || undefined,
          fallbackModel: gptConfig.model || undefined,
          messages: apiMessages,
        }),
      });

      if (!resp.ok || !resp.body) {
        const errData = (await resp.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || "AI 流式回复失败，请检查连接状态。");
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let accumulated = "";
      let resolvedModel: string | undefined;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith("data:")) continue;
          const payload = line.slice(5).trim();
          if (!payload) continue;
          let parsed: { delta?: string; done?: boolean; model?: string; error?: string };
          try {
            parsed = JSON.parse(payload);
          } catch {
            continue;
          }
          if (parsed.error) {
            if (parsed.error.includes("ChatGPT")) {
              fetch("/api/chatgpt-plan/status")
                .then((r) => (r.ok ? r.json() : null))
                .then((s: ChatGptPlanClientStatus | null) => {
                  if (s) setPlanStatus(s);
                })
                .catch(() => {});
            }
            throw new Error(parsed.error);
          }
          if (parsed.delta) {
            accumulated += parsed.delta;
            setChatByEvent((prev) => ({
              ...prev,
              [event.id]: [
                ...nextVisible,
                { role: "assistant", content: accumulated, model: resolvedModel },
              ],
            }));
          }
          if (parsed.done) {
            resolvedModel = parsed.model;
            setChatByEvent((prev) => ({
              ...prev,
              [event.id]: [
                ...nextVisible,
                { role: "assistant", content: accumulated, model: resolvedModel },
              ],
            }));
          }
        }
      }

      if (!accumulated.trim()) {
        throw new Error("AI 未返回有效内容，请检查模型配置后重试。");
      }
    } catch (err) {
      // Remove empty assistant placeholder on error
      setChatByEvent((prev) => ({
        ...prev,
        [event.id]: nextVisible,
      }));
      setChatError(err instanceof Error ? err.message : "网络异常");
    } finally {
      setSending(false);
    }
  };

  const handleExplainDoubt = async (
    targetNote: LessonNoteItem,
    currentList: LessonNoteItem[]
  ) => {
    setExplainingNoteId(targetNote.id);
    setDoubtError(null);
    try {
      const headers: Record<string, string> = {
        "content-type": "application/json",
      };
      if (gptConfig.apiKey) {
        headers["x-gpt-api-key"] = gptConfig.apiKey;
      }
      const resp = await fetch("/api/ai/explain-doubt", {
        method: "POST",
        headers,
        body: JSON.stringify({
          courseTitle: event.title,
          subject: event.subject,
          description: event.description,
          topicSummary: pack?.topicSummary || "",
          doubtText: targetNote.text,
          imageDataUrl: targetNote.imageDataUrl,
          learnerProfile,
          provider: isChatGptPlanConnected
            ? "chatgpt-plan"
            : gptConfig.provider || "auto",
          apiKey: gptConfig.apiKey || undefined,
          baseUrl: gptConfig.baseUrl || undefined,
          model: isChatGptPlanConnected
            ? selectedPlanModel || undefined
            : gptConfig.model || undefined,
          chatGptModel: selectedPlanModel || undefined,
          fallbackProvider: gptConfig.provider || undefined,
          fallbackBaseUrl: gptConfig.baseUrl || undefined,
          fallbackModel: gptConfig.model || undefined,
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        result?: { explanation: string; modelUsed: string; explainedAt: string };
        error?: string;
      };
      if (!resp.ok || !data.ok || !data.result) {
        throw new Error(data.error || "AI 详细讲解失败，请先前往「AI 连接中心」连接端口。");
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
      const headers: Record<string, string> = {
        "content-type": "application/json",
      };
      if (gptConfig.apiKey) {
        headers["x-gpt-api-key"] = gptConfig.apiKey;
      }
      const resp = await fetch("/api/ai/lesson-report", {
        method: "POST",
        headers,
        body: JSON.stringify({
          courseTitle: event.title,
          subject: event.subject,
          description: event.description,
          topicSummary: pack?.topicSummary || "",
          checklistCompleted: learnerProfile.masteredItems || [],
          checklistPending: learnerProfile.unmasteredItems || [],
          notes,
          provider: isChatGptPlanConnected
            ? "chatgpt-plan"
            : gptConfig.provider || "auto",
          apiKey: gptConfig.apiKey || undefined,
          baseUrl: gptConfig.baseUrl || undefined,
          model: isChatGptPlanConnected
            ? selectedPlanModel || undefined
            : gptConfig.model || undefined,
          chatGptModel: selectedPlanModel || undefined,
          fallbackProvider: gptConfig.provider || undefined,
          fallbackBaseUrl: gptConfig.baseUrl || undefined,
          fallbackModel: gptConfig.model || undefined,
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        report?: StoredLessonReport;
        error?: string;
      };
      if (!resp.ok || !data.ok || !data.report) {
        throw new Error(data.error || "生成结课学习报告失败，请先前往「AI 连接中心」连接端口。");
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

  const doubtsCount = learnerProfile.pastDoubts?.length || 0;
  const notesCount = learnerProfile.personalNotes?.length || 0;
  const masteredCount = learnerProfile.masteredItems?.length || 0;
  const unmasteredCount = learnerProfile.unmasteredItems?.length || 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="StudyLaunch AI 专区"
      onClick={onClose}
      className="motion-backdrop-in ai-workspace-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-2.5 backdrop-blur-md sm:p-5"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="motion-scale-in ai-workspace-sheet hig-panel flex h-[92dvh] w-full max-w-6xl flex-col overflow-hidden bg-[#F5F5F7] shadow-2xl"
      >
        {/* Top macOS-style Unified Titlebar */}
        <div className="hig-glass hig-hairline-b flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5 sm:gap-3 sm:px-5 sm:py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[11px] bg-gradient-to-b from-[#0A84FF] to-[#0071E3] text-white shadow-xs sm:h-9 sm:w-9 sm:rounded-[12px]">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold tracking-[-0.015em] text-[#1D1D1F]">
                StudyLaunch AI Studio
              </h2>
              <p className="max-w-[200px] truncate text-[11px] text-[#6E6E73] sm:max-w-[360px]">
                {event.title}
              </p>
            </div>
          </div>

          {/* 4-Tab Apple Segmented Control */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="hig-segmented" role="tablist" aria-label="AI 专区功能切换">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "tutor"}
                onClick={() => setActiveTab("tutor")}
                className="hig-segmented-item inline-flex items-center gap-1"
              >
                <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                <span>AI 讲课</span>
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
                <span>错题与报告</span>
                {savedReport && (
                  <span className="ml-0.5 h-2 w-2 rounded-full bg-[#10B981]" />
                )}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "connect"}
                onClick={() => setActiveTab("connect")}
                className="hig-segmented-item inline-flex items-center gap-1"
              >
                <Plug className="h-3.5 w-3.5" aria-hidden="true" />
                <span>AI 连接中心</span>
                <span
                  className={`ml-0.5 h-2 w-2 rounded-full ${
                    isAiConnected ? "bg-[#10B981]" : "bg-[#D1D5DB]"
                  }`}
                />
              </button>
            </div>

            {onOpenScheduleBuilder && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenScheduleBuilder();
                }}
                title="AI 教材自动排课、提示词工坊、教材模板与多学生档案"
                className="hig-hairline hidden h-9 items-center gap-1 rounded-full bg-white px-3 text-xs font-medium text-[#1D1D1F] transition hover:border-[#0071E3]/40 hover:bg-[#F0F7FF] hover:text-[#0071E3] sm:inline-flex"
              >
                <Sparkles className="h-3.5 w-3.5 text-[#0071E3]" aria-hidden="true" />
                <span>AI 排课·模板</span>
              </button>
            )}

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

        {/* TAB 1: Codex-Style Main AI Tutor Dialog */}
        {activeTab === "tutor" && (
          <div className="flex min-h-0 flex-1 overflow-hidden">
            {/* Left Context Sidebar (Desktop, macOS Codex Sidebar style) */}
            <aside className="hig-scroll hidden w-[268px] shrink-0 flex-col gap-3.5 overflow-y-auto border-r border-black/[0.06] bg-white/75 p-4 lg:flex">
              {/* Connection Status Pill */}
              <button
                type="button"
                onClick={() => setActiveTab("connect")}
                className={`hig-hairline flex items-center justify-between rounded-2xl px-3.5 py-2.5 text-left text-xs transition ${
                  isAiConnected
                    ? "bg-[#ECFDF5]/70 text-[#047857] hover:bg-[#ECFDF5]"
                    : "bg-[#FFFBEB] text-[#92400E] hover:bg-[#FEF3C7]"
                }`}
              >
                <div className="min-w-0">
                  <div className="text-[10px] font-medium opacity-75">AI 端口状态</div>
                  <div className="truncate font-semibold">
                    {isChatGptPlanConnected
                      ? "ChatGPT 套餐已连接"
                      : isApiKeyReady
                      ? "API Key 已连接"
                      : "未连接 · 点击前往配置"}
                  </div>
                </div>
                <Plug className="h-4 w-4 shrink-0" aria-hidden="true" />
              </button>

              {/* Personalized Learner Profile Snapshot */}
              <div className="hig-hairline rounded-2xl bg-[#FAFAFC] p-3.5">
                <div className="text-[11px] font-semibold text-[#1D1D1F]">
                  已注入的个性化学习档案
                </div>
                <p className="mt-0.5 text-[10px] leading-relaxed text-[#6E6E73]">
                  每次提问系统都会自动标注你的疑问、掌握情况与个人笔记并融合给 AI。
                </p>
                <div className="mt-2.5 grid grid-cols-2 gap-1.5 text-[11px]">
                  <div className="rounded-xl bg-[#FEF3C7]/70 px-2.5 py-1.5 text-[#92400E]">
                    <div className="text-[10px] opacity-80">曾有疑问</div>
                    <div className="font-bold tabular-nums">{doubtsCount} 条</div>
                  </div>
                  <div className="rounded-xl bg-[#F0F7FF] px-2.5 py-1.5 text-[#005BB5]">
                    <div className="text-[10px] opacity-80">个人笔记</div>
                    <div className="font-bold tabular-nums">{notesCount} 条</div>
                  </div>
                  <div className="rounded-xl bg-[#ECFDF5] px-2.5 py-1.5 text-[#047857]">
                    <div className="text-[10px] opacity-80">已掌握项</div>
                    <div className="font-bold tabular-nums">{masteredCount} 项</div>
                  </div>
                  <div className="rounded-xl bg-[#F2F2F7] px-2.5 py-1.5 text-[#515154]">
                    <div className="text-[10px] opacity-80">待掌握项</div>
                    <div className="font-bold tabular-nums">{unmasteredCount} 项</div>
                  </div>
                </div>
              </div>

              {/* Teaching Mode Picker */}
              <div className="hig-hairline rounded-2xl bg-[#FAFAFC] p-3.5">
                <div className="text-[11px] font-semibold text-[#1D1D1F]">
                  讲课教学风格
                </div>
                <div className="mt-2 space-y-1.5">
                  {TUTOR_STYLES.map((item) => {
                    const active = tutorStyle === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setTutorStyle(item.id)}
                        className={`w-full rounded-xl px-3 py-2 text-left text-xs transition ${
                          active
                            ? "bg-[#1D1D1F] font-semibold text-white shadow-xs"
                            : "bg-white text-[#424245] hover:bg-[#EFEFF4]"
                        }`}
                      >
                        <div>{item.label}</div>
                        <div
                          className={`mt-0.5 text-[10px] ${
                            active ? "text-white/75" : "text-[#86868B]"
                          }`}
                        >
                          {item.hint}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Quick Actions */}
              <div className="space-y-1.5">
                <div className="px-1 text-[11px] font-semibold text-[#6E6E73]">
                  一键快捷指令
                </div>
                <button
                  type="button"
                  disabled={sending}
                  onClick={() =>
                    void sendMessageToTutor(
                      tutorPrompt,
                      `按「${TUTOR_STYLES.find((s) => s.id === tutorStyle)?.label}」开始本节 AI 讲课`
                    )
                  }
                  className="hig-hairline w-full rounded-xl bg-white px-3 py-2 text-left text-xs font-medium text-[#1D1D1F] transition hover:border-[#0071E3]/40 hover:bg-[#F0F7FF] hover:text-[#0071E3] disabled:opacity-50"
                >
                  ▶ 从头系统讲透本节核心考点
                </button>
                <button
                  type="button"
                  disabled={sending}
                  onClick={() =>
                    void sendMessageToTutor(
                      "请根据我的个性化学习档案中标注为「[曾有疑问]」和「[待掌握]」的内容，优先针对这些薄弱点做一对一重点突破讲解。",
                      "针对我的「曾有疑问」与「待掌握」薄弱点重点突破"
                    )
                  }
                  className="hig-hairline w-full rounded-xl bg-white px-3 py-2 text-left text-xs font-medium text-[#1D1D1F] transition hover:border-[#0071E3]/40 hover:bg-[#F0F7FF] hover:text-[#0071E3] disabled:opacity-50"
                >
                  🎯 专攻我的薄弱点与历史疑问
                </button>
                {messages.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setChatByEvent((prev) => ({ ...prev, [event.id]: [] }))
                    }
                    className="w-full rounded-xl px-3 py-1.5 text-left text-[11px] text-[#86868B] transition hover:bg-[#FEF2F2] hover:text-[#DC2626]"
                  >
                    清空当前会话记录
                  </button>
                )}
              </div>
            </aside>

            {/* Right Main Codex-Style Conversation Area */}
            <div className="flex min-w-0 flex-1 flex-col bg-white">
              {/* End-of-Lesson AI Study Report Action Bar (Directly in Main AI Tutor Interface) */}
              <div className="hig-hairline-b bg-gradient-to-r from-[#F0F7FF] via-[#F7FAFF] to-[#EEF6FF] px-4 py-3 sm:px-6">
                <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-[#1D1D1F] sm:text-sm">
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-[#0071E3]" aria-hidden="true" />
                      <span>完成结课 · 生成本节 AI 学习报告文档</span>
                      {savedReport && (
                        <span className="rounded-full bg-[#ECFDF5] px-2 py-0.5 text-[10px] font-semibold text-[#047857]">
                          已归档
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-[#515154]">
                      AI 将综合你的 {notes.length} 条笔记/疑问与掌握状态生成专属 Markdown 结课文档，自动归档在本课程卡片内并完成打卡。
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {savedReport && (
                      <button
                        type="button"
                        onClick={() => setActiveTab("notes")}
                        className="hig-hairline inline-flex items-center gap-1 rounded-full bg-white px-3 py-1.5 text-xs font-medium text-[#047857] transition hover:bg-[#ECFDF5]"
                      >
                        <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>查看已归档报告</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={generatingReport}
                      onClick={() => void handleFinishLessonAndGenerateReport()}
                      className="hig-pill-primary inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold disabled:opacity-60"
                    >
                      {generatingReport ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>
                        {generatingReport
                          ? "AI 正在整理结课报告..."
                          : savedReport
                          ? "重新生成并更新报告"
                          : "完成结课并生成学习报告"}
                      </span>
                    </button>
                  </div>
                </div>
                {reportError && (
                  <div className="mx-auto mt-2 max-w-3xl rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3 py-1.5 text-[11px] text-[#B91C1C]">
                    {reportError}
                  </div>
                )}
              </div>

              {/* Scrollable Messages Stream */}
              <div className="hig-scroll flex-1 overflow-y-auto px-4 py-6 sm:px-8">
                <div className="mx-auto max-w-3xl space-y-5">
                  {messages.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-10 text-center">
                      <div className="flex h-14 w-14 items-center justify-center rounded-[18px] bg-gradient-to-b from-[#0A84FF] to-[#0071E3] text-white shadow-[0_8px_24px_-6px_rgba(0,113,227,0.45)]">
                        <Bot className="h-7 w-7" aria-hidden="true" />
                      </div>
                      <h3 className="mt-4 text-lg font-semibold tracking-[-0.02em] text-[#1D1D1F]">
                        {event.title} · AI 专属导师
                      </h3>
                      <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[#6E6E73]">
                        已自动加载你的课程范围与个性化学习档案（{doubtsCount} 个曾有疑问、{notesCount} 条个人笔记、{masteredCount} 项已掌握）。直接提问或点击下方一键开讲。
                      </p>

                      {!isAiConnected ? (
                        <button
                          type="button"
                          onClick={() => setActiveTab("connect")}
                          className="hig-pill-primary mt-5 inline-flex items-center gap-2 rounded-full px-6 py-2.5 text-xs font-semibold"
                        >
                          <Plug className="h-4 w-4" aria-hidden="true" />
                          <span>先前往「AI 连接中心」连接 ChatGPT / API</span>
                        </button>
                      ) : (
                        <div className="mt-6 grid w-full max-w-xl grid-cols-1 gap-2.5 sm:grid-cols-2">
                          <button
                            type="button"
                            onClick={() =>
                              void sendMessageToTutor(
                                tutorPrompt,
                                `按「${TUTOR_STYLES.find((s) => s.id === tutorStyle)?.label}」开始本节 AI 讲课`
                              )
                            }
                            className="hig-card p-4 text-left transition hover:border-[#0071E3]/40"
                          >
                            <div className="text-xs font-semibold text-[#0071E3]">
                              ✨ 一键开始本节讲课
                            </div>
                            <div className="mt-1 text-[11px] text-[#6E6E73]">
                              按费曼启发式从头讲透核心定义、推导与易错点
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void sendMessageToTutor(
                                "请结合我档案里的「[曾有疑问]」与「[待掌握]」薄弱项，给我做一次针对性的查漏补缺讲解。",
                                "结合我的学习档案做查漏补缺讲解"
                              )
                            }
                            className="hig-card p-4 text-left transition hover:border-[#0071E3]/40"
                          >
                            <div className="text-xs font-semibold text-[#1D1D1F]">
                              🎯 结合我的档案查漏补缺
                            </div>
                            <div className="mt-1 text-[11px] text-[#6E6E73]">
                              自动关联你的历史疑问与个人笔记，跳过已掌握内容
                            </div>
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    messages.map((msg, idx) => (
                      <div
                        key={idx}
                        className={`flex items-start gap-3 ${
                          msg.role === "user" ? "justify-end" : "justify-start"
                        }`}
                      >
                        {msg.role === "assistant" && (
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#F0F7FF] text-[#0071E3]">
                            <Bot className="h-4 w-4" aria-hidden="true" />
                          </div>
                        )}
                        <div
                          className={`max-w-[85%] rounded-2xl px-4 py-3 text-[13px] leading-relaxed ${
                            msg.role === "user"
                              ? "bg-[#1D1D1F] text-white shadow-xs"
                              : "hig-hairline bg-[#FAFAFC] text-[#1D1D1F]"
                          }`}
                        >
                          {msg.role === "assistant" && msg.model && (
                            <div className="mb-1.5 text-[10px] font-medium text-[#86868B]">
                              StudyLaunch AI 导师 · {msg.model}
                            </div>
                          )}
                          <div className="whitespace-pre-wrap">{msg.content}</div>
                        </div>
                        {msg.role === "user" && (
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#F5F5F7] text-[#515154]">
                            <UserIcon className="h-4 w-4" aria-hidden="true" />
                          </div>
                        )}
                      </div>
                    ))
                  )}

                  {sending && (
                    <div className="flex items-center gap-3">
                      <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#F0F7FF] text-[#0071E3]">
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      </div>
                      <div className="hig-hairline rounded-2xl bg-[#FAFAFC] px-4 py-2.5 text-xs text-[#6E6E73]">
                        正在结合你的个性化学习档案思考并组织讲解...
                      </div>
                    </div>
                  )}

                  {chatError && (
                    <div
                      role="alert"
                      className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#991B1B]"
                    >
                      <span>{chatError}</span>
                      <button
                        type="button"
                        onClick={() => setActiveTab("connect")}
                        className="shrink-0 rounded-full bg-[#0071E3] px-3 py-1 text-[11px] font-semibold text-white"
                      >
                        前往 AI 连接中心
                      </button>
                    </div>
                  )}
                  <div ref={chatEndRef} />
                </div>
              </div>

              {/* Bottom Codex-style Floating Composer (Supports Paste/Upload Image for Multimodal Vision) */}
              <div className="hig-hairline-t bg-white/95 px-4 py-3.5 sm:px-8">
                <div className="mx-auto max-w-3xl">
                  <div className="hig-hairline rounded-[22px] bg-[#F5F5F7]/75 p-2 shadow-[inset_0_1px_2px_rgba(0,0,0,0.03)] focus-within:border-[#0071E3]/50 focus-within:bg-white focus-within:ring-2 focus-within:ring-[#0071E3]/10">
                    {chatPendingImage && (
                      <div className="mb-1.5 flex items-center gap-2 px-2 pt-1">
                        <img
                          src={chatPendingImage}
                          alt="待发给 AI 的题目截图"
                          className="h-14 w-14 rounded-xl border border-black/10 object-cover"
                        />
                        <div className="min-w-0 flex-1 text-[11px] text-[#515154]">
                          已附带题目截图 · 将直接发给多模态 AI 看图讲题
                        </div>
                        <button
                          type="button"
                          onClick={() => setChatPendingImage(null)}
                          className="rounded-full bg-black/[0.06] px-2.5 py-1 text-[11px] text-[#515154] hover:bg-black/10"
                        >
                          移除
                        </button>
                      </div>
                    )}
                    <textarea
                      rows={2}
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      onPaste={(e) => {
                        const items = e.clipboardData?.items;
                        if (!items) return;
                        for (const item of items) {
                          if (item.type.startsWith("image/")) {
                            const file = item.getAsFile();
                            if (file) {
                              e.preventDefault();
                              void compressPastedImage(file)
                                .then((url) => setChatPendingImage(url))
                                .catch(() => {});
                              break;
                            }
                          }
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          void sendMessageToTutor(draft);
                        }
                      }}
                      placeholder={
                        isAiConnected
                          ? `向 AI 导师提问关于《${event.title}》的任何问题，或直接 Ctrl+V 粘贴错题截图看图讲题…`
                          : "请先在「AI 连接中心」连接 ChatGPT 套餐或 API Key 后开始对话"
                      }
                      className="w-full resize-none bg-transparent px-3 pt-1.5 pb-1 text-xs leading-relaxed text-[#1D1D1F] placeholder:text-[#86868B] focus:outline-none"
                    />
                    <div className="flex items-center justify-between gap-2 px-2 pt-1">
                      <div className="flex min-w-0 items-center gap-2">
                        <input
                          ref={chatFileInputRef}
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) {
                              void compressPastedImage(file)
                                .then((url) => setChatPendingImage(url))
                                .catch(() => {});
                            }
                            e.target.value = "";
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => chatFileInputRef.current?.click()}
                          title="上传/拍照错题截图，直接发给 AI 看图讲题"
                          className="hig-hairline inline-flex h-7 shrink-0 items-center gap-1 rounded-full bg-white px-2.5 text-[11px] font-medium text-[#424245] transition hover:border-[#0071E3]/40 hover:text-[#0071E3]"
                        >
                          <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>看图讲题</span>
                        </button>
                        <span className="truncate text-[10px] text-[#86868B]">
                          已融合：{doubtsCount} 疑问 · {notesCount} 笔记 · {masteredCount} 已掌握
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={sending || (!draft.trim() && !chatPendingImage)}
                        onClick={() => void sendMessageToTutor(draft)}
                        aria-label="发送消息"
                        className="hig-pill-primary inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full disabled:opacity-40"
                      >
                        <ArrowUp className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: Targeted Quiz (Strict AI + Personalized Profile + Photo Unlock) */}
        {activeTab === "quiz" && (
          <div className="hig-scroll flex-1 overflow-y-auto p-5">
            <div className="mx-auto max-w-4xl">
              <AiQuizZonePanel
                event={event}
                pack={pack}
                gptConfig={gptConfig}
                useChatGptPlan={isChatGptPlanConnected}
                chatGptModel={selectedPlanModel}
                learnerProfile={learnerProfile}
                onGoConnectAi={() => setActiveTab("connect")}
              />
            </div>
          </div>
        )}

        {/* TAB 3: Personalized Doubt/Wrong-Answer Explanation & End-of-Lesson Report */}
        {activeTab === "notes" && (
          <div className="hig-scroll flex-1 overflow-y-auto p-5">
            <div className="mx-auto max-w-4xl space-y-4">
              {/* Note / Screenshot / Doubt Capture Box */}
              <div className="hig-card p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-[#1D1D1F]">
                      📝 错题 / 不懂的点个性化解析 & 课堂笔记
                    </h3>
                    <p className="mt-0.5 text-[11px] text-[#6E6E73]">
                      支持 <kbd className="rounded bg-[#F2F2F7] px-1.5 py-0.5 font-mono text-[10px]">Ctrl+V</kbd> 粘贴截图或输入文字；AI 讲解时会自动标注你的「曾有疑问 / 已掌握 / 待掌握 / 个人笔记」进行个性化辅导。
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
                        ? "记录听不懂的推导步骤、错题疑问，或直接 Ctrl+V 粘贴网课/题目截图..."
                        : "记录本节关键公式、个人理解技巧，或直接 Ctrl+V 粘贴板书截图..."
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
                          <span>记住并让 AI 个性化精讲</span>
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
                        onClick={() => setActiveTab("connect")}
                        className="shrink-0 rounded-full bg-[#0071E3] px-3 py-1 text-[11px] font-semibold text-white"
                      >
                        前往 AI 连接中心
                      </button>
                    )}
                  </div>
                )}

                {/* Saved Notes & Personalized AI Explanations */}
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
                                    ? "AI 精讲中..."
                                    : n.aiExplanation
                                    ? "重新精讲"
                                    : "AI 个性化精讲"}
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

                          {n.aiExplanation && (
                            <div className="mt-3 rounded-xl border border-[#0071E3]/15 bg-white p-3.5">
                              <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold text-[#0071E3]">
                                <span className="inline-flex items-center gap-1">
                                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>个性化档案融合 · 名师 5 段式深度精讲</span>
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
                      AI 将综合你的 {notes.length} 条笔记/疑问与掌握状态生成专属 Markdown 结课文档，自动归档在本课程卡片内并完成打卡。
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
                        onClick={() => setActiveTab("connect")}
                        className="shrink-0 rounded-full bg-[#0071E3] px-3 py-1 text-[11px] font-semibold text-white"
                      >
                        前往 AI 连接中心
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
          </div>
        )}

        {/* TAB 4: Dedicated AI Connection Hub */}
        {activeTab === "connect" && (
          <div className="hig-scroll flex-1 overflow-y-auto p-5">
            <AiConnectionHubPanel
              planStatus={planStatus}
              planModels={planModels}
              selectedPlanModel={selectedPlanModel}
              onSelectPlanModel={setSelectedPlanModel}
              onPlanStatusUpdated={(status, models) => {
                setPlanStatus(status);
                if (models) {
                  setPlanModels(models);
                  if (models.length > 0 && !selectedPlanModel) {
                    setSelectedPlanModel(models[0].id);
                  }
                }
              }}
              gptConfig={gptConfig}
              hasServerOpenAiKey={hasServerOpenAiKey}
              hasServerGeminiKey={hasServerGeminiKey}
              sessionGeminiKey={sessionGeminiKey}
              onSaveSessionGeminiKey={onSaveSessionGeminiKey}
              onSaveGptConfig={onSaveGptConfig}
              onStartOpenRouterOAuth={onStartOpenRouterOAuth}
              onDisconnectGpt={onDisconnectGpt}
            />
          </div>
        )}
      </div>
    </div>
  );
}
