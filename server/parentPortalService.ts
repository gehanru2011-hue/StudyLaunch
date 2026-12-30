import {
  createHmac,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");

const PROJECT_ID = process.env.GOOGLE_CLOUD_PROJECT || "your-gcp-project-id";
const DATABASE_ID = "studylaunch-db";
const FIRESTORE_DOC_BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/${DATABASE_ID}/documents`;
const LOCAL_STORE_PATH = path.join(ROOT_DIR, ".parent-portal-local.json");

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
  lastDate: string;
  lastEventId?: string;
  lastEventTitle?: string;
  sourceLabel?: string;
  activityLog: ParentActivityEntry[];
  updatedAt: string;
  adminRevision?: number;
  lastModifiedBy?: "student" | "admin";
}

interface StoredParentConfig {
  salt: string;
  passwordHash: string;
  sessionSecret: string;
  createdAt: string;
  updatedAt: string;
}

// In-memory cache backed by Firestore (on Cloud Run) or local file (in dev)
let cachedConfig: StoredParentConfig | null = null;
let cachedProgress: ParentProgressSnapshot | null = null;
let cachedPolicy: ParentAdminPolicy | null = null;
let metadataTokenCache: { token: string; expiresAt: number } | null = null;

// ── Password Hashing (scrypt + 16-byte random salt) ─────────────────────────

function hashPassword(password: string, salt: string): string {
  return scryptSync(password, salt, 64).toString("hex");
}

function verifyPassword(password: string, salt: string, storedHash: string): boolean {
  const derived = scryptSync(password, salt, 64);
  const expected = Buffer.from(storedHash, "hex");
  if (derived.length !== expected.length) return false;
  return timingSafeEqual(derived, expected);
}

// ── Signed Session Token (HMAC-SHA256, 7-day TTL) ───────────────────────────

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function createParentSessionToken(config: StoredParentConfig): string {
  const payload = Buffer.from(
    JSON.stringify({ role: "parent", exp: Date.now() + SESSION_TTL_MS })
  ).toString("base64url");
  const sig = createHmac("sha256", config.sessionSecret)
    .update(payload)
    .digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyParentSessionToken(
  token: string | undefined,
  config: StoredParentConfig | null
): boolean {
  if (!token || !config) return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const expectedSig = createHmac("sha256", config.sessionSecret)
    .update(payload)
    .digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return false;
  try {
    const parsed = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8")
    ) as { exp?: number };
    return typeof parsed.exp === "number" && parsed.exp > Date.now();
  } catch {
    return false;
  }
}

export function parseCookie(
  cookieHeader: string | undefined,
  name: string
): string | undefined {
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) return decodeURIComponent(rest.join("="));
  }
  return undefined;
}

// ── Cloud Run Metadata Server Token & Firestore REST Storage ────────────────

async function getGcpAccessToken(): Promise<string | null> {
  if (metadataTokenCache && Date.now() + 60_000 < metadataTokenCache.expiresAt) {
    return metadataTokenCache.token;
  }
  try {
    const resp = await fetch(
      "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token",
      {
        headers: { "Metadata-Flavor": "Google" },
        signal: AbortSignal.timeout(1500),
      }
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      access_token?: string;
      expires_in?: number;
    };
    if (!data.access_token) return null;
    metadataTokenCache = {
      token: data.access_token,
      expiresAt: Date.now() + (data.expires_in || 3000) * 1000,
    };
    return data.access_token;
  } catch {
    return null;
  }
}

async function firestoreGetJson<T>(docPath: string): Promise<T | null> {
  const token = await getGcpAccessToken();
  if (!token) return null;
  const resp = await fetch(`${FIRESTORE_DOC_BASE}/${docPath}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(8000),
  });
  if (resp.status === 404) return null;
  if (!resp.ok) return null;
  const doc = (await resp.json()) as {
    fields?: { payload?: { stringValue?: string } };
  };
  const raw = doc.fields?.payload?.stringValue;
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function firestoreSetJson(docPath: string, data: unknown): Promise<boolean> {
  const token = await getGcpAccessToken();
  if (!token) return false;
  const resp = await fetch(`${FIRESTORE_DOC_BASE}/${docPath}`, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      fields: {
        payload: { stringValue: JSON.stringify(data) },
        updatedAt: { stringValue: new Date().toISOString() },
      },
    }),
    signal: AbortSignal.timeout(8000),
  });
  return resp.ok;
}

