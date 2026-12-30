import express from "express";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import type { ServerConfigStatus, StudyEvent } from "../src/types/study.js";
import { DEFAULT_GEMINI_MODEL, fetchGeminiLearningPack } from "./geminiService.js";
import {
  getCalendarAdapterStatus,
  syncReadOnlyGoogleCalendar,
} from "./calendarAdapter.js";
import {
  callGptChatCompletion,
  exchangeOpenRouterPkceCode,
  streamGptChatCompletion,
  type GptChatMessage,
} from "./gptBridgeService.js";
import {
  beginChatGptPlanSignIn,
  callChatGptPlanResponses,
  completeChatGptPlanSignIn,
  disconnectChatGptPlan,
  getChatGptPlanStatus,
  listChatGptPlanModels,
} from "./chatgptPlanService.js";
import { pickBestBilibiliVideo } from "./bilibiliService.js";
import {
  explainStudentDoubt,
  generateLessonReport,
  generateTargetedQuiz,
} from "./aiQuizService.js";
import {
  adminResetAllProgress,
  adminToggleEventProgress,
  changeParentPassword,
  clearParentAnswerPhotos,
  clearParentSwitchEvents,
  loadParentAnswerPhotos,
  loadParentConfig,
  loadParentPolicy,
  loadParentProgressSnapshot,
  loadParentSwitchEvents,
  loginParentWithPassword,
  parseCookie,
  recordParentAnswerPhoto,
  recordParentSwitchEvent,
  saveParentPolicy,
  saveParentProgressSnapshot,
  setupInitialParentPassword,
  updateParentSwitchReturn,
  verifyParentSessionToken,
  type ParentAdminPolicy,
  type ParentProgressSnapshot,
  type ParentSwitchEvent,
} from "./parentPortalService.js";
import {
  generateScheduleWithOptionalAi,
  type AiScheduleRequest,
} from "./aiScheduleService.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");

const app = express();
app.use(express.json({ limit: "2mb" }));

// Allow Chrome/Edge companion extension requests to /api/extension/*
app.use("/api/extension", (req, res, next) => {
  const origin = req.headers.origin || "";
  if (
    origin.startsWith("chrome-extension://") ||
    origin.startsWith("moz-extension://") ||
    origin.startsWith("http://localhost")
  ) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  }
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }
  next();
});

// Health & server config status (never exposes secrets)
app.get("/api/config", (_req, res) => {
  const cal = getCalendarAdapterStatus();
  const payload: ServerConfigStatus & { hasServerOpenAiKey: boolean } = {
    hasServerGeminiKey: Boolean(process.env.GEMINI_API_KEY?.trim()),
    hasServerOpenAiKey: Boolean(process.env.OPENAI_API_KEY?.trim()),
    geminiModel: DEFAULT_GEMINI_MODEL,
    googleCalendarConfigured: cal.googleCalendarConfigured,
    googleCalendarMode: cal.googleCalendarMode,
  };
  res.json(payload);
});

// Built-in schedule snapshot endpoint
app.get("/api/schedule", (_req, res) => {
  try {
    const schedulePath = path.join(ROOT_DIR, "data", "schedule.json");
    const raw = fs.readFileSync(schedulePath, "utf-8");
    res.type("application/json").send(raw);
  } catch (err) {
    res.status(500).json({
      error: "无法读取内置课表快照 data/schedule.json",
      detail: err instanceof Error ? err.message : String(err),
    });
  }
});

// Optional Google Calendar read-only sync endpoint
app.get("/api/calendar/sync", async (_req, res) => {
  try {
    const result = await syncReadOnlyGoogleCalendar();
    res.json(result);
  } catch (err) {
    res.status(502).json({
      configured: true,
      error: err instanceof Error ? err.message : "Google Calendar 只读同步失败",
    });
  }
});

// Gemini Grounding learning pack endpoint
app.post("/api/learning-pack", async (req, res) => {
  const event = req.body?.event as StudyEvent | undefined;
  if (!event || !event.id || !event.title) {
    res.status(400).json({ error: "缺少有效的学习事件参数 (event.id, event.title)" });
    return;
  }

  if (event.category === "routine") {
    res.status(400).json({ error: "日常作息事件不触发 Gemini 学习检索。" });
    return;
  }

  const serverKey = process.env.GEMINI_API_KEY?.trim();
  const headerKey =
    typeof req.headers["x-gemini-api-key"] === "string"
      ? req.headers["x-gemini-api-key"].trim()
      : "";
  const effectiveKey = serverKey || headerKey;

  if (!effectiveKey) {
    res.status(503).json({
      code: "MISSING_API_KEY",
      error:
        "服务端未配置 GEMINI_API_KEY，且未提供会话级临时密钥。已支持切换至离线站内精准检索降级模式。",
    });
    return;
  }

  try {
    const pack = await fetchGeminiLearningPack(event, effectiveKey);
    res.json({ pack, keySource: serverKey ? "server_env" : "session_override" });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Gemini 检索调用失败";
    res.status(502).json({
      code: "GEMINI_UPSTREAM_ERROR",
      error: `Gemini 实时检索失败：${message}`,
    });
  }
});

// ── Sign in with ChatGPT (ChatGPT plan usage) OAuth routes ──────────────────

app.get("/api/chatgpt-plan/status", (_req, res) => {
  res.json(getChatGptPlanStatus());
});

