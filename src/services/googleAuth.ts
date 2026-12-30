import type { StudyEvent } from "../types/study.js";
import { classifyEvent } from "../utils/icsParser.js";

declare global {
  interface ImportMeta { readonly env?: Record<string, string>; }
  interface Window {
    google?: {
      accounts: {
        oauth2: {
          initTokenClient: (config: {
            client_id: string; scope: string;
            callback: (res: { access_token?: string; expires_in?: number; error?: string; error_description?: string }) => void;
            error_callback?: (err: { type: string; message?: string }) => void;
          }) => { requestAccessToken: (cfg?: { prompt?: string }) => void };
        };
      };
    };
  }
}

export const SCOPES = ["https://www.googleapis.com/auth/calendar.events.readonly"];
const DEFAULT_EXPIRY_S = 3599;
const EXPIRY_BUFFER_S = 300;
const AUTH_TIMEOUT_MS = 60_000;

let tokenClient: { requestAccessToken: (cfg?: { prompt?: string }) => void } | null = null;
let inFlightRequest: Promise<string> | null = null;
let authInitialized = false;
let cachedAccessToken: string | null = null;
let tokenExpiryTime: number | null = null;
let pendingResolve: ((token: string) => void) | null = null;
let pendingReject: ((err: Error) => void) | null = null;

export function setAccessToken(token: string, expiresInSeconds = DEFAULT_EXPIRY_S): void {
  cachedAccessToken = token;
  tokenExpiryTime = Date.now() + (expiresInSeconds - EXPIRY_BUFFER_S) * 1000;
}

export function initGoogleAuth(clientId = import.meta.env?.VITE_GOOGLE_CLIENT_ID || ""): void {
  if (authInitialized || typeof window === "undefined" || !window.google?.accounts?.oauth2 || !clientId || clientId.startsWith("YOUR_CLIENT_ID")) return;
  tokenClient = window.google.accounts.oauth2.initTokenClient({
    client_id: clientId,
    scope: SCOPES.join(" "),
    callback: (res) => {
      const [resolve, reject] = [pendingResolve, pendingReject];
      pendingResolve = pendingReject = null;
      if (res.error) return reject?.(new Error(res.error_description || res.error));
      if (!res.access_token) return reject?.(new Error("No access_token returned by GSI."));
      if (!resolve) return;
      setAccessToken(res.access_token, res.expires_in || DEFAULT_EXPIRY_S);
      resolve(res.access_token);
    },
    error_callback: (err) => {
      const reject = pendingReject;
      pendingResolve = pendingReject = null;
      reject?.(new Error(err.message || err.type || "popup_closed_or_blocked"));
    },
  });
  authInitialized = true;
}

export const hasValidAccessToken = (): boolean => Boolean(cachedAccessToken && tokenExpiryTime && Date.now() < tokenExpiryTime);

export function clearAccessToken(): void {
  cachedAccessToken = tokenExpiryTime = null;
  const reject = pendingReject;
  pendingResolve = pendingReject = inFlightRequest = null;
  reject?.(new Error("Authentication cleared"));
}

export async function getAccessToken(options: { interactive?: boolean; prompt?: string } = { interactive: true }): Promise<string> {
  if (hasValidAccessToken() && cachedAccessToken) return cachedAccessToken;
  if (!options.interactive) throw new Error("Not authenticated");
  if (!authInitialized) initGoogleAuth();
  if (!tokenClient) throw new Error("GSI_NOT_CONFIGURED: 未配置 VITE_GOOGLE_CLIENT_ID，请点击 Google 登录授权日历或改用私密 .ics 链接。");
  if (inFlightRequest) return inFlightRequest;

  const client = tokenClient;
  inFlightRequest = new Promise<string>((resolve, reject) => {
    const tid = window.setTimeout(() => {
      if (!pendingReject) return;
      pendingResolve = pendingReject = inFlightRequest = null;
      reject(new Error("timeout: Google authorization popup timed out."));
    }, AUTH_TIMEOUT_MS);
    pendingResolve = (t) => { window.clearTimeout(tid); inFlightRequest = null; resolve(t); };
    pendingReject = (e) => { window.clearTimeout(tid); inFlightRequest = null; reject(e); };
    try { client.requestAccessToken(options.prompt !== undefined ? { prompt: options.prompt } : {}); }
    catch (err) { window.clearTimeout(tid); pendingResolve = pendingReject = inFlightRequest = null; reject(err instanceof Error ? err : new Error(String(err))); }
  });
  return inFlightRequest;
}

export async function fetchWorkspaceApi<T = unknown>(url: string, init: RequestInit = {}, options: { interactive?: boolean } = { interactive: true }): Promise<T> {
  const token = await getAccessToken({ interactive: options.interactive });
  const headers = new Headers(init.headers || {});
  headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const res = await fetch(url, { ...init, headers });
  if (res.status === 401) { clearAccessToken(); throw new Error("401 Unauthorized: Google 日历授权已过期，请重新点击连接 Google 日历。"); }
  if (!res.ok) throw new Error(`Google Calendar API Error (${res.status}): ${(await res.text()) || res.statusText}`);
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

interface GCalEventItem { id?: string; summary?: string; description?: string; start?: { dateTime?: string; date?: string }; end?: { dateTime?: string; date?: string }; }

function isoToShanghaiDateTime(iso: string): { date: string; time: string } {
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return { date: iso, time: "08:00" };
  const sh = new Date(new Date(iso).getTime() + 8 * 3600 * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return { date: `${sh.getUTCFullYear()}-${p(sh.getUTCMonth() + 1)}-${p(sh.getUTCDate())}`, time: `${p(sh.getUTCHours())}:${p(sh.getUTCMinutes())}` };
}

export async function fetchPrimaryGoogleCalendarEvents(options?: { daysBack?: number; daysForward?: number }): Promise<StudyEvent[]> {
  const now = Date.now();
  const timeMin = new Date(now - (options?.daysBack ?? 7) * 86400_000).toISOString();
  const timeMax = new Date(now + (options?.daysForward ?? 21) * 86400_000).toISOString();
  const url = `https://www.googleapis.com/calendar/v3/calendars/primary/events?singleEvents=true&orderBy=startTime&maxResults=250&timeZone=Asia/Shanghai&timeMin=${encodeURIComponent(timeMin)}&timeMax=${encodeURIComponent(timeMax)}`;
  const data = await fetchWorkspaceApi<{ items?: GCalEventItem[] }>(url);
  const events: StudyEvent[] = [];

  for (const [idx, item] of (data.items ?? []).entries()) {
    const startIso = item.start?.dateTime || item.start?.date;
    if (!startIso) continue;
    const start = isoToShanghaiDateTime(startIso);
    const end = item.end?.dateTime || item.end?.date ? isoToShanghaiDateTime((item.end.dateTime || item.end.date)!) : start;
    const title = (item.summary || "未命名日程").trim();
    const description = (item.description || title).trim();
    const { category, subject } = classifyEvent(title, description);
    const dayMatch = title.match(/\[?(Day\s*\d+(?:\s*消化日\d*)?)\]?/i);
    events.push({
      id: `gcal-oauth-${item.id || idx}`, dayLabel: dayMatch ? dayMatch[1].trim() : undefined,
      date: start.date, startTime: start.time, endTime: end.time, title, description, category, subject, completed: false,
      ...(category === "special" && title.toUpperCase().includes("FRC") ? { specialUrl: "https://www.firstinspires.org/robotics/frc/game-and-season", specialUrlLabel: "前往 FIRST Robotics Competition 官方赛季入口" } : {}),
    });
  }
  return events;
}
