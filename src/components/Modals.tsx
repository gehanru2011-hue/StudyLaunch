import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Bot,
  CloudDownload,
  KeyRound,
  Link2,
  RotateCcw,
  ShieldAlert,
  Trash2,
  X,
} from "lucide-react";
import type {
  EventCategory,
  ServerConfigStatus,
  StudyEvent,
  StudySubject,
} from "../types/study.js";
import type { GptBridgeConfig } from "./AiTutorBridgePanel.js";

/**
 * Safari fallback for <dialog closedby="any"> light-dismiss per Modern Web Guidance.
 */
function useDialogLightDismiss(
  dialogRef: React.RefObject<HTMLDialogElement | null>,
  open: boolean,
  onClose: () => void
) {
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open, dialogRef]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = "";
      onClose();
    };
    dialog.addEventListener("close", handleClose);

    let cleanupPointer: (() => void) | undefined;
    if (!("closedBy" in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const isOutside = (e: PointerEvent) => {
        const r = dialog.getBoundingClientRect();
        return (
          e.clientX < r.left ||
          e.clientX > r.right ||
          e.clientY < r.top ||
          e.clientY > r.bottom
        );
      };
      const onDown = (e: PointerEvent) => {
        pressedOutside = isOutside(e);
      };
      const onUp = (e: PointerEvent) => {
        if (pressedOutside && isOutside(e)) {
          dialog.close();
        }
      };
      dialog.addEventListener("pointerdown", onDown);
      dialog.addEventListener("pointerup", onUp);
      cleanupPointer = () => {
        dialog.removeEventListener("pointerdown", onDown);
        dialog.removeEventListener("pointerup", onUp);
      };
    }

    return () => {
      dialog.removeEventListener("close", handleClose);
      cleanupPointer?.();
    };
  }, [dialogRef, onClose]);
}

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  serverConfig: ServerConfigStatus | null;
  sessionApiKey: string;
  onSaveSessionApiKey: (key: string) => void;
  gptConfig: GptBridgeConfig;
  onSaveGptConfig: (next: GptBridgeConfig) => void;
  onStartOpenRouterOAuth: () => Promise<void>;
  onConnectGoogleCalendar: () => void;
  onSyncGoogleCalendar: () => Promise<void>;
  syncingCalendar: boolean;
  syncMessage: string | null;
  onResetToSnapshot: () => void;
  onClearPackCache: () => void;
}

