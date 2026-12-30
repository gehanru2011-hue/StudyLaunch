import {
  CheckCircle2,
  LogIn,
  Monitor,
  Play,
  Smartphone,
  Tablet,
  X,
} from "lucide-react";
import type { DeviceProfile } from "../utils/deviceProfile.js";
import {
  formatRelativeVisitTime,
  type DeviceUsageRecord,
} from "../utils/deviceRecord.js";

interface DeviceWelcomeProps {
  deviceProfile: DeviceProfile;
  previousRecord: DeviceUsageRecord | null;
  currentRecord: DeviceUsageRecord | null;
  isSignedIn: boolean;
  currentUserEmail?: string | null;
  dismissed: boolean;
  onDismiss: () => void;
  onResumeLastSession: () => void;
  onQuickSignIn: () => void;
  onOpenSettings: () => void;
}

export default function DeviceWelcome({
  deviceProfile,
  previousRecord,
  currentRecord,
  isSignedIn,
  currentUserEmail,
  dismissed,
  onDismiss,
  onResumeLastSession,
  onQuickSignIn,
  onOpenSettings,
}: DeviceWelcomeProps) {
  if (dismissed || !previousRecord || !currentRecord) return null;

  const DeviceIcon =
    deviceProfile.type === "phone"
      ? Smartphone
      : deviceProfile.type === "tablet"
      ? Tablet
      : Monitor;

  const relativeTime = formatRelativeVisitTime(previousRecord.lastSeenAt);
  const rememberedEmail = previousRecord.lastCloudEmail;

  return (
    <div className="studylaunch-shell mx-auto mt-2.5 max-w-[1440px] px-3 sm:mt-3 sm:px-6">
      <div
        role="status"
        className="device-welcome-banner hig-fade-up flex flex-col gap-2.5 rounded-2xl px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-4"
      >
        <div className="flex min-w-0 items-start gap-2.5 sm:items-center">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#0071E3]/10 text-[#0071E3]">
            <DeviceIcon className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-[#1D1D1F]">
              <span>欢迎回来 · {deviceProfile.label}</span>
              <span className="rounded-full bg-[#0071E3]/10 px-2 py-0.5 text-[10px] font-semibold text-[#005BB5] tabular-nums">
                本设备第 {currentRecord.visitCount} 次
              </span>
              <span className="rounded-full bg-black/[0.05] px-2 py-0.5 text-[10px] font-medium text-[#515154] tabular-nums">
                {deviceProfile.dpiTier} · {deviceProfile.estimatedDpi} DPI
              </span>
            </div>
            <p className="mt-0.5 truncate text-[11px] text-[#6E6E73]">
              上次使用：{relativeTime}
              {previousRecord.lastStudentName
                ? ` · ${previousRecord.lastStudentName}`
                : ""}
              {previousRecord.lastEventTitle
                ? ` · 《${previousRecord.lastEventTitle}》`
                : ""}
              {rememberedEmail && !isSignedIn
                ? ` · 上次账号 ${rememberedEmail}`
                : ""}
              {isSignedIn && currentUserEmail
                ? ` · 已同步 ${currentUserEmail}`
                : ""}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:shrink-0">
          {(previousRecord.lastDate || previousRecord.lastEventId) && (
            <button
              type="button"
              onClick={onResumeLastSession}
              className="hig-pill-primary inline-flex h-8 items-center gap-1 rounded-full px-3 text-[11px] font-semibold text-white"
            >
              <Play className="h-3 w-3 fill-current" aria-hidden="true" />
              <span>继续上次学习</span>
            </button>
          )}

          {!isSignedIn ? (
            <button
              type="button"
              onClick={onQuickSignIn}
              className="hig-hairline inline-flex h-8 items-center gap-1 rounded-full bg-white px-3 text-[11px] font-semibold text-[#0071E3] transition hover:bg-[#F0F7FF]"
            >
              <LogIn className="h-3 w-3" aria-hidden="true" />
              <span>{rememberedEmail ? "一键重新登录" : "登录云端同步"}</span>
            </button>
          ) : (
            <span className="inline-flex h-8 items-center gap-1 rounded-full bg-[#ECFDF5] px-2.5 text-[11px] font-semibold text-[#047857]">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>云端已登录</span>
            </span>
          )}

          <button
            type="button"
            onClick={onOpenSettings}
            className="hig-hairline inline-flex h-8 items-center rounded-full bg-white/90 px-2.5 text-[11px] font-medium text-[#515154] transition hover:bg-[#F5F5F7]"
          >
            设备记录
          </button>

          <button
            type="button"
            onClick={onDismiss}
            aria-label="收起设备欢迎提示"
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#86868B] transition hover:bg-black/[0.06] hover:text-[#1D1D1F]"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
