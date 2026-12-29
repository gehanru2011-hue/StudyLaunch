import { useEffect, useMemo, useState } from "react";
import {
  Bot,
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  Link2,
  Loader2,
  LogOut,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import type { GeminiLearningPack, StudyEvent } from "../types/study.js";
import {
  buildChatGptLaunchUrl,
  buildCourseTutorPrompt,
  TUTOR_STYLES,
  type TutorStyle,
} from "../utils/tutorPrompt.js";

export interface GptBridgeConfig {
  apiKey: string;
  provider: "openrouter" | "openai";
  baseUrl: string;
  model: string;
  connectedViaOAuth: boolean;
}

export interface ChatGptPlanModelItem {
  id: string;
  name: string;
  contextWindow?: number;
}

export interface ChatGptPlanClientStatus {
  state: "disconnected" | "connected" | "sharing-disabled" | "reauth-required";
  email?: string;
  models?: ChatGptPlanModelItem[];
  usageSettingsUrl: string;
}

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  model?: string;
}

interface AiTutorBridgePanelProps {
  event: StudyEvent;
  pack: GeminiLearningPack | null;
  checkedItems: boolean[];
  gptConfig: GptBridgeConfig;
  hasServerOpenAiKey: boolean;
  onStartOpenRouterOAuth: () => Promise<void>;
  onOpenSettings: () => void;
  onDisconnectGpt: () => void;
}

