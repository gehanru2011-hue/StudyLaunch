async function initPopup() {
  const focusToggle = document.getElementById("focus-toggle");
  const focusBadge = document.getElementById("focus-badge");
  const videoTitle = document.getElementById("video-title");
  const videoBar = document.getElementById("video-bar");
  const videoPercent = document.getElementById("video-percent");
  const syncStatus = document.getElementById("sync-status");
  const awayCount = document.getElementById("away-count");
  const blurCount = document.getElementById("blur-count");
  const serverUrlInput = document.getElementById("server-url");
  const saveBtn = document.getElementById("save-btn");
  const openBtn = document.getElementById("open-btn");

  const resp = await chrome.runtime.sendMessage({ type: "GET_STATE" });
  const state = resp?.state || {};

  function render(s) {
    focusToggle.checked = Boolean(s.focusMode);
    focusBadge.textContent = s.focusMode ? "专注保护中" : "待机";
    focusBadge.className = s.focusMode ? "badge active" : "badge";
    serverUrlInput.value = s.serverUrl || "";
    awayCount.textContent = String(s.awayCount || 0);
    blurCount.textContent = String(s.windowBlurCount || 0);

    if (s.lastVideoProgress) {
      const p = Math.min(100, Math.round(s.lastVideoProgress.percent || 0));
      videoTitle.textContent = `[${s.lastVideoProgress.platform}] ${s.lastVideoProgress.title || "正在播放"}`;
      videoBar.style.width = `${p}%`;
      videoPercent.textContent = `${p}%`;
      syncStatus.textContent = p >= 85 ? "已达标并自动回传打卡" : "达到 85% 自动打卡";
    }
  }

  render(state);

  focusToggle.addEventListener("change", async () => {
    const res = await chrome.runtime.sendMessage({
      type: "UPDATE_CONFIG",
      patch: { focusMode: focusToggle.checked },
    });
    if (res?.state) render(res.state);
  });

  saveBtn.addEventListener("click", async () => {
    const url = serverUrlInput.value.trim();
    const res = await chrome.runtime.sendMessage({
      type: "UPDATE_CONFIG",
      patch: { serverUrl: url },
    });
    saveBtn.textContent = res?.ok ? "已保存" : "保存失败";
    window.setTimeout(() => {
      saveBtn.textContent = "保存配置";
    }, 1500);
  });

  openBtn.addEventListener("click", async () => {
    const url = serverUrlInput.value.trim() || "http://localhost:8080";
    await chrome.tabs.create({ url });
  });
}

document.addEventListener("DOMContentLoaded", () => {
  void initPopup();
});
