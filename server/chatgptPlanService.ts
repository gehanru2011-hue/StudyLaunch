import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";

export const CHATGPT_ISSUER = "https://auth.openai.com";
export const CHATGPT_PLAN_API_BASE = "https://api.openai.com/v1";
export const PLAN_USAGE_SCOPE = "chatgpt.tokens.use.direct";
export const DYNAMIC_CLIENT_ID = "dynamic_agent_client";
export const CHATGPT_PLAN_CALLBACK_PATH = "/auth/callback";
export const CHATGPT_USAGE_SETTINGS_URL = "https://chatgpt.com/settings/usage";

const AGENT_NAME = "StudyLaunch";
const SCOPES = [
  "openid",
  "profile",
  "email",
  "offline_access",
  "resource.invoke",
  PLAN_USAGE_SCOPE,
];

const SIGN_IN_TTL_MS = 10 * 60 * 1000;
const REFRESH_MARGIN_MS = 60 * 1000;
const DISCOVERY_TTL_MS = 60 * 60 * 1000;
const PASTE_PORTS = { min: 49152, max: 65535 };
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

interface OidcEndpoints {
  authorization: string;
  token: string;
  jwks: string;
  revocation?: string;
}

interface PendingSignIn {
  attemptId: string;
  state: string;
  verifier: string;
  nonce: string;
  redirectUri: string;
  expectedClientId: string;
  expiresAt: number;
}

interface TokenSet {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  scopes: string[];
}

export interface ChatGptPlanModel {
  id: string;
  name: string;
  contextWindow?: number;
}

export interface ChatGptPlanStatus {
  state: "disconnected" | "connected" | "sharing-disabled" | "reauth-required";
  email?: string;
  models?: ChatGptPlanModel[];
  usageSettingsUrl: string;
}

export interface ChatGptSignInStart {
  attemptId: string;
  authorizationUrl: string;
  flow: "loopback" | "paste";
  redirectUri: string;
  expiresAt: number;
}

// Per-instance stable state (Starter Tier Cloud Run runs --max=1)
const instanceHostId = `urn:uuid:${randomUUID()}`;
let registeredClientId: string | null = null;
let connectionState: ChatGptPlanStatus["state"] = "disconnected";
let connectedEmail: string | undefined;
let activeTokens: TokenSet | null = null;
let cachedModels: { token: string; list: ChatGptPlanModel[]; fetchedAt: number } | null =
  null;

const pendingSignIns = new Map<string, PendingSignIn>();

let discoveryCache: { endpoints: Promise<OidcEndpoints>; fetchedAt: number } | null = null;
const jwksCache = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

const randomToken = () => randomBytes(32).toString("base64url");
const sha256Base64Url = (val: string) =>
  createHash("sha256").update(val).digest("base64url");

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === "object" && val !== null;
}

