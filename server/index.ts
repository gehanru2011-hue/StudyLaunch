import express from "express";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import type { ServerConfigStatus, StudyEvent } from "../src/types/study.js";
import { DEFAULT_GEMINI_MODEL, fetchGeminiLearningPack } from "./geminiService.js";
import { getCalendarAdapterStatus, syncReadOnlyGoogleCalendar } from "./calendarAdapter.js";
import { callGptChatCompletion, exchangeOpenRouterPkceCode, streamGptChatCompletion, type GptChatMessage } from "./gptBridgeService.js";
import { beginChatGptPlanSignIn, callChatGptPlanResponses, completeChatGptPlanSignIn, disconnectChatGptPlan, getChatGptPlanStatus, listChatGptPlanModels } from "./chatgptPlanService.js";
import { pickBestBilibiliVideo } from "./bilibiliService.js";
import { explainStudentDoubt, generateLessonReport, generateTargetedQuiz, type AiRouteFields, type LearnerProfileContext, type LessonNoteItem } from "./aiQuizService.js";
import {
  adminResetAllProgress, adminToggleEventProgress, changeParentPassword, clearParentAnswerPhotos, clearParentSwitchEvents,
  loadParentAnswerPhotos, loadParentConfig, loadParentPolicy, loadParentProgressSnapshot, loadParentSwitchEvents,
  loginParentWithPassword, parseCookie, recordParentAnswerPhoto, recordParentSwitchEvent, saveParentPolicy,
  saveParentProgressSnapshot, setupInitialParentPassword, updateParentSwitchReturn, verifyParentSessionToken,
  type ParentAdminPolicy, type ParentProgressSnapshot, type ParentSwitchEvent,
} from "./parentPortalService.js";
import { generateScheduleWithOptionalAi, type AiScheduleRequest } from "./aiScheduleService.js";

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const app = express();
app.use(express.json({ limit: "6mb" }));

const errMsg = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback);
const trimStr = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const gptHeaderKey = (req: express.Request) => trimStr(req.headers["x-gpt-api-key"]) || "";

function extractAiRoute(req: express.Request): AiRouteFields {
  const b = (req.body || {}) as Record<string, unknown>;
  return {
    provider: trimStr(b.provider),
    apiKey: trimStr(b.apiKey) || gptHeaderKey(req) || undefined,
    baseUrl: trimStr(b.baseUrl),
    model: trimStr(b.model),
    chatGptModel: trimStr(b.chatGptModel),
    fallbackProvider: trimStr(b.fallbackProvider),
    fallbackBaseUrl: trimStr(b.fallbackBaseUrl),
    fallbackModel: trimStr(b.fallbackModel),
  };
}

