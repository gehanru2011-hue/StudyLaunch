const DEFAULT_CONFIG = {
  serverUrl: "http://localhost:8080",
  studentId: "default",
  focusMode: false,
  autoCheckInThreshold: 85,
  activeEventId: "",
  activeCourseTitle: "",
  activeSubject: "综合",
  activeDate: "",
  lastVideoProgress: null,
  awayCount: 0,
  windowBlurCount: 0,
  lastSyncAt: "",
  tempAllowUntil: 0,
};

async function getState() {
  const stored = await chrome.storage.local.get(Object.keys(DEFAULT_CONFIG));
  return { ...DEFAULT_CONFIG, ...stored };
}

async function updateBadge(focusMode, percent) {
  try {
    if (typeof percent === "number" && percent > 0) {
      await chrome.action.setBadgeText({ text: `${Math.min(100, Math.round(percent))}%` });
      await chrome.action.setBadgeBackgroundColor({
        color: percent >= 85 ? "#16A34A" : "#0071E3",
      });
      return;
    }
    await chrome.action.setBadgeText({ text: focusMode ? "ON" : "" });
    await chrome.action.setBadgeBackgroundColor({ color: "#0071E3" });
  } catch {
    // non-fatal
  }
}

async function postToStudyLaunch(path, payload) {
  const state = await getState();
  const base = (state.serverUrl || "").replace(/\/+$/, "");
  if (!base) return { ok: false, error: "未配置 StudyLaunch 地址" };
  try {
    const resp = await fetch(`${base}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        studentId: state.studentId || "default",
        ...payload,
      }),
    });
    const data = await resp.json().catch(() => ({}));
    if (resp.ok) {
      await chrome.storage.local.set({ lastSyncAt: new Date().toISOString() });
    }
    return { ok: resp.ok, data };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "网络异常" };
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  const state = await getState();
  await chrome.storage.local.set(state);
  await updateBadge(state.focusMode, null);
});

// Track cross-tab switches during Focus Mode (stronger than pure web visibilitychange)
chrome.tabs.onActivated.addListener(async (activeInfo) => {
  const state = await getState();
  if (!state.focusMode || !state.activeEventId) return;
  try {
    const tab = await chrome.tabs.get(activeInfo.tabId);
    const url = tab.url || "";
    const isAllowedStudyTab =
      url.includes("bilibili.com/video") ||
      url.includes("basic.smartedu.cn") ||
      url.includes("run.app") ||
      url.includes("localhost") ||
      url.includes("127.0.0.1");

    if (!isAllowedStudyTab && url.startsWith("http")) {
      const nextAway = (state.awayCount || 0) + 1;
      await chrome.storage.local.set({ awayCount: nextAway });
      await postToStudyLaunch("/api/extension/distraction", {
        eventId: state.activeEventId,
        courseTitle: state.activeCourseTitle || "当前专注课程",
        subject: state.activeSubject || "综合",
        reason: "tab_switch",
        targetHost: new URL(url).hostname,
        timestamp: new Date().toISOString(),
      });
    }
  } catch {
    // ignore inaccessible chrome:// tabs
  }
});

// Detect window focus loss (including split-screen / switching to another desktop app!)
chrome.windows.onFocusChanged.addListener(async (windowId) => {
  const state = await getState();
  if (!state.focusMode || !state.activeEventId) return;
  if (windowId === chrome.windows.WINDOW_ID_NONE) {
    const nextBlur = (state.windowBlurCount || 0) + 1;
    await chrome.storage.local.set({ windowBlurCount: nextBlur });
    await postToStudyLaunch("/api/extension/distraction", {
      eventId: state.activeEventId,
      courseTitle: state.activeCourseTitle || "当前专注课程",
      subject: state.activeSubject || "综合",
      reason: "window_blur",
      targetHost: "other-app-or-split-screen",
      timestamp: new Date().toISOString(),
    });
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    try {
      if (message?.type === "GET_STATE") {
        const state = await getState();
        sendResponse({ ok: true, state });
        return;
      }

      if (message?.type === "UPDATE_CONFIG") {
        const patch = message.patch || {};
        await chrome.storage.local.set(patch);
        const state = await getState();
        await updateBadge(state.focusMode, null);
        sendResponse({ ok: true, state });
        return;
      }

      if (message?.type === "STUDYLAUNCH_WEB_SYNC") {
        const patch = {
          ...(message.serverUrl ? { serverUrl: message.serverUrl } : {}),
          ...(message.studentId ? { studentId: message.studentId } : {}),
          ...(typeof message.focusMode === "boolean" ? { focusMode: message.focusMode } : {}),
          ...(message.activeEventId !== undefined ? { activeEventId: message.activeEventId } : {}),
          ...(message.activeCourseTitle !== undefined
            ? { activeCourseTitle: message.activeCourseTitle }
            : {}),
          ...(message.activeSubject ? { activeSubject: message.activeSubject } : {}),
          ...(message.activeDate ? { activeDate: message.activeDate } : {}),
        };
        await chrome.storage.local.set(patch);
        const state = await getState();
        await updateBadge(state.focusMode, null);
        sendResponse({ ok: true, state });
        return;
      }

      if (message?.type === "VIDEO_PROGRESS") {
        const state = await getState();
        const percent = Number(message.percent) || 0;
        const videoProgress = {
          platform: message.platform || "bilibili",
          title: message.title || "",
          url: message.url || "",
          currentTime: Number(message.currentTime) || 0,
          duration: Number(message.duration) || 0,
          percent,
          updatedAt: new Date().toISOString(),
        };
        await chrome.storage.local.set({ lastVideoProgress: videoProgress });
        await updateBadge(state.focusMode, percent);

        const autoComplete =
          percent >= (state.autoCheckInThreshold || 85) && Boolean(state.activeEventId);
        const res = await postToStudyLaunch("/api/extension/playback", {
          eventId: state.activeEventId || "",
          courseTitle: state.activeCourseTitle || videoProgress.title,
          subject: state.activeSubject || "综合",
          date: state.activeDate || "",
          autoComplete,
          ...videoProgress,
        });
        sendResponse({ ok: res.ok, autoCompleted: autoComplete && res.ok, data: res.data });
        return;
      }

      sendResponse({ ok: false, error: "Unknown message type" });
    } catch (err) {
      sendResponse({ ok: false, error: err instanceof Error ? err.message : "Error" });
    }
  })();
  return true;
});