app.post("/api/chatgpt-plan/sign-in/start", async (req, res) => {
  try {
    const browserOrigin =
      typeof req.body?.origin === "string" ? req.body.origin : req.headers.origin;
    const start = await beginChatGptPlanSignIn(browserOrigin);
    res.json(start);
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : "无法初始化 ChatGPT 登录",
    });
  }
});

app.post("/api/chatgpt-plan/sign-in/complete", async (req, res) => {
  const callbackUrl =
    typeof req.body?.callbackUrl === "string" ? req.body.callbackUrl : "";
  if (!callbackUrl.trim()) {
    res.status(400).json({ error: "请粘贴完整的回调地址" });
    return;
  }
  try {
    const status = await completeChatGptPlanSignIn(callbackUrl);
    res.json(status);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : "完成 ChatGPT 登录失败",
    });
  }
});

// Local loopback automatic callback page (when running on 127.0.0.1 / localhost)
app.get("/auth/callback", async (req, res) => {
  try {
    const host = req.headers.host || `127.0.0.1:${process.env.PORT || 8080}`;
    const fullUrl = `http://${host}${req.originalUrl}`;
    await completeChatGptPlanSignIn(fullUrl);
    res.redirect("/?chatgpt_plan=connected");
  } catch (err) {
    const msg = encodeURIComponent(
      err instanceof Error ? err.message : "ChatGPT 登录回调处理失败"
    );
    res.redirect(`/?chatgpt_plan_error=${msg}`);
  }
});

app.get("/api/chatgpt-plan/models", async (req, res) => {
  try {
    const refresh = req.query.refresh === "1" || req.query.refresh === "true";
    const models = await listChatGptPlanModels(refresh);
    res.json({ models });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : "获取 ChatGPT 模型列表失败",
    });
  }
});

app.post("/api/chatgpt-plan/disconnect", async (_req, res) => {
  const result = await disconnectChatGptPlan();
  res.json({ ...result, status: getChatGptPlanStatus() });
});

// ── Parent Portal (Cross-Device Salted-Hash Password & Progress Sync) ───────

const PARENT_COOKIE_NAME = "sl_parent_session";

function setParentSessionCookie(res: express.Response, token: string): void {
  const isProd = process.env.NODE_ENV === "production" || Boolean(process.env.K_SERVICE);
  const attrs = [
    `${PARENT_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${7 * 24 * 60 * 60}`,
    ...(isProd ? ["Secure"] : []),
  ];
  res.setHeader("Set-Cookie", attrs.join("; "));
}

app.get("/api/parent/status", async (req, res) => {
  const config = await loadParentConfig();
  const token = parseCookie(req.headers.cookie, PARENT_COOKIE_NAME);
  const authenticated = verifyParentSessionToken(token, config);
  res.json({ initialized: Boolean(config), authenticated });
});

app.post("/api/parent/setup", async (req, res) => {
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  try {
    const { token } = await setupInitialParentPassword(password);
    setParentSessionCookie(res, token);
    res.json({ ok: true, initialized: true, authenticated: true });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : "设置家长后台密码失败",
    });
  }
});

const parentLoginAttempts = new Map<
  string,
  { failures: number; lockedUntil: number }
>();
const MAX_LOGIN_FAILURES = 5;
const LOGIN_LOCK_MS = 5 * 60 * 1000;

app.post("/api/parent/login", async (req, res) => {
  const ip =
    (typeof req.headers["x-forwarded-for"] === "string"
      ? req.headers["x-forwarded-for"].split(",")[0]?.trim()
      : "") ||
    req.socket.remoteAddress ||
    "unknown";
  const now = Date.now();
  const record = parentLoginAttempts.get(ip);
  if (record && record.lockedUntil > now) {
    const remainSec = Math.ceil((record.lockedUntil - now) / 1000);
    const mins = Math.floor(remainSec / 60);
    const secs = remainSec % 60;
    res.status(429).json({
      error: `连续输错密码次数过多，请 ${mins > 0 ? `${mins} 分 ` : ""}${secs} 秒后再试。`,
    });
    return;
  }

  const password = typeof req.body?.password === "string" ? req.body.password : "";
  try {
    const { token } = await loginParentWithPassword(password);
    parentLoginAttempts.delete(ip);
    setParentSessionCookie(res, token);
    res.json({ ok: true, authenticated: true });
  } catch (err) {
    const nextFailures = (record?.failures || 0) + 1;
    const lockedUntil =
      nextFailures >= MAX_LOGIN_FAILURES ? now + LOGIN_LOCK_MS : 0;
    parentLoginAttempts.set(ip, { failures: nextFailures, lockedUntil });
    const remaining = Math.max(0, MAX_LOGIN_FAILURES - nextFailures);
    const baseMsg = err instanceof Error ? err.message : "密码验证失败";
    res.status(lockedUntil ? 429 : 401).json({
      error: lockedUntil
        ? "连续输错 5 次密码，已临时锁定 5 分钟以防暴力破解。"
        : `${baseMsg}（还可尝试 ${remaining} 次）`,
    });
  }
});

app.post("/api/parent/logout", (_req, res) => {
  res.setHeader(
    "Set-Cookie",
    `${PARENT_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`
  );
  res.json({ ok: true });
});