// Allow Chrome/Edge companion extension requests to /api/extension/*
app.use("/api/extension", (req, res, next) => {
  const origin = req.headers.origin || "";
  if (/^(chrome-extension:\/\/|moz-extension:\/\/|http:\/\/localhost)/.test(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  }
  if (req.method === "OPTIONS") { res.status(204).end(); return; }
  next();
});

// Core config, schedule & Gemini learning pack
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

app.get("/api/schedule", (_req, res) => {
  try {
    res.type("application/json").send(fs.readFileSync(path.join(ROOT_DIR, "data", "schedule.json"), "utf-8"));
  } catch (err) {
    res.status(500).json({ error: "无法读取内置课表快照 data/schedule.json", detail: errMsg(err, String(err)) });
  }
});

app.get("/api/calendar/sync", async (_req, res) => {
  try { res.json(await syncReadOnlyGoogleCalendar()); }
  catch (err) { res.status(502).json({ configured: true, error: errMsg(err, "Google Calendar 只读同步失败") }); }
});

app.post("/api/learning-pack", async (req, res) => {
  const event = req.body?.event as StudyEvent | undefined;
  if (!event?.id || !event.title) { res.status(400).json({ error: "缺少有效的学习事件参数 (event.id, event.title)" }); return; }
  if (event.category === "routine") { res.status(400).json({ error: "日常作息事件不触发 Gemini 学习检索。" }); return; }
  const serverKey = process.env.GEMINI_API_KEY?.trim();
  const effectiveKey = serverKey || trimStr(req.headers["x-gemini-api-key"]) || "";
  if (!effectiveKey) {
    res.status(503).json({ code: "MISSING_API_KEY", error: "服务端未配置 GEMINI_API_KEY，且未提供会话级临时密钥。已支持切换至离线站内精准检索降级模式。" });
    return;
  }
  try {
    res.json({ pack: await fetchGeminiLearningPack(event, effectiveKey), keySource: serverKey ? "server_env" : "session_override" });
  } catch (err) {
    res.status(502).json({ code: "GEMINI_UPSTREAM_ERROR", error: `Gemini 实时检索失败：${errMsg(err, "Gemini 检索调用失败")}` });
  }
});

// Sign in with ChatGPT (ChatGPT Plan OAuth)
app.get("/api/chatgpt-plan/status", (_req, res) => { res.json(getChatGptPlanStatus()); });

app.post("/api/chatgpt-plan/sign-in/start", async (req, res) => {
  try { res.json(await beginChatGptPlanSignIn(typeof req.body?.origin === "string" ? req.body.origin : req.headers.origin)); }
  catch (err) { res.status(502).json({ error: errMsg(err, "无法初始化 ChatGPT 登录") }); }
});

app.post("/api/chatgpt-plan/sign-in/complete", async (req, res) => {
  const callbackUrl = trimStr(req.body?.callbackUrl);
  if (!callbackUrl) { res.status(400).json({ error: "请粘贴完整的回调地址" }); return; }
  try { res.json(await completeChatGptPlanSignIn(callbackUrl)); }
  catch (err) { res.status(400).json({ error: errMsg(err, "完成 ChatGPT 登录失败") }); }
});

app.get("/auth/callback", async (req, res) => {
  try {
    const host = req.headers.host || `127.0.0.1:${process.env.PORT || 8080}`;
    await completeChatGptPlanSignIn(`http://${host}${req.originalUrl}`);
    res.redirect("/?chatgpt_plan=connected");
  } catch (err) {
    res.redirect(`/?chatgpt_plan_error=${encodeURIComponent(errMsg(err, "ChatGPT 登录回调处理失败"))}`);
  }
});

app.get("/api/chatgpt-plan/models", async (req, res) => {
  try { res.json({ models: await listChatGptPlanModels(req.query.refresh === "1" || req.query.refresh === "true") }); }
  catch (err) { res.status(502).json({ error: errMsg(err, "获取 ChatGPT 模型列表失败") }); }
});

app.post("/api/chatgpt-plan/disconnect", async (_req, res) => {
  res.json({ ...(await disconnectChatGptPlan()), status: getChatGptPlanStatus() });
});

// Parent Portal Auth, Rate Limiting & Cross-Device Sync
const PARENT_COOKIE_NAME = "sl_parent_session";
const parentLoginAttempts = new Map<string, { failures: number; lockedUntil: number }>();
const MAX_LOGIN_FAILURES = 5;
const LOGIN_LOCK_MS = 5 * 60 * 1000;

function setParentSessionCookie(res: express.Response, token: string): void {
  const isProd = process.env.NODE_ENV === "production" || Boolean(process.env.K_SERVICE);
  res.setHeader("Set-Cookie", [
    `${PARENT_COOKIE_NAME}=${encodeURIComponent(token)}`, "Path=/", "HttpOnly", "SameSite=Lax",
    `Max-Age=${7 * 24 * 60 * 60}`, ...(isProd ? ["Secure"] : []),
  ].join("; "));
}

async function requireParentAuth(req: express.Request, res: express.Response, msg = "未授权操作，请先登录家长后台。"): Promise<boolean> {
  const config = await loadParentConfig();
  const token = parseCookie(req.headers.cookie, PARENT_COOKIE_NAME);
  if (!verifyParentSessionToken(token, config)) { res.status(401).json({ error: msg }); return false; }
  return true;
}

app.get("/api/parent/status", async (req, res) => {
  const config = await loadParentConfig();
  const token = parseCookie(req.headers.cookie, PARENT_COOKIE_NAME);
  res.json({ initialized: Boolean(config), authenticated: verifyParentSessionToken(token, config) });
});

app.post("/api/parent/setup", async (req, res) => {
  try {
    const { token } = await setupInitialParentPassword(typeof req.body?.password === "string" ? req.body.password : "");
    setParentSessionCookie(res, token);
    res.json({ ok: true, initialized: true, authenticated: true });
  } catch (err) { res.status(400).json({ error: errMsg(err, "设置家长后台密码失败") }); }
});

app.post("/api/parent/login", async (req, res) => {
  const fwd = typeof req.headers["x-forwarded-for"] === "string" ? req.headers["x-forwarded-for"].split(",")[0]?.trim() : "";
  const ip = fwd || req.socket.remoteAddress || "unknown";
  const now = Date.now();
  const record = parentLoginAttempts.get(ip);
  if (record && record.lockedUntil > now) {
    const sec = Math.ceil((record.lockedUntil - now) / 1000);
    const m = Math.floor(sec / 60);
    res.status(429).json({ error: `连续输错密码次数过多，请 ${m > 0 ? `${m} 分 ` : ""}${sec % 60} 秒后再试。` });
    return;
  }
  try {
    const { token } = await loginParentWithPassword(typeof req.body?.password === "string" ? req.body.password : "");
    parentLoginAttempts.delete(ip);
    setParentSessionCookie(res, token);
    res.json({ ok: true, authenticated: true });
  } catch (err) {
    const failures = (record?.failures || 0) + 1;
    const lockedUntil = failures >= MAX_LOGIN_FAILURES ? now + LOGIN_LOCK_MS : 0;
    parentLoginAttempts.set(ip, { failures, lockedUntil });
    res.status(lockedUntil ? 429 : 401).json({
      error: lockedUntil
        ? "连续输错 5 次密码，已临时锁定 5 分钟以防暴力破解。"
        : `${errMsg(err, "密码验证失败")}（还可尝试 ${Math.max(0, MAX_LOGIN_FAILURES - failures)} 次）`,
    });
  }
});

app.post("/api/parent/logout", (_req, res) => {
  res.setHeader("Set-Cookie", `${PARENT_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
  res.json({ ok: true });
});

app.post("/api/parent/change-password", async (req, res) => {
  if (!(await requireParentAuth(req, res, "请先登录家长后台。"))) return;
  try {
    const { token } = await changeParentPassword(
      typeof req.body?.currentPassword === "string" ? req.body.currentPassword : "",
      typeof req.body?.newPassword === "string" ? req.body.newPassword : ""
    );
    setParentSessionCookie(res, token);
    res.json({ ok: true });
  } catch (err) { res.status(400).json({ error: errMsg(err, "修改密码失败") }); }
});

app.get("/api/student/sync-state", async (_req, res) => {
  const [policy, progress] = await Promise.all([loadParentPolicy(), loadParentProgressSnapshot()]);
  res.json({
    policy,
    adminRevision: progress.adminRevision || 0,
    lastModifiedBy: progress.lastModifiedBy || "student",
    completedIds: progress.completedIds || [],
    completedKeys: progress.completedKeys || [],
    checklistMap: progress.checklistMap || {},
    distractionMap: progress.distractionMap || {},
    lessonNotesMap: progress.lessonNotesMap || {},
    lessonReportsMap: progress.lessonReportsMap || {},
    sm2Map: progress.sm2Map || {},
    aiChatMap: progress.aiChatMap || {},
    customEvents: progress.customEvents || [],
    sourceMeta: progress.sourceMeta || null,
    students: progress.students || [],
    activeStudentId: progress.activeStudentId || "",
    timezone: progress.timezone || "",
    activityLog: progress.activityLog || [],
    lastDate: progress.lastDate || "",
    lastEventId: progress.lastEventId || "",
    lastEventTitle: progress.lastEventTitle || "",
    updatedAt: progress.updatedAt || "",
  });
});

app.get("/api/parent/dashboard", async (req, res) => {
  if (!(await requireParentAuth(req, res, "未授权访问家长后台，请先输入密码登录。"))) return;
  const [progress, policy] = await Promise.all([loadParentProgressSnapshot(), loadParentPolicy()]);
  res.json({ progress, policy });
});

app.put("/api/parent/policy", async (req, res) => {
  if (!(await requireParentAuth(req, res, "未授权修改管理员权限，请先登录家长后台。"))) return;
  res.json({ ok: true, policy: await saveParentPolicy((req.body || {}) as Partial<ParentAdminPolicy>) });
});

app.post("/api/parent/admin-override-progress", async (req, res) => {
  if (!(await requireParentAuth(req, res, "未授权修改学习进度，请先登录家长后台。"))) return;
  try {
    if (req.body?.mode === "reset") { res.json({ ok: true, progress: await adminResetAllProgress() }); return; }
    if (req.body?.mode === "toggle") {
      const { eventId, date, title, subject, completed } = req.body as Record<string, unknown>;
      if (typeof eventId !== "string" || typeof date !== "string" || typeof title !== "string" || !eventId || !date || !title) {
        res.status(400).json({ ok: false, error: "缺少课程参数" }); return;
      }
      res.json({ ok: true, progress: await adminToggleEventProgress({ eventId, date, title, subject: typeof subject === "string" ? subject : "综合", completed: Boolean(completed) }) });
      return;
    }
    res.status(400).json({ ok: false, error: "不支持的管理员操作模式" });
  } catch (err) { res.status(500).json({ ok: false, error: errMsg(err, "管理员修改进度失败") }); }
});

app.post("/api/parent/report-sync", async (req, res) => {
  const body = req.body as (ParentProgressSnapshot & { baseAdminRevision?: number }) | undefined;
  if (!body || !Array.isArray(body.completedIds)) { res.status(400).json({ ok: false, error: "无效的学习进度快照" }); return; }
  try {
    const result = await saveParentProgressSnapshot(body, {
      isAdmin: false,
      baseAdminRevision: typeof body.baseAdminRevision === "number" ? body.baseAdminRevision : undefined,
    });
    if (result.conflict && result.serverProgress) {
      res.status(409).json({
        ok: false, code: "ADMIN_OVERRIDE_CONFLICT",
        error: "后台管理员刚刚更新了学习进度，已为你同步最新权威进度。",
        adminRevision: result.adminRevision, serverProgress: result.serverProgress, policy: await loadParentPolicy(),
      });
      return;
    }
    res.json({ ok: true, storage: result.savedCloud ? "firestore" : "local", updatedAt: result.updatedAt, completedCount: result.completedCount, adminRevision: result.adminRevision });
  } catch (err) { res.status(500).json({ ok: false, error: errMsg(err, "同步学习进度失败") }); }
});

app.post("/api/parent/switch-event", async (req, res) => {
  const body = req.body as ParentSwitchEvent | undefined;
  if (!body?.id || !body.eventId || !body.courseTitle) { res.status(400).json({ error: "缺少切屏记录必要参数" }); return; }
  const saved = await recordParentSwitchEvent(body);
  res.json({ ok: true, id: saved.id, hasScreenshot: Boolean(saved.screenshotDataUrl) });
});

app.patch("/api/parent/switch-event/:id", async (req, res) => {
  await updateParentSwitchReturn(
    req.params.id,
    typeof req.body?.returnAt === "string" ? req.body.returnAt : new Date().toISOString(),
    typeof req.body?.durationSec === "number" ? req.body.durationSec : 0
  );
  res.json({ ok: true });
});

app.get("/api/parent/switches", async (req, res) => {
  if (!(await requireParentAuth(req, res, "未授权访问切屏记录，请先登录家长后台。"))) return;
  res.json({ switches: await loadParentSwitchEvents() });
});

app.delete("/api/parent/switches", async (req, res) => {
  if (!(await requireParentAuth(req, res))) return;
  await clearParentSwitchEvents();
  res.json({ ok: true });
});

// AI Quiz, Lesson Report, Doubt Explain & Answer Photos
app.post("/api/ai/generate-quiz", async (req, res) => {
  const b = (req.body || {}) as { courseTitle?: string; subject?: string; description?: string; topicSummary?: string; difficulty?: "基础巩固" | "同步提升" | "压轴冲刺"; questionCount?: number; focusNote?: string; learnerProfile?: LearnerProfileContext };
  if (!b.courseTitle?.trim()) { res.status(400).json({ error: "缺少课程标题，无法生成针对性题目。" }); return; }
  try {
    const quiz = await generateTargetedQuiz({
      ...extractAiRoute(req),
      courseTitle: b.courseTitle.trim(),
      subject: b.subject?.trim() || "综合",
      description: b.description,
      topicSummary: b.topicSummary,
      difficulty: b.difficulty === "基础巩固" || b.difficulty === "压轴冲刺" ? b.difficulty : "同步提升",
      questionCount: Number(b.questionCount) || 3,
      focusNote: b.focusNote,
      learnerProfile: b.learnerProfile,
    });
    res.json({ ok: true, quiz });
  } catch (err) { res.status(400).json({ ok: false, error: errMsg(err, "生成针对性题目失败") }); }
});

app.post("/api/ai/lesson-report", async (req, res) => {
  const b = (req.body || {}) as { courseTitle?: string; subject?: string; description?: string; topicSummary?: string; checklistCompleted?: string[]; checklistPending?: string[]; notes?: LessonNoteItem[] };
  if (!b.courseTitle?.trim()) { res.status(400).json({ ok: false, error: "缺少课程标题，无法生成结课报告。" }); return; }
  try {
    const report = await generateLessonReport({
      ...extractAiRoute(req),
      courseTitle: b.courseTitle.trim(),
      subject: b.subject?.trim() || "综合",
      description: b.description,
      topicSummary: b.topicSummary,
      checklistCompleted: Array.isArray(b.checklistCompleted) ? b.checklistCompleted : [],
      checklistPending: Array.isArray(b.checklistPending) ? b.checklistPending : [],
      notes: Array.isArray(b.notes) ? b.notes : [],
    });
    res.json({ ok: true, report });
  } catch (err) { res.status(400).json({ ok: false, error: errMsg(err, "生成结课学习报告失败") }); }
});

app.post("/api/ai/explain-doubt", async (req, res) => {
  const b = (req.body || {}) as { courseTitle?: string; subject?: string; description?: string; topicSummary?: string; doubtText?: string; imageDataUrl?: string; learnerProfile?: LearnerProfileContext };
  if (!b.doubtText?.trim() && !b.imageDataUrl) { res.status(400).json({ ok: false, error: "请先输入不懂的点或粘贴题目截图。" }); return; }
  try {
    const result = await explainStudentDoubt({
      ...extractAiRoute(req),
      courseTitle: b.courseTitle?.trim() || "当前课程",
      subject: b.subject?.trim() || "综合",
      description: b.description,
      topicSummary: b.topicSummary,
      doubtText: b.doubtText?.trim() || "",
      imageDataUrl: b.imageDataUrl,
      learnerProfile: b.learnerProfile,
    });
    res.json({ ok: true, result });
  } catch (err) { res.status(400).json({ ok: false, error: errMsg(err, "AI 详细讲解失败") }); }
});

app.post("/api/parent/answer-photo", async (req, res) => {
  const b = (req.body || {}) as { eventId?: string; courseTitle?: string; subject?: string; difficulty?: string; questionCount?: number; quizSummary?: string; photoDataUrl?: string };
  if (!b.photoDataUrl) { res.status(400).json({ ok: false, error: "请先拍照或选择作答照片。" }); return; }
  try {
    const entry = await recordParentAnswerPhoto({
      eventId: b.eventId || "unknown", courseTitle: b.courseTitle || "未命名课程", subject: b.subject || "综合",
      difficulty: b.difficulty || "同步提升", questionCount: Number(b.questionCount) || 3, quizSummary: b.quizSummary || "", photoDataUrl: b.photoDataUrl,
    });
    res.json({ ok: true, entry });
  } catch (err) { res.status(400).json({ ok: false, error: errMsg(err, "上传作答照片失败") }); }
});

app.get("/api/parent/answer-photos", async (req, res) => {
  if (!(await requireParentAuth(req, res, "未授权访问，请先登录家长后台。"))) return;
  res.json({ ok: true, photos: await loadParentAnswerPhotos() });
});

app.delete("/api/parent/answer-photos", async (req, res) => {
  if (!(await requireParentAuth(req, res))) return;
  await clearParentAnswerPhotos();
  res.json({ ok: true });
});

// Companion Extension, Schedule Generator & Bilibili Picker
app.post("/api/extension/playback", async (req, res) => {
  const { eventId, courseTitle, subject, date, autoComplete, percent, platform } = (req.body || {}) as Record<string, unknown>;
  try {
    if (autoComplete && typeof eventId === "string" && eventId) {
      const progress = await adminToggleEventProgress({
        eventId, date: typeof date === "string" ? date : new Date().toISOString().slice(0, 10),
        title: `${courseTitle || "伴随扩展自动打卡"} (${platform || "video"} ${percent || 85}%)`,
        subject: typeof subject === "string" ? subject : "综合", completed: true,
      });
      res.json({ ok: true, autoCompleted: true, adminRevision: progress.adminRevision });
      return;
    }
    res.json({ ok: true, autoCompleted: false, receivedPercent: Number(percent) || 0 });
  } catch (err) { res.status(500).json({ ok: false, error: errMsg(err, "处理播放进度失败") }); }
});

app.post("/api/extension/distraction", async (req, res) => {
  const { eventId, courseTitle, subject, reason, targetHost, timestamp } = (req.body || {}) as Record<string, string | undefined>;
  if (!eventId) { res.status(400).json({ ok: false, error: "缺少 eventId" }); return; }
  await recordParentSwitchEvent({
    id: `ext-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    eventId,
    courseTitle: reason === "window_blur" ? `[扩展感知·切分屏/失焦] ${courseTitle || eventId}` : `[扩展感知·切标签→${targetHost || "外部"}] ${courseTitle || eventId}`,
    subject: subject || "综合",
    awayAt: timestamp || new Date().toISOString(),
  });
  res.json({ ok: true });
});