function readLocalStore(): {
  config?: StoredParentConfig;
  progress?: ParentProgressSnapshot;
} {
  try {
    if (!fs.existsSync(LOCAL_STORE_PATH)) return {};
    return JSON.parse(fs.readFileSync(LOCAL_STORE_PATH, "utf8"));
  } catch {
    return {};
  }
}

function writeLocalStore(patch: {
  config?: StoredParentConfig;
  progress?: ParentProgressSnapshot;
}): void {
  try {
    const current = readLocalStore();
    fs.writeFileSync(
      LOCAL_STORE_PATH,
      JSON.stringify({ ...current, ...patch }, null, 2),
      "utf8"
    );
  } catch {
    // ignore read-only fs
  }
}

// ── Public Parent Portal Operations ─────────────────────────────────────────

export async function loadParentConfig(): Promise<StoredParentConfig | null> {
  if (cachedConfig) return cachedConfig;
  const remote = await firestoreGetJson<StoredParentConfig>("parentPortal/config");
  if (remote) {
    cachedConfig = remote;
    return remote;
  }
  const local = readLocalStore().config || null;
  if (local) cachedConfig = local;
  return local;
}

export async function setupInitialParentPassword(
  password: string
): Promise<{ config: StoredParentConfig; token: string }> {
  const existing = await loadParentConfig();
  if (existing) {
    throw new Error("家长后台密码已设置，请直接登录或在后台内修改密码。");
  }
  if (password.length < 6 || password.length > 64) {
    throw new Error("密码长度需在 6 到 64 位之间。");
  }
  const salt = randomBytes(16).toString("hex");
  const now = new Date().toISOString();
  const config: StoredParentConfig = {
    salt,
    passwordHash: hashPassword(password, salt),
    sessionSecret: randomBytes(32).toString("hex"),
    createdAt: now,
    updatedAt: now,
  };
  cachedConfig = config;
  const savedCloud = await firestoreSetJson("parentPortal/config", config);
  if (!savedCloud) writeLocalStore({ config });
  return { config, token: createParentSessionToken(config) };
}

export async function loginParentWithPassword(
  password: string
): Promise<{ token: string }> {
  const config = await loadParentConfig();
  if (!config) {
    throw new Error("尚未初始化家长后台密码，请先完成首次密码设置。");
  }
  if (!verifyPassword(password, config.salt, config.passwordHash)) {
    throw new Error("密码不正确，请重试。");
  }
  return { token: createParentSessionToken(config) };
}

export async function changeParentPassword(
  currentPassword: string,
  newPassword: string
): Promise<{ token: string }> {
  const config = await loadParentConfig();
  if (!config) {
    throw new Error("尚未设置初始密码。");
  }
  if (!verifyPassword(currentPassword, config.salt, config.passwordHash)) {
    throw new Error("当前密码不正确。");
  }
  if (newPassword.length < 6 || newPassword.length > 64) {
    throw new Error("新密码长度需在 6 到 64 位之间。");
  }
  const salt = randomBytes(16).toString("hex");
  const updated: StoredParentConfig = {
    ...config,
    salt,
    passwordHash: hashPassword(newPassword, salt),
    sessionSecret: randomBytes(32).toString("hex"),
    updatedAt: new Date().toISOString(),
  };
  cachedConfig = updated;
  const savedCloud = await firestoreSetJson("parentPortal/config", updated);
  if (!savedCloud) writeLocalStore({ config: updated });
  return { token: createParentSessionToken(updated) };
}