app.post("/api/parent/change-password", async (req, res) => {
  const config = await loadParentConfig();
  const token = parseCookie(req.headers.cookie, PARENT_COOKIE_NAME);
  if (!verifyParentSessionToken(token, config)) {
    res.status(401).json({ error: "请先登录家长后台。" });
    return;
  }
  const currentPassword =
    typeof req.body?.currentPassword === "string" ? req.body.currentPassword : "";
  const newPassword =
    typeof req.body?.newPassword === "string" ? req.body.newPassword : "";
  try {
    const { token: nextToken } = await changeParentPassword(
      currentPassword,
      newPassword
    );
    setParentSessionCookie(res, nextToken);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : "修改密码失败",
    });
  }
});

app.get("/api/student/sync-state", async (_req, res) => {
  const [policy, progress] = await Promise.all([
    loadParentPolicy(),
    loadParentProgressSnapshot(),
  ]);
  res.json({
    policy,
    adminRevision: progress.adminRevision || 0,
    lastModifiedBy: progress.lastModifiedBy || "student",
    completedIds: progress.completedIds || [],
    completedKeys: progress.completedKeys || [],
    checklistMap: progress.checklistMap || {},
    lessonNotesMap: progress.lessonNotesMap || {},
    lessonReportsMap: progress.lessonReportsMap || {},
    lastDate: progress.lastDate || "",
    lastEventId: progress.lastEventId || "",
    lastEventTitle: progress.lastEventTitle || "",
    updatedAt: progress.updatedAt || "",
  });
});

app.get("/api/parent/dashboard", async (req, res) => {
  const config = await loadParentConfig();
  const token = parseCookie(req.headers.cookie, PARENT_COOKIE_NAME);
  if (!verifyParentSessionToken(token, config)) {
    res.status(401).json({ error: "未授权访问家长后台，请先输入密码登录。" });
    return;
  }
  const [progress, policy] = await Promise.all([
    loadParentProgressSnapshot(),
    loadParentPolicy(),
  ]);
  res.json({ progress, policy });
});

app.put("/api/parent/policy", async (req, res) => {
  const config = await loadParentConfig();
  const token = parseCookie(req.headers.cookie, PARENT_COOKIE_NAME);
  if (!verifyParentSessionToken(token, config)) {
    res.status(401).json({ error: "未授权修改管理员权限，请先登录家长后台。" });
    return;
  }
  const patch = (req.body || {}) as Partial<ParentAdminPolicy>;
  const policy = await saveParentPolicy(patch);
  res.json({ ok: true, policy });
});

app.post("/api/parent/admin-override-progress", async (req, res) => {
  const config = await loadParentConfig();
  const token = parseCookie(req.headers.cookie, PARENT_COOKIE_NAME);
  if (!verifyParentSessionToken(token, config)) {
    res.status(401).json({ error: "未授权修改学习进度，请先登录家长后台。" });
    return;
  }
  const mode = req.body?.mode;
  try {
    if (mode === "reset") {
      const progress = await adminResetAllProgress();
      res.json({ ok: true, progress });
      return;
    }
    if (mode === "toggle") {
      const eventId = typeof req.body?.eventId === "string" ? req.body.eventId : "";
      const date = typeof req.body?.date === "string" ? req.body.date : "";
      const title = typeof req.body?.title === "string" ? req.body.title : "";
      const subject = typeof req.body?.subject === "string" ? req.body.subject : "综合";
      const completed = Boolean(req.body?.completed);
      if (!eventId || !date || !title) {
        res.status(400).json({ ok: false, error: "缺少课程参数" });
        return;
      }
      const progress = await adminToggleEventProgress({
        eventId,
        date,
        title,
        subject,
        completed,
      });
      res.json({ ok: true, progress });
      return;
    }
    res.status(400).json({ ok: false, error: "不支持的管理员操作模式" });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : "管理员修改进度失败",
    });
  }
});

app.post("/api/parent/report-sync", async (req, res) => {
  const body = req.body as (ParentProgressSnapshot & { baseAdminRevision?: number }) | undefined;
  if (!body || !Array.isArray(body.completedIds)) {
    res.status(400).json({ ok: false, error: "无效的学习进度快照" });
    return;
  }
  try {
    const baseAdminRevision =
      typeof body.baseAdminRevision === "number" ? body.baseAdminRevision : undefined;
    const result = await saveParentProgressSnapshot(body, {
      isAdmin: false,
      baseAdminRevision,
    });
    if (result.conflict && result.serverProgress) {
      const policy = await loadParentPolicy();
      res.status(409).json({
        ok: false,
        code: "ADMIN_OVERRIDE_CONFLICT",
        error: "后台管理员刚刚更新了学习进度，已为你同步最新权威进度。",
        adminRevision: result.adminRevision,
        serverProgress: result.serverProgress,
        policy,
      });
      return;
    }
    res.json({
      ok: true,
      storage: result.savedCloud ? "firestore" : "local",
      updatedAt: result.updatedAt,
      completedCount: result.completedCount,
      adminRevision: result.adminRevision,
    });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : "同步学习进度失败",
    });
  }
});

app.post("/api/parent/switch-event", async (req, res) => {
  const body = req.body as ParentSwitchEvent | undefined;
  if (!body || !body.id || !body.eventId || !body.courseTitle) {
    res.status(400).json({ error: "缺少切屏记录必要参数" });
    return;
  }
  const saved = await recordParentSwitchEvent(body);
  res.json({ ok: true, id: saved.id, hasScreenshot: Boolean(saved.screenshotDataUrl) });
});