app.post("/api/schedule/ai-generate", async (req, res) => {
  const b = (req.body || {}) as Partial<AiScheduleRequest> & { baseUrl?: string; model?: string };
  if (!b.startDate || !b.endDate) { res.status(400).json({ error: "请提供开始日期与结束日期" }); return; }
  try {
    const result = await generateScheduleWithOptionalAi(
      {
        textbookEdition: b.textbookEdition || "人教A版", grade: b.grade || "高一",
        subjects: Array.isArray(b.subjects) && b.subjects.length ? b.subjects : ["数学", "物理", "化学"],
        startDate: b.startDate, endDate: b.endDate, dailyStartTime: b.dailyStartTime || "08:00", dailyEndTime: b.dailyEndTime || "21:30",
        lunchStartTime: b.lunchStartTime || "12:00", lunchEndTime: b.lunchEndTime || "13:45", digestEveryDays: b.digestEveryDays || 3, customGoal: b.customGoal,
      },
      { openaiApiKey: gptHeaderKey(req) || undefined, baseUrl: b.baseUrl, model: b.model }
    );
    res.json({ ok: true, ...result });
  } catch (err) { res.status(500).json({ ok: false, error: errMsg(err, "生成课表失败") }); }
});

app.post("/api/bilibili/pick", async (req, res) => {
  const event = req.body?.event as StudyEvent | undefined;
  if (!event?.id || !event.title) { res.status(400).json({ error: "缺少学习事件参数 (event)" }); return; }
  if (event.category === "routine") { res.status(400).json({ error: "日常作息不检索教学视频" }); return; }
  try {
    res.json(await pickBestBilibiliVideo({
      event, gptApiKey: gptHeaderKey(req) || undefined, gptProvider: req.body?.provider,
      gptBaseUrl: trimStr(req.body?.baseUrl), gptModel: trimStr(req.body?.model),
    }));
  } catch (err) { res.status(502).json({ error: errMsg(err, "Bilibili 视频检索失败") }); }
});