async function discoverEndpoints(): Promise<OidcEndpoints> {
  const resp = await fetch(`${CHATGPT_ISSUER}/.well-known/openid-configuration`, {
    headers: { accept: "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  if (!resp.ok) {
    throw new Error(`OpenAI OIDC discovery 失败 (HTTP ${resp.status})`);
  }
  const doc: unknown = await resp.json();
  if (!isRecord(doc) || doc.issuer !== CHATGPT_ISSUER) {
    throw new Error("OpenAI OIDC discovery 返回了异常的 issuer");
  }
  const pick = (key: string): string | undefined => {
    const v = doc[key];
    if (typeof v !== "string") return undefined;
    const u = new URL(v);
    if (u.origin !== CHATGPT_ISSUER) {
      throw new Error(`OpenAI discovery ${key} 域名不匹配`);
    }
    return u.href;
  };

  const authorization = pick("authorization_endpoint");
  const token = pick("token_endpoint");
  const jwks = pick("jwks_uri");
  const revocation = pick("revocation_endpoint");

  if (!authorization || !token || !jwks) {
    throw new Error("OpenAI OIDC discovery 缺少必要端点");
  }
  return { authorization, token, jwks, ...(revocation ? { revocation } : {}) };
}

function getEndpoints(): Promise<OidcEndpoints> {
  if (!discoveryCache || Date.now() - discoveryCache.fetchedAt > DISCOVERY_TTL_MS) {
    const promise = discoverEndpoints();
    discoveryCache = { endpoints: promise, fetchedAt: Date.now() };
    promise.catch(() => {
      if (discoveryCache?.endpoints === promise) discoveryCache = null;
    });
  }
  return discoveryCache.endpoints;
}

function getLoopbackPort(browserOrigin?: string): number | undefined {
  if (!browserOrigin) return undefined;
  try {
    const u = new URL(browserOrigin);
    if (u.protocol !== "http:" || !LOOPBACK_HOSTS.has(u.hostname)) return undefined;
    return u.port ? Number(u.port) : 80;
  } catch {
    return undefined;
  }
}

function pruneExpiredSignIns(): void {
  const now = Date.now();
  for (const [k, item] of pendingSignIns.entries()) {
    if (item.expiresAt <= now) pendingSignIns.delete(k);
  }
}

export function getChatGptPlanStatus(): ChatGptPlanStatus {
  return {
    state: connectionState,
    ...(connectedEmail ? { email: connectedEmail } : {}),
    ...(cachedModels && connectionState === "connected"
      ? { models: cachedModels.list }
      : {}),
    usageSettingsUrl: CHATGPT_USAGE_SETTINGS_URL,
  };
}

export async function beginChatGptPlanSignIn(
  browserOrigin?: string
): Promise<ChatGptSignInStart> {
  pruneExpiredSignIns();
  const endpoints = await getEndpoints();
  const port = getLoopbackPort(browserOrigin);
  const flow: "loopback" | "paste" = port ? "loopback" : "paste";
  const redirectPort = port ?? randomInt(PASTE_PORTS.min, PASTE_PORTS.max);
  const redirectUri = `http://127.0.0.1:${redirectPort}${CHATGPT_PLAN_CALLBACK_PATH}`;

  const state = randomToken();
  const nonce = randomToken();
  const verifier = randomToken();
  const clientId = registeredClientId ?? DYNAMIC_CLIENT_ID;
  const attemptId = sha256Base64Url(state);
  const expiresAt = Date.now() + SIGN_IN_TTL_MS;

  pendingSignIns.set(attemptId, {
    attemptId,
    state,
    verifier,
    nonce,
    redirectUri,
    expectedClientId: clientId,
    expiresAt,
  });

  const url = new URL(endpoints.authorization);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("scope", SCOPES.join(" "));
  url.searchParams.set("state", state);
  url.searchParams.set("nonce", nonce);
  url.searchParams.set("code_challenge", sha256Base64Url(verifier));
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("resource", CHATGPT_PLAN_API_BASE);
  url.searchParams.set("ext_agent_host_id", instanceHostId);
  if (clientId === DYNAMIC_CLIENT_ID) {
    url.searchParams.set("agent_name_hint", AGENT_NAME);
  }
  if (connectionState === "sharing-disabled") {
    url.searchParams.set("prompt", "consent");
  }
  if (connectionState === "reauth-required" && connectedEmail) {
    url.searchParams.set("login_hint", connectedEmail);
  }

  return {
    attemptId,
    authorizationUrl: url.href,
    flow,
    redirectUri,
    expiresAt,
  };
}

async function verifyIdToken(
  idToken: string,
  clientId: string,
  nonce: string
): Promise<{ subject: string; email?: string }> {
  const { jwks } = await getEndpoints();
  let keySet = jwksCache.get(jwks);
  if (!keySet) {
    keySet = createRemoteJWKSet(new URL(jwks));
    jwksCache.set(jwks, keySet);
  }
  const { payload }: { payload: JWTPayload } = await jwtVerify(idToken, keySet, {
    issuer: CHATGPT_ISSUER,
    audience: clientId,
    requiredClaims: ["exp", "iat", "sub"],
    clockTolerance: 60,
  });
  if (payload.nonce !== nonce) {
    throw new Error("ID Token nonce 不匹配，请重新发起登录。");
  }
  return {
    subject: payload.sub!,
    ...(typeof payload.email === "string" ? { email: payload.email } : {}),
  };
}

async function postTokenEndpoint(
  form: Record<string, string>
): Promise<Record<string, unknown>> {
  const { token } = await getEndpoints();
  const resp = await fetch(token, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      accept: "application/json",
    },
    body: new URLSearchParams(form).toString(),
    redirect: "error",
    signal: AbortSignal.timeout(30_000),
  });
  const body: unknown = await resp.json().catch(() => undefined);
  if (!resp.ok || !isRecord(body)) {
    const errText =
      isRecord(body) && typeof body.error === "string"
        ? body.error
        : `HTTP ${resp.status}`;
    throw new Error(`OpenAI Token 端点拒绝请求 (${errText})`);
  }
  return body;
}