app.patch("/api/parent/switch-event/:id", async (req, res) => {
  const id = req.params.id;
  const returnAt =
    typeof req.body?.returnAt === "string"
      ? req.body.returnAt
      : new Date().toISOString();
  const durationSec =
    typeof req.body?.durationSec === "number" ? req.body.durationSec : 0;
  await updateParentSwitchReturn(id, returnAt, durationSec);
  res.json({ ok: true });
});

app.get("/api/parent/switches", async (req, res) => {
  const config = await loadParentConfig();
  const token = parseCookie(req.headers.cookie, PARENT_COOKIE_NAME);
  if (!verifyParentSessionToken(token, config)) {
    res.status(401).json({ error: "未授权访问切屏记录，请先登录家长后台。" });
    return;
  }
  const switches = await loadParentSwitchEvents();
  res.json({ switches });
});

app.delete("/api/parent/switches", async (req, res) => {
  const config = await loadParentConfig();
  const token = parseCookie(req.headers.cookie, PARENT_COOKIE_NAME);
  if (!verifyParentSessionToken(token, config)) {
    res.status(401).json({ error: "未授权操作，请先登录家长后台。" });
    return;
  }
  await clearParentSwitchEvents();
  res.json({ ok: true });
});

// ── AI Targeted Quiz Generation & Student Answer Photo Storage ──────────────

app.post("/api/ai/generate-quiz", async (req, res) => {
  const {
    courseTitle,
    subject,
    description,
    topicSummary,
    difficulty,
    questionCount,
    focusNote,
    learnerProfile,
    provider,
    apiKey,
    baseUrl,
    model,
    chatGptModel,
    fallbackProvider,
    fallbackBaseUrl,
    fallbackModel,
  } = (req.body || {}) as {
    courseTitle?: string;
    subject?: string;
    description?: string;
    topicSummary?: string;
    difficulty?: "基础巩固" | "同步提升" | "压轴冲刺";
    questionCount?: number;
    focusNote?: string;
    learnerProfile?: {
      studentName?: string;
      masteredItems?: string[];
      unmasteredItems?: string[];
      pastDoubts?: string[];
      personalNotes?: string[];
      pastReportSummary?: string;
    };
    provider?: string;
    apiKey?: string;
    baseUrl?: string;
    model?: string;
    chatGptModel?: string;
    fallbackProvider?: string;
    fallbackBaseUrl?: string;
    fallbackModel?: string;
  };
  const headerQuizKey =
    typeof req.headers["x-gpt-api-key"] === "string"
      ? req.headers["x-gpt-api-key"].trim()
      : "";

  if (!courseTitle?.trim()) {
    res.status(400).json({ error: "缺少课程标题，无法生成针对性题目。" });
    return;
  }

  try {
    const result = await generateTargetedQuiz({
      courseTitle: courseTitle.trim(),
      subject: subject?.trim() || "综合",
      description,
      topicSummary,
      difficulty:
        difficulty === "基础巩固" || difficulty === "压轴冲刺"
          ? difficulty
          : "同步提升",
      questionCount: Number(questionCount) || 3,
      focusNote,
      learnerProfile,
      provider,
      apiKey: apiKey || headerQuizKey || undefined,
      baseUrl,
      model,
      chatGptModel,
      fallbackProvider,
      fallbackBaseUrl,
      fallbackModel,
    });
    res.json({ ok: true, quiz: result });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : "生成针对性题目失败",
    });
  }
});

app.post("/api/ai/lesson-report", async (req, res) => {
  const {
    courseTitle,
    subject,
    description,
    topicSummary,
    checklistCompleted,
    checklistPending,
    notes,
    provider,
    apiKey,
    baseUrl,
    model,
    chatGptModel,
    fallbackProvider,
    fallbackBaseUrl,
    fallbackModel,
  } = (req.body || {}) as {
    courseTitle?: string;
    subject?: string;
    description?: string;
    topicSummary?: string;
    checklistCompleted?: string[];
    checklistPending?: string[];
    notes?: Array<{
      id: string;
      kind: "note" | "doubt";
      text: string;
      imageDataUrl?: string;
      createdAt: string;
    }>;
    provider?: string;
    apiKey?: string;
    baseUrl?: string;
    model?: string;
    chatGptModel?: string;
    fallbackProvider?: string;
    fallbackBaseUrl?: string;
    fallbackModel?: string;
  };
  const headerReportKey =
    typeof req.headers["x-gpt-api-key"] === "string"
      ? req.headers["x-gpt-api-key"].trim()
      : "";

  if (!courseTitle?.trim()) {
    res.status(400).json({ ok: false, error: "缺少课程标题，无法生成结课报告。" });
    return;
  }

  try {
    const report = await generateLessonReport({
      courseTitle: courseTitle.trim(),
      subject: subject?.trim() || "综合",
      description,
      topicSummary,
      checklistCompleted: Array.isArray(checklistCompleted) ? checklistCompleted : [],
      checklistPending: Array.isArray(checklistPending) ? checklistPending : [],
      notes: Array.isArray(notes) ? notes : [],
      provider,
      apiKey: apiKey || headerReportKey || undefined,
      baseUrl,
      model,
      chatGptModel,
      fallbackProvider,
      fallbackBaseUrl,
      fallbackModel,
    });
    res.json({ ok: true, report });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : "生成结课学习报告失败",
    });
  }
});