// OpenRouter OAuth PKCE, Connection Test & Unified Chat + SSE Stream
app.post("/api/gpt/openrouter-exchange", async (req, res) => {
  const code = trimStr(req.body?.code), codeVerifier = trimStr(req.body?.codeVerifier);
  if (!code || !codeVerifier) { res.status(400).json({ error: "缺少 OAuth PKCE code 或 codeVerifier" }); return; }
  try { res.json(await exchangeOpenRouterPkceCode({ code, codeVerifier })); }
  catch (err) { res.status(502).json({ error: errMsg(err, "OpenRouter OAuth 授权换取失败") }); }
});

app.post("/api/ai/test-connection", async (req, res) => {
  const route = extractAiRoute(req);
  const isOllama = route.provider === "ollama" || (route.baseUrl || "").includes("11434");
  if (!route.apiKey && !isOllama) { res.status(400).json({ ok: false, error: "请先填写 API Key 再测试连接。" }); return; }
  const startedAt = Date.now();
  try {
    const r = await callGptChatCompletion({ provider: route.provider || "custom", baseUrl: route.baseUrl, model: route.model, apiKey: route.apiKey || "", temperature: 0, messages: [{ role: "user", content: "Reply with OK only." }] });
    res.json({ ok: true, model: r.model, latencyMs: Date.now() - startedAt, reply: r.reply.slice(0, 60) });
  } catch (err) { res.status(400).json({ ok: false, error: errMsg(err, "连接测试失败") }); }
});