function parseTokenSet(
  body: Record<string, unknown>,
  prev?: TokenSet | null
): TokenSet {
  const accessToken = body.access_token;
  const refreshToken =
    typeof body.refresh_token === "string" && body.refresh_token
      ? body.refresh_token
      : prev?.refreshToken;
  const expiresIn = body.expires_in;
  if (
    typeof accessToken !== "string" ||
    !accessToken ||
    typeof refreshToken !== "string" ||
    !refreshToken ||
    typeof expiresIn !== "number" ||
    !(expiresIn > 0)
  ) {
    throw new Error("OpenAI 返回的令牌字段不完整");
  }
  const scopes =
    typeof body.scope === "string"
      ? body.scope.split(" ").filter(Boolean)
      : prev?.scopes ?? [];
  return {
    accessToken,
    refreshToken,
    expiresAt: Date.now() + expiresIn * 1000,
    scopes,
  };
}

/**
 * Complete sign-in from either a pasted full loopback callback URL or direct loopback query params.
 */
export async function completeChatGptPlanSignIn(
  callbackUrlRaw: string
): Promise<ChatGptPlanStatus> {
  pruneExpiredSignIns();
  let parsed: URL;
  try {
    parsed = new URL(callbackUrlRaw.trim());
  } catch {
    throw new Error("粘贴的回调地址格式无效，请复制浏览器地址栏中完整的 http://127.0.0.1:... 链接。");
  }

  const errorParam = parsed.searchParams.get("error");
  if (errorParam) {
    throw new Error(
      `ChatGPT 授权被取消或拒绝 (${errorParam}): ${
        parsed.searchParams.get("error_description") || ""
      }`.trim()
    );
  }

  const code = parsed.searchParams.get("code");
  const state = parsed.searchParams.get("state");
  const returnedClientId = parsed.searchParams.get("client_id");

  if (!code || !state) {
    throw new Error("回调地址中缺少 code 或 state 参数，请确认复制了完整地址。");
  }

  const attemptId = sha256Base64Url(state);
  const pending = pendingSignIns.get(attemptId);
  if (!pending || pending.expiresAt <= Date.now()) {
    pendingSignIns.delete(attemptId);
    throw new Error("此次登录请求已过期（超过 10 分钟）或已被使用，请重新点击「使用 ChatGPT 登录」。");
  }
  pendingSignIns.delete(attemptId);

  const effectiveClientId =
    pending.expectedClientId === DYNAMIC_CLIENT_ID
      ? returnedClientId || ""
      : pending.expectedClientId;

  if (!effectiveClientId) {
    throw new Error("首次动态注册回调中缺少 OpenAI 签发的 client_id。");
  }

  const tokenBody = await postTokenEndpoint({
    grant_type: "authorization_code",
    client_id: effectiveClientId,
    code,
    code_verifier: pending.verifier,
    redirect_uri: pending.redirectUri,
    resource: CHATGPT_PLAN_API_BASE,
  });

  if (typeof tokenBody.id_token !== "string") {
    throw new Error("OpenAI 令牌响应中缺少 id_token");
  }

  const identity = await verifyIdToken(
    tokenBody.id_token,
    effectiveClientId,
    pending.nonce
  );
  const tokens = parseTokenSet(tokenBody);

  registeredClientId = effectiveClientId;
  connectedEmail = identity.email;
  activeTokens = tokens;
  cachedModels = null;

  if (!tokens.scopes.includes(PLAN_USAGE_SCOPE)) {
    connectionState = "sharing-disabled";
    return getChatGptPlanStatus();
  }

  connectionState = "connected";
  // Pre-fetch model catalogue best-effort
  try {
    await listChatGptPlanModels(true);
  } catch {
    // non-fatal during sign-in
  }
  return getChatGptPlanStatus();
}

