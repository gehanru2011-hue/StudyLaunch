import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PROJECT_ID = process.env.GOOGLE_CLOUD_PROJECT || "your-gcp-project-id";
const FIRESTORE_DOC_BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/studylaunch-db/documents`;
const LOCAL_STORE_PATH = process.env.VITEST
  ? path.join(os.tmpdir(), "studylaunch-parent-portal-test.json")
  : path.join(ROOT_DIR, ".parent-portal-local.json");
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface ParentActivityEntry {
  eventId: string;
  title: string;
  subject: string;
  date: string;
  action: "completed" | "unchecked" | "studied";
  timestamp: string;
}

export interface ParentDistractionRecord {
  awayCount: number;
  awaySec: number;
  focusSec: number;
}

export interface ParentSwitchEvent {
  id: string;
  eventId: string;
  courseTitle: string;
  subject: string;
  awayAt: string;
  returnAt?: string;
  durationSec?: number;
  screenshotDataUrl?: string;
}

export interface ParentAdminPolicy {
  allowStudentCheck: boolean;
  allowStudentUncheck: boolean;
  requireProctorReminder: boolean;
  updatedAt: string;
}

export interface ParentProgressSnapshot {
  completedIds: string[];
  completedKeys?: string[];
  checklistMap: Record<string, boolean[]>;
  distractionMap?: Record<string, ParentDistractionRecord>;
  lessonNotesMap?: Record<string, unknown[]>;
  lessonReportsMap?: Record<string, unknown>;
  sm2Map?: Record<string, unknown>;
  aiChatMap?: Record<string, unknown[]>;
  customEvents?: unknown[];
  sourceMeta?: Record<string, unknown>;
  students?: unknown[];
  activeStudentId?: string;
  timezone?: string;
  lastDate: string;
  lastEventId?: string;
  lastEventTitle?: string;
  sourceLabel?: string;
  activityLog: ParentActivityEntry[];
  updatedAt: string;
  adminRevision?: number;
  lastModifiedBy?: "student" | "admin";
}

export interface ParentAnswerPhoto {
  id: string;
  eventId: string;
  courseTitle: string;
  subject: string;
  difficulty: string;
  questionCount: number;
  quizSummary: string;
  submittedAt: string;
  photoDataUrl: string;
}

interface StoredParentConfig {
  salt: string;
  passwordHash: string;
  sessionSecret: string;
  createdAt: string;
  updatedAt: string;
}

type LocalStore = {
  config?: StoredParentConfig;
  progress?: ParentProgressSnapshot;
  policy?: ParentAdminPolicy;
  switches?: ParentSwitchEvent[];
  answerPhotos?: ParentAnswerPhoto[];
};

const memCache: Partial<LocalStore> = {};
const lastCloudFetchAt: Partial<Record<keyof LocalStore, number>> = {};
const dirtyCloudKeys = new Set<keyof LocalStore>();
const CLOUD_READ_TTL_MS = 60_000;
let firestoreWriteBackoffUntil = 0;
let metadataTokenCache: { token: string; expiresAt: number } | null = null;

// Password hashing (scrypt + 16-byte random salt) & HMAC-SHA256 session tokens
const hashPassword = (password: string, salt: string) => scryptSync(password, salt, 64).toString("hex");

function verifyPassword(password: string, salt: string, storedHash: string): boolean {
  const derived = scryptSync(password, salt, 64);
  const expected = Buffer.from(storedHash, "hex");
  return derived.length === expected.length && timingSafeEqual(derived, expected);
}

export function createParentSessionToken(config: StoredParentConfig): string {
  const payload = Buffer.from(JSON.stringify({ role: "parent", exp: Date.now() + SESSION_TTL_MS })).toString("base64url");
  const sig = createHmac("sha256", config.sessionSecret).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyParentSessionToken(token: string | undefined, config: StoredParentConfig | null): boolean {
  if (!token || !config) return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const expected = createHmac("sha256", config.sessionSecret).update(payload).digest("base64url");
  const a = Buffer.from(sig), b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { exp?: number };
    return typeof parsed.exp === "number" && parsed.exp > Date.now();
  } catch { return false; }
}

export function parseCookie(cookieHeader: string | undefined, name: string): string | undefined {
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) return decodeURIComponent(rest.join("="));
  }
  return undefined;
}

// Unified Firestore REST + local file fallback storage
async function getGcpAccessToken(): Promise<string | null> {
  if (metadataTokenCache && Date.now() + 60_000 < metadataTokenCache.expiresAt) return metadataTokenCache.token;
  try {
    const resp = await fetch("http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token", {
      headers: { "Metadata-Flavor": "Google" },
      signal: AbortSignal.timeout(1500),
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as { access_token?: string; expires_in?: number };
    if (!data.access_token) return null;
    metadataTokenCache = { token: data.access_token, expiresAt: Date.now() + (data.expires_in || 3000) * 1000 };
    return data.access_token;
  } catch { return null; }
}

async function firestoreGetJson<T>(docPath: string): Promise<T | null> {
  const token = await getGcpAccessToken();
  if (!token) return null;
  const resp = await fetch(`${FIRESTORE_DOC_BASE}/${docPath}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000) });
  if (!resp.ok) return null;
  const doc = (await resp.json()) as { fields?: { payload?: { stringValue?: string } } };
  const raw = doc.fields?.payload?.stringValue;
  if (!raw) return null;
  try { return JSON.parse(raw) as T; } catch { return null; }
}