function resolveChatChannels(req: express.Request) {
  const r = extractAiRoute(req);
  const planConnected = getChatGptPlanStatus().state === "connected";
  const effectiveKey = r.apiKey || process.env.OPENAI_API_KEY?.trim() || "";
  const isExplicitApi = Boolean(r.provider && r.provider !== "chatgpt-plan" && r.provider !== "auto");
  const apiProvider = isExplicitApi ? r.provider! : r.fallbackProvider && r.fallbackProvider !== "chatgpt-plan" ? r.fallbackProvider : "openai";
  const apiBaseUrl = (isExplicitApi ? r.baseUrl : undefined) || r.fallbackBaseUrl || r.baseUrl || process.env.OPENAI_BASE_URL;
  const apiModel = (isExplicitApi ? r.model : undefined) || r.fallbackModel || (r.provider !== "chatgpt-plan" ? r.model : undefined);
  const hasApiProvider = Boolean(effectiveKey || apiProvider === "ollama" || (apiBaseUrl || "").includes("11434"));
  const planModel = r.chatGptModel || (r.provider === "chatgpt-plan" ? r.model : undefined);
  return { planConnected, hasApiProvider, preferApiFirst: isExplicitApi && hasApiProvider, effectiveKey, apiProvider, apiBaseUrl, apiModel, planModel };
}