async function getValidAccessToken(): Promise<string> {
  if (connectionState !== "connected" || !activeTokens || !registeredClientId) {
    throw new Error("尚未连接 ChatGPT 套餐账号，请先完成 Sign in with ChatGPT 授权。");
  }
  if (Date.now() + REFRESH_MARGIN_MS < activeTokens.expiresAt) {
    return activeTokens.accessToken;
  }
  try {
    const refreshed = await postTokenEndpoint({
      grant_type: "refresh_token",
      client_id: registeredClientId,
      refresh_token: activeTokens.refreshToken,
      resource: CHATGPT_PLAN_API_BASE,
    });
    activeTokens = parseTokenSet(refreshed, activeTokens);
    return activeTokens.accessToken;
  } catch (err) {
    connectionState = "reauth-required";
    activeTokens = null;
    throw new Error(
      `ChatGPT 套餐会话已过期或被撤销，请重新登录 (${
        err instanceof Error ? err.message : String(err)
      })`
    );
  }
}

export async function listChatGptPlanModels(
  forceRefresh = false
): Promise<ChatGptPlanModel[]> {
  const token = await getValidAccessToken();
  if (
    !forceRefresh &&
    cachedModels &&
    cachedModels.token === token &&
    Date.now() - cachedModels.fetchedAt < 5 * 60_000
  ) {
    return cachedModels.list;
  }

  const resp = await fetch(`${CHATGPT_PLAN_API_BASE}/models`, {
    headers: {
      authorization: `Bearer ${token}`,
      accept: "application/json",
    },
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  if (resp.status === 401) {
    connectionState = "reauth-required";
    activeTokens = null;
    throw new Error("ChatGPT 套餐令牌已失效，请重新登录。");
  }
  if (!resp.ok) {
    throw new Error(`获取 ChatGPT 套餐可用模型失败 (HTTP ${resp.status})`);
  }
  const body: unknown = await resp.json();
  const rawList =
    isRecord(body) && Array.isArray(body.models)
      ? body.models
      : isRecord(body) && Array.isArray(body.data)
      ? body.data
      : [];

  const list: ChatGptPlanModel[] = [];
  for (const item of rawList) {
    if (!isRecord(item)) continue;
    const slug =
      typeof item.slug === "string"
        ? item.slug
        : typeof item.id === "string"
        ? item.id
        : "";
    if (!slug) continue;
    if (typeof item.visibility === "string" && item.visibility !== "list") continue;
    if (item.supported_in_api === false) continue;
    list.push({
      id: slug,
      name: typeof item.display_name === "string" ? item.display_name : slug,
      ...(typeof item.context_window === "number"
        ? { contextWindow: item.context_window }
        : {}),
    });
  }

  cachedModels = { token, list, fetchedAt: Date.now() };
  return list;
}

export async function disconnectChatGptPlan(): Promise<{ revoked: boolean }> {
  const token = activeTokens?.refreshToken;
  const clientId = registeredClientId;
  activeTokens = null;
  cachedModels = null;
  connectionState = "disconnected";

  let revoked = false;
  if (token && clientId) {
    try {
      const { revocation } = await getEndpoints();
      if (revocation) {
        const resp = await fetch(revocation, {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            token,
            token_type_hint: "refresh_token",
            client_id: clientId,
          }).toString(),
          redirect: "error",
          signal: AbortSignal.timeout(10_000),
        });
        revoked = resp.ok;
      }
    } catch {
      revoked = false;
    }
  }
  return { revoked };
}

