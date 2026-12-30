import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CloudDownload,
  History,
  LogIn,
  Monitor,
  RotateCcw,
  Smartphone,
  Sparkles,
  Tablet,
  Trash2,
  X,
} from "lucide-react";
import type {
  EventCategory,
  StudyEvent,
  StudySubject,
} from "../types/study.js";
import type { DeviceProfile } from "../utils/deviceProfile.js";
import {
  formatRelativeVisitTime,
  type DeviceSessionSnapshot,
  type DeviceUsageRecord,
} from "../utils/deviceRecord.js";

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
  onOpenAiConnect?: () => void;
  onConnectGoogleCalendar: () => void;
  onSyncGoogleCalendar: () => Promise<void>;
  syncingCalendar: boolean;
  syncMessage: string | null;
  onResetToSnapshot: () => void;
  onClearPackCache: () => void;
  deviceProfile?: DeviceProfile;
  deviceRecord?: DeviceUsageRecord | null;
  deviceHistory?: DeviceSessionSnapshot[];
  isSignedIn?: boolean;
  onSignInGoogle?: () => void;
  onClearDeviceRecord?: () => void;
}

export function SettingsModal({
  open,
  onClose,
  onOpenAiConnect,
  onConnectGoogleCalendar,
  onSyncGoogleCalendar,
  syncingCalendar,
  syncMessage,
  onResetToSnapshot,
  onClearPackCache,
  deviceProfile,
  deviceRecord,
  deviceHistory = [],
  isSignedIn,
  onSignInGoogle,
  onClearDeviceRecord,
}: SettingsModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [armedReset, setArmedReset] = useState(false);
  const [armedClearDevice, setArmedClearDevice] = useState(false);

  useEffect(() => {
    if (!armedReset) return;
    const t = window.setTimeout(() => setArmedReset(false), 4000);
    return () => window.clearTimeout(t);
  }, [armedReset]);

  useEffect(() => {
    if (!armedClearDevice) return;
    const t = window.setTimeout(() => setArmedClearDevice(false), 4000);
    return () => window.clearTimeout(t);
  }, [armedClearDevice]);

  useDialogLightDismiss(dialogRef, open, onClose);

  const DeviceIcon =
    deviceProfile?.type === "phone"
      ? Smartphone
      : deviceProfile?.type === "tablet"
      ? Tablet
      : Monitor;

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
            应用设置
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

        <div className="hig-scroll max-h-[74dvh] space-y-4 overflow-y-auto px-5 py-4 text-xs">
          {/* 0. Current Device Adaptation & Local Usage Record */}
          {deviceProfile && (
            <div className="hig-hairline space-y-3 rounded-2xl bg-[#FAFAFC] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-semibold text-[#1D1D1F]">
                  <DeviceIcon
                    className="h-4 w-4 text-[#0071E3]"
                    aria-hidden="true"
                  />
                  <span>当前设备适配与本机登录记录</span>
                </div>
                <span className="rounded-full bg-[#0071E3]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#005BB5]">
                  {deviceProfile.typeLabel}模式 · {deviceProfile.dpiTier} ({deviceProfile.estimatedDpi} DPI)
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div className="rounded-xl bg-white px-3 py-2 shadow-2xs">
                  <div className="text-[#86868B]">识别设备</div>
                  <div className="mt-0.5 font-semibold text-[#1D1D1F]">
                    {deviceProfile.label}
                  </div>
                </div>
                <div className="rounded-xl bg-white px-3 py-2 shadow-2xs">
                  <div className="text-[#86868B]">视口 / 屏幕 / 缩放</div>
                  <div className="mt-0.5 font-semibold tabular-nums text-[#1D1D1F]">
                    {deviceProfile.width}×{deviceProfile.height} · 字号 {deviceProfile.fontBasePx}px
                  </div>
                </div>
              </div>

              {deviceRecord && (
                <div className="space-y-1.5 rounded-xl bg-white p-3 text-[11px] shadow-2xs">
                  <div className="flex flex-wrap items-center justify-between gap-1 text-[#424245]">
                    <span>
                      本设备累计使用{" "}
                      <strong className="text-[#1D1D1F] tabular-nums">
                        {deviceRecord.visitCount}
                      </strong>{" "}
                      次
                    </span>
                    <span className="text-[#86868B]">
                      设备编号 #{deviceRecord.deviceId.slice(0, 8)}
                    </span>
                  </div>
                  <div className="text-[#6E6E73]">
                    上次学习：
                    {deviceRecord.lastStudentName
                      ? `${deviceRecord.lastStudentName} · `
                      : ""}
                    {deviceRecord.lastEventTitle || "暂无课程记录"}
                    {deviceRecord.lastDate ? ` (${deviceRecord.lastDate})` : ""}
                  </div>
                  {deviceRecord.lastCloudEmail && (
                    <div className="text-[#005BB5]">
                      上次云端账号：{deviceRecord.lastCloudEmail}
                      {isSignedIn ? "（当前已登录）" : "（点击下方可一键重新登录）"}
                    </div>
                  )}
                </div>
              )}

              {deviceHistory.length > 0 && (
                <div className="space-y-1">
                  <div className="flex items-center gap-1 text-[11px] font-medium text-[#6E6E73]">
                    <History className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>本设备近期使用记录</span>
                  </div>
                  <div className="space-y-1">
                    {deviceHistory.slice(0, 3).map((item, idx) => (
                      <div
                        key={`${item.visitedAt}-${idx}`}
                        className="flex items-center justify-between gap-2 rounded-lg bg-white/80 px-2.5 py-1.5 text-[11px] text-[#515154]"
                      >
                        <span className="truncate">
                          {item.lastEventTitle || item.label}
                          {item.lastDate ? ` · ${item.lastDate}` : ""}
                        </span>
                        <span className="shrink-0 text-[10px] text-[#86868B] tabular-nums">
                          {formatRelativeVisitTime(item.visitedAt)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                {!isSignedIn && onSignInGoogle && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onSignInGoogle();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#0071E3] px-3.5 py-2 font-medium text-white transition hover:bg-[#0077ED]"
                  >
                    <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {deviceRecord?.lastCloudEmail
                        ? "一键重新登录 Google"
                        : "登录 Google 云端同步"}
                    </span>
                  </button>
                )}
                {deviceRecord && onClearDeviceRecord && (
                  <button
                    type="button"
                    onClick={() => {
                      if (!armedClearDevice) {
                        setArmedClearDevice(true);
                        return;
                      }
                      setArmedClearDevice(false);
                      onClearDeviceRecord();
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 font-medium transition ${
                      armedClearDevice
                        ? "border border-[#FCA5A5] bg-[#DC2626] text-white"
                        : "hig-hairline bg-white text-[#515154] hover:bg-[#FEF2F2] hover:text-[#B91C1C]"
                    }`}
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {armedClearDevice ? "再次点击确认清除" : "清除本设备使用记录"}
                    </span>
                  </button>
                )}
              </div>
              <p className="text-[10px] text-[#86868B]">
                说明：设备使用记录仅保存在当前浏览器本地（localStorage），不保存任何密码或密钥。
              </p>
            </div>
          )}

          {/* 1. Google Calendar Sync */}
          <div className="hig-hairline space-y-2.5 rounded-2xl p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 font-semibold text-[#1D1D1F]">
                <CloudDownload
                  className="h-4 w-4 text-[#0071E3]"
                  aria-hidden="true"
                />
                <span>Google Calendar 日历数据源</span>
              </div>
              <span className="rounded-full bg-[#F2F2F7] px-2 py-0.5 text-[11px] text-[#515154]">
                OAuth 只读 + 环境变量备选
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onConnectGoogleCalendar}
                className="rounded-full bg-[#0071E3] px-4 py-2 font-medium text-white transition hover:bg-[#0077ED]"
              >
                Google 账号 OAuth 实时拉取日历
              </button>
              <button
                type="button"
                disabled={syncingCalendar}
                onClick={onSyncGoogleCalendar}
                className="hig-hairline inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 font-medium text-[#1D1D1F] transition hover:bg-[#F5F5F7] disabled:opacity-50"
              >
                <CloudDownload className="h-3.5 w-3.5" aria-hidden="true" />
                {syncingCalendar ? "拉取中..." : "服务端环境变量只读拉取"}
              </button>
            </div>
            {syncMessage && (
              <p className="rounded-xl bg-[#F5F5F7] px-3 py-2 text-[11px] text-[#424245]">
                {syncMessage}
              </p>
            )}
          </div>

          {/* 2. Local Data & Cache Management */}
          <div className="hig-hairline space-y-2.5 rounded-2xl p-4">
            <div className="flex items-center gap-1.5 font-semibold text-[#1D1D1F]">
              <AlertTriangle className="h-4 w-4 text-[#D97706]" aria-hidden="true" />
              <span>本地数据与缓存管理</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onClearPackCache}
                className="hig-hairline inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 font-medium text-[#1D1D1F] transition hover:bg-[#F5F5F7]"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                清除学习直达包 24h 缓存
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!armedReset) {
                    setArmedReset(true);
                    return;
                  }
                  setArmedReset(false);
                  onResetToSnapshot();
                }}
                className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 font-medium transition ${
                  armedReset
                    ? "border border-[#DC2626] bg-[#DC2626] text-white"
                    : "border border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C] hover:bg-[#FEE2E2]"
                }`}
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                {armedReset ? "再次点击确认恢复快照" : "恢复内置课表快照"}
              </button>
            </div>
          </div>

          {/* Info pointer: All AI configs live strictly inside AI Studio */}
          {onOpenAiConnect && (
            <div className="hig-hairline flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#F5FAFF] px-4 py-3 text-[11px] text-[#005BB5]">
              <span className="inline-flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>ChatGPT / DeepSeek / Gemini / Claude 等全部 AI 连接已统一归口至「AI 智学空间」</span>
              </span>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAiConnect();
                }}
                className="shrink-0 rounded-full bg-[#0071E3] px-3 py-1 font-semibold text-white hover:bg-[#0077ED]"
              >
                前往 AI 连接中心
              </button>
            </div>
          )}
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