async function runWithChannelFailover<T>(ch: ReturnType<typeof resolveChatChannels>, runApi: () => Promise<T>, runPlan: () => Promise<T>): Promise<T | null> {
  if (ch.preferApiFirst) {
    try { return await runApi(); } catch (err) { if (ch.planConnected) return runPlan(); throw err; }
  }
  if (ch.planConnected) {
    try { return await runPlan(); } catch (err) { if (ch.hasApiProvider) return runApi(); throw err; }
  }
  if (ch.hasApiProvider) return runApi();
  return null;
}

app.post("/api/gpt/chat", async (req, res) => {
  const messages = req.body?.messages as GptChatMessage[] | undefined;
  if (!Array.isArray(messages) || !messages.length) { res.status(400).json({ error: "缺少对话消息内容 (messages)" }); return; }
  const ch = resolveChatChannels(req);
  try {
    const out = await runWithChannelFailover(
      ch,
      async () => ({ ...(await callGptChatCompletion({ messages, model: ch.apiModel, provider: ch.apiProvider, baseUrl: ch.apiBaseUrl, apiKey: ch.effectiveKey })), routedVia: ch.apiProvider }),
      async () => ({ ...(await callChatGptPlanResponses({ messages, model: ch.planModel })), routedVia: "chatgpt-plan" })
    );
    if (!out) {
      res.status(503).json({ code: "MISSING_GPT_KEY", error: "尚未检测到可用的 AI 通道（ChatGPT 套餐未连接或已因服务重启过期，且未配置 API Key）。请前往「AI 连接中心」一键登录 ChatGPT / OpenRouter，或配置 DeepSeek / Gemini / Claude 等任意 API Key。" });
      return;
    }
    res.json(out);
  } catch (err) { res.status(502).json({ error: errMsg(err, "AI 接口调用失败") }); }
});