/**
 * Call OpenAI Responses API using the user's ChatGPT plan OAuth access token.
 * Per OpenAI SIWC spec: MUST pass store: false and stream: true, and verify response.completed.
 */
export async function callChatGptPlanResponses(params: {
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>;
  model?: string;
}): Promise<{ reply: string; model: string }> {
  const token = await getValidAccessToken();
  let modelId = params.model?.trim();

  if (!modelId) {
    const models = await listChatGptPlanModels().catch(() => []);
    modelId = models[0]?.id || "gpt-5.2";
  }

  const instructions = params.messages
    .filter((m) => m.role === "system")
    .map((m) => m.content)
    .join("\n\n");

  const input = params.messages
    .filter((m) => m.role !== "system")
    .map((m) => ({
      role: m.role,
      content: m.content,
    }));

  const resp = await fetch(`${CHATGPT_PLAN_API_BASE}/responses`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      accept: "text/event-stream",
    },
    body: JSON.stringify({
      model: modelId,
      ...(instructions ? { instructions } : {}),
      input,
      store: false,
      stream: true,
    }),
    redirect: "error",
    signal: AbortSignal.timeout(90_000),
  });

  if (resp.status === 401) {
    connectionState = "reauth-required";
    activeTokens = null;
    throw new Error("ChatGPT 套餐授权已失效，请重新登录。");
  }

  if (!resp.ok) {
    const errText = await resp.text().catch(() => "");
    throw new Error(
      `ChatGPT 套餐 Responses API 调用失败 (HTTP ${resp.status}): ${errText.slice(0, 300)}`
    );
  }

  if (!resp.body) {
    throw new Error("ChatGPT 套餐响应流为空");
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let textOutput = "";
  let completed = false;
  let actualModel = modelId;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split("\n");
    buffer = lines.pop() || "";

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith("data:")) continue;
      const dataStr = line.slice(5).trim();
      if (!dataStr || dataStr === "[DONE]") continue;
      try {
        const evt = JSON.parse(dataStr) as Record<string, unknown>;
        const evtType = evt.type;
        if (evtType === "response.output_text.delta" && typeof evt.delta === "string") {
          textOutput += evt.delta;
        } else if (evtType === "response.completed") {
          completed = true;
          if (isRecord(evt.response) && typeof evt.response.model === "string") {
            actualModel = evt.response.model;
          }
          // Fallback extraction if deltas weren't emitted
          if (!textOutput && isRecord(evt.response) && Array.isArray(evt.response.output)) {
            for (const item of evt.response.output) {
              if (isRecord(item) && Array.isArray(item.content)) {
                for (const part of item.content) {
                  if (isRecord(part) && typeof part.text === "string") {
                    textOutput += part.text;
                  }
                }
              }
            }
          }
        } else if (evtType === "response.failed" || evtType === "error") {
          const msg =
            isRecord(evt.error) && typeof evt.error.message === "string"
              ? evt.error.message
              : "ChatGPT 套餐推理流返回失败状态";
          throw new Error(msg);
        }
      } catch (e) {
        if (e instanceof Error && e.message.includes("ChatGPT")) throw e;
      }
    }
  }

  if (!completed && !textOutput.trim()) {
    throw new Error("ChatGPT 套餐响应流提前中断，请重试。");
  }

  return {
    reply: textOutput.trim() || "（模型未返回文本内容）",
    model: actualModel,
  };
}