async function firestoreSetJson(docPath: string, data: unknown): Promise<boolean> {
  if (Date.now() < firestoreWriteBackoffUntil) return false;
  const token = await getGcpAccessToken();
  if (!token) return false;
  const resp = await fetch(`${FIRESTORE_DOC_BASE}/${docPath}`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ fields: { payload: { stringValue: JSON.stringify(data) }, updatedAt: { stringValue: new Date().toISOString() } } }),
    signal: AbortSignal.timeout(8000),
  });
  if (!resp.ok) {
    if (resp.status === 429) {
      firestoreWriteBackoffUntil = Date.now() + 5 * 60 * 1000;
    }
    console.error("[Firestore PATCH failed]", docPath, resp.status, (await resp.text().catch(() => "")).slice(0, 200));
  }
  return resp.ok;
}

function readLocalStore(): LocalStore {
  try { return fs.existsSync(LOCAL_STORE_PATH) ? (JSON.parse(fs.readFileSync(LOCAL_STORE_PATH, "utf8")) as LocalStore) : {}; }
  catch { return {}; }
}

function writeLocalStore(patch: Partial<LocalStore>): void {
  try { fs.writeFileSync(LOCAL_STORE_PATH, JSON.stringify({ ...readLocalStore(), ...patch }, null, 2), "utf8"); }
  catch {}
}

function getUpdatedAt(val: unknown): string {
  return val && typeof val === "object" && typeof (val as { updatedAt?: unknown }).updatedAt === "string"
    ? ((val as { updatedAt: string }).updatedAt)
    : "";
}

async function loadDoc<K extends keyof LocalStore>(key: K): Promise<LocalStore[K] | null> {
  const now = Date.now();
  const cached = memCache[key];
  // If local/memory state has unsynced writes (e.g. Firestore 429 quota), never overwrite it with stale cloud data
  if (dirtyCloudKeys.has(key) && cached !== undefined) return cached;
  if (cached !== undefined && now - (lastCloudFetchAt[key] || 0) < CLOUD_READ_TTL_MS) return cached;

  const remote = await firestoreGetJson<NonNullable<LocalStore[K]>>(`parentPortal/${key}`);
  lastCloudFetchAt[key] = now;
  if (remote !== null && remote !== undefined) {
    const localVal = cached ?? readLocalStore()[key];
    const remoteTs = getUpdatedAt(remote);
    const localTs = getUpdatedAt(localVal);
    if (localVal !== undefined && localTs && (!remoteTs || localTs > remoteTs)) {
      memCache[key] = localVal;
      return localVal;
    }
    memCache[key] = remote;
    return remote;
  }
  if (cached !== undefined) return cached;
  const local = readLocalStore()[key];
  if (local !== undefined) { memCache[key] = local; return local; }
  return null;
}

async function saveDoc<K extends keyof LocalStore>(key: K, value: NonNullable<LocalStore[K]>): Promise<boolean> {
  memCache[key] = value;
  lastCloudFetchAt[key] = Date.now();
  writeLocalStore({ [key]: value });
  const savedCloud = await firestoreSetJson(`parentPortal/${key}`, value);
  if (savedCloud) {
    dirtyCloudKeys.delete(key);
  } else {
    dirtyCloudKeys.add(key);
  }
  return savedCloud;
}

// Password policy & auth operations
const COMMON_WEAK_PASSWORDS = new Set(["12345678", "123456789", "1234567890", "password", "password1", "qwerty123", "admin123", "abc12345", "studylaunch"]);