app.post("/api/gpt/chat/stream", async (req, res) => {
  const messages = req.body?.messages as GptChatMessage[] | undefined;
  if (!Array.isArray(messages) || !messages.length) { res.status(400).json({ error: "缺少对话消息内容 (messages)" }); return; }
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();
  const sendSse = (obj: Record<string, unknown>) => res.write(`data: ${JSON.stringify(obj)}\n\n`);
  const ch = resolveChatChannels(req);
  try {
    const ok = await runWithChannelFailover(
      ch,
      async () => {
        const r = await streamGptChatCompletion({ messages, model: ch.apiModel, provider: ch.apiProvider, baseUrl: ch.apiBaseUrl, apiKey: ch.effectiveKey }, (delta) => sendSse({ delta }));
        sendSse({ done: true, model: r.model, routedVia: ch.apiProvider });
        return true;
      },
      async () => {
        const r = await callChatGptPlanResponses({ messages, model: ch.planModel });
        sendSse({ delta: r.reply });
        sendSse({ done: true, model: r.model, routedVia: "chatgpt-plan" });
        return true;
      }
    );
    if (!ok) sendSse({ error: "尚未检测到可用的 AI 通道。请前往「AI 连接中心」一键登录 ChatGPT / OpenRouter，或配置 DeepSeek / Gemini / Claude 等任意 API Key。" });
  } catch (err) {
    sendSse({ error: errMsg(err, "AI 流式接口调用失败") });
  } finally {
    res.end();
  }
});

// Serve built SPA in production + global crash guards
const distDir = path.join(ROOT_DIR, "dist");
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get(/^(?!\/api\/).*/, (_req, res) => { res.sendFile(path.join(distDir, "index.html")); });
}

app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error("[StudyLaunch Server Error]", err);
  if (!res.headersSent) res.status(500).json({ error: "服务端处理请求时发生异常，已自动拦截以保证系统稳定。" });
});
process.on("unhandledRejection", (reason) => console.error("[StudyLaunch unhandledRejection]", reason));
process.on("uncaughtException", (err) => console.error("[StudyLaunch uncaughtException]", err));

const PORT = Number(process.env.PORT || 8080);
app.listen(PORT, "0.0.0.0", () => console.log(`[StudyLaunch] Server listening on http://0.0.0.0:${PORT}`));