export async function saveParentProgressSnapshot(
  snapshot: ParentProgressSnapshot,
  options?: { isAdmin?: boolean; baseAdminRevision?: number }
): Promise<{
  savedCloud: boolean;
  updatedAt: string;
  completedCount: number;
  adminRevision: number;
  conflict?: boolean;
  serverProgress?: ParentProgressSnapshot;
}> {
  const existing = await loadParentProgressSnapshot();
  const currentAdminRevision = existing.adminRevision || 0;

  if (
    !options?.isAdmin &&
    typeof options?.baseAdminRevision === "number" &&
    options.baseAdminRevision < currentAdminRevision
  ) {
    return {
      savedCloud: false,
      updatedAt: existing.updatedAt,
      completedCount: existing.completedIds.length,
      adminRevision: currentAdminRevision,
      conflict: true,
      serverProgress: existing,
    };
  }

  const nextAdminRevision = options?.isAdmin
    ? currentAdminRevision + 1
    : currentAdminRevision;
  const updatedAt = new Date().toISOString();
  const clean: ParentProgressSnapshot = {
    completedIds: Array.isArray(snapshot.completedIds)
      ? snapshot.completedIds.slice(0, 500)
      : [],
    completedKeys: Array.isArray(snapshot.completedKeys)
      ? snapshot.completedKeys.slice(0, 500)
      : [],
    checklistMap: snapshot.checklistMap || {},
    distractionMap: snapshot.distractionMap || {},
    lastDate: snapshot.lastDate || "2026-12-29",
    lastEventId: snapshot.lastEventId,
    lastEventTitle: snapshot.lastEventTitle,
    sourceLabel: snapshot.sourceLabel,
    activityLog: Array.isArray(snapshot.activityLog)
      ? snapshot.activityLog.slice(0, 80)
      : [],
    updatedAt,
    adminRevision: nextAdminRevision,
    lastModifiedBy: options?.isAdmin ? "admin" : "student",
  };
  cachedProgress = clean;
  const savedCloud = await firestoreSetJson("parentPortal/progress", clean);
  if (!savedCloud) writeLocalStore({ progress: clean });
  return {
    savedCloud,
    updatedAt,
    completedCount: clean.completedIds.length,
    adminRevision: nextAdminRevision,
  };
}

export async function loadParentProgressSnapshot(): Promise<ParentProgressSnapshot> {
  const remote = await firestoreGetJson<ParentProgressSnapshot>(
    "parentPortal/progress"
  );
  if (remote) {
    cachedProgress = remote;
    return remote;
  }
  if (cachedProgress) return cachedProgress;
  const local = readLocalStore().progress;
  if (local) {
    cachedProgress = local;
    return local;
  }
  return {
    completedIds: [],
    completedKeys: [],
    checklistMap: {},
    distractionMap: {},
    lastDate: "2026-12-29",
    activityLog: [],
    updatedAt: new Date().toISOString(),
    adminRevision: 0,
    lastModifiedBy: "student",
  };
}

const DEFAULT_ADMIN_POLICY: ParentAdminPolicy = {
  allowStudentCheck: true,
  allowStudentUncheck: true,
  requireProctorReminder: false,
  updatedAt: new Date().toISOString(),
};

export async function loadParentPolicy(): Promise<ParentAdminPolicy> {
  const remote = await firestoreGetJson<ParentAdminPolicy>("parentPortal/policy");
  if (remote && typeof remote.allowStudentUncheck === "boolean") {
    cachedPolicy = remote;
    return remote;
  }
  if (cachedPolicy) return cachedPolicy;
  try {
    const raw = readLocalStore() as { policy?: ParentAdminPolicy };
    if (raw.policy && typeof raw.policy.allowStudentUncheck === "boolean") {
      cachedPolicy = raw.policy;
      return raw.policy;
    }
  } catch {
    // ignore
  }
  return { ...DEFAULT_ADMIN_POLICY };
}

export async function saveParentPolicy(
  patch: Partial<ParentAdminPolicy>
): Promise<ParentAdminPolicy> {
  const current = await loadParentPolicy();
  const next: ParentAdminPolicy = {
    allowStudentCheck:
      typeof patch.allowStudentCheck === "boolean"
        ? patch.allowStudentCheck
        : current.allowStudentCheck,
    allowStudentUncheck:
      typeof patch.allowStudentUncheck === "boolean"
        ? patch.allowStudentUncheck
        : current.allowStudentUncheck,
    requireProctorReminder:
      typeof patch.requireProctorReminder === "boolean"
        ? patch.requireProctorReminder
        : current.requireProctorReminder,
    updatedAt: new Date().toISOString(),
  };
  cachedPolicy = next;
  const savedCloud = await firestoreSetJson("parentPortal/policy", next);
  if (!savedCloud) {
    try {
      const store = readLocalStore();
      fs.writeFileSync(
        LOCAL_STORE_PATH,
        JSON.stringify({ ...store, policy: next }, null, 2),
        "utf8"
      );
    } catch {
      // ignore
    }
  }
  return next;
}