export function validateStrongPassword(password: string): string | null {
  if (password.length < 8 || password.length > 64) return "密码长度需在 8 到 64 位之间。";
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) return "为了账号安全，密码必须同时包含英文字母和数字。";
  if (COMMON_WEAK_PASSWORDS.has(password.toLowerCase())) return "该密码过于常见，请更换更安全的字母+数字组合。";
  return null;
}

export async function loadParentConfig(): Promise<StoredParentConfig | null> {
  return memCache.config ?? (await loadDoc("config")) ?? null;
}

export async function setupInitialParentPassword(password: string): Promise<{ config: StoredParentConfig; token: string }> {
  if (await loadParentConfig()) throw new Error("家长后台密码已设置，请直接登录或在后台内修改密码。");
  const weak = validateStrongPassword(password);
  if (weak) throw new Error(weak);
  const salt = randomBytes(16).toString("hex");
  const now = new Date().toISOString();
  const config: StoredParentConfig = { salt, passwordHash: hashPassword(password, salt), sessionSecret: randomBytes(32).toString("hex"), createdAt: now, updatedAt: now };
  await saveDoc("config", config);
  return { config, token: createParentSessionToken(config) };
}

export async function loginParentWithPassword(password: string): Promise<{ token: string }> {
  const config = await loadParentConfig();
  if (!config) throw new Error("尚未初始化家长后台密码，请先完成首次密码设置。");
  if (!verifyPassword(password, config.salt, config.passwordHash)) throw new Error("密码不正确，请重试。");
  return { token: createParentSessionToken(config) };
}

export async function changeParentPassword(currentPassword: string, newPassword: string): Promise<{ token: string }> {
  const config = await loadParentConfig();
  if (!config) throw new Error("尚未设置初始密码。");
  if (!verifyPassword(currentPassword, config.salt, config.passwordHash)) throw new Error("当前密码不正确。");
  if (currentPassword === newPassword) throw new Error("新密码不能与当前密码相同。");
  const weak = validateStrongPassword(newPassword);
  if (weak) throw new Error(weak);
  const salt = randomBytes(16).toString("hex");
  const updated: StoredParentConfig = { ...config, salt, passwordHash: hashPassword(newPassword, salt), sessionSecret: randomBytes(32).toString("hex"), updatedAt: new Date().toISOString() };
  await saveDoc("config", updated);
  return { token: createParentSessionToken(updated) };
}

// Progress snapshot & admin policy
export async function loadParentProgressSnapshot(): Promise<ParentProgressSnapshot> {
  return (await loadDoc("progress")) || {
    completedIds: [], completedKeys: [], checklistMap: {}, distractionMap: {},
    lessonNotesMap: {}, lessonReportsMap: {}, sm2Map: {}, lastDate: "2026-12-29", activityLog: [],
    updatedAt: new Date().toISOString(), adminRevision: 0, lastModifiedBy: "student",
  };
}