export function AiTutorBridgePanel({
  event,
  pack,
  checkedItems,
  gptConfig,
  hasServerOpenAiKey,
  onStartOpenRouterOAuth,
  onOpenSettings,
  onDisconnectGpt,
}: AiTutorBridgePanelProps) {
  const [style, setStyle] = useState<TutorStyle>("feynman");
  const [copied, setCopied] = useState(false);
  const [chatByEvent, setChatByEvent] = useState<Record<string, ChatMessage[]>>({});
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  // Official Sign in with ChatGPT (ChatGPT plan usage) state
  const [planStatus, setPlanStatus] = useState<ChatGptPlanClientStatus>({
    state: "disconnected",
    usageSettingsUrl: "https://chatgpt.com/settings/usage",
  });
  const [planModels, setPlanModels] = useState<ChatGptPlanModelItem[]>([]);
  const [selectedPlanModel, setSelectedPlanModel] = useState<string>("");
  const [startingSignIn, setStartingSignIn] = useState(false);
  const [pendingAuthUrl, setPendingAuthUrl] = useState<string | null>(null);
  const [pendingFlow, setPendingFlow] = useState<"loopback" | "paste" | null>(null);
  const [callbackInput, setCallbackInput] = useState("");
  const [completingSignIn, setCompletingSignIn] = useState(false);
  const [planFeedback, setPlanFeedback] = useState<string | null>(null);

  const fetchPlanStatus = async () => {
    try {
      const resp = await fetch("/api/chatgpt-plan/status");
      if (!resp.ok) return;
      const data = (await resp.json()) as ChatGptPlanClientStatus;
      setPlanStatus(data);
      if (data.models && data.models.length > 0) {
        setPlanModels(data.models);
        setSelectedPlanModel((prev) => prev || data.models![0].id);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void fetchPlanStatus();
  }, []);

  const tutorPrompt = useMemo(
    () => buildCourseTutorPrompt(event, pack, checkedItems, style),
    [event, pack, checkedItems, style]
  );

  const messages = chatByEvent[event.id] || [];
  const isChatGptPlanConnected = planStatus.state === "connected";
  const isApiKeyReady = Boolean(gptConfig.apiKey || hasServerOpenAiKey);
  const isGptReady = isChatGptPlanConnected || isApiKeyReady;

  const handleStartChatGptPlanSignIn = async () => {
    setStartingSignIn(true);
    setPlanFeedback(null);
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
      setPlanFeedback(err instanceof Error ? err.message : "发起登录失败");
    } finally {
      setStartingSignIn(false);
    }
  };

  const handleCompletePastedCallback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!callbackInput.trim() || completingSignIn) return;
    setCompletingSignIn(true);
    setPlanFeedback(null);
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
      setPlanStatus(data);
      if (data.models && data.models.length > 0) {
        setPlanModels(data.models);
        setSelectedPlanModel(data.models[0].id);
      }
      setCallbackInput("");
      setPendingAuthUrl(null);
      setPendingFlow(null);
      if (data.state === "sharing-disabled") {
        setPlanFeedback(
          "已登录 ChatGPT，但未勾选允许套餐额度使用权限，请重新点击登录并允许套餐额度。"
        );
      } else {
        setPlanFeedback("已成功连接 ChatGPT 套餐账号，现在可以直接使用套餐额度问答！");
      }
    } catch (err) {
      setPlanFeedback(err instanceof Error ? err.message : "回调解析失败");
    } finally {
      setCompletingSignIn(false);
    }
  };

  const handleRefreshPlanModels = async () => {
    try {
      const resp = await fetch("/api/chatgpt-plan/models?refresh=1");
      const data = (await resp.json()) as {
        models?: ChatGptPlanModelItem[];
        error?: string;
      };
      if (!resp.ok || !data.models) {
        throw new Error(data.error || "刷新模型失败");
      }
      setPlanModels(data.models);
      if (data.models.length > 0 && !selectedPlanModel) {
        setSelectedPlanModel(data.models[0].id);
      }
    } catch (err) {
      setPlanFeedback(err instanceof Error ? err.message : "刷新模型失败");
    }
  };

  const handleDisconnectChatGptPlan = async () => {
    try {
      const resp = await fetch("/api/chatgpt-plan/disconnect", { method: "POST" });
      const data = (await resp.json()) as {
        revoked?: boolean;
        status?: ChatGptPlanClientStatus;
      };
      if (data.status) setPlanStatus(data.status);
      setPlanModels([]);
      setSelectedPlanModel("");
      setPlanFeedback(
        data.revoked
          ? "已断开 ChatGPT 套餐连接并撤销刷新令牌。"
          : "已断开本地连接；如需彻底移除可在 ChatGPT 用量设置中撤销。"
      );
    } catch {
      // ignore
    }
  };

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(tutorPrompt);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  const sendMessageToGpt = async (userContent: string) => {
    const trimmed = userContent.trim();
    if (!trimmed || sending) return;

    const nextMessages: ChatMessage[] = [
      ...messages,
      { role: "user", content: trimmed },
    ];
    setChatByEvent((prev) => ({ ...prev, [event.id]: nextMessages }));
    setDraft("");
    setSending(true);
    setChatError(null);

    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (!isChatGptPlanConnected && gptConfig.apiKey) {
        headers["x-gpt-api-key"] = gptConfig.apiKey;
      }

      const resp = await fetch("/api/gpt/chat", {
        method: "POST",
        headers,
        body: JSON.stringify({
          provider: isChatGptPlanConnected ? "chatgpt-plan" : gptConfig.provider,
          baseUrl: isChatGptPlanConnected ? undefined : gptConfig.baseUrl || undefined,
          model: isChatGptPlanConnected
            ? selectedPlanModel || undefined
            : gptConfig.model || undefined,
          messages: [
            {
              role: "system",
              content:
                "你是 StudyLaunch 内置的高中学科 AI 导师，擅长清晰分步讲解与随堂提问。严格遵守事实准确性，不编造教材页码与公式。",
            },
            ...nextMessages.map((m) => ({ role: m.role, content: m.content })),
          ],
        }),
      });

      const raw = await resp.text();
      let data: { reply?: string; model?: string; error?: string } = {};
      try {
        data = raw ? (JSON.parse(raw) as typeof data) : {};
      } catch {
        // non-JSON
      }

      if (!resp.ok || !data.reply) {
        throw new Error(data.error || `GPT 调用失败 (HTTP ${resp.status})`);
      }

      setChatByEvent((prev) => ({
        ...prev,
        [event.id]: [
          ...nextMessages,
          { role: "assistant", content: data.reply!, model: data.model },
        ],
      }));
    } catch (err) {
      setChatError(err instanceof Error ? err.message : "网络异常");
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Section 1: Course AI Tutor Prompt Builder */}
      <div className="hig-hairline rounded-2xl bg-[#FAFAFC] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="flex items-center gap-1.5 text-sm font-semibold text-[#1D1D1F]">
            <Sparkles className="h-4 w-4 text-[#0071E3]" aria-hidden="true" />
            <span>本节 AI 讲课提示词 (AI Tutor Prompt)</span>
          </h4>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="讲课风格">
            {TUTOR_STYLES.map((item) => {
              const active = style === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setStyle(item.id)}
                  title={item.hint}
                  className={`rounded-full px-3 py-1 text-[11px] font-medium transition ${
                    active
                      ? "bg-[#1D1D1F] text-white"
                      : "hig-hairline bg-white text-[#515154] hover:bg-[#EFEFF4]"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        <pre className="hig-hairline mt-3 max-h-44 overflow-y-auto whitespace-pre-wrap rounded-xl bg-white p-3.5 font-sans text-xs leading-relaxed text-[#3A3A3C]">
          {tutorPrompt}
        </pre>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void sendMessageToGpt(tutorPrompt)}
            disabled={sending}
            className="hig-touch-target inline-flex items-center gap-1.5 rounded-xl bg-[#0071E3] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#0062C4] disabled:opacity-50"
          >
            <Bot className="h-4 w-4" aria-hidden="true" />
            <span>用此提示词让站内 GPT 开讲</span>
          </button>

          <button
            type="button"
            onClick={() => void handleCopyPrompt()}
            className="hig-hairline hig-touch-target inline-flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-medium text-[#1D1D1F] transition hover:bg-[#F2F2F7]"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-[#16A34A]" aria-hidden="true" />
                <span>已复制提示词</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                <span>复制提示词</span>
              </>
            )}
          </button>

          <a
            href={buildChatGptLaunchUrl(tutorPrompt)}
            target="_blank"
            rel="noopener noreferrer"
            className="hig-hairline hig-touch-target inline-flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-medium text-[#1D1D1F] transition hover:bg-[#F2F2F7]"
          >
            <span>带提示词跳转 ChatGPT Web</span>
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </div>
      </div>

      {/* Section 2: Official Sign in with ChatGPT + Fallback GPT Bridge */}
      <div className="hig-hairline rounded-2xl bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Bot className="h-4 w-4 text-[#10A37F]" aria-hidden="true" />
            <h4 className="text-sm font-semibold text-[#1D1D1F]">
              GPT 站内桥接课堂（Sign in with ChatGPT）
            </h4>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                isChatGptPlanConnected
                  ? "bg-[#ECFDF5] text-[#047857]"
                  : isApiKeyReady
                  ? "bg-[#EBF4FF] text-[#005BB5]"
                  : "bg-[#F2F2F7] text-[#515154]"
              }`}
            >
              {isChatGptPlanConnected ? (
                <>
                  <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                  <span>
                    已连接 ChatGPT 套餐
                    {planStatus.email ? ` (${planStatus.email})` : ""}
                  </span>
                </>
              ) : gptConfig.connectedViaOAuth ? (
                `OpenRouter OAuth (${gptConfig.model})`
              ) : isApiKeyReady ? (
                `API Key 已连接 (${gptConfig.model || "gpt-4o-mini"})`
              ) : (
                "未连接"
              )}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {isChatGptPlanConnected ? (
              <>
                {planModels.length > 0 && (
                  <select
                    aria-label="选择 ChatGPT 套餐模型"
                    value={selectedPlanModel}
                    onChange={(e) => setSelectedPlanModel(e.target.value)}
                    className="hig-hairline rounded-lg bg-[#FAFAFC] px-2.5 py-1.5 text-[11px] font-medium text-[#1D1D1F]"
                  >
                    {planModels.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  onClick={() => void handleRefreshPlanModels()}
                  title="刷新 ChatGPT 套餐可用模型列表"
                  className="hig-hairline inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#515154] transition hover:bg-[#F5F5F7]"
                >
                  <RefreshCw className="h-3 w-3" aria-hidden="true" />
                  <span>刷新模型</span>
                </button>
                <a
                  href={planStatus.usageSettingsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hig-hairline inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#0071E3] transition hover:bg-[#F0F7FF]"
                >
                  <span>管理额度</span>
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
                <button
                  type="button"
                  onClick={() => void handleDisconnectChatGptPlan()}
                  className="hig-hairline inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#DC2626] transition hover:bg-[#FEF2F2]"
                >
                  <LogOut className="h-3 w-3" aria-hidden="true" />
                  <span>断开</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={startingSignIn}
                  onClick={() => void handleStartChatGptPlanSignIn()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#10A37F] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#0E8F6F] disabled:opacity-50"
                >
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {startingSignIn ? "正在打开授权..." : "使用 ChatGPT 套餐登录"}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void onStartOpenRouterOAuth()}
                  className="hig-hairline inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#1D1D1F] transition hover:bg-[#F5F5F7]"
                >
                  <Link2 className="h-3 w-3" aria-hidden="true" />
                  <span>OpenRouter</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="hig-hairline inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#515154] transition hover:bg-[#F5F5F7]"
                >
                  <KeyRound className="h-3 w-3" aria-hidden="true" />
                  <span>API Key</span>
                </button>
              </>
            )}

            {messages.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  setChatByEvent((prev) => ({ ...prev, [event.id]: [] }))
                }
                className="hig-hairline inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#6E6E73] transition hover:text-[#1D1D1F]"
              >
                <Trash2 className="h-3 w-3" aria-hidden="true" />
                清空
              </button>
            )}
            {!isChatGptPlanConnected && gptConfig.apiKey && (
              <button
                type="button"
                onClick={onDisconnectGpt}
                className="hig-hairline inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#DC2626] transition hover:bg-[#FEF2F2]"
              >
                断开 Key
              </button>
            )}
          </div>
        </div>

        {/* Remote Paste Callback Flow (OpenMAIC pattern for Cloud Run remote access) */}
        {pendingAuthUrl && (
          <form
            onSubmit={(e) => void handleCompletePastedCallback(e)}
            className="mt-3 space-y-2.5 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5]/60 p-3.5 text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[#065F46]">
                {pendingFlow === "paste"
                  ? "第 2 步：完成远程 ChatGPT 套餐授权（10 分钟内单次有效）"
                  : "已打开 ChatGPT 授权页（本机将自动跳转，也可手动粘贴回调地址）"}
              </span>
              <a
                href={pendingAuthUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[11px] font-medium text-[#047857] underline"
              >
                重新打开授权页
              </a>
            </div>
            <p className="text-[11px] leading-relaxed text-[#047857]">
              在刚打开的 OpenAI 页面登录并允许套餐额度后，浏览器会跳转到{" "}
              <code className="rounded bg-white px-1 py-0.5">
                http://127.0.0.1:...
              </code>
              （远程访问时该页打不开属正常现象）。请直接<strong>复制浏览器地址栏的完整 URL</strong>{" "}
              粘贴到下方完成绑定：
            </p>
            <div className="flex gap-2">
              <input
                type="url"
                required
                value={callbackInput}
                onChange={(e) => setCallbackInput(e.target.value)}
                placeholder="粘贴 http://127.0.0.1:xxxxx/auth/callback?code=...&state=..."
                className="hig-hairline flex-1 rounded-lg bg-white px-3 py-2 text-xs text-[#1D1D1F] focus:border-[#10A37F] focus:outline-none"
              />
              <button
                type="submit"
                disabled={completingSignIn || !callbackInput.trim()}
                className="rounded-lg bg-[#10A37F] px-3.5 py-2 font-semibold text-white transition hover:bg-[#0E8F6F] disabled:opacity-50"
              >
                {completingSignIn ? "验证中..." : "完成绑定"}
              </button>
            </div>
          </form>
        )}

        {planFeedback && (
          <p className="mt-2.5 rounded-xl bg-[#F5F5F7] px-3.5 py-2 text-[11px] text-[#3A3A3C]">
            {planFeedback}
          </p>
        )}

        {!isGptReady && !pendingAuthUrl && (
          <p className="mt-2.5 rounded-xl bg-[#F5F5F7] px-3.5 py-2.5 text-[11px] leading-relaxed text-[#515154]">
            点击「<strong>使用 ChatGPT 套餐登录</strong>」可通过 OpenAI 官方{" "}
            <code>Sign in with ChatGPT</code> 协议（与 OpenMAIC 相同机制）直接使用你的 ChatGPT 套餐额度调用 Responses API 讲课答疑，不会访问你的 ChatGPT 历史对话。
          </p>
        )}

        {/* Chat History */}
        {messages.length > 0 && (
          <div className="mt-3 max-h-80 space-y-3 overflow-y-auto rounded-xl bg-[#FAFAFC] p-3.5">
            {messages.map((msg, idx) => (
              <div
                key={idx}
                className={`flex ${
                  msg.role === "user" ? "justify-end" : "justify-start"
                }`}
              >
                <div
                  className={`max-w-[88%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                    msg.role === "user"
                      ? "bg-[#0071E3] text-white"
                      : "hig-hairline bg-white text-[#1D1D1F]"
                  }`}
                >
                  {msg.content}
                  {msg.model && (
                    <div className="mt-1.5 text-[10px] text-[#86868B]">
                      模型：{msg.model}
                    </div>
                  )}
                </div>
              </div>
            ))}
            {sending && (
              <div className="flex items-center gap-2 text-xs text-[#6E6E73]">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                <span>GPT 正在备课并回复...</span>
              </div>
            )}
          </div>
        )}

        {chatError && (
          <div
            role="alert"
            className="mt-3 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]"
          >
            {chatError}
          </div>
        )}

        {/* Chat Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessageToGpt(draft);
          }}
          className="mt-3 flex gap-2"
        >
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={`围绕「${event.title}」向 GPT 追问或提交你的解答...`}
            className="hig-hairline hig-touch-target flex-1 rounded-xl bg-[#FAFAFC] px-3.5 py-2 text-xs text-[#1D1D1F] focus:border-[#0071E3] focus:bg-white focus:outline-none"
          />
          <button
            type="submit"
            disabled={sending || !draft.trim()}
            className="hig-touch-target inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1D1D1F] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#3A3A3C] disabled:opacity-40"
          >
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
            <span>发送</span>
          </button>
        </form>
      </div>
    </div>
  );
}
