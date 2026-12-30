export interface GptChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
  imageDataUrls?: string[];
}

export interface GptChatRequest {
  messages: GptChatMessage[];
  model?: string;
  baseUrl?: string;
  apiKey: string;
  provider?: string;
  temperature?: number;
}

export interface GptChatResponse {
  reply: string;
  model: string;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
}

const PROVIDER_DEFAULTS: Record<string, { baseUrl: string; model: string }> = {
  openai: { baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" },
  openrouter: {
    baseUrl: "https://openrouter.ai/api/v1",
    model: "openai/gpt-4o-mini",
  },
  deepseek: { baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat" },
  gemini: {
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    model: "gemini-2.5-flash",
  },
  claude: {
    baseUrl: "https://api.anthropic.com/v1",
    model: "claude-sonnet-4-20250514",
  },
  siliconflow: {
    baseUrl: "https://api.siliconflow.cn/v1",
    model: "deepseek-ai/DeepSeek-V3",
  },
  qwen: {
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    model: "qwen-plus",
  },
  kimi: { baseUrl: "https://api.moonshot.cn/v1", model: "moonshot-v1-8k" },
  glm: { baseUrl: "https://open.bigmodel.cn/api/paas/v4", model: "glm-4-flash" },
  xai: { baseUrl: "https://api.x.ai/v1", model: "grok-3-mini" },
  groq: {
    baseUrl: "https://api.groq.com/openai/v1",
    model: "llama-3.3-70b-versatile",
  },
  ollama: { baseUrl: "http://localhost:11434/v1", model: "qwen2.5:14b" },
  custom: { baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" },
};

/**
 * Exchange an OpenRouter OAuth PKCE authorization code for a user-scoped API key.
 * Docs: https://openrouter.ai/docs/use-cases/oauth-pkce
 */
export async function exchangeOpenRouterPkceCode(params: {
  code: string;
  codeVerifier: string;
}): Promise<{ key: string }> {
  const resp = await fetch("https://openrouter.ai/api/v1/auth/keys", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      code: params.code,
      code_verifier: params.codeVerifier,
      code_challenge_method: "S256",
    }),
  });

  const text = await resp.text();
  if (!resp.ok) {
    throw new Error(`OpenRouter OAuth 换取密钥失败 (HTTP ${resp.status}): ${text}`);
  }
  const data = JSON.parse(text) as { key?: string };
  if (!data.key) {
    throw new Error("OpenRouter OAuth 响应中缺少 key 字段。");
  }
  return { key: data.key };
}

function parseDataUrl(dataUrl: string): { mediaType: string; data: string } | null {
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) return null;
  return { mediaType: match[1], data: match[2] };
}

async function callAnthropicMessages(
  req: GptChatRequest,
  base: string,
  model: string
): Promise<GptChatResponse> {
  const systemText = req.messages
    .filter((m) => m.role === "system")
    .map((m) => m.content)
    .join("\n\n");

  const anthropicMessages = req.messages
    .filter((m) => m.role !== "system")
    .map((m) => {
      if (m.imageDataUrls && m.imageDataUrls.length > 0) {
        const blocks: unknown[] = [];
        for (const url of m.imageDataUrls) {
          const parsed = parseDataUrl(url);
          if (parsed) {
            blocks.push({
              type: "image",
              source: {
                type: "base64",
                media_type: parsed.mediaType,
                data: parsed.data,
              },
            });
          }
        }
        blocks.push({ type: "text", text: m.content });
        return { role: m.role, content: blocks };
      }
      return { role: m.role, content: m.content };
    });

  const endpoint = base.endsWith("/messages") ? base : `${base}/messages`;
  const resp = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": req.apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      max_tokens: 4096,
      ...(systemText ? { system: systemText } : {}),
      messages: anthropicMessages,
      temperature: req.temperature ?? 0.4,
    }),
    signal: AbortSignal.timeout(60_000),
  });

  const raw = await resp.text();
  if (!resp.ok) {
    throw new Error(`Claude API 调用失败 (HTTP ${resp.status}): ${raw.slice(0, 300)}`);
  }

  const json = JSON.parse(raw) as {
    model?: string;
    content?: Array<{ type?: string; text?: string }>;
    usage?: { input_tokens?: number; output_tokens?: number };
  };

  const reply = (json.content || [])
    .filter((b) => b.type === "text" && typeof b.text === "string")
    .map((b) => b.text)
    .join("\n")
    .trim();

  if (!reply) {
    throw new Error("Claude 返回了空内容，请重试。");
  }

  return {
    reply,
    model: json.model || model,
    usage: json.usage
      ? {
          prompt_tokens: json.usage.input_tokens,
          completion_tokens: json.usage.output_tokens,
          total_tokens:
            (json.usage.input_tokens || 0) + (json.usage.output_tokens || 0),
        }
      : undefined,
  };
}

/**
 * Universal AI chat completion adapter:
 * - Anthropic Claude native `/v1/messages` protocol
 * - DeepSeek / Gemini (OpenAI-compatible) / OpenAI / OpenRouter / SiliconFlow / Qwen / Kimi / GLM / Grok / Groq / Ollama / any custom relay (Chatbox-style)
 */