export function SettingsModal({
  open,
  onClose,
  serverConfig,
  sessionApiKey,
  onSaveSessionApiKey,
  gptConfig,
  onSaveGptConfig,
  onStartOpenRouterOAuth,
  onConnectGoogleCalendar,
  onSyncGoogleCalendar,
  syncingCalendar,
  syncMessage,
  onResetToSnapshot,
  onClearPackCache,
}: SettingsModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [keyDraft, setKeyDraft] = useState(sessionApiKey);
  const [gptKeyDraft, setGptKeyDraft] = useState(gptConfig.apiKey);
  const [gptBaseUrlDraft, setGptBaseUrlDraft] = useState(gptConfig.baseUrl);
  const [gptModelDraft, setGptModelDraft] = useState(gptConfig.model);

  useEffect(() => {
    if (open) {
      setKeyDraft(sessionApiKey);
      setGptKeyDraft(gptConfig.apiKey);
      setGptBaseUrlDraft(gptConfig.baseUrl);
      setGptModelDraft(gptConfig.model);
    }
  }, [open, sessionApiKey, gptConfig]);

  useDialogLightDismiss(dialogRef, open, onClose);

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: "any" } as Record<string, string>)}
      aria-labelledby="settings-dialog-title"
    >
      <div className="flex flex-col">
        <div className="hig-hairline-b flex items-center justify-between px-5 py-4">
          <h1
            id="settings-dialog-title"
            className="text-base font-semibold text-[#1D1D1F]"
          >
            应用设置、GPT 桥接与日历同步
          </h1>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭设置弹窗"
            className="hig-touch-target flex items-center justify-center rounded-full text-[#6E6E73] transition hover:bg-[#F5F5F7] hover:text-[#1D1D1F]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto px-5 py-4 text-xs">
          {/* 1. GPT Bridge Config */}
          <div className="hig-hairline space-y-2.5 rounded-xl p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 font-semibold text-[#1D1D1F]">
                <Bot className="h-4 w-4 text-[#10A37F]" aria-hidden="true" />
                <span>GPT 站内桥接配置</span>
              </div>
              <span className="rounded-full bg-[#F2F2F7] px-2 py-0.5 text-[11px] text-[#515154]">
                {gptConfig.connectedViaOAuth
                  ? "OpenRouter OAuth 已连接"
                  : gptConfig.apiKey
                  ? "会话密钥已连接"
                  : serverConfig?.hasServerOpenAiKey
                  ? "服务端密钥已配置"
                  : "未连接"}
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void onStartOpenRouterOAuth()}
                className="hig-touch-target inline-flex items-center gap-1.5 rounded-xl bg-[#1D1D1F] px-3.5 py-2 font-medium text-white transition hover:bg-[#3A3A3C]"
              >
                <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>通过 OpenRouter OAuth PKCE 一键连接</span>
              </button>
            </div>

            <div className="space-y-2 pt-1">
              <div className="flex items-start gap-2 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] p-2.5 text-[11px] text-[#92400E]">
                <ShieldAlert
                  className="mt-0.5 h-3.5 w-3.5 shrink-0"
                  aria-hidden="true"
                />
                <span>
                  手动填写的 OpenAI API Key / 兼容中转站密钥仅保存在当前标签页的{" "}
                  <code>sessionStorage</code> 中，关闭即销毁。
                </span>
              </div>
              <input
                type="password"
                value={gptKeyDraft}
                onChange={(e) => setGptKeyDraft(e.target.value)}
                placeholder="OpenAI API Key 或 OpenRouter / 中转站 sk-... 密钥"
                autoComplete="off"
                className="hig-hairline w-full rounded-lg px-3 py-2 text-xs focus:border-[#0071E3] focus:outline-none"
              />
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  type="url"
                  value={gptBaseUrlDraft}
                  onChange={(e) => setGptBaseUrlDraft(e.target.value)}
                  placeholder="可选自定义 Base URL（默认 OpenAI/OpenRouter）"
                  className="hig-hairline w-full rounded-lg px-3 py-2 text-xs focus:border-[#0071E3] focus:outline-none"
                />
                <input
                  type="text"
                  value={gptModelDraft}
                  onChange={(e) => setGptModelDraft(e.target.value)}
                  placeholder="模型名（如 openai/gpt-4o-mini 或 gpt-4o）"
                  className="hig-hairline w-full rounded-lg px-3 py-2 text-xs focus:border-[#0071E3] focus:outline-none"
                />
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onSaveGptConfig({
                      apiKey: gptKeyDraft.trim(),
                      baseUrl: gptBaseUrlDraft.trim(),
                      model: gptModelDraft.trim() || "openai/gpt-4o-mini",
                      provider:
                        gptKeyDraft.trim().startsWith("sk-or-") ||
                        gptBaseUrlDraft.includes("openrouter")
                          ? "openrouter"
                          : "openai",
                      connectedViaOAuth: false,
                    })
                  }
                  className="rounded-lg bg-[#0071E3] px-3.5 py-2 font-medium text-white transition hover:bg-[#0062C4]"
                >
                  保存 GPT 配置
                </button>
                {gptConfig.apiKey && (
                  <button
                    type="button"
                    onClick={() => {
                      setGptKeyDraft("");
                      setGptBaseUrlDraft("");
                      onSaveGptConfig({
                        apiKey: "",
                        baseUrl: "",
                        model: "openai/gpt-4o-mini",
                        provider: "openrouter",
                        connectedViaOAuth: false,
                      });
                    }}
                    className="hig-hairline rounded-lg px-3 py-2 font-medium text-[#DC2626] transition hover:bg-[#FEF2F2]"
                  >
                    断开并清除
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* 2. Gemini API Key */}
          <div className="hig-hairline space-y-2.5 rounded-xl p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 font-semibold text-[#1D1D1F]">
                <KeyRound className="h-4 w-4 text-[#0071E3]" aria-hidden="true" />
                <span>Gemini Grounding 实时检索配置</span>
              </div>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                  serverConfig?.hasServerGeminiKey
                    ? "bg-[#ECFDF5] text-[#047857]"
                    : sessionApiKey
                    ? "bg-[#EBF4FF] text-[#005BB5]"
                    : "bg-[#FEF3C7] text-[#92400E]"
                }`}
              >
                {serverConfig?.hasServerGeminiKey
                  ? "服务端已配置"
                  : sessionApiKey
                  ? "会话临时密钥"
                  : "离线降级模式"}
              </span>
            </div>

            {!serverConfig?.hasServerGeminiKey && (
              <div className="flex gap-2">
                <input
                  type="password"
                  value={keyDraft}
                  onChange={(e) => setKeyDraft(e.target.value)}
                  placeholder="可选：粘贴临时 Gemini API Key（仅存 sessionStorage）"
                  autoComplete="off"
                  className="hig-hairline flex-1 rounded-lg px-3 py-2 text-xs focus:border-[#0071E3] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => onSaveSessionApiKey(keyDraft.trim())}
                  className="rounded-lg bg-[#0071E3] px-3.5 py-2 font-medium text-white transition hover:bg-[#0062C4]"
                >
                  保存
                </button>
                {sessionApiKey && (
                  <button
                    type="button"
                    onClick={() => {
                      setKeyDraft("");
                      onSaveSessionApiKey("");
                    }}
                    aria-label="清除 Gemini 会话密钥"
                    className="hig-hairline rounded-lg px-2.5 py-2 text-[#DC2626] transition hover:bg-[#FEF2F2]"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            )}
          </div>

          {/* 3. Google Calendar Sync */}
          <div className="hig-hairline space-y-2.5 rounded-xl p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 font-semibold text-[#1D1D1F]">
                <CloudDownload
                  className="h-4 w-4 text-[#0071E3]"
                  aria-hidden="true"
                />
                <span>Google Calendar 实时同步</span>
              </div>
              <span className="rounded-full bg-[#F2F2F7] px-2 py-0.5 text-[11px] text-[#515154]">
                OAuth 只读 + 环境变量备选
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onConnectGoogleCalendar}
                className="rounded-lg bg-[#0071E3] px-3 py-2 font-medium text-white transition hover:bg-[#0062C4]"
              >
                Google 账号 OAuth 实时拉取日历
              </button>
              <button
                type="button"
                disabled={syncingCalendar}
                onClick={onSyncGoogleCalendar}
                className="hig-hairline inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-2 font-medium text-[#1D1D1F] transition hover:bg-[#F5F5F7] disabled:opacity-50"
              >
                <CloudDownload className="h-3.5 w-3.5" aria-hidden="true" />
                {syncingCalendar ? "拉取中..." : "服务端环境变量只读拉取"}
              </button>
            </div>
            {syncMessage && (
              <p className="rounded-lg bg-[#F5F5F7] px-3 py-2 text-[11px] text-[#424245]">
                {syncMessage}
              </p>
            )}
          </div>

          {/* 4. Local Data & Cache Management */}
          <div className="hig-hairline space-y-2.5 rounded-xl p-4">
            <div className="flex items-center gap-1.5 font-semibold text-[#1D1D1F]">
              <AlertTriangle className="h-4 w-4 text-[#D97706]" aria-hidden="true" />
              <span>本地数据与缓存管理</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onClearPackCache}
                className="hig-hairline inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-2 font-medium text-[#1D1D1F] transition hover:bg-[#F5F5F7]"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                清除学习直达包 24h 缓存
              </button>
              <button
                type="button"
                onClick={onResetToSnapshot}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 font-medium text-[#B91C1C] transition hover:bg-[#FEE2E2]"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                恢复内置课表快照
              </button>
            </div>
          </div>
        </div>
      </div>
    </dialog>
  );
}

interface AddTaskModalProps {
  open: boolean;
  defaultDate: string;
  onClose: () => void;
  onAddTask: (event: StudyEvent) => void;
}

const SUBJECTS: StudySubject[] = [
  "数学",
  "化学",
  "物理",
  "地理",
  "语文",
  "英语",
  "政治",
  "历史",
  "综合",
  "其他",
];

export function AddTaskModal({
  open,
  defaultDate,
  onClose,
  onAddTask,
}: AddTaskModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(defaultDate);
  const [startTime, setStartTime] = useState("19:00");
  const [endTime, setEndTime] = useState("20:15");
  const [subject, setSubject] = useState<StudySubject>("数学");
  const [category, setCategory] = useState<EventCategory>("study");
  const [description, setDescription] = useState("");

  useEffect(() => {
    if (open) {
      setDate(defaultDate);
    }
  }, [open, defaultDate]);

  useDialogLightDismiss(dialogRef, open, onClose);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const newEvent: StudyEvent = {
      id: `manual-${Date.now()}`,
      date,
      startTime,
      endTime,
      title: title.trim(),
      description: description.trim() || title.trim(),
      category,
      subject,
      completed: false,
    };
    onAddTask(newEvent);
    setTitle("");
    setDescription("");
    onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: "any" } as Record<string, string>)}
      aria-labelledby="add-task-dialog-title"
    >
      <form onSubmit={handleSubmit} className="flex flex-col">
        <div className="hig-hairline-b flex items-center justify-between px-5 py-4">
          <h1
            id="add-task-dialog-title"
            className="text-base font-semibold text-[#1D1D1F]"
          >
            手动添加学习任务
          </h1>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭添加任务弹窗"
            className="hig-touch-target flex items-center justify-center rounded-full text-[#6E6E73] transition hover:bg-[#F5F5F7] hover:text-[#1D1D1F]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-3.5 px-5 py-4 text-xs">
          <div>
            <label
              htmlFor="task-title"
              className="mb-1 block font-medium text-[#1D1D1F]"
            >
              任务标题 *
            </label>
            <input
              id="task-title"
              type="text"
              required
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如：数学必修一 3.3 幂函数"
              className="hig-hairline w-full rounded-lg px-3 py-2 text-xs focus:border-[#0071E3] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label
                htmlFor="task-date"
                className="mb-1 block font-medium text-[#1D1D1F]"
              >
                日期 (UTC+8)
              </label>
              <input
                id="task-date"
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="hig-hairline w-full rounded-lg px-2.5 py-2 text-xs"
              />
            </div>
            <div>
              <label
                htmlFor="task-start"
                className="mb-1 block font-medium text-[#1D1D1F]"
              >
                开始时间
              </label>
              <input
                id="task-start"
                type="time"
                required
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="hig-hairline w-full rounded-lg px-2.5 py-2 text-xs"
              />
            </div>
            <div>
              <label
                htmlFor="task-end"
                className="mb-1 block font-medium text-[#1D1D1F]"
              >
                结束时间
              </label>
              <input
                id="task-end"
                type="time"
                required
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="hig-hairline w-full rounded-lg px-2.5 py-2 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label
                htmlFor="task-subject"
                className="mb-1 block font-medium text-[#1D1D1F]"
              >
                所属学科
              </label>
              <select
                id="task-subject"
                value={subject}
                onChange={(e) => setSubject(e.target.value as StudySubject)}
                className="hig-hairline w-full rounded-lg bg-white px-2.5 py-2 text-xs"
              >
                {SUBJECTS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="task-category"
                className="mb-1 block font-medium text-[#1D1D1F]"
              >
                任务类型
              </label>
              <select
                id="task-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as EventCategory)}
                className="hig-hairline w-full rounded-lg bg-white px-2.5 py-2 text-xs"
              >
                <option value="study">学科课</option>
                <option value="practice">习题巩固 / 晚间强化</option>
                <option value="review">消化日复盘</option>
                <option value="special">特殊活动</option>
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="task-desc"
              className="mb-1 block font-medium text-[#1D1D1F]"
            >
              知识点与学习说明
            </label>
            <textarea
              id="task-desc"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="填写本节涉及的具体概念、教材小节或练习目标，有助于 Gemini 精准检索与生成讲课提示词。"
              className="hig-hairline w-full rounded-lg px-3 py-2 text-xs focus:border-[#0071E3] focus:outline-none"
            />
          </div>
        </div>

        <div className="hig-hairline-t flex justify-end gap-2 px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="hig-hairline rounded-lg bg-white px-4 py-2 text-xs font-medium text-[#1D1D1F] transition hover:bg-[#F5F5F7]"
          >
            取消
          </button>
          <button
            type="submit"
            className="rounded-lg bg-[#0071E3] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#0062C4]"
          >
            添加并保存
          </button>
        </div>
      </form>
    </dialog>
  );
}