app.post("/api/ai/explain-doubt", async (req, res) => {
  const {
    courseTitle,
    subject,
    description,
    topicSummary,
    doubtText,
    imageDataUrl,
    learnerProfile,
    provider,
    apiKey,
    baseUrl,
    model,
    chatGptModel,
    fallbackProvider,
    fallbackBaseUrl,
    fallbackModel,
  } = (req.body || {}) as {
    courseTitle?: string;
    subject?: string;
    description?: string;
    topicSummary?: string;
    doubtText?: string;
    imageDataUrl?: string;
    learnerProfile?: {
      studentName?: string;
      masteredItems?: string[];
      unmasteredItems?: string[];
      pastDoubts?: string[];
      personalNotes?: string[];
      pastReportSummary?: string;
    };
    provider?: string;
    apiKey?: string;
    baseUrl?: string;
    model?: string;
    chatGptModel?: string;
    fallbackProvider?: string;
    fallbackBaseUrl?: string;
    fallbackModel?: string;
  };
  const headerDoubtKey =
    typeof req.headers["x-gpt-api-key"] === "string"
      ? req.headers["x-gpt-api-key"].trim()
      : "";

  if (!doubtText?.trim() && !imageDataUrl) {
    res.status(400).json({ ok: false, error: "请先输入不懂的点或粘贴题目截图。" });
    return;
  }

  try {
    const result = await explainStudentDoubt({
      courseTitle: courseTitle?.trim() || "当前课程",
      subject: subject?.trim() || "综合",
      description,
      topicSummary,
      doubtText: doubtText?.trim() || "",
      imageDataUrl,
      learnerProfile,
      provider,
      apiKey: apiKey || headerDoubtKey || undefined,
      baseUrl,
      model,
      chatGptModel,
      fallbackProvider,
      fallbackBaseUrl,
      fallbackModel,
    });
    res.json({ ok: true, result });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : "AI 详细讲解失败",
    });
  }
});

app.post("/api/parent/answer-photo", async (req, res) => {
  const {
    eventId,
    courseTitle,
    subject,
    difficulty,
    questionCount,
    quizSummary,
    photoDataUrl,
  } = (req.body || {}) as {
    eventId?: string;
    courseTitle?: string;
    subject?: string;
    difficulty?: string;
    questionCount?: number;
    quizSummary?: string;
    photoDataUrl?: string;
  };

  if (!photoDataUrl) {
    res.status(400).json({ ok: false, error: "请先拍照或选择作答照片。" });
    return;
  }

  try {
    const entry = await recordParentAnswerPhoto({
      eventId: eventId || "unknown",
      courseTitle: courseTitle || "未命名课程",
      subject: subject || "综合",
      difficulty: difficulty || "同步提升",
      questionCount: Number(questionCount) || 3,
      quizSummary: quizSummary || "",
      photoDataUrl,
    });
    res.json({ ok: true, entry });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : "上传作答照片失败",
    });
  }
});

app.get("/api/parent/answer-photos", async (req, res) => {
  const config = await loadParentConfig();
  const token = parseCookie(req.headers.cookie, PARENT_COOKIE_NAME);
  if (!verifyParentSessionToken(token, config)) {
    res.status(401).json({ error: "未授权访问，请先登录家长后台。" });
    return;
  }
  const photos = await loadParentAnswerPhotos();
  res.json({ ok: true, photos });
});

app.delete("/api/parent/answer-photos", async (req, res) => {
  const config = await loadParentConfig();
  const token = parseCookie(req.headers.cookie, PARENT_COOKIE_NAME);
  if (!verifyParentSessionToken(token, config)) {
    res.status(401).json({ error: "未授权操作，请先登录家长后台。" });
    return;
  }
  await clearParentAnswerPhotos();
  res.json({ ok: true });
});

// ── Chrome / Edge Companion Extension Endpoints ─────────────────────────────

app.post("/api/extension/playback", async (req, res) => {
  const { eventId, courseTitle, subject, date, autoComplete, percent, platform } =
    (req.body || {}) as {
      eventId?: string;
      courseTitle?: string;
      subject?: string;
      date?: string;
      autoComplete?: boolean;
      percent?: number;
      platform?: string;
    };

  try {
    if (autoComplete && eventId) {
      const progress = await adminToggleEventProgress({
        eventId,
        date: date || new Date().toISOString().slice(0, 10),
        title: `${courseTitle || "伴随扩展自动打卡"} (${platform || "video"} ${percent || 85}%)`,
        subject: subject || "综合",
        completed: true,
      });
      res.json({ ok: true, autoCompleted: true, adminRevision: progress.adminRevision });
      return;
    }
    res.json({ ok: true, autoCompleted: false, receivedPercent: percent || 0 });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : "处理播放进度失败",
    });
  }
});