export async function callGptChatCompletion(
  req: GptChatRequest
): Promise<GptChatResponse> {
  const providerKey = (req.provider || "openai").toLowerCase();
  const preset = PROVIDER_DEFAULTS[providerKey] || PROVIDER_DEFAULTS.openai;

  const isOpenRouter =
    providerKey === "openrouter" ||
    req.apiKey.startsWith("sk-or-") ||
    (req.baseUrl || "").includes("openrouter.ai");

  const base = (
    req.baseUrl?.trim() ||
    (isOpenRouter ? PROVIDER_DEFAULTS.openrouter.baseUrl : preset.baseUrl)
  ).replace(/\/+$/, "");

  const model = req.model?.trim() || preset.model;

  // Detect Anthropic native Messages API (official Anthropic or sk-ant- key on anthropic.com)
  const useAnthropicNative =
    (providerKey === "claude" &&
      (!req.baseUrl?.trim() || base.includes("anthropic.com"))) ||
    base.includes("api.anthropic.com");

  if (useAnthropicNative) {
    return callAnthropicMessages(req, base, model);
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (req.apiKey?.trim()) {
    headers["Authorization"] = `Bearer ${req.apiKey.trim()}`;
  }
  if (isOpenRouter) {
    headers["HTTP-Referer"] = "https://studylaunch.cloud.run";
    headers["X-Title"] = "StudyLaunch AI Studio";
  }

  const wireMessages = req.messages.map((m) => {
    if (m.imageDataUrls && m.imageDataUrls.length > 0 && m.role === "user") {
      return {
        role: m.role,
        content: [
          { type: "text", text: m.content },
          ...m.imageDataUrls.map((url) => ({
            type: "image_url",
            image_url: { url },
          })),
        ],
      };
    }
    return { role: m.role, content: m.content };
  });

  const endpoint = base.endsWith("/chat/completions")
    ? base
    : `${base}/chat/completions`;

  const resp = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model,
      messages: wireMessages,
      temperature: req.temperature ?? 0.4,
    }),
    signal: AbortSignal.timeout(60_000),
  });

  const raw = await resp.text();
  if (!resp.ok) {
    throw new Error(`AI 接口调用失败 (HTTP ${resp.status}): ${raw.slice(0, 300)}`);
  }

  const json = JSON.parse(raw) as {
    model?: string;
    choices?: Array<{ message?: { content?: string } }>;
    usage?: GptChatResponse["usage"];
  };

  const reply = json.choices?.[0]?.message?.content?.trim();
  if (!reply) {
    throw new Error("AI 模型返回了空内容，请检查模型名称或稍后重试。");
  }

  return {
    reply,
    model: json.model || model,
    usage: json.usage,
  };
}

/**
 * Streams OpenAI-compatible chat completions (including multimodal image_url messages)
 * chunk-by-chunk via onDelta callback. Falls back gracefully to non-streaming for Anthropic.
 */
export async function streamGptChatCompletion(
  req: GptChatRequest,
  onDelta: (delta: string) => void
): Promise<{ reply: string; model: string }> {
  const providerKey = (req.provider || "openai").toLowerCase();
  const preset = PROVIDER_DEFAULTS[providerKey] || PROVIDER_DEFAULTS.openai;
  const base = (req.baseUrl || preset.baseUrl).replace(/\/+$/, "");
  const model = req.model?.trim() || preset.model;

  if (providerKey === "claude" || base.includes("anthropic.com")) {
    const res = await callGptChatCompletion(req);
    onDelta(res.reply);
    return { reply: res.reply, model: res.model };
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (req.apiKey) {
    headers.Authorization = `Bearer ${req.apiKey}`;
  }
  if (base.includes("openrouter.ai")) {
    headers["HTTP-Referer"] = "https://studylaunch.app";
    headers["X-Title"] = "StudyLaunch AI Tutor";
  }

  const wireMessages = req.messages.map((m) => {
    if (m.imageDataUrls && m.imageDataUrls.length > 0) {
      return {
        role: m.role,
        content: [
          { type: "text", text: m.content },
          ...m.imageDataUrls.map((url) => ({
            type: "image_url",
            image_url: { url },
          })),
        ],
      };
    }
    return { role: m.role, content: m.content };
  });

  const endpoint = base.endsWith("/chat/completions")
    ? base
    : `${base}/chat/completions`;

  const resp = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model,
      messages: wireMessages,
      temperature: req.temperature ?? 0.4,
      stream: true,
    }),
    signal: AbortSignal.timeout(90_000),
  });

  if (!resp.ok || !resp.body) {
    const raw = await resp.text().catch(() => "");
    throw new Error(`AI 流式接口调用失败 (HTTP ${resp.status}): ${raw.slice(0, 300)}`);
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let fullReply = "";
  let resolvedModel = model;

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
      if (!payload || payload === "[DONE]") continue;
      try {
        const parsed = JSON.parse(payload) as {
          model?: string;
          choices?: Array<{ delta?: { content?: string } }>;
        };
        if (parsed.model) resolvedModel = parsed.model;
        const delta = parsed.choices?.[0]?.delta?.content;
        if (delta) {
          fullReply += delta;
          onDelta(delta);
        }
      } catch {
        // ignore partial/malformed SSE frames
      }
    }
  }

  if (!fullReply.trim()) {
    throw new Error("AI 流式接口返回了空内容，请检查模型名称或稍后重试。");
  }

  return { reply: fullReply, model: resolvedModel };
}

