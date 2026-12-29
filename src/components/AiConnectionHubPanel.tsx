import { useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  KeyRound,
  Link2,
  Loader2,
  LogOut,
  Plug,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import type { GptBridgeConfig } from "./AiTutorBridgePanel.js";

export interface ChatGptPlanModelItem {
  id: string;
  name: string;
  contextWindow?: number;
}

export interface ChatGptPlanClientStatus {
  state: "disconnected" | "connected" | "sharing-disabled" | "reauth-required";
  email?: string;
  accountId?: string;
  planType?: string;
  models?: ChatGptPlanModelItem[];
  usageSettingsUrl: string;
}

interface AiConnectionHubPanelProps {
  planStatus: ChatGptPlanClientStatus;
  planModels: ChatGptPlanModelItem[];
  selectedPlanModel: string;
  onSelectPlanModel: (modelId: string) => void;
  onPlanStatusUpdated: (
    status: ChatGptPlanClientStatus,
    models?: ChatGptPlanModelItem[]
  ) => void;
  gptConfig: GptBridgeConfig;
  hasServerOpenAiKey: boolean;
  onStartOpenRouterOAuth: () => Promise<void>;
  onOpenSettings: () => void;
  onDisconnectGpt: () => void;
}

export function AiConnectionHubPanel({
  planStatus,
  planModels,
  selectedPlanModel,
  onSelectPlanModel,
  onPlanStatusUpdated,
  gptConfig,
  hasServerOpenAiKey,
  onStartOpenRouterOAuth,
  onOpenSettings,
  onDisconnectGpt,
}: AiConnectionHubPanelProps) {
  const [startingSignIn, setStartingSignIn] = useState(false);
  const [pendingAuthUrl, setPendingAuthUrl] = useState<string | null>(null);
  const [pendingFlow, setPendingFlow] = useState<"loopback" | "paste" | null>(null);
  const [callbackInput, setCallbackInput] = useState("");
  const [completingSignIn, setCompletingSignIn] = useState(false);
  const [refreshingModels, setRefreshingModels] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const isChatGptConnected = planStatus.state === "connected";
  const isApiKeyReady = Boolean(gptConfig.apiKey || hasServerOpenAiKey);
  const activeChannelLabel = isChatGptConnected
    ? `Sign in with ChatGPT${planStatus.email ? ` (${planStatus.email})` : ""}`
    : gptConfig.connectedViaOAuth
    ? `OpenRouter OAuth (${gptConfig.model || "openai/gpt-4o-mini"})`
    : isApiKeyReady
    ? `自定义 / OpenAI API Key (${gptConfig.model || "gpt-4o-mini"})`
    : "尚未连接任何 AI 通道";

  const handleStartChatGptPlanSignIn = async () => {
    setStartingSignIn(true);
    setFeedback(null);
    try {
      const resp = await fetch("/api/chatgpt-plan/sign-in/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ origin: window.location.origin }),
      });
      const data = (await resp.json()) as {
        authorizationUrl?: string;
        flow?: "loopback" | "paste";
        error?: string;
      };
      if (!resp.ok || !data.authorizationUrl) {
        throw new Error(data.error || "无法发起 ChatGPT 登录");
      }
      setPendingAuthUrl(data.authorizationUrl);
      setPendingFlow(data.flow || "paste");
      window.open(data.authorizationUrl, "_blank", "noopener,noreferrer");
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "发起登录失败");
    } finally {
      setStartingSignIn(false);
    }
  };

  const handleCompletePastedCallback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!callbackInput.trim() || completingSignIn) return;
    setCompletingSignIn(true);
    setFeedback(null);
    try {
      const resp = await fetch("/api/chatgpt-plan/sign-in/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ callbackUrl: callbackInput.trim() }),
      });
      const data = (await resp.json()) as ChatGptPlanClientStatus & {
        error?: string;
      };
      if (!resp.ok) {
        throw new Error(data.error || "完成登录失败");
      }
      onPlanStatusUpdated(data, data.models);
      setCallbackInput("");
      setPendingAuthUrl(null);
      setPendingFlow(null);
      setFeedback(
        data.state === "sharing-disabled"
          ? "已登录 ChatGPT，但未勾选允许套餐额度权限，请重新点击登录并勾选允许。"
          : "已成功连接 ChatGPT 套餐账号！AI 讲课、针对性出题、错题深度解析与结课报告均已就绪。"
      );
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "回调解析失败");
    } finally {
      setCompletingSignIn(false);
    }
  };

  const handleRefreshModels = async () => {
    setRefreshingModels(true);
    setFeedback(null);
    try {
      const resp = await fetch("/api/chatgpt-plan/models?refresh=1");
      const data = (await resp.json()) as {
        models?: ChatGptPlanModelItem[];
        error?: string;
      };
      if (!resp.ok || !data.models) {
        throw new Error(data.error || "刷新模型失败");
      }
      onPlanStatusUpdated(planStatus, data.models);
      setFeedback(`已刷新 ${data.models.length} 个可用 ChatGPT 套餐模型。`);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "刷新模型失败");
    } finally {
      setRefreshingModels(false);
    }
  };

  const handleDisconnectChatGpt = async () => {
    try {
      const resp = await fetch("/api/chatgpt-plan/disconnect", { method: "POST" });
      const data = (await resp.json()) as {
        revoked?: boolean;
        status?: ChatGptPlanClientStatus;
      };
      if (data.status) {
        onPlanStatusUpdated(data.status, []);
      }
      setFeedback(
        data.revoked
          ? "已断开 ChatGPT 套餐连接并撤销刷新令牌。"
          : "已断开本地连接；如需彻底移除可在 ChatGPT 用量设置中撤销。"
      );
    } catch {
      // ignore
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      {/* Active Status Summary Banner */}
      <div
        className={`hig-card flex flex-wrap items-center justify-between gap-3 p-5 ${
          isChatGptConnected || isApiKeyReady
            ? "border-[#10B981]/30 bg-gradient-to-r from-[#ECFDF5]/80 via-white to-[#F0F7FF]/60"
            : "bg-white"
        }`}
      >
        <div className="flex items-center gap-3">
          <div
            className={`flex h-11 w-11 items-center justify-center rounded-2xl ${
              isChatGptConnected || isApiKeyReady
                ? "bg-[#ECFDF5] text-[#047857]"
                : "bg-[#F5F5F7] text-[#6E6E73]"
            }`}
          >
            {isChatGptConnected || isApiKeyReady ? (
              <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Plug className="h-5 w-5" aria-hidden="true" />
            )}
          </div>
          <div>
            <div className="text-[11px] font-medium uppercase tracking-wider text-[#86868B]">
              当前激活 AI 通道
            </div>
            <div className="mt-0.5 text-sm font-semibold text-[#1D1D1F]">
              {activeChannelLabel}
            </div>
          </div>
        </div>

        <span
          className={`rounded-full px-3 py-1 text-xs font-semibold ${
            isChatGptConnected || isApiKeyReady
              ? "bg-[#ECFDF5] text-[#047857]"
              : "bg-[#F2F2F7] text-[#6E6E73]"
          }`}
        >
          {isChatGptConnected || isApiKeyReady ? "● 已就绪" : "○ 未连接"}
        </span>
      </div>

      {feedback && (
        <div className="rounded-2xl border border-[#CFE3FF] bg-[#F5FAFF] px-4 py-3 text-xs text-[#005BB5]">
          {feedback}
        </div>
      )}

      {/* Channel 1: Official Sign in with ChatGPT (Primary Recommended) */}
      <div className="hig-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#10A37F]" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-[#1D1D1F]">
                Sign in with ChatGPT（官方套餐 OAuth）
              </h3>
              <span className="rounded-full bg-[#ECFDF5] px-2 py-0.5 text-[10px] font-semibold text-[#047857]">
                推荐 · 免 API Key
              </span>
            </div>
            <p className="text-xs leading-relaxed text-[#6E6E73]">
              通过 OpenAI 官方 Sign in with ChatGPT 协议（PKCE 安全授权）直接使用你的 ChatGPT 套餐额度，不访问你的历史对话。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isChatGptConnected ? (
              <>
                <button
                  type="button"
                  disabled={refreshingModels}
                  onClick={() => void handleRefreshModels()}
                  className="hig-hairline inline-flex h-9 items-center gap-1.5 rounded-full bg-white px-3.5 text-xs font-medium text-[#1D1D1F] transition hover:bg-[#F5F5F7]"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${refreshingModels ? "animate-spin" : ""}`}
                    aria-hidden="true"
                  />
                  <span>刷新模型</span>
                </button>
                <a
                  href={planStatus.usageSettingsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hig-hairline inline-flex h-9 items-center gap-1 rounded-full bg-white px-3.5 text-xs font-medium text-[#515154] transition hover:bg-[#F5F5F7]"
                >
                  <span>额度设置</span>
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
                <button
                  type="button"
                  onClick={() => void handleDisconnectChatGpt()}
                  className="hig-hairline inline-flex h-9 items-center gap-1 rounded-full bg-white px-3.5 text-xs font-medium text-[#DC2626] transition hover:bg-[#FEF2F2]"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>断开</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={startingSignIn}
                onClick={() => void handleStartChatGptPlanSignIn()}
                className="inline-flex h-10 items-center gap-2 rounded-full bg-[#10A37F] px-5 text-xs font-semibold text-white shadow-xs transition hover:bg-[#0D8A6A] disabled:opacity-60"
              >
                {startingSignIn ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                )}
                <span>使用 ChatGPT 套餐登录</span>
              </button>
            )}
          </div>
        </div>

        {/* Model Selector when connected */}
        {isChatGptConnected && planModels.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#F5F5F7]/80 px-4 py-2.5 text-xs">
            <span className="font-medium text-[#515154]">当前默认调用模型</span>
            <select
              aria-label="选择 ChatGPT 套餐模型"
              value={selectedPlanModel}
              onChange={(e) => onSelectPlanModel(e.target.value)}
              className="hig-hairline h-8 rounded-full bg-white px-3 text-xs font-semibold text-[#1D1D1F]"
            >
              {planModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* OAuth Callback Paste Helper */}
        {pendingAuthUrl && (
          <form
            onSubmit={(e) => void handleCompletePastedCallback(e)}
            className="mt-4 space-y-2.5 rounded-2xl border border-[#10A37F]/25 bg-[#F0FDF9] p-4 text-xs"
          >
            <p className="font-semibold text-[#065F46]">
              {pendingFlow === "loopback"
                ? "已打开 OpenAI 官方授权页：完成登录后会自动回跳，如未自动回跳请粘贴最终地址栏 URL："
                : "已打开 OpenAI 官方授权页：请在新窗口完成登录授权，然后将跳转后的完整地址栏 URL 粘贴到下方完成连接："}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={callbackInput}
                onChange={(e) => setCallbackInput(e.target.value)}
                placeholder="粘贴 http://localhost:1455/auth/callback?code=... 完整链接"
                className="hig-hairline h-9 min-w-[220px] flex-1 rounded-full bg-white px-4 text-xs text-[#1D1D1F] focus:border-[#10A37F] focus:outline-none"
              />
              <button
                type="submit"
                disabled={completingSignIn || !callbackInput.trim()}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#10A37F] px-4 text-xs font-semibold text-white transition hover:bg-[#0D8A6A] disabled:opacity-50"
              >
                {completingSignIn && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>完成连接</span>
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Channel 2 & 3: OpenRouter OAuth & Custom API Key */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="hig-card flex flex-col justify-between p-5">
          <div>
            <div className="flex items-center gap-2">
              <Link2 className="h-4 w-4 text-[#0071E3]" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-[#1D1D1F]">
                OpenRouter OAuth
              </h3>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-[#6E6E73]">
              一键授权连接 OpenRouter，支持多模态视觉模型（识图解析学生截图与笔记）。
            </p>
          </div>
          <div className="mt-4 flex items-center justify-between gap-2">
            <span className="text-[11px] text-[#6E6E73]">
              {gptConfig.connectedViaOAuth ? "已连接" : "未连接"}
            </span>
            <button
              type="button"
              onClick={() => void onStartOpenRouterOAuth()}
              className="hig-hairline inline-flex h-9 items-center gap-1.5 rounded-full bg-white px-4 text-xs font-semibold text-[#0071E3] transition hover:border-[#0071E3]/40 hover:bg-[#F0F7FF]"
            >
              <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{gptConfig.connectedViaOAuth ? "重新授权" : "一键连接"}</span>
            </button>
          </div>
        </div>

        <div className="hig-card flex flex-col justify-between p-5">
          <div>
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-[#1D1D1F]" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-[#1D1D1F]">
                OpenAI / 兼容 API Key
              </h3>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-[#6E6E73]">
              支持填写 OpenAI、DeepSeek、硅基流动等任意 OpenAI 兼容接口地址与模型。
            </p>
          </div>
          <div className="mt-4 flex items-center justify-between gap-2">
            <span className="text-[11px] text-[#6E6E73]">
              {gptConfig.apiKey
                ? `已配置 (${gptConfig.model || "默认"})`
                : hasServerOpenAiKey
                ? "已启用服务端密钥"
                : "未配置"}
            </span>
            <div className="flex items-center gap-1.5">
              {gptConfig.apiKey && (
                <button
                  type="button"
                  onClick={onDisconnectGpt}
                  className="hig-hairline inline-flex h-9 items-center rounded-full bg-white px-3 text-xs font-medium text-[#DC2626] hover:bg-[#FEF2F2]"
                >
                  清除
                </button>
              )}
              <button
                type="button"
                onClick={onOpenSettings}
                className="hig-hairline inline-flex h-9 items-center gap-1.5 rounded-full bg-white px-4 text-xs font-semibold text-[#1D1D1F] transition hover:bg-[#F5F5F7]"
              >
                <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                <span>配置密钥</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
