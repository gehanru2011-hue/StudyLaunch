export interface GptChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface GptChatRequest {
  messages: GptChatMessage[];
  model?: string;
  baseUrl?: string;
  apiKey: string;
  provider?: "openrouter" | "openai";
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

const DEFAULT_OPENAI_BASE = "https://api.openai.com/v1";
const DEFAULT_OPENROUTER_BASE = "https://openrouter.ai/api/v1";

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

/**
 * Call OpenAI-compatible chat completions endpoint (supports OpenRouter OAuth key,
 * direct OpenAI API key, or custom compatible relay base URL).
 */
export async function callGptChatCompletion(
  req: GptChatRequest
): Promise<GptChatResponse> {
  const isOpenRouter =
    req.provider === "openrouter" ||
    req.apiKey.startsWith("sk-or-") ||
    (req.baseUrl || "").includes("openrouter.ai");

  const base = (
    req.baseUrl?.trim() ||
    (isOpenRouter ? DEFAULT_OPENROUTER_BASE : DEFAULT_OPENAI_BASE)
  ).replace(/\/+$/, "");

  const defaultModel = isOpenRouter ? "openai/gpt-4o-mini" : "gpt-4o-mini";
  const model = req.model?.trim() || defaultModel;

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${req.apiKey}`,
  };
  if (isOpenRouter) {
    headers["HTTP-Referer"] = "https://studylaunch.cloud.run";
    headers["X-Title"] = "StudyLaunch AI Tutor";
  }

  const resp = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model,
      messages: req.messages,
      temperature: 0.4,
    }),
  });

  const raw = await resp.text();
  if (!resp.ok) {
    throw new Error(`GPT 桥接调用失败 (HTTP ${resp.status}): ${raw.slice(0, 300)}`);
  }

  const json = JSON.parse(raw) as {
    model?: string;
    choices?: Array<{ message?: { content?: string } }>;
    usage?: GptChatResponse["usage"];
  };

  const reply = json.choices?.[0]?.message?.content?.trim();
  if (!reply) {
    throw new Error("GPT 返回了空内容，请重试。");
  }

  return {
    reply,
    model: json.model || model,
    usage: json.usage,
  };
}
