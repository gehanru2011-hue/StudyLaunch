import { useEffect, useRef, useState } from "react";
import {
  Camera,
  CheckCircle2,
  Eye,
  Lightbulb,
  Lock,
  RefreshCw,
  Sparkles,
  Unlock,
  Upload,
} from "lucide-react";
import type { GeminiLearningPack, StudyEvent } from "../types/study.js";
import type { GptBridgeConfig } from "./AiTutorBridgePanel.js";

interface GeneratedQuizQuestion {
  id: string;
  knowledgePoint: string;
  stem: string;
  hint: string;
  answer: string;
  detailedSolution: string;
}

interface GeneratedQuiz {
  quizTitle: string;
  difficulty: string;
  source: "chatgpt-plan" | "openai-compatible" | "local-fallback";
  modelUsed: string;
  questions: GeneratedQuizQuestion[];
  generatedAt: string;
}

export interface LearnerProfilePayload {
  studentName?: string;
  masteredItems?: string[];
  unmasteredItems?: string[];
  pastDoubts?: string[];
  personalNotes?: string[];
  pastReportSummary?: string;
}

interface AiQuizZonePanelProps {
  event: StudyEvent;
  pack: GeminiLearningPack | null;
  gptConfig: GptBridgeConfig;
  useChatGptPlan?: boolean;
  chatGptModel?: string;
  learnerProfile?: LearnerProfilePayload;
  onGoConnectAi?: () => void;
}

const DIFFICULTIES: Array<"基础巩固" | "同步提升" | "压轴冲刺"> = [
  "基础巩固",
  "同步提升",
  "压轴冲刺",
];

async function compressImageToJpegDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("读取图片失败"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("解析图片失败，请重新拍照或选择图片"));
      img.onload = () => {
        const maxSide = 1200;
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

        let quality = 0.78;
        let dataUrl = canvas.toDataURL("image/jpeg", quality);
        while (dataUrl.length > 260_000 && quality > 0.35) {
          quality -= 0.1;
          dataUrl = canvas.toDataURL("image/jpeg", quality);
        }
        resolve(dataUrl);
      };
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
}