app.post("/api/extension/distraction", async (req, res) => {
  const { eventId, courseTitle, subject, reason, targetHost, timestamp } =
    (req.body || {}) as {
      eventId?: string;
      courseTitle?: string;
      subject?: string;
      reason?: string;
      targetHost?: string;
      timestamp?: string;
    };
  if (!eventId) {
    res.status(400).json({ ok: false, error: "缺少 eventId" });
    return;
  }
  const label =
    reason === "window_blur"
      ? `[扩展感知·切分屏/失焦] ${courseTitle || eventId}`
      : `[扩展感知·切标签→${targetHost || "外部"}] ${courseTitle || eventId}`;
  await recordParentSwitchEvent({
    id: `ext-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    eventId,
    courseTitle: label,
    subject: subject || "综合",
    awayAt: timestamp || new Date().toISOString(),
  });
  res.json({ ok: true });
});

// ── AI Textbook Schedule Generator ──────────────────────────────────────────

app.post("/api/schedule/ai-generate", async (req, res) => {
  const body = req.body as Partial<AiScheduleRequest> & {
    baseUrl?: string;
    model?: string;
  };
  if (!body?.startDate || !body?.endDate) {
    res.status(400).json({ error: "请提供开始日期与结束日期" });
    return;
  }
  const apiKey =
    typeof req.headers["x-gpt-api-key"] === "string"
      ? req.headers["x-gpt-api-key"].trim()
      : undefined;
  try {
    const result = await generateScheduleWithOptionalAi(
      {
        textbookEdition: body.textbookEdition || "人教A版",
        grade: body.grade || "高一",
        subjects: Array.isArray(body.subjects) && body.subjects.length
          ? body.subjects
          : ["数学", "物理", "化学"],
        startDate: body.startDate,
        endDate: body.endDate,
        dailyStartTime: body.dailyStartTime || "08:00",
        dailyEndTime: body.dailyEndTime || "21:30",
        lunchStartTime: body.lunchStartTime || "12:00",
        lunchEndTime: body.lunchEndTime || "13:45",
        digestEveryDays: body.digestEveryDays || 3,
        customGoal: body.customGoal,
      },
      { openaiApiKey: apiKey, baseUrl: body.baseUrl, model: body.model }
    );
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : "生成课表失败",
    });
  }
});

// ── Bilibili Reputed Creator Video Picker (GPT + Live Bilibili Search) ──────

app.post("/api/bilibili/pick", async (req, res) => {
  const event = req.body?.event as StudyEvent | undefined;
  if (!event || !event.id || !event.title) {
    res.status(400).json({ error: "缺少学习事件参数 (event)" });
    return;
  }
  if (event.category === "routine") {
    res.status(400).json({ error: "日常作息不检索教学视频" });
    return;
  }

  const headerKey =
    typeof req.headers["x-gpt-api-key"] === "string"
      ? req.headers["x-gpt-api-key"].trim()
      : undefined;

  try {
    const result = await pickBestBilibiliVideo({
      event,
      gptApiKey: headerKey,
      gptProvider: req.body?.provider,
      gptBaseUrl: typeof req.body?.baseUrl === "string" ? req.body.baseUrl : undefined,
      gptModel: typeof req.body?.model === "string" ? req.body.model : undefined,
    });
    res.json(result);
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : "Bilibili 视频检索失败",
    });
  }
});

// ── OpenRouter OAuth PKCE & Unified GPT Chat Bridge ─────────────────────────

app.post("/api/gpt/openrouter-exchange", async (req, res) => {
  const code = typeof req.body?.code === "string" ? req.body.code.trim() : "";
  const codeVerifier =
    typeof req.body?.codeVerifier === "string" ? req.body.codeVerifier.trim() : "";

  if (!code || !codeVerifier) {
    res.status(400).json({ error: "缺少 OAuth PKCE code 或 codeVerifier" });
    return;
  }

  try {
    const result = await exchangeOpenRouterPkceCode({ code, codeVerifier });
    res.json(result);
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : "OpenRouter OAuth 授权换取失败",
    });
  }
});

app.post("/api/ai/test-connection", async (req, res) => {
  const { provider, baseUrl, model, apiKey } = (req.body || {}) as {
    provider?: string;
    baseUrl?: string;
    model?: string;
    apiKey?: string;
  };
  const headerKey =
    typeof req.headers["x-gpt-api-key"] === "string"
      ? req.headers["x-gpt-api-key"].trim()
      : "";
  const effectiveKey = apiKey?.trim() || headerKey || "";
  const isOllama =
    provider === "ollama" || (baseUrl || "").includes("11434");

  if (!effectiveKey && !isOllama) {
    res.status(400).json({ ok: false, error: "请先填写 API Key 再测试连接。" });
    return;
  }

  const startedAt = Date.now();
  try {
    const result = await callGptChatCompletion({
      provider: provider || "custom",
      baseUrl,
      model,
      apiKey: effectiveKey,
      temperature: 0,
      messages: [{ role: "user", content: "Reply with OK only." }],
    });
    res.json({
      ok: true,
      model: result.model,
      latencyMs: Date.now() - startedAt,
      reply: result.reply.slice(0, 60),
    });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : "连接测试失败",
    });
  }
});

app.post("/api/gpt/chat", async (req, res) => {
  const messages = req.body?.messages as GptChatMessage[] | undefined;
  const model = typeof req.body?.model === "string" ? req.body.model.trim() : undefined;
  const chatGptModel =
    typeof req.body?.chatGptModel === "string"
      ? req.body.chatGptModel.trim()
      : undefined;
  const provider =
    typeof req.body?.provider === "string" && req.body.provider.trim()
      ? req.body.provider.trim()
      : undefined;
  const customBaseUrl =
    typeof req.body?.baseUrl === "string" ? req.body.baseUrl.trim() : undefined;
  const fallbackProvider =
    typeof req.body?.fallbackProvider === "string" &&
    req.body.fallbackProvider.trim()
      ? req.body.fallbackProvider.trim()
      : undefined;
  const fallbackBaseUrl =
    typeof req.body?.fallbackBaseUrl === "string" &&
    req.body.fallbackBaseUrl.trim()
      ? req.body.fallbackBaseUrl.trim()
      : undefined;
  const fallbackModel =
    typeof req.body?.fallbackModel === "string" &&
    req.body.fallbackModel.trim()
      ? req.body.fallbackModel.trim()
      : undefined;

  if (!Array.isArray(messages) || messages.length === 0) {
    res.status(400).json({ error: "缺少对话消息内容 (messages)" });
    return;
  }

  const planConnected = getChatGptPlanStatus().state === "connected";
  const serverKey = process.env.OPENAI_API_KEY?.trim();
  const headerKey =
    typeof req.headers["x-gpt-api-key"] === "string"
      ? req.headers["x-gpt-api-key"].trim()
      : "";
  const bodyKey =
    typeof req.body?.apiKey === "string" ? req.body.apiKey.trim() : "";
  const effectiveKey = headerKey || bodyKey || serverKey || "";

  const resolvedApiProvider =
    provider && provider !== "chatgpt-plan" && provider !== "auto"
      ? provider
      : fallbackProvider && fallbackProvider !== "chatgpt-plan"
      ? fallbackProvider
      : "openai";
  const resolvedApiBaseUrl =
    (provider && provider !== "chatgpt-plan" && provider !== "auto"
      ? customBaseUrl
      : undefined) ||
    fallbackBaseUrl ||
    customBaseUrl ||
    process.env.OPENAI_BASE_URL;
  const resolvedApiModel =
    (provider && provider !== "chatgpt-plan" && provider !== "auto"
      ? model
      : undefined) ||
    fallbackModel ||
    (provider !== "chatgpt-plan" ? model : undefined);
  const isOllama =
    resolvedApiProvider === "ollama" ||
    (resolvedApiBaseUrl || "").includes("11434");
  const hasApiProvider = Boolean(effectiveKey || isOllama);

  const runChatGptPlan = async () => {
    const result = await callChatGptPlanResponses({
      messages,
      model:
        chatGptModel || (provider === "chatgpt-plan" ? model : undefined),
    });
    return { ...result, routedVia: "chatgpt-plan" };
  };

  const runApiProvider = async () => {
    const result = await callGptChatCompletion({
      messages,
      model: resolvedApiModel,
      provider: resolvedApiProvider,
      baseUrl: resolvedApiBaseUrl,
      apiKey: effectiveKey,
    });
    return { ...result, routedVia: resolvedApiProvider };
  };

  // 1. If an explicit API provider is selected and ready -> try it first, fail over to ChatGPT Plan if connected
  const preferApiFirst =
    Boolean(provider && provider !== "chatgpt-plan" && provider !== "auto") &&
    hasApiProvider;

  if (preferApiFirst) {
    try {
      res.json(await runApiProvider());
      return;
    } catch (apiErr) {
      if (planConnected) {
        try {
          res.json(await runChatGptPlan());
          return;
        } catch {
          // fall through to report primary API error
        }
      }
      res.status(502).json({
        error: apiErr instanceof Error ? apiErr.message : "AI 接口调用失败",
      });
      return;
    }
  }

  // 2. If ChatGPT Plan OAuth is connected -> try it first, automatically fail over to API provider if available
  if (planConnected) {
    try {
      res.json(await runChatGptPlan());
      return;
    } catch (planErr) {
      if (hasApiProvider) {
        try {
          res.json(await runApiProvider());
          return;
        } catch (fallbackErr) {
          res.status(502).json({
            error:
              fallbackErr instanceof Error
                ? fallbackErr.message
                : "备用 AI 通道调用失败",
          });
          return;
        }
      }
      res.status(502).json({
        error: planErr instanceof Error ? planErr.message : "ChatGPT 套餐调用失败",
      });
      return;
    }
  }

  // 3. ChatGPT Plan is NOT connected (e.g. cold start / not signed in) -> automatically use API provider if ready!
  if (hasApiProvider) {
    try {
      res.json(await runApiProvider());
      return;
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : "AI 接口调用失败",
      });
      return;
    }
  }

  // 4. Neither channel is currently available
  res.status(503).json({
    code: "MISSING_GPT_KEY",
    error:
      "尚未检测到可用的 AI 通道（ChatGPT 套餐未连接或已因服务重启过期，且未配置 API Key）。请前往「AI 连接中心」一键登录 ChatGPT / OpenRouter，或配置 DeepSeek / Gemini / Claude 等任意 API Key。",
  });
});

// SSE Streaming AI Tutor Chat (supports multimodal imageDataUrls + auto-failover)
app.post("/api/gpt/chat/stream", async (req, res) => {
  const messages = req.body?.messages as GptChatMessage[] | undefined;
  const model = typeof req.body?.model === "string" ? req.body.model.trim() : undefined;
  const chatGptModel =
    typeof req.body?.chatGptModel === "string"
      ? req.body.chatGptModel.trim()
      : undefined;
  const provider =
    typeof req.body?.provider === "string" && req.body.provider.trim()
      ? req.body.provider.trim()
      : undefined;
  const customBaseUrl =
    typeof req.body?.baseUrl === "string" ? req.body.baseUrl.trim() : undefined;
  const fallbackProvider =
    typeof req.body?.fallbackProvider === "string" &&
    req.body.fallbackProvider.trim()
      ? req.body.fallbackProvider.trim()
      : undefined;
  const fallbackBaseUrl =
    typeof req.body?.fallbackBaseUrl === "string" &&
    req.body.fallbackBaseUrl.trim()
      ? req.body.fallbackBaseUrl.trim()
      : undefined;
  const fallbackModel =
    typeof req.body?.fallbackModel === "string" &&
    req.body.fallbackModel.trim()
      ? req.body.fallbackModel.trim()
      : undefined;

  if (!Array.isArray(messages) || messages.length === 0) {
    res.status(400).json({ error: "缺少对话消息内容 (messages)" });
    return;
  }

  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  const sendSse = (obj: Record<string, unknown>) => {
    res.write(`data: ${JSON.stringify(obj)}\n\n`);
  };

  const planConnected = getChatGptPlanStatus().state === "connected";
  const serverKey = process.env.OPENAI_API_KEY?.trim();
  const headerKey =
    typeof req.headers["x-gpt-api-key"] === "string"
      ? req.headers["x-gpt-api-key"].trim()
      : "";
  const bodyKey =
    typeof req.body?.apiKey === "string" ? req.body.apiKey.trim() : "";
  const effectiveKey = headerKey || bodyKey || serverKey || "";

  const resolvedApiProvider =
    provider && provider !== "chatgpt-plan" && provider !== "auto"
      ? provider
      : fallbackProvider && fallbackProvider !== "chatgpt-plan"
      ? fallbackProvider
      : "openai";
  const resolvedApiBaseUrl =
    (provider && provider !== "chatgpt-plan" && provider !== "auto"
      ? customBaseUrl
      : undefined) ||
    fallbackBaseUrl ||
    customBaseUrl ||
    process.env.OPENAI_BASE_URL;
  const resolvedApiModel =
    (provider && provider !== "chatgpt-plan" && provider !== "auto"
      ? model
      : undefined) ||
    fallbackModel ||
    (provider !== "chatgpt-plan" ? model : undefined);
  const isOllama =
    resolvedApiProvider === "ollama" ||
    (resolvedApiBaseUrl || "").includes("11434");
  const hasApiProvider = Boolean(effectiveKey || isOllama);

  const runStreamApi = async () => {
    const result = await streamGptChatCompletion(
      {
        messages,
        model: resolvedApiModel,
        provider: resolvedApiProvider,
        baseUrl: resolvedApiBaseUrl,
        apiKey: effectiveKey,
      },
      (delta) => sendSse({ delta })
    );
    sendSse({ done: true, model: result.model, routedVia: resolvedApiProvider });
  };

  const runPlan = async () => {
    const result = await callChatGptPlanResponses({
      messages,
      model: chatGptModel || (provider === "chatgpt-plan" ? model : undefined),
    });
    sendSse({ delta: result.reply });
    sendSse({ done: true, model: result.model, routedVia: "chatgpt-plan" });
  };

  const preferApiFirst =
    Boolean(provider && provider !== "chatgpt-plan" && provider !== "auto") &&
    hasApiProvider;

  try {
    if (preferApiFirst) {
      try {
        await runStreamApi();
      } catch (apiErr) {
        if (planConnected) {
          await runPlan();
        } else {
          throw apiErr;
        }
      }
    } else if (planConnected) {
      try {
        await runPlan();
      } catch (planErr) {
        if (hasApiProvider) {
          await runStreamApi();
        } else {
          throw planErr;
        }
      }
    } else if (hasApiProvider) {
      await runStreamApi();
    } else {
      sendSse({
        error:
          "尚未检测到可用的 AI 通道。请前往「AI 连接中心」一键登录 ChatGPT / OpenRouter，或配置 DeepSeek / Gemini / Claude 等任意 API Key。",
      });
    }
  } catch (err) {
    sendSse({
      error: err instanceof Error ? err.message : "AI 流式接口调用失败",
    });
  } finally {
    res.end();
  }
});

// Serve built SPA in production
const distDir = path.join(ROOT_DIR, "dist");
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get(/^(?!\/api\/).*/, (_req, res) => {
    res.sendFile(path.join(distDir, "index.html"));
  });
}

// Global Express error-handling middleware (prevents malformed JSON or unhandled route errors from crashing server)
app.use(
  (
    err: unknown,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction
  ) => {
    console.error("[StudyLaunch Server Error]", err);
    if (res.headersSent) return;
    res.status(500).json({
      error: "服务端处理请求时发生异常，已自动拦截以保证系统稳定。",
    });
  }
);

process.on("unhandledRejection", (reason) => {
  console.error("[StudyLaunch unhandledRejection]", reason);
});

process.on("uncaughtException", (err) => {
  console.error("[StudyLaunch uncaughtException]", err);
});

const PORT = Number(process.env.PORT || 8080);
app.listen(PORT, "0.0.0.0", () => {
  console.log(`[StudyLaunch] Server listening on http://0.0.0.0:${PORT}`);
});