export async function adminToggleEventProgress(input: {
  eventId: string;
  date: string;
  title: string;
  subject: string;
  completed: boolean;
}): Promise<ParentProgressSnapshot> {
  const current = await loadParentProgressSnapshot();
  const key = `${input.date}|${input.title}`;
  const idSet = new Set(current.completedIds || []);
  const keySet = new Set(current.completedKeys || []);

  if (input.completed) {
    idSet.add(input.eventId);
    keySet.add(key);
  } else {
    idSet.delete(input.eventId);
    keySet.delete(key);
  }

  const nextLog: ParentActivityEntry[] = [
    {
      eventId: input.eventId,
      title: `[管理员] ${input.title}`,
      subject: input.subject || "综合",
      date: input.date,
      action: input.completed ? "completed" : "unchecked",
      timestamp: new Date().toISOString(),
    },
    ...(current.activityLog || []).slice(0, 79),
  ];

  const updated: ParentProgressSnapshot = {
    ...current,
    completedIds: Array.from(idSet),
    completedKeys: Array.from(keySet),
    activityLog: nextLog,
    updatedAt: new Date().toISOString(),
  };

  const res = await saveParentProgressSnapshot(updated, { isAdmin: true });
  return {
    ...updated,
    adminRevision: res.adminRevision,
    lastModifiedBy: "admin",
    updatedAt: res.updatedAt,
  };
}

export async function adminResetAllProgress(): Promise<ParentProgressSnapshot> {
  const current = await loadParentProgressSnapshot();
  const updated: ParentProgressSnapshot = {
    ...current,
    completedIds: [],
    completedKeys: [],
    checklistMap: {},
    activityLog: [
      {
        eventId: "admin-reset",
        title: "[管理员] 已一键重置全部打卡进度",
        subject: "综合",
        date: current.lastDate || "2026-12-29",
        action: "unchecked",
        timestamp: new Date().toISOString(),
      },
      ...(current.activityLog || []).slice(0, 79),
    ],
    updatedAt: new Date().toISOString(),
  };
  const res = await saveParentProgressSnapshot(updated, { isAdmin: true });
  return {
    ...updated,
    adminRevision: res.adminRevision,
    lastModifiedBy: "admin",
    updatedAt: res.updatedAt,
  };
}

// ── Proctoring Switch Events & Thumbnails (Max 15 recent, stored separately) ─

const MAX_SWITCH_EVENTS = 15;
const MAX_SCREENSHOT_CHARS = 120_000; // ~90KB base64 JPEG cap
let cachedSwitches: ParentSwitchEvent[] | null = null;

function readLocalSwitches(): ParentSwitchEvent[] {
  try {
    const raw = readLocalStore() as { switches?: ParentSwitchEvent[] };
    return Array.isArray(raw.switches) ? raw.switches : [];
  } catch {
    return [];
  }
}

function writeLocalSwitches(list: ParentSwitchEvent[]): void {
  try {
    const current = readLocalStore();
    fs.writeFileSync(
      LOCAL_STORE_PATH,
      JSON.stringify({ ...current, switches: list }, null, 2),
      "utf8"
    );
  } catch {
    // ignore
  }
}

export async function loadParentSwitchEvents(): Promise<ParentSwitchEvent[]> {
  const remote = await firestoreGetJson<ParentSwitchEvent[]>(
    "parentPortal/switches"
  );
  if (Array.isArray(remote)) {
    cachedSwitches = remote;
    return remote;
  }
  if (cachedSwitches) return cachedSwitches;
  const local = readLocalSwitches();
  cachedSwitches = local;
  return local;
}

async function persistSwitchEvents(list: ParentSwitchEvent[]): Promise<void> {
  const trimmed = list.slice(0, MAX_SWITCH_EVENTS);
  cachedSwitches = trimmed;
  const savedCloud = await firestoreSetJson("parentPortal/switches", trimmed);
  if (!savedCloud) writeLocalSwitches(trimmed);
}

