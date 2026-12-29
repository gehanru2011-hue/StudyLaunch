(() => {
  const HOST = window.location.hostname;
  const IS_BILIBILI = HOST.includes("bilibili.com");
  const IS_SMARTEDU = HOST.includes("smartedu.cn");
  const IS_STUDYLAUNCH =
    HOST.includes("run.app") || HOST === "localhost" || HOST === "127.0.0.1";
  const DISTRACTION_HOSTS = [
    "douyin.com",
    "weibo.com",
    "xiaohongshu.com",
    "4399.com",
    "steampowered.com",
  ];
  const IS_DISTRACTION = DISTRACTION_HOSTS.some((d) => HOST.includes(d));

  const SHIELD_STYLE_ID = "studylaunch-focus-shield-style";
  const SHIELD_OVERLAY_ID = "studylaunch-focus-overlay";
  let lastReportedBucket = -1;
  let autoCheckedInForUrl = "";

  async function fetchExtState() {
    try {
      const resp = await chrome.runtime.sendMessage({ type: "GET_STATE" });
      return resp?.ok ? resp.state : null;
    } catch {
      return null;
    }
  }

  // 1. Bridge StudyLaunch Web App <-> Companion Extension
  if (IS_STUDYLAUNCH) {
    window.addEventListener("message", async (event) => {
      if (event.source !== window) return;
      const data = event.data;
      if (!data || data.type !== "STUDYLAUNCH_EXTENSION_SYNC") return;
      try {
        await chrome.runtime.sendMessage({
          type: "STUDYLAUNCH_WEB_SYNC",
          serverUrl: window.location.origin,
          studentId: data.studentId,
          focusMode: data.focusMode,
          activeEventId: data.activeEventId,
          activeCourseTitle: data.activeCourseTitle,
          activeSubject: data.activeSubject,
          activeDate: data.activeDate,
        });
      } catch {
        // extension context invalidated
      }
    });
    // Announce presence to StudyLaunch page
    window.postMessage({ type: "STUDYLAUNCH_EXTENSION_READY", version: "1.0.0" }, "*");
  }

  // 2. Bilibili Focus Shield (hide homepage feed & sidebar recommendations via CSS)
  function applyBilibiliFocusCss(enabled) {
    if (!IS_BILIBILI) return;
    requestAnimationFrame(() => {
      const existing = document.getElementById(SHIELD_STYLE_ID);
      if (!enabled) {
        existing?.remove();
        return;
      }
      if (existing) return;
      const style = document.createElement("style");
      style.id = SHIELD_STYLE_ID;
      style.textContent = `
        /* StudyLaunch Focus Mode: hide distracting Bilibili feeds & recommendations */
        .feed2, .recommended-container_floor-aside, .bili-feed4,
        .rec-list, .recommend-list-v1, .next-play, .ad-report,
        .pop-live-small-mode, .video-card-ad-small, .slide-ad-exp,
        .trending, .bili-header__channel {
          display: none !important;
        }
      `;
      document.documentElement.appendChild(style);
    });
  }

  // 3. Entertainment Site Blocker Overlay during Focus Mode
  function applyDistractionShield(state) {
    if (!IS_DISTRACTION) return;
    const now = Date.now();
    const shouldBlock =
      Boolean(state?.focusMode) && now > (Number(state?.tempAllowUntil) || 0);

    requestAnimationFrame(() => {
      const existing = document.getElementById(SHIELD_OVERLAY_ID);
      if (!shouldBlock) {
        existing?.remove();
        return;
      }
      if (existing) return;

      const overlay = document.createElement("div");
      overlay.id = SHIELD_OVERLAY_ID;
      overlay.style.cssText = [
        "position:fixed",
        "inset:0",
        "z-index:2147483647",
        "display:flex",
        "align-items:center",
        "justify-content:center",
        "background:rgba(245,245,247,0.94)",
        "backdrop-filter:blur(22px)",
        "-webkit-backdrop-filter:blur(22px)",
        "font-family:-apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif",
        "color:#1D1D1F",
      ].join(";");

      const card = document.createElement("div");
      card.style.cssText = [
        "max-width:440px",
        "width:90%",
        "background:#fff",
        "border-radius:20px",
        "padding:28px",
        "text-align:center",
        "box-shadow:0 20px 50px rgba(0,0,0,0.12)",
        "border:1px solid rgba(60,60,67,0.12)",
      ].join(";");

      const title = document.createElement("h2");
      title.textContent = "StudyLaunch 专注模式保护中";
      title.style.cssText = "margin:0;font-size:18px;font-weight:700;";

      const desc = document.createElement("p");
      desc.textContent = state?.activeCourseTitle
        ? `当前正在学习「${state.activeCourseTitle}」，已自动屏蔽娱乐页面以防分心。`
        : "当前处于专注学习时段，已自动屏蔽娱乐网站。";
      desc.style.cssText =
        "margin:10px 0 20px;font-size:13px;line-height:1.6;color:#6E6E73;";

      const btnRow = document.createElement("div");
      btnRow.style.cssText = "display:flex;gap:10px;justify-content:center;";

      const backBtn = document.createElement("button");
      backBtn.textContent = "返回 StudyLaunch";
      backBtn.style.cssText =
        "border:none;border-radius:999px;background:#0071E3;color:#fff;padding:10px 18px;font-size:13px;font-weight:600;cursor:pointer;";
      backBtn.addEventListener("click", () => {
        window.location.href =
          state?.serverUrl || "http://localhost:8080";
      });

      const snoozeBtn = document.createElement("button");
      snoozeBtn.textContent = "临时放行 5 分钟";
      snoozeBtn.style.cssText =
        "border:1px solid #D2D2D7;border-radius:999px;background:#fff;color:#515154;padding:10px 16px;font-size:13px;font-weight:500;cursor:pointer;";
      snoozeBtn.addEventListener("click", async () => {
        await chrome.runtime.sendMessage({
          type: "UPDATE_CONFIG",
          patch: { tempAllowUntil: Date.now() + 5 * 60 * 1000 },
        });
        overlay.remove();
      });

      btnRow.appendChild(backBtn);
      btnRow.appendChild(snoozeBtn);
      card.appendChild(title);
      card.appendChild(desc);
      card.appendChild(btnRow);
      overlay.appendChild(card);
      document.documentElement.appendChild(overlay);
    });
  }

  // 4. Bilibili & SmartEdu Video Playback Progress Tracker -> Auto Check-in
  async function sampleVideoProgress() {
    if (!IS_BILIBILI && !IS_SMARTEDU) return;
    const video = document.querySelector("video");
    if (!video || !Number.isFinite(video.duration) || video.duration < 15) return;

    const currentTime = video.currentTime || 0;
    const duration = video.duration;
    const percent = Math.min(100, Math.round((currentTime / duration) * 100));
    const bucket = Math.floor(percent / 5);

    const reachedComplete = percent >= 85 && autoCheckedInForUrl !== window.location.href;
    if (bucket === lastReportedBucket && !reachedComplete) return;
    lastReportedBucket = bucket;
    if (reachedComplete) autoCheckedInForUrl = window.location.href;

    const platform = IS_BILIBILI ? "bilibili" : "smartedu";
    const resp = await chrome.runtime.sendMessage({
      type: "VIDEO_PROGRESS",
      platform,
      title: document.title.replace(/_哔哩哔哩_bilibili$/i, "").trim(),
      url: window.location.href,
      currentTime: Math.round(currentTime),
      duration: Math.round(duration),
      percent,
    });

    if (resp?.autoCompleted) {
      showStudyToast("StudyLaunch 已根据播放进度自动完成本节打卡！");
    }
  }

  function showStudyToast(text) {
    requestAnimationFrame(() => {
      const toast = document.createElement("div");
      toast.textContent = text;
      toast.style.cssText = [
        "position:fixed",
        "right:20px",
        "bottom:20px",
        "z-index:2147483647",
        "background:#1D1D1F",
        "color:#fff",
        "padding:10px 16px",
        "border-radius:12px",
        "font-size:12px",
        "font-weight:600",
        "box-shadow:0 8px 24px rgba(0,0,0,0.22)",
        "font-family:-apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif",
      ].join(";");
      document.documentElement.appendChild(toast);
      window.setTimeout(() => toast.remove(), 4000);
    });
  }

  async function refreshShields() {
    const state = await fetchExtState();
    if (!state) return;
    applyBilibiliFocusCss(Boolean(state.focusMode));
    applyDistractionShield(state);
  }

  void refreshShields();
  chrome.storage.onChanged.addListener(() => {
    void refreshShields();
  });

  if (IS_BILIBILI || IS_SMARTEDU) {
    window.setInterval(() => {
      void sampleVideoProgress();
    }, 10000);
  }
})();
