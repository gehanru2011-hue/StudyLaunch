import { useCallback, useEffect, useRef, useState } from "react";
import type { DistractionRecord, StudyEvent } from "../types/study.js";

const STORAGE_DISTRACTION_KEY = "studylaunch.distractionMap.v1";
const STORAGE_AWAY_RUNTIME_KEY = "studylaunch.zenRuntime.v1";
const EMPTY_RECORD: DistractionRecord = { awayCount: 0, awaySec: 0, focusSec: 0 };

interface ZenRuntime { activeTimerEventId: string | null; awayStartMs: number | null; activeSwitchId?: string | null; }

const readDistractionMap = (): Record<string, DistractionRecord> => {
  try { const raw = localStorage.getItem(STORAGE_DISTRACTION_KEY); return raw ? (JSON.parse(raw) as Record<string, DistractionRecord>) : {}; } catch { return {}; }
};
const saveJson = (key: string, val: unknown) => { try { localStorage.setItem(key, JSON.stringify(val)); } catch { /* ignore */ } };

export function formatMmSs(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

export function formatHhMmSs(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const p = (n: number) => String(n).padStart(2, "0");
  return hrs > 0 ? `${p(hrs)}:${p(mins)}:${p(secs)}` : `${p(mins)}:${p(secs)}`;
}

async function captureCompressedFrame(videoEl: HTMLVideoElement | null): Promise<string | undefined> {
  if (!videoEl || videoEl.readyState < 2 || !videoEl.videoWidth || !videoEl.videoHeight) return undefined;
  try {
    const scale = Math.min(1, 640 / videoEl.videoWidth);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(videoEl.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(videoEl.videoHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;
    ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.55);
    return dataUrl.length <= 115_000 ? dataUrl : canvas.toDataURL("image/jpeg", 0.35);
  } catch { return undefined; }
}

export function useStudyFocusTimer(events: StudyEvent[]) {
  const [distractionMap, setDistractionMap] = useState<Record<string, DistractionRecord>>(readDistractionMap);
  const [activeTimerEventId, setActiveTimerEventId] = useState<string | null>(null);
  const [screenCaptureActive, setScreenCaptureActive] = useState(false);
  const screenCaptureSupported = typeof navigator !== "undefined" && Boolean(navigator.mediaDevices?.getDisplayMedia);

  const mapRef = useRef(distractionMap);
  const eventsRef = useRef(events);
  const zenRuntimeRef = useRef<ZenRuntime>({ activeTimerEventId: null, awayStartMs: null, activeSwitchId: null });
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const hiddenVideoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => { mapRef.current = distractionMap; }, [distractionMap]);
  useEffect(() => { eventsRef.current = events; }, [events]);

  const bumpRecord = useCallback((eventId: string, updater: (prev: DistractionRecord) => DistractionRecord) => {
    const prevRec = mapRef.current[eventId] || EMPTY_RECORD;
    const nextMap = { ...mapRef.current, [eventId]: updater(prevRec) };
    mapRef.current = nextMap;
    saveJson(STORAGE_DISTRACTION_KEY, nextMap);
    setDistractionMap(nextMap);
  }, []);

  const disableScreenCapture = useCallback(() => {
    mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    mediaStreamRef.current = null;
    if (hiddenVideoRef.current) { hiddenVideoRef.current.srcObject = null; hiddenVideoRef.current = null; }
    setScreenCaptureActive(false);
  }, []);

  const enableScreenCapture = useCallback(async (): Promise<boolean> => {
    if (!screenCaptureSupported) return false;
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 2, max: 5 } }, audio: false });
      const video = document.createElement("video");
      video.muted = true; video.playsInline = true; video.srcObject = stream;
      await video.play().catch(() => {});
      stream.getVideoTracks()[0]?.addEventListener("ended", disableScreenCapture);
      mediaStreamRef.current = stream;
      hiddenVideoRef.current = video;
      setScreenCaptureActive(true);
      return true;
    } catch { return false; }
  }, [screenCaptureSupported, disableScreenCapture]);

  useEffect(() => () => disableScreenCapture(), [disableScreenCapture]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_AWAY_RUNTIME_KEY);
      if (!raw) return;
      const prev = JSON.parse(raw) as ZenRuntime;
      if (prev.activeTimerEventId && prev.awayStartMs) {
        const deltaSec = Math.max(0, Math.round((Date.now() - prev.awayStartMs) / 1000));
        if (deltaSec > 0 && deltaSec < 12 * 3600) bumpRecord(prev.activeTimerEventId, (r) => ({ ...r, awaySec: r.awaySec + deltaSec }));
      }
      saveJson(STORAGE_AWAY_RUNTIME_KEY, { activeTimerEventId: null, awayStartMs: null, activeSwitchId: null });
    } catch { /* ignore */ }
  }, [bumpRecord]);

  const flushAwayDurationIfNeeded = useCallback(() => {
    const rt = zenRuntimeRef.current;
    if (!rt.activeTimerEventId || !rt.awayStartMs) return;
    const deltaSec = Math.max(0, Math.round((Date.now() - rt.awayStartMs) / 1000));
    const { activeTimerEventId: eventId, activeSwitchId: switchId } = rt;
    rt.awayStartMs = null; rt.activeSwitchId = null;
    saveJson(STORAGE_AWAY_RUNTIME_KEY, rt);
    if (switchId) {
      fetch(`/api/parent/switch-event/${encodeURIComponent(switchId)}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ returnAt: new Date().toISOString(), durationSec: deltaSec }), keepalive: true,
      }).catch(() => {});
    }
    if (deltaSec > 0) bumpRecord(eventId, (r) => ({ ...r, awaySec: r.awaySec + deltaSec }));
  }, [bumpRecord]);

  useEffect(() => {
    if (!activeTimerEventId) return;
    const interval = window.setInterval(() => {
      if (!document.hidden) bumpRecord(activeTimerEventId, (r) => ({ ...r, focusSec: r.focusSec + 1 }));
    }, 1000);
    return () => window.clearInterval(interval);
  }, [activeTimerEventId, bumpRecord]);

  useEffect(() => {
    const handleVisibilityChange = () => {
      const rt = zenRuntimeRef.current;
      if (!rt.activeTimerEventId) return;
      const eventId = rt.activeTimerEventId;
      if (document.hidden) {
        bumpRecord(eventId, (r) => ({ ...r, awayCount: r.awayCount + 1 }));
        const switchId = `sw-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const awayAt = new Date().toISOString();
        rt.awayStartMs = Date.now(); rt.activeSwitchId = switchId;
        saveJson(STORAGE_AWAY_RUNTIME_KEY, rt);
        const ev = eventsRef.current.find((e) => e.id === eventId);
        void (async () => {
          let screenshotDataUrl: string | undefined;
          if (hiddenVideoRef.current && mediaStreamRef.current?.active) {
            await new Promise((r) => window.setTimeout(r, 800));
            screenshotDataUrl = await captureCompressedFrame(hiddenVideoRef.current);
          }
          fetch("/api/parent/switch-event", {
            method: "POST", headers: { "Content-Type": "application/json" }, keepalive: true,
            body: JSON.stringify({ id: switchId, eventId, courseTitle: ev?.title || eventId, subject: ev?.subject || "综合", awayAt, ...(screenshotDataUrl ? { screenshotDataUrl } : {}) }),
          }).catch(() => {});
        })();
      } else {
        flushAwayDurationIfNeeded();
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("beforeunload", flushAwayDurationIfNeeded);
    return () => { document.removeEventListener("visibilitychange", handleVisibilityChange); window.removeEventListener("beforeunload", flushAwayDurationIfNeeded); };
  }, [flushAwayDurationIfNeeded, bumpRecord]);

  const startTimer = useCallback((eventId: string) => {
    if (zenRuntimeRef.current.activeTimerEventId && zenRuntimeRef.current.activeTimerEventId !== eventId) flushAwayDurationIfNeeded();
    zenRuntimeRef.current = { activeTimerEventId: eventId, awayStartMs: null, activeSwitchId: null };
    saveJson(STORAGE_AWAY_RUNTIME_KEY, zenRuntimeRef.current);
    setActiveTimerEventId(eventId);
  }, [flushAwayDurationIfNeeded]);

  const pauseTimer = useCallback(() => {
    flushAwayDurationIfNeeded();
    zenRuntimeRef.current = { activeTimerEventId: null, awayStartMs: null, activeSwitchId: null };
    saveJson(STORAGE_AWAY_RUNTIME_KEY, zenRuntimeRef.current);
    setActiveTimerEventId(null);
  }, [flushAwayDurationIfNeeded]);

  const mergeRemoteDistractionMap = useCallback((remote: Record<string, DistractionRecord>) => {
    if (!remote || typeof remote !== "object") return;
    const prev = mapRef.current;
    let changed = false;
    const next: Record<string, DistractionRecord> = { ...prev };
    for (const [id, r] of Object.entries(remote)) {
      if (!r || typeof r !== "object") continue;
      const cur = next[id];
      const merged: DistractionRecord = {
        awayCount: Math.max(cur?.awayCount || 0, Number(r.awayCount) || 0),
        awaySec: Math.max(cur?.awaySec || 0, Number(r.awaySec) || 0),
        focusSec: Math.max(cur?.focusSec || 0, Number(r.focusSec) || 0),
      };
      if (!cur || cur.awayCount !== merged.awayCount || cur.awaySec !== merged.awaySec || cur.focusSec !== merged.focusSec) {
        next[id] = merged;
        changed = true;
      }
    }
    if (changed) {
      mapRef.current = next;
      saveJson(STORAGE_DISTRACTION_KEY, next);
      setDistractionMap(next);
    }
  }, []);

  const toggleTimer = useCallback((eventId: string) => { if (activeTimerEventId === eventId) pauseTimer(); else startTimer(eventId); }, [activeTimerEventId, pauseTimer, startTimer]);
  const getRecord = useCallback((eventId: string): DistractionRecord => distractionMap[eventId] || EMPTY_RECORD, [distractionMap]);

  return {
    distractionMap, activeTimerEventId, screenCaptureSupported, screenCaptureActive,
    enableScreenCapture, disableScreenCapture, startTimer, pauseTimer, toggleTimer, flushAwayDurationIfNeeded, getRecord, mergeRemoteDistractionMap,
  };
}