export async function saveParentProgressSnapshot(
  snapshot: ParentProgressSnapshot,
  options?: { isAdmin?: boolean; baseAdminRevision?: number }
): Promise<{ savedCloud: boolean; updatedAt: string; completedCount: number; adminRevision: number; conflict?: boolean; serverProgress?: ParentProgressSnapshot }> {
  const existing = await loadParentProgressSnapshot();
  const currentRev = existing.adminRevision || 0;
  if (!options?.isAdmin && typeof options?.baseAdminRevision === "number" && options.baseAdminRevision < currentRev) {
    return { savedCloud: false, updatedAt: existing.updatedAt, completedCount: existing.completedIds.length, adminRevision: currentRev, conflict: true, serverProgress: existing };
  }
  const nextRev = options?.isAdmin ? currentRev + 1 : currentRev;
  const updatedAt = new Date().toISOString();
  const mergedDistraction: Record<string, ParentDistractionRecord> = options?.isAdmin
    ? (snapshot.distractionMap || {})
    : { ...(existing.distractionMap || {}) };
  if (!options?.isAdmin && snapshot.distractionMap && typeof snapshot.distractionMap === "object") {
    for (const [id, rec] of Object.entries(snapshot.distractionMap)) {
      if (!rec || typeof rec !== "object") continue;
      const prev = mergedDistraction[id];
      mergedDistraction[id] = {
        awayCount: Math.max(prev?.awayCount || 0, Number(rec.awayCount) || 0),
        awaySec: Math.max(prev?.awaySec || 0, Number(rec.awaySec) || 0),
        focusSec: Math.max(prev?.focusSec || 0, Number(rec.focusSec) || 0),
      };
    }
  }
  const clean: ParentProgressSnapshot = {
    completedIds: Array.isArray(snapshot.completedIds) ? snapshot.completedIds.slice(0, 500) : [],
    completedKeys: Array.isArray(snapshot.completedKeys) ? snapshot.completedKeys.slice(0, 500) : [],
    checklistMap: snapshot.checklistMap || {},
    distractionMap: mergedDistraction,
    lessonNotesMap: snapshot.lessonNotesMap ?? existing.lessonNotesMap ?? {},
    lessonReportsMap: snapshot.lessonReportsMap ?? existing.lessonReportsMap ?? {},
    sm2Map: snapshot.sm2Map ?? existing.sm2Map ?? {},
    aiChatMap: snapshot.aiChatMap ?? existing.aiChatMap ?? {},
    customEvents: Array.isArray(snapshot.customEvents) ? snapshot.customEvents.slice(0, 500) : existing.customEvents,
    sourceMeta: snapshot.sourceMeta ?? existing.sourceMeta,
    students: Array.isArray(snapshot.students) ? snapshot.students.slice(0, 20) : existing.students,
    activeStudentId: snapshot.activeStudentId ?? existing.activeStudentId,
    timezone: snapshot.timezone ?? existing.timezone,
    lastDate: snapshot.lastDate || "2026-12-29",
    lastEventId: snapshot.lastEventId,
    lastEventTitle: snapshot.lastEventTitle,
    sourceLabel: snapshot.sourceLabel,
    activityLog: Array.isArray(snapshot.activityLog) ? snapshot.activityLog.slice(0, 80) : [],
    updatedAt,
    adminRevision: nextRev,
    lastModifiedBy: options?.isAdmin ? "admin" : "student",
  };
  const savedCloud = await saveDoc("progress", clean);
  return { savedCloud, updatedAt, completedCount: clean.completedIds.length, adminRevision: nextRev };
}

export async function loadParentPolicy(): Promise<ParentAdminPolicy> {
  const policy = await loadDoc("policy");
  return policy && typeof policy.allowStudentUncheck === "boolean"
    ? policy
    : { allowStudentCheck: true, allowStudentUncheck: true, requireProctorReminder: false, updatedAt: new Date().toISOString() };
}

export async function saveParentPolicy(patch: Partial<ParentAdminPolicy>): Promise<ParentAdminPolicy> {
  const current = await loadParentPolicy();
  const next: ParentAdminPolicy = {
    allowStudentCheck: typeof patch.allowStudentCheck === "boolean" ? patch.allowStudentCheck : current.allowStudentCheck,
    allowStudentUncheck: typeof patch.allowStudentUncheck === "boolean" ? patch.allowStudentUncheck : current.allowStudentUncheck,
    requireProctorReminder: typeof patch.requireProctorReminder === "boolean" ? patch.requireProctorReminder : current.requireProctorReminder,
    updatedAt: new Date().toISOString(),
  };
  await saveDoc("policy", next);
  return next;
}

export async function adminToggleEventProgress(input: { eventId: string; date: string; title: string; subject: string; completed: boolean }): Promise<ParentProgressSnapshot> {
  const current = await loadParentProgressSnapshot();
  const key = `${input.date}|${input.title}`;
  const idSet = new Set(current.completedIds || []);
  const keySet = new Set(current.completedKeys || []);
  if (input.completed) { idSet.add(input.eventId); keySet.add(key); }
  else { idSet.delete(input.eventId); keySet.delete(key); }
  const updated: ParentProgressSnapshot = {
    ...current,
    completedIds: Array.from(idSet),
    completedKeys: Array.from(keySet),
    activityLog: [{ eventId: input.eventId, title: `[管理员] ${input.title}`, subject: input.subject || "综合", date: input.date, action: input.completed ? "completed" : "unchecked", timestamp: new Date().toISOString() }, ...(current.activityLog || []).slice(0, 79)],
    updatedAt: new Date().toISOString(),
  };
  const res = await saveParentProgressSnapshot(updated, { isAdmin: true });
  return { ...updated, adminRevision: res.adminRevision, lastModifiedBy: "admin", updatedAt: res.updatedAt };
}

