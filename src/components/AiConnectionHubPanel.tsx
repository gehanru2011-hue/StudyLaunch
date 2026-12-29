import { useEffect, useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  Loader2,
  LogOut,
  Plug,
  RefreshCw,
  Server,
  ShieldCheck,
  Zap,
} from "lucide-react";
import type { AiProviderId, GptBridgeConfig } from "./AiTutorBridgePanel.js";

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

interface ProviderPreset {
  id: AiProviderId;
  name: string;
  badge: string;
  tagline: string;
  defaultBaseUrl: string;
  defaultModel: string;
  models: string[];
  keyPlaceholder: string;
  keyOptional?: boolean;
  supportsOAuth?: boolean;
}

export const AI_PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: "deepseek",
    name: "DeepSeek",
    badge: "高性价比",
    tagline: "深度求索官方 API（支持 DeepSeek-V3 / R1 推理模型）",
    defaultBaseUrl: "https://api.deepseek.com/v1",
    defaultModel: "deepseek-chat",
    models: ["deepseek-chat", "deepseek-reasoner"],
    keyPlaceholder: "sk-...",
  },
  {
    id: "gemini",
    name: "Google Gemini",
    badge: "多模态强",
    tagline: "Google AI Studio 官方 OpenAI 兼容端点（支持识图与长上下文）",
    defaultBaseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    defaultModel: "gemini-2.5-flash",
    models: ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.0-flash"],
    keyPlaceholder: "AIza...",
  },
  {
    id: "claude",
    name: "Anthropic Claude",
    badge: "原生协议",
    tagline: "自动适配 Anthropic 原生 /v1/messages 协议（也支持中转站）",
    defaultBaseUrl: "https://api.anthropic.com/v1",
    defaultModel: "claude-sonnet-4-20250514",
    models: [
      "claude-sonnet-4-20250514",
      "claude-3-7-sonnet-latest",
      "claude-3-5-haiku-latest",
    ],
    keyPlaceholder: "sk-ant-...",
  },
  {
    id: "openai",
    name: "OpenAI",
    badge: "官方 API",
    tagline: "OpenAI 官方 GPT-4o / o4-mini 接口",
    defaultBaseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4o-mini",
    models: ["gpt-4o-mini", "gpt-4o", "o4-mini", "gpt-4.1-mini"],
    keyPlaceholder: "sk-proj-...",
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    badge: "聚合 · OAuth",
    tagline: "一个账号聚合 GPT / Claude / Gemini / DeepSeek（支持一键 OAuth）",
    defaultBaseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "openai/gpt-4o-mini",
    models: [
      "openai/gpt-4o-mini",
      "anthropic/claude-3.7-sonnet",
      "google/gemini-2.5-flash",
      "deepseek/deepseek-chat-v3-0324",
    ],
    keyPlaceholder: "sk-or-v1-...",
    supportsOAuth: true,
  },
  {
    id: "siliconflow",
    name: "硅基流动 SiliconFlow",
    badge: "国内直连",
    tagline: "国内高速直连 DeepSeek-V3 / R1 / Qwen 等开源旗舰",
    defaultBaseUrl: "https://api.siliconflow.cn/v1",
    defaultModel: "deepseek-ai/DeepSeek-V3",
    models: [
      "deepseek-ai/DeepSeek-V3",
      "deepseek-ai/DeepSeek-R1",
      "Qwen/Qwen2.5-72B-Instruct",
    ],
    keyPlaceholder: "sk-...",
  },
  {
    id: "qwen",
    name: "通义千问 Qwen",
    badge: "阿里云百炼",
    tagline: "阿里云百炼 DashScope 兼容模式，国内稳定低延迟",
    defaultBaseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    defaultModel: "qwen-plus",
    models: ["qwen-plus", "qwen-max", "qwen-turbo", "qwq-plus"],
    keyPlaceholder: "sk-...",
  },
  {
    id: "kimi",
    name: "Kimi (Moonshot)",
    badge: "长文本",
    tagline: "月之暗面 Moonshot 官方 API，擅长长文档与中文辅导",
    defaultBaseUrl: "https://api.moonshot.cn/v1",
    defaultModel: "moonshot-v1-8k",
    models: ["moonshot-v1-8k", "moonshot-v1-32k", "moonshot-v1-128k"],
    keyPlaceholder: "sk-...",
  },
  {
    id: "glm",
    name: "智谱 GLM",
    badge: "国内直连",
    tagline: "智谱 AI 开放平台（GLM-4-Plus / Flash）",
    defaultBaseUrl: "https://open.bigmodel.cn/api/paas/v4",
    defaultModel: "glm-4-flash",
    models: ["glm-4-flash", "glm-4-plus", "glm-4-air"],
    keyPlaceholder: "API Key...",
  },
  {
    id: "xai",
    name: "xAI Grok",
    badge: "Grok 3",
    tagline: "xAI 官方 Grok 3 / Grok 3 Mini 接口",
    defaultBaseUrl: "https://api.x.ai/v1",
    defaultModel: "grok-3-mini",
    models: ["grok-3-mini", "grok-3"],
    keyPlaceholder: "xai-...",
  },
  {
    id: "groq",
    name: "Groq",
    badge: "极速推理",
    tagline: "Groq 超低延迟 LPU 推理引擎",
    defaultBaseUrl: "https://api.groq.com/openai/v1",
    defaultModel: "llama-3.3-70b-versatile",
    models: ["llama-3.3-70b-versatile", "deepseek-r1-distill-llama-70b"],
    keyPlaceholder: "gsk_...",
  },
  {
    id: "ollama",
    name: "本地 Ollama",
    badge: "免费离线",
    tagline: "连接本机或局域网 Ollama 模型（无需 API Key）",
    defaultBaseUrl: "http://localhost:11434/v1",
    defaultModel: "qwen2.5:14b",
    models: ["qwen2.5:14b", "deepseek-r1:14b", "llama3.2"],
    keyPlaceholder: "本地模型可留空",
    keyOptional: true,
  },
  {
    id: "custom",
    name: "第三方自定义 (Chatbox 风格)",
    badge: "任意中转站",
    tagline: "支持 One-API / New-API / 任意 OpenAI 兼容聚合站与自定义模型名",
    defaultBaseUrl: "",
    defaultModel: "",
    models: [],
    keyPlaceholder: "输入第三方中转站 API Key",
  },
];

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
  hasServerGeminiKey?: boolean;
  sessionGeminiKey?: string;
  onSaveSessionGeminiKey?: (key: string) => void;
  onSaveGptConfig: (config: GptBridgeConfig) => void;
  onStartOpenRouterOAuth: () => Promise<void>;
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
  hasServerGeminiKey,
  sessionGeminiKey = "",
  onSaveSessionGeminiKey,
  onSaveGptConfig,
  onStartOpenRouterOAuth,
  onDisconnectGpt,
}: AiConnectionHubPanelProps) {
  const [geminiKeyDraft, setGeminiKeyDraft] = useState(sessionGeminiKey);
  // ChatGPT Plan OAuth local UI states
  const [startingSignIn, setStartingSignIn] = useState(false);
  const [pendingAuthUrl, setPendingAuthUrl] = useState<string | null>(null);
  const [pendingFlow, setPendingFlow] = useState<"loopback" | "paste" | null>(null);
  const [callbackInput, setCallbackInput] = useState("");
  const [completingSignIn, setCompletingSignIn] = useState(false);
  const [refreshingModels, setRefreshingModels] = useState(false);

  // Chatbox-style Provider Configuration states
  const [selectedProvider, setSelectedProvider] = useState<AiProviderId>(
    gptConfig.provider || "deepseek"
  );
  const [customName, setCustomName] = useState(gptConfig.customProviderName || "");
  const [apiKeyDraft, setApiKeyDraft] = useState(gptConfig.apiKey || "");
  const [baseUrlDraft, setBaseUrlDraft] = useState(gptConfig.baseUrl || "");
  const [modelDraft, setModelDraft] = useState(gptConfig.model || "");
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const activePreset =
    AI_PROVIDER_PRESETS.find((p) => p.id === selectedProvider) ||
    AI_PROVIDER_PRESETS[0];

  // Sync form when switching provider tab
  const handleSelectProvider = (id: AiProviderId) => {
    setSelectedProvider(id);
    setTestResult(null);
    const preset = AI_PROVIDER_PRESETS.find((p) => p.id === id);
    if (!preset) return;
    if (gptConfig.provider === id) {
      setApiKeyDraft(gptConfig.apiKey || "");
      setBaseUrlDraft(gptConfig.baseUrl || preset.defaultBaseUrl);
      setModelDraft(gptConfig.model || preset.defaultModel);
      setCustomName(gptConfig.customProviderName || "");
    } else {
      setApiKeyDraft("");
      setBaseUrlDraft(preset.defaultBaseUrl);
      setModelDraft(preset.defaultModel);
      if (id !== "custom") setCustomName("");
    }
  };

  useEffect(() => {
    const preset = AI_PROVIDER_PRESETS.find((p) => p.id === gptConfig.provider);
    if (gptConfig.provider) {
      setSelectedProvider(gptConfig.provider);
      setApiKeyDraft(gptConfig.apiKey || "");
      setBaseUrlDraft(gptConfig.baseUrl || preset?.defaultBaseUrl || "");
      setModelDraft(gptConfig.model || preset?.defaultModel || "");
      setCustomName(gptConfig.customProviderName || "");
    }
  }, [gptConfig]);

  const isChatGptConnected = planStatus.state === "connected";
  const isOllamaActive =
    gptConfig.provider === "ollama" || (gptConfig.baseUrl || "").includes("11434");
  const isApiKeyReady = Boolean(gptConfig.apiKey || hasServerOpenAiKey || isOllamaActive);

  const currentProviderPreset = AI_PROVIDER_PRESETS.find(
    (p) => p.id === gptConfig.provider
  );
  const activeChannelLabel = isChatGptConnected
    ? `Sign in with ChatGPT${planStatus.email ? ` (${planStatus.email})` : ""}`
    : isApiKeyReady
    ? `${
        gptConfig.provider === "custom" && gptConfig.customProviderName
          ? gptConfig.customProviderName
          : currentProviderPreset?.name || gptConfig.provider
      } · ${gptConfig.model || currentProviderPreset?.defaultModel || "默认模型"}`
    : "尚未连接任何 AI 通道";

  // ── Official Sign in with ChatGPT OAuth Handlers ──────────────────────────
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
          : "已成功连接 ChatGPT 套餐账号！"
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
          : "已断开本地连接。"
      );
    } catch {
      // ignore
    }
  };

  // ── Chatbox-style Provider Test & Save Handlers ───────────────────────────
  const handleTestConnection = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const resp = await fetch("/api/ai/test-connection", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: selectedProvider,
          baseUrl: baseUrlDraft.trim() || activePreset.defaultBaseUrl,
          model: modelDraft.trim() || activePreset.defaultModel,
          apiKey: apiKeyDraft.trim(),
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        model?: string;
        latencyMs?: number;
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || "连接失败，请检查 API Key、域名与模型名称。");
      }
      setTestResult({
        ok: true,
        message: `连接成功！模型 ${data.model} 响应正常（耗时 ${data.latencyMs}ms）`,
      });
    } catch (err) {
      setTestResult({
        ok: false,
        message: err instanceof Error ? err.message : "测试连接失败",
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSaveProviderConfig = () => {
    if (!apiKeyDraft.trim() && !activePreset.keyOptional) {
      setTestResult({ ok: false, message: "请先输入 API Key 再保存。" });
      return;
    }
    if (selectedProvider === "custom" && !baseUrlDraft.trim()) {
      setTestResult({
        ok: false,
        message: "自定义服务商必须填写 API Base URL（例如 https://your-relay.com/v1）。",
      });
      return;
    }
    onSaveGptConfig({
      provider: selectedProvider,
      apiKey: apiKeyDraft.trim(),
      baseUrl: baseUrlDraft.trim() || activePreset.defaultBaseUrl,
      model: modelDraft.trim() || activePreset.defaultModel,
      connectedViaOAuth: false,
      customProviderName:
        selectedProvider === "custom"
          ? customName.trim() || "第三方自定义"
          : undefined,
    });
    setFeedback(
      `已保存并切换至「${
        selectedProvider === "custom"
          ? customName.trim() || "第三方自定义"
          : activePreset.name
      }」（模型：${modelDraft.trim() || activePreset.defaultModel || "默认"}）。`
    );
    setTestResult({ ok: true, message: "配置已保存，全站 AI 功能立即生效。" });
  };

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      {/* Top Active Channel Summary */}
      <div
        className={`hig-card flex flex-wrap items-center justify-between gap-3 p-4.5 ${
          isChatGptConnected || isApiKeyReady
            ? "border-[#10B981]/30 bg-gradient-to-r from-[#ECFDF5]/80 via-white to-[#F0F7FF]/60"
            : "bg-white"
        }`}
      >
        <div className="flex items-center gap-3">
          <div
            className={`flex h-10 w-10 items-center justify-center rounded-2xl ${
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
            <div className="flex flex-wrap items-center gap-2 text-[10px] font-semibold uppercase tracking-wider text-[#86868B]">
              <span>当前生效的 AI 通道</span>
              {(isChatGptConnected || isApiKeyReady) && (
                <span className="rounded-full bg-[#EAF3FF] px-2 py-0.5 text-[10px] font-semibold normal-case text-[#0071E3]">
                  智能路由 · 有哪个用哪个
                  {isChatGptConnected && isApiKeyReady ? "（双通道自动容灾）" : ""}
                </span>
              )}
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
          {isChatGptConnected || isApiKeyReady ? "● 在线就绪" : "○ 未连接"}
        </span>
      </div>

      {feedback && (
        <div className="rounded-2xl border border-[#CFE3FF] bg-[#F5FAFF] px-4 py-2.5 text-xs text-[#005BB5]">
          {feedback}
        </div>
      )}

      {/* Priority Channel: Official OAuth / Token Plan Login (OpenMAIC-inspired) */}
      <div className="hig-card space-y-4 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#10A37F]" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-[#1D1D1F]">
                官方套餐与聚合账号 OAuth 一键登录（免手动填 Key）
              </h3>
              <span className="rounded-full bg-[#ECFDF5] px-2 py-0.5 text-[10px] font-semibold text-[#047857]">
                PKCE 安全授权
              </span>
            </div>
            <p className="text-xs leading-relaxed text-[#6E6E73]">
              参考 OpenMAIC Token Plan 设计：优先支持官方 OAuth 一键授权；任一通道在线即可自动调用，若主通道过期或重启会自动无缝切换至下方已配置的 API 通道。
            </p>
          </div>
        </div>

        {/* Two verified Web OAuth PKCE cards */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {/* 1. Sign in with ChatGPT */}
          <div className="rounded-2xl border border-[#10A37F]/25 bg-[#F8FFFC] p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-[#1D1D1F]">
                    Sign in with ChatGPT
                  </span>
                  <span className="rounded-full bg-[#ECFDF5] px-2 py-0.5 text-[10px] font-semibold text-[#047857]">
                    OpenAI 官方套餐
                  </span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-[#6E6E73]">
                  直接授权使用你的 ChatGPT Plus / Pro / Team 官方订阅额度。
                </p>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              {isChatGptConnected ? (
                <>
                  {planModels.length > 0 && (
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
                  )}
                  <button
                    type="button"
                    disabled={refreshingModels}
                    onClick={() => void handleRefreshModels()}
                    className="hig-hairline inline-flex h-8 items-center gap-1 rounded-full bg-white px-3 text-xs font-medium text-[#1D1D1F] hover:bg-[#F5F5F7]"
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${refreshingModels ? "animate-spin" : ""}`}
                      aria-hidden="true"
                    />
                    <span>刷新</span>
                  </button>
                  <a
                    href={planStatus.usageSettingsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hig-hairline inline-flex h-8 items-center gap-1 rounded-full bg-white px-3 text-xs font-medium text-[#515154] hover:bg-[#F5F5F7]"
                  >
                    <span>额度</span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                  <button
                    type="button"
                    onClick={() => void handleDisconnectChatGpt()}
                    className="hig-hairline inline-flex h-8 items-center gap-1 rounded-full bg-white px-3 text-xs font-medium text-[#DC2626] hover:bg-[#FEF2F2]"
                  >
                    <LogOut className="h-3 w-3" aria-hidden="true" />
                    <span>断开</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={startingSignIn}
                  onClick={() => void handleStartChatGptPlanSignIn()}
                  className="inline-flex h-9 items-center gap-2 rounded-full bg-[#10A37F] px-4 text-xs font-semibold text-white shadow-xs transition hover:bg-[#0D8A6A] disabled:opacity-60"
                >
                  {startingSignIn ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>使用 ChatGPT 套餐登录</span>
                </button>
              )}
            </div>
          </div>

          {/* 2. OpenRouter Official OAuth PKCE */}
          <div className="rounded-2xl border border-[#0071E3]/20 bg-[#F5FAFF] p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-[#1D1D1F]">
                    OpenRouter OAuth 一键登录
                  </span>
                  <span className="rounded-full bg-[#EAF3FF] px-2 py-0.5 text-[10px] font-semibold text-[#0071E3]">
                    全模型聚合
                  </span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-[#6E6E73]">
                  官方 PKCE 一键授权，一个账号直接调用 Claude / Gemini / DeepSeek / GPT / Qwen / Kimi。
                </p>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              {gptConfig.provider === "openrouter" && gptConfig.apiKey ? (
                <>
                  <span className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#ECFDF5] px-3 text-xs font-semibold text-[#047857]">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>OpenRouter 已连接</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => handleSelectProvider("openrouter")}
                    className="hig-hairline inline-flex h-8 items-center gap-1 rounded-full bg-white px-3 text-xs font-medium text-[#1D1D1F] hover:bg-[#F5F5F7]"
                  >
                    <span>切换模型</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => void onStartOpenRouterOAuth()}
                  className="inline-flex h-9 items-center gap-2 rounded-full bg-[#0071E3] px-4 text-xs font-semibold text-white shadow-xs transition hover:bg-[#0077ED]"
                >
                  <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>OpenRouter 一键 OAuth 授权</span>
                </button>
              )}
            </div>
          </div>
        </div>

        <details className="rounded-2xl bg-[#F5F5F7]/80 px-4 py-2.5 text-[11px] text-[#515154]">
          <summary className="cursor-pointer font-semibold text-[#1D1D1F]">
            为什么 Claude / Gemini / DeepSeek / 通义千问 / Kimi 不在上方 OAuth 套餐登录区？
          </summary>
          <p className="mt-2 leading-relaxed text-[#6E6E73]">
            目前在公开 Web 应用中，仅 <strong>OpenAI (Sign in with ChatGPT)</strong> 与 <strong>OpenRouter</strong> 提供了官方合规的浏览器 PKCE 一键授权协议；
            Anthropic Claude（Pro/Max 仅限官方客户端与本地 Claude Code CLI）、Google Gemini（消费者订阅不开放第三方 Web OAuth）以及 DeepSeek / 通义千问 / Kimi / 智谱 GLM / Grok 均仅面向第三方 Web 应用提供官方 API Key 接口。你可以通过上方的 <strong>OpenRouter OAuth</strong> 一键聚合使用这些模型，或在下方直接粘贴各家官方 API Key。
          </p>
        </details>

        {pendingAuthUrl && (
          <form
            onSubmit={(e) => void handleCompletePastedCallback(e)}
            className="mt-2 space-y-2.5 rounded-2xl border border-[#10A37F]/25 bg-[#F0FDF9] p-4 text-xs"
          >
            <p className="font-semibold text-[#065F46]">
              {pendingFlow === "loopback"
                ? "已打开 OpenAI 官方授权页：如未自动回跳请粘贴最终地址栏 URL："
                : "已打开 OpenAI 官方授权页：完成登录后将跳转后的完整地址栏 URL 粘贴到下方："}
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
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#10A37F] px-4 text-xs font-semibold text-white hover:bg-[#0D8A6A] disabled:opacity-50"
              >
                {completingSignIn && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>完成连接</span>
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Chatbox-Style Multi-Provider & Custom Relay Configurator */}
      <div className="hig-card overflow-hidden">
        <div className="hig-hairline-b flex items-center justify-between bg-[#FAFAFC] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Server className="h-4 w-4 text-[#0071E3]" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-[#1D1D1F]">
              全平台模型 API 与第三方自定义（Chatbox 风格）
            </h3>
          </div>
          <span className="text-[11px] text-[#6E6E73]">
            支持 DeepSeek · Gemini · Claude · OpenAI · 国产模型 · 任意中转站
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-[240px_1fr]">
          {/* Left Provider List */}
          <div className="hig-scroll max-h-[420px] space-y-1 overflow-y-auto border-b border-[#F2F2F7] bg-[#FAFAFC]/80 p-3 md:border-r md:border-b-0">
            {AI_PROVIDER_PRESETS.map((preset) => {
              const isSelected = selectedProvider === preset.id;
              const isConfigured =
                gptConfig.provider === preset.id &&
                (Boolean(gptConfig.apiKey) || preset.id === "ollama");
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleSelectProvider(preset.id)}
                  className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-xs transition ${
                    isSelected
                      ? "bg-[#1D1D1F] font-semibold text-white shadow-xs"
                      : "text-[#1D1D1F] hover:bg-white"
                  }`}
                >
                  <span className="truncate">{preset.name}</span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    {isConfigured && (
                      <span
                        className="h-2 w-2 rounded-full bg-[#10B981]"
                        title="当前已保存"
                      />
                    )}
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                        isSelected
                          ? "bg-white/15 text-white/90"
                          : "bg-[#EFEFF4] text-[#6E6E73]"
                      }`}
                    >
                      {preset.badge}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          {/* Right Configuration Form */}
          <div className="space-y-4 bg-white p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h4 className="text-sm font-semibold text-[#1D1D1F]">
                  {activePreset.name}
                </h4>
                <p className="mt-0.5 text-xs text-[#6E6E73]">{activePreset.tagline}</p>
              </div>
              {activePreset.supportsOAuth && (
                <button
                  type="button"
                  onClick={() => void onStartOpenRouterOAuth()}
                  className="hig-hairline inline-flex h-8 items-center gap-1 rounded-full bg-[#F0F7FF] px-3 text-xs font-semibold text-[#0071E3] hover:bg-[#E1F0FF]"
                >
                  <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>OpenRouter 一键 OAuth</span>
                </button>
              )}
            </div>

            {selectedProvider === "custom" && (
              <div>
                <label className="mb-1 block text-xs font-medium text-[#424245]">
                  自定义服务商名称（可选）
                </label>
                <input
                  type="text"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  placeholder="例如：我的 One-API 中转站 / 校园聚合接口"
                  className="hig-hairline h-10 w-full rounded-xl bg-[#FAFAFC] px-3.5 text-xs text-[#1D1D1F] focus:border-[#0071E3] focus:bg-white focus:outline-none"
                />
              </div>
            )}

            {/* API Key Input */}
            <div>
              <label className="mb-1 block text-xs font-medium text-[#424245]">
                API Key {activePreset.keyOptional ? "（可选，本地模型可留空）" : ""}
              </label>
              <div className="relative">
                <input
                  type={showKey ? "text" : "password"}
                  value={apiKeyDraft}
                  onChange={(e) => setApiKeyDraft(e.target.value)}
                  placeholder={activePreset.keyPlaceholder}
                  className="hig-hairline h-10 w-full rounded-xl bg-[#FAFAFC] pr-10 pl-3.5 font-mono text-xs text-[#1D1D1F] focus:border-[#0071E3] focus:bg-white focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((v) => !v)}
                  aria-label={showKey ? "隐藏 API Key" : "显示 API Key"}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-lg p-1 text-[#6E6E73] hover:text-[#1D1D1F]"
                >
                  {showKey ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            {/* API Host / Base URL */}
            <div>
              <label className="mb-1 block text-xs font-medium text-[#424245]">
                API 域名 / Base URL（支持修改为任意中转站地址）
              </label>
              <input
                type="text"
                value={baseUrlDraft}
                onChange={(e) => setBaseUrlDraft(e.target.value)}
                placeholder={
                  activePreset.defaultBaseUrl || "https://your-api-proxy.com/v1"
                }
                className="hig-hairline h-10 w-full rounded-xl bg-[#FAFAFC] px-3.5 font-mono text-xs text-[#1D1D1F] focus:border-[#0071E3] focus:bg-white focus:outline-none"
              />
            </div>

            {/* Model Picker + Custom Model ID */}
            <div>
              <label className="mb-1 block text-xs font-medium text-[#424245]">
                模型名称（可直接输入任意自定义 Model ID）
              </label>
              <input
                type="text"
                value={modelDraft}
                onChange={(e) => setModelDraft(e.target.value)}
                placeholder={activePreset.defaultModel || "例如：deepseek-chat / claude-sonnet-4-20250514"}
                className="hig-hairline h-10 w-full rounded-xl bg-[#FAFAFC] px-3.5 font-mono text-xs text-[#1D1D1F] focus:border-[#0071E3] focus:bg-white focus:outline-none"
              />
              {activePreset.models.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {activePreset.models.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setModelDraft(m)}
                      className={`rounded-full px-2.5 py-1 font-mono text-[11px] transition ${
                        modelDraft === m
                          ? "bg-[#0071E3] font-semibold text-white"
                          : "bg-[#F5F5F7] text-[#424245] hover:bg-[#E5E5EA]"
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Test Result Alert */}
            {testResult && (
              <div
                role="status"
                className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                  testResult.ok
                    ? "border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]"
                    : "border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]"
                }`}
              >
                {testResult.message}
              </div>
            )}

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={testing}
                  onClick={() => void handleTestConnection()}
                  className="hig-hairline inline-flex h-10 items-center gap-1.5 rounded-full bg-white px-4 text-xs font-semibold text-[#1D1D1F] transition hover:bg-[#F5F5F7] disabled:opacity-50"
                >
                  {testing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Zap className="h-3.5 w-3.5 text-[#D97706]" aria-hidden="true" />
                  )}
                  <span>{testing ? "测试中..." : "测试连接"}</span>
                </button>

                <button
                  type="button"
                  onClick={handleSaveProviderConfig}
                  className="hig-pill-primary inline-flex h-10 items-center gap-1.5 rounded-full px-5 text-xs font-semibold"
                >
                  <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>保存并设为当前通道</span>
                </button>
              </div>

              {gptConfig.apiKey && (
                <button
                  type="button"
                  onClick={() => {
                    onDisconnectGpt();
                    setApiKeyDraft("");
                    setTestResult(null);
                    setFeedback("已清除本地保存的 API 密钥配置。");
                  }}
                  className="rounded-full px-3 py-2 text-xs font-medium text-[#DC2626] hover:bg-[#FEF2F2]"
                >
                  清除当前密钥
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Gemini Grounding Retrieval Key (Moved out of App Settings into AI Hub) */}
      {onSaveSessionGeminiKey && (
        <div className="hig-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[#1D1D1F]">
                Gemini Grounding · 实时权威资源检索密钥
              </h3>
              <p className="mt-0.5 text-xs text-[#6E6E73]">
                用于主页「学习直达包」调用 Google Search Grounding 实时检索考点与权威链接（仅存当前会话，关闭即销毁）。
              </p>
            </div>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                hasServerGeminiKey
                  ? "bg-[#ECFDF5] text-[#047857]"
                  : sessionGeminiKey
                  ? "bg-[#EBF4FF] text-[#005BB5]"
                  : "bg-[#FEF3C7] text-[#92400E]"
              }`}
            >
              {hasServerGeminiKey
                ? "服务端已配置"
                : sessionGeminiKey
                ? "会话密钥已生效"
                : "离线降级模式"}
            </span>
          </div>

          {!hasServerGeminiKey && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <input
                type="password"
                value={geminiKeyDraft}
                onChange={(e) => setGeminiKeyDraft(e.target.value)}
                placeholder="可选：粘贴 Gemini API Key 用于实时课程检索"
                autoComplete="off"
                className="hig-hairline h-10 min-w-[220px] flex-1 rounded-xl bg-[#FAFAFC] px-3.5 font-mono text-xs text-[#1D1D1F] focus:border-[#0071E3] focus:bg-white focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  onSaveSessionGeminiKey(geminiKeyDraft.trim());
                  setFeedback("已更新 Gemini 实时检索会话密钥。");
                }}
                className="hig-pill-primary h-10 rounded-full px-4 text-xs font-semibold"
              >
                保存检索密钥
              </button>
              {sessionGeminiKey && (
                <button
                  type="button"
                  onClick={() => {
                    setGeminiKeyDraft("");
                    onSaveSessionGeminiKey("");
                    setFeedback("已清除 Gemini 实时检索会话密钥。");
                  }}
                  className="hig-hairline h-10 rounded-full bg-white px-3.5 text-xs font-medium text-[#DC2626] hover:bg-[#FEF2F2]"
                >
                  清除
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