export async function recordParentSwitchEvent(
  input: ParentSwitchEvent
): Promise<ParentSwitchEvent> {
  const list = await loadParentSwitchEvents();
  const safeScreenshot =
    typeof input.screenshotDataUrl === "string" &&
    input.screenshotDataUrl.startsWith("data:image/jpeg;base64,") &&
    input.screenshotDataUrl.length <= MAX_SCREENSHOT_CHARS
      ? input.screenshotDataUrl
      : undefined;

  const entry: ParentSwitchEvent = {
    id: input.id.slice(0, 64),
    eventId: input.eventId.slice(0, 128),
    courseTitle: input.courseTitle.slice(0, 160),
    subject: input.subject.slice(0, 32),
    awayAt: input.awayAt || new Date().toISOString(),
    ...(input.returnAt ? { returnAt: input.returnAt } : {}),
    ...(typeof input.durationSec === "number" ? { durationSec: input.durationSec } : {}),
    ...(safeScreenshot ? { screenshotDataUrl: safeScreenshot } : {}),
  };

  const next = [entry, ...list.filter((x) => x.id !== entry.id)].slice(
    0,
    MAX_SWITCH_EVENTS
  );
  await persistSwitchEvents(next);
  return entry;
}

export async function updateParentSwitchReturn(
  id: string,
  returnAt: string,
  durationSec: number
): Promise<void> {
  const list = await loadParentSwitchEvents();
  const idx = list.findIndex((item) => item.id === id);
  if (idx === -1) return;
  const updated = [...list];
  updated[idx] = {
    ...updated[idx],
    returnAt,
    durationSec: Math.max(0, Math.round(durationSec)),
  };
  await persistSwitchEvents(updated);
}

export async function clearParentSwitchEvents(): Promise<void> {
  await persistSwitchEvents([]);
}

// ── Student Handwritten Answer Photos (AI Quiz Unlock → Parent Review) ──────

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

const MAX_ANSWER_PHOTOS = 12;
const MAX_ANSWER_PHOTO_CHARS = 280_000; // ~200KB compressed JPEG so 12 photos stay well below Firestore 1MB doc limit
let cachedAnswerPhotos: ParentAnswerPhoto[] | null = null;

function readLocalAnswerPhotos(): ParentAnswerPhoto[] {
  try {
    const raw = readLocalStore() as { answerPhotos?: ParentAnswerPhoto[] };
    return Array.isArray(raw.answerPhotos) ? raw.answerPhotos : [];
  } catch {
    return [];
  }
}

function writeLocalAnswerPhotos(list: ParentAnswerPhoto[]): void {
  try {
    const current = readLocalStore();
    fs.writeFileSync(
      LOCAL_STORE_PATH,
      JSON.stringify({ ...current, answerPhotos: list }, null, 2),
      "utf8"
    );
  } catch {
    // ignore
  }
}

export async function loadParentAnswerPhotos(): Promise<ParentAnswerPhoto[]> {
  const remote = await firestoreGetJson<ParentAnswerPhoto[]>(
    "parentPortal/answerPhotos"
  );
  if (Array.isArray(remote)) {
    cachedAnswerPhotos = remote;
    return remote;
  }
  if (cachedAnswerPhotos) return cachedAnswerPhotos;
  const local = readLocalAnswerPhotos();
  cachedAnswerPhotos = local;
  return local;
}

async function persistAnswerPhotos(list: ParentAnswerPhoto[]): Promise<void> {
  const trimmed = list.slice(0, MAX_ANSWER_PHOTOS);
  cachedAnswerPhotos = trimmed;
  const savedCloud = await firestoreSetJson("parentPortal/answerPhotos", trimmed);
  if (!savedCloud) writeLocalAnswerPhotos(trimmed);
}

export async function recordParentAnswerPhoto(
  input: Omit<ParentAnswerPhoto, "id" | "submittedAt"> & {
    id?: string;
    submittedAt?: string;
  }
): Promise<ParentAnswerPhoto> {
  if (
    typeof input.photoDataUrl !== "string" ||
    !input.photoDataUrl.startsWith("data:image/") ||
    input.photoDataUrl.length > MAX_ANSWER_PHOTO_CHARS
  ) {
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

  const next = [entry, ...list.filter((x) => x.id !== entry.id)].slice(
    0,
    MAX_ANSWER_PHOTOS
  );
  await persistAnswerPhotos(next);
  return entry;
}

export async function clearParentAnswerPhotos(): Promise<void> {
  await persistAnswerPhotos([]);
}