export async function adminResetAllProgress(): Promise<ParentProgressSnapshot> {
  const current = await loadParentProgressSnapshot();
  const updated: ParentProgressSnapshot = {
    ...current,
    completedIds: [], completedKeys: [], checklistMap: {},
    activityLog: [{ eventId: "admin-reset", title: "[管理员] 已一键重置全部打卡进度", subject: "综合", date: current.lastDate || "2026-12-29", action: "unchecked", timestamp: new Date().toISOString() }, ...(current.activityLog || []).slice(0, 79)],
    updatedAt: new Date().toISOString(),
  };
  const res = await saveParentProgressSnapshot(updated, { isAdmin: true });
  return { ...updated, adminRevision: res.adminRevision, lastModifiedBy: "admin", updatedAt: res.updatedAt };
}

// Proctoring switch events (max 15) & handwritten answer photos (max 12)
const MAX_SWITCH_EVENTS = 15;
const MAX_SCREENSHOT_CHARS = 120_000;
const MAX_ANSWER_PHOTOS = 12;
const MAX_ANSWER_PHOTO_CHARS = 280_000;

export async function loadParentSwitchEvents(): Promise<ParentSwitchEvent[]> {
  const list = await loadDoc("switches");
  return Array.isArray(list) ? list : [];
}

export async function recordParentSwitchEvent(input: ParentSwitchEvent): Promise<ParentSwitchEvent> {
  const list = await loadParentSwitchEvents();
  const safeScreenshot = typeof input.screenshotDataUrl === "string" && input.screenshotDataUrl.startsWith("data:image/jpeg;base64,") && input.screenshotDataUrl.length <= MAX_SCREENSHOT_CHARS ? input.screenshotDataUrl : undefined;
  const entry: ParentSwitchEvent = {
    id: input.id.slice(0, 64), eventId: input.eventId.slice(0, 128), courseTitle: input.courseTitle.slice(0, 160), subject: input.subject.slice(0, 32),
    awayAt: input.awayAt || new Date().toISOString(),
    ...(input.returnAt ? { returnAt: input.returnAt } : {}),
    ...(typeof input.durationSec === "number" ? { durationSec: input.durationSec } : {}),
    ...(safeScreenshot ? { screenshotDataUrl: safeScreenshot } : {}),
  };
  await saveDoc("switches", [entry, ...list.filter((x) => x.id !== entry.id)].slice(0, MAX_SWITCH_EVENTS));
  return entry;
}

export async function updateParentSwitchReturn(id: string, returnAt: string, durationSec: number): Promise<void> {
  const list = await loadParentSwitchEvents();
  const idx = list.findIndex((item) => item.id === id);
  if (idx === -1) return;
  const updated = [...list];
  updated[idx] = { ...updated[idx], returnAt, durationSec: Math.max(0, Math.round(durationSec)) };
  await saveDoc("switches", updated.slice(0, MAX_SWITCH_EVENTS));
}

export async function clearParentSwitchEvents(): Promise<void> {
  await saveDoc("switches", []);
}

export async function loadParentAnswerPhotos(): Promise<ParentAnswerPhoto[]> {
  const list = await loadDoc("answerPhotos");
  return Array.isArray(list) ? list : [];
}

export async function recordParentAnswerPhoto(input: Omit<ParentAnswerPhoto, "id" | "submittedAt"> & { id?: string; submittedAt?: string }): Promise<ParentAnswerPhoto> {
  if (typeof input.photoDataUrl !== "string" || !input.photoDataUrl.startsWith("data:image/") || input.photoDataUrl.length > MAX_ANSWER_PHOTO_CHARS) {
    throw new Error("作答照片格式无效或体积过大，请重新拍照或选择压缩后的图片。");
  }
  const list = await loadParentAnswerPhotos();
  const entry: ParentAnswerPhoto = {
    id: (input.id || `ans_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`).slice(0, 64),
    eventId: String(input.eventId || "unknown").slice(0, 128),
    courseTitle: String(input.courseTitle || "未命名课程").slice(0, 160),
    subject: String(input.subject || "综合").slice(0, 32),
    difficulty: String(input.difficulty || "同步提升").slice(0, 32),
    questionCount: Math.max(1, Math.min(10, Number(input.questionCount) || 3)),
    quizSummary: String(input.quizSummary || "").slice(0, 260),
    submittedAt: input.submittedAt || new Date().toISOString(),
    photoDataUrl: input.photoDataUrl,
  };
  await saveDoc("answerPhotos", [entry, ...list.filter((x) => x.id !== entry.id)].slice(0, MAX_ANSWER_PHOTOS));
  return entry;
}

export async function clearParentAnswerPhotos(): Promise<void> {
  await saveDoc("answerPhotos", []);
}