export function AiQuizZonePanel({
  event,
  pack,
  gptConfig,
  useChatGptPlan,
  chatGptModel,
  learnerProfile,
  onGoConnectAi,
}: AiQuizZonePanelProps) {
  const [difficulty, setDifficulty] = useState<"基础巩固" | "同步提升" | "压轴冲刺">(
    "同步提升"
  );
  const [questionCount, setQuestionCount] = useState<number>(3);
  const [focusNote, setFocusNote] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [quiz, setQuiz] = useState<GeneratedQuiz | null>(null);
  const [openHints, setOpenHints] = useState<Record<string, boolean>>({});
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [uploadedPhotoUrl, setUploadedPhotoUrl] = useState<string | null>(null);
  const [uploadedAt, setUploadedAt] = useState<string | null>(null);
  const [answersUnlocked, setAnswersUnlocked] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Reset quiz state when switching to a different lesson
  useEffect(() => {
    setQuiz(null);
    setError(null);
    setOpenHints({});
    setUploadedPhotoUrl(null);
    setUploadedAt(null);
    setAnswersUnlocked(false);
  }, [event.id]);

  const handleGenerateQuiz = async () => {
    setLoading(true);
    setError(null);
    setAnswersUnlocked(false);
    setUploadedPhotoUrl(null);
    setUploadedAt(null);
    setOpenHints({});

    try {
      const headers: Record<string, string> = {
        "content-type": "application/json",
      };
      if (gptConfig.apiKey) {
        headers["x-gpt-api-key"] = gptConfig.apiKey;
      }
      const resp = await fetch("/api/ai/generate-quiz", {
        method: "POST",
        headers,
        body: JSON.stringify({
          courseTitle: event.title,
          subject: event.subject,
          description: event.description,
          topicSummary: pack?.topicSummary || "",
          difficulty,
          questionCount,
          focusNote: focusNote.trim(),
          learnerProfile,
          provider: useChatGptPlan ? "chatgpt-plan" : gptConfig.provider || "auto",
          apiKey: gptConfig.apiKey || undefined,
          baseUrl: gptConfig.baseUrl || undefined,
          model: useChatGptPlan
            ? chatGptModel || undefined
            : gptConfig.model || undefined,
          chatGptModel: chatGptModel || undefined,
          fallbackProvider: gptConfig.provider || undefined,
          fallbackBaseUrl: gptConfig.baseUrl || undefined,
          fallbackModel: gptConfig.model || undefined,
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        quiz?: GeneratedQuiz;
        error?: string;
      };
      if (!resp.ok || !data.ok || !data.quiz) {
        throw new Error(data.error || "生成针对性题目失败，请稍后重试。");
      }
      setQuiz(data.quiz);
    } catch (err) {
      setError(err instanceof Error ? err.message : "生成题目失败");
    } finally {
      setLoading(false);
    }
  };

  const handlePhotoSelected = async (file: File) => {
    if (!quiz) return;
    setUploadingPhoto(true);
    setError(null);
    try {
      const photoDataUrl = await compressImageToJpegDataUrl(file);
      const quizSummary = quiz.questions
        .map((q, idx) => `${idx + 1}. ${q.knowledgePoint}`)
        .join(" / ");

      const resp = await fetch("/api/parent/answer-photo", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          eventId: event.id,
          courseTitle: event.title,
          subject: event.subject,
          difficulty: quiz.difficulty,
          questionCount: quiz.questions.length,
          quizSummary,
          photoDataUrl,
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        entry?: { submittedAt: string };
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || "上传作答照片失败，请重试。");
      }
      setUploadedPhotoUrl(photoDataUrl);
      setUploadedAt(data.entry?.submittedAt || new Date().toISOString());
      setAnswersUnlocked(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "上传作答照片失败");
    } finally {
      setUploadingPhoto(false);
    }
  };

  return (
    <div className="hig-card p-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#F0F7FF] text-[#0071E3]">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <h4 className="text-sm font-semibold tracking-[-0.01em] text-[#1D1D1F]">
              AI 专区 · 针对性出题与拍照解锁解析
            </h4>
            <p className="text-[11px] text-[#6E6E73]">
              AI 自动生成本节题目与详细解析 · 答案先隐藏，拍照上传手写作答至家长后台后立即解锁
            </p>
          </div>
        </div>

        {/* Difficulty Segmented Control */}
        <div className="hig-segmented" role="tablist" aria-label="题目难度">
          {DIFFICULTIES.map((level) => (
            <button
              key={level}
              type="button"
              role="tab"
              aria-selected={difficulty === level}
              onClick={() => setDifficulty(level)}
              className="hig-segmented-item"
            >
              {level}
            </button>
          ))}
        </div>
      </div>

      {/* Controls */}
      <div className="mt-3.5 flex flex-wrap items-center gap-2">
        <select
          aria-label="题目数量"
          value={questionCount}
          onChange={(e) => setQuestionCount(Number(e.target.value))}
          className="hig-hairline h-10 rounded-full bg-[#F5F5F7]/85 px-3 text-xs font-medium text-[#1D1D1F] focus:outline-none"
        >
          <option value={2}>生成 2 题</option>
          <option value={3}>生成 3 题</option>
          <option value={5}>生成 5 题</option>
        </select>

        <input
          type="text"
          value={focusNote}
          onChange={(e) => setFocusNote(e.target.value)}
          placeholder="可选：指定薄弱考点（如：定义域求法、离子方程式配平）"
          className="hig-hairline h-10 min-w-[200px] flex-1 rounded-full bg-[#FAFAFC] px-4 text-xs text-[#1D1D1F] placeholder:text-[#86868B] focus:border-[#0071E3] focus:bg-white focus:outline-none"
        />

        <button
          type="button"
          disabled={loading}
          onClick={() => void handleGenerateQuiz()}
          className="hig-pill-primary inline-flex h-10 items-center gap-1.5 rounded-full px-5 text-xs font-semibold disabled:opacity-60"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
          <span>
            {loading
              ? "AI 正在命题中..."
              : quiz
              ? "重新生成题目"
              : "针对性生成题目"}
          </span>
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]"
        >
          <span>{error}</span>
          {onGoConnectAi && error.includes("AI 端口") && (
            <button
              type="button"
              onClick={onGoConnectAi}
              className="shrink-0 rounded-full bg-[#0071E3] px-3 py-1 text-[11px] font-semibold text-white transition hover:bg-[#0077ED]"
            >
              前往连接 AI 端口
            </button>
          )}
        </div>
      )}

      {/* Generated Quiz Content */}
      {quiz && (
        <div className="mt-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[#1D1D1F]">{quiz.quizTitle}</span>
            <span className="rounded-full bg-[#F0F7FF] px-2.5 py-0.5 text-[11px] font-medium text-[#005BB5]">
              {quiz.source === "chatgpt-plan"
                ? `ChatGPT 套餐命题 (${quiz.modelUsed})`
                : quiz.source === "openai-compatible"
                ? `AI 命题 (${quiz.modelUsed})`
                : "本地针对性命题引擎"}
            </span>
          </div>

          {/* Questions List */}
          <div className="space-y-3">
            {quiz.questions.map((q, idx) => (
              <div
                key={q.id}
                className="hig-hairline rounded-2xl bg-[#FAFAFC] p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#1D1D1F] text-[11px] font-bold text-white">
                      {idx + 1}
                    </span>
                    <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#0071E3] shadow-2xs">
                      {q.knowledgePoint}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setOpenHints((prev) => ({ ...prev, [q.id]: !prev[q.id] }))
                    }
                    className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-medium text-[#515154] transition hover:text-[#0071E3]"
                  >
                    <Lightbulb className="h-3 w-3 text-[#D97706]" aria-hidden="true" />
                    <span>{openHints[q.id] ? "收起提示" : "思路提示"}</span>
                  </button>
                </div>

                <p className="mt-2.5 whitespace-pre-wrap text-xs leading-relaxed text-[#1D1D1F]">
                  {q.stem}
                </p>

                {openHints[q.id] && (
                  <div className="mt-2.5 rounded-xl bg-[#FFFBEB] px-3 py-2 text-[11px] leading-relaxed text-[#92400E]">
                    💡 思路提示：{q.hint}
                  </div>
                )}

                {/* Unlocked Answer & Detailed Solution */}
                {answersUnlocked && (
                  <div className="mt-3 space-y-2 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5]/70 p-3.5 text-xs">
                    <div className="flex items-center gap-1.5 font-semibold text-[#047857]">
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>标准答案：{q.answer}</span>
                    </div>
                    <div className="whitespace-pre-wrap leading-relaxed text-[#065F46]">
                      <strong className="font-semibold">详细解析：</strong>
                      {"\n"}
                      {q.detailedSolution}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Photo Upload Gate (Locked) OR Unlocked Confirmation Banner */}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                void handlePhotoSelected(file);
                e.target.value = "";
              }
            }}
          />

          {!answersUnlocked ? (
            <div className="rounded-2xl border border-[#0071E3]/20 bg-gradient-to-b from-[#F5FAFF] to-[#EBF4FF] p-5 text-center">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-white text-[#0071E3] shadow-xs">
                <Lock className="h-5 w-5" aria-hidden="true" />
              </div>
              <h5 className="mt-3 text-sm font-semibold text-[#1D1D1F]">
                标准答案与详细解析已锁定
              </h5>
              <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-[#515154]">
                请先在草稿纸上独立完成以上 {quiz.questions.length} 道题，拍照上传你的手写作答。
                照片将自动存入<strong>家长后台</strong>留档，上传成功后立即解锁全部标准答案与分步解析。
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  disabled={uploadingPhoto}
                  onClick={() => fileInputRef.current?.click()}
                  className="hig-pill-primary inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-xs font-semibold disabled:opacity-60"
                >
                  {uploadingPhoto ? (
                    <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Camera className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>
                    {uploadingPhoto
                      ? "正在上传作答照片并解锁解析..."
                      : "拍照 / 上传我的作答照片以解锁答案"}
                  </span>
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#A7F3D0] bg-[#ECFDF5] px-4 py-3">
              <div className="flex items-center gap-3">
                {uploadedPhotoUrl && (
                  <img
                    src={uploadedPhotoUrl}
                    alt="已上传的手写作答"
                    className="h-12 w-12 rounded-xl border border-white object-cover shadow-xs"
                  />
                )}
                <div className="text-xs">
                  <div className="flex items-center gap-1.5 font-semibold text-[#047857]">
                    <Unlock className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>作答照片已上传至家长后台 · 标准答案与详细解析已解锁</span>
                  </div>
                  {uploadedAt && (
                    <p className="mt-0.5 text-[11px] text-[#065F46]">
                      提交时间：{new Date(uploadedAt).toLocaleString("zh-CN", { hour12: false })}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                disabled={uploadingPhoto}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1 rounded-full border border-[#A7F3D0] bg-white px-3 py-1.5 text-[11px] font-medium text-[#047857] transition hover:bg-[#F0FDF4]"
              >
                <Upload className="h-3 w-3" aria-hidden="true" />
                <span>重新上传照片</span>
              </button>
            </div>
          )}
        </div>
      )}

      {!quiz && !loading && (
        <div className="mt-3.5 flex items-center gap-2 rounded-xl bg-[#F5F5F7]/75 px-3.5 py-2.5 text-[11px] text-[#6E6E73]">
          <Eye className="h-3.5 w-3.5 shrink-0 text-[#0071E3]" aria-hidden="true" />
          <span>
            点击「针对性生成题目」后，系统会结合当前课程《{event.title}》生成练习题与详细解析；解析默认隐藏，拍照交卷后自动展示。
          </span>
        </div>
      )}
    </div>
  );
}
