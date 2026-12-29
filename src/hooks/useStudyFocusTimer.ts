import { useCallback, useEffect, useRef, useState } from "react";
import type { DistractionRecord, StudyEvent } from "../types/study.js";

const STORAGE_DISTRACTION_KEY = "studylaunch.distractionMap.v1";
const STORAGE_AWAY_RUNTIME_KEY = "studylaunch.zenRuntime.v1";

interface ZenRuntime {
  activeTimerEventId: string | null;
  awayStartMs: number | null;
  activeSwitchId?: string | null;
}

function readDistractionMap(): Record<string, DistractionRecord> {
  try {
    const raw = localStorage.getItem(STORAGE_DISTRACTION_KEY);
    return raw ? (JSON.parse(raw) as Record<string, DistractionRecord>) : {};
  } catch {
    return {};
  }
}

function saveDistractionMap(map: Record<string, DistractionRecord>): void {
  try {
    localStorage.setItem(STORAGE_DISTRACTION_KEY, JSON.stringify(map));
  } catch {
    // ignore quota errors
  }
}

function saveRuntime(rt: ZenRuntime): void {
  try {
    localStorage.setItem(STORAGE_AWAY_RUNTIME_KEY, JSON.stringify(rt));
  } catch {
    // ignore
  }
}

export function formatMmSs(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function formatHhMmSs(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

async function captureCompressedFrame(
  videoEl: HTMLVideoElement | null
): Promise<string | undefined> {
  if (!videoEl || videoEl.readyState < 2 || !videoEl.videoWidth || !videoEl.videoHeight) {
    return undefined;
  }
  try {
    const maxW = 640;
    const scale = Math.min(1, maxW / videoEl.videoWidth);
    const w = Math.max(1, Math.round(videoEl.videoWidth * scale));
    const h = Math.max(1, Math.round(videoEl.videoHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;
    ctx.drawImage(videoEl, 0, 0, w, h);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.55);
    return dataUrl.length <= 115_000 ? dataUrl : canvas.toDataURL("image/jpeg", 0.35);
  } catch {
    return undefined;
  }
}

/**
 * Silent local study timer, visibilitychange tab-switch tracker, and
 * transparent user-authorized screen-capture proctoring (Option 2).
 */
export function useStudyFocusTimer(events: StudyEvent[]) {
  const [distractionMap, setDistractionMap] = useState<
    Record<string, DistractionRecord>
  >(() => readDistractionMap());
  const [activeTimerEventId, setActiveTimerEventId] = useState<string | null>(null);
  const [screenCaptureActive, setScreenCaptureActive] = useState(false);

  const screenCaptureSupported =
    typeof navigator !== "undefined" &&
    Boolean(navigator.mediaDevices?.getDisplayMedia);

  const mapRef = useRef<Record<string, DistractionRecord>>(distractionMap);
  const eventsRef = useRef<StudyEvent[]>(events);
  const zenRuntimeRef = useRef<ZenRuntime>({
    activeTimerEventId: null,
    awayStartMs: null,
    activeSwitchId: null,
  });

  const mediaStreamRef = useRef<MediaStream | null>(null);
  const hiddenVideoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    mapRef.current = distractionMap;
  }, [distractionMap]);

  useEffect(() => {
    eventsRef.current = events;
  }, [events]);

  const disableScreenCapture = useCallback(() => {
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
    if (hiddenVideoRef.current) {
      hiddenVideoRef.current.srcObject = null;
      hiddenVideoRef.current = null;
    }
    setScreenCaptureActive(false);
  }, []);

  const enableScreenCapture = useCallback(async (): Promise<boolean> => {
    if (!screenCaptureSupported) return false;
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          frameRate: { ideal: 2, max: 5 },
        },
        audio: false,
      });

      const video = document.createElement("video");
      video.muted = true;
      video.playsInline = true;
      video.srcObject = stream;
      await video.play().catch(() => {});

      const [track] = stream.getVideoTracks();
      if (track) {
        track.addEventListener("ended", () => {
          disableScreenCapture();
        });
      }

      mediaStreamRef.current = stream;
      hiddenVideoRef.current = video;
      setScreenCaptureActive(true);
      return true;
    } catch {
      return false;
    }
  }, [screenCaptureSupported, disableScreenCapture]);

  // Cleanup media stream on unmount
  useEffect(() => {
    return () => {
      disableScreenCapture();
    };
  }, [disableScreenCapture]);

  // Recover any unflushed awayStartMs from a sudden previous tab close on mount
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_AWAY_RUNTIME_KEY);
      if (!raw) return;
      const prev = JSON.parse(raw) as ZenRuntime;
      if (prev.activeTimerEventId && prev.awayStartMs) {
        const deltaSec = Math.max(
          0,
          Math.round((Date.now() - prev.awayStartMs) / 1000)
        );
        if (deltaSec > 0 && deltaSec < 12 * 3600) {
          const current = mapRef.current[prev.activeTimerEventId] || {
            awayCount: 0,
            awaySec: 0,
            focusSec: 0,
          };
          const nextMap = {
            ...mapRef.current,
            [prev.activeTimerEventId]: {
              ...current,
              awaySec: current.awaySec + deltaSec,
            },
          };
          mapRef.current = nextMap;
          saveDistractionMap(nextMap);
          setDistractionMap(nextMap);
        }
      }
      saveRuntime({ activeTimerEventId: null, awayStartMs: null, activeSwitchId: null });
    } catch {
      // ignore
    }
  }, []);

  const flushAwayDurationIfNeeded = useCallback(() => {
    const rt = zenRuntimeRef.current;
    if (!rt.activeTimerEventId || !rt.awayStartMs) return;

    const deltaSec = Math.max(0, Math.round((Date.now() - rt.awayStartMs) / 1000));
    const eventId = rt.activeTimerEventId;
    const switchId = rt.activeSwitchId;
    rt.awayStartMs = null;
    rt.activeSwitchId = null;
    saveRuntime(rt);

    if (switchId) {
      fetch(`/api/parent/switch-event/${encodeURIComponent(switchId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          returnAt: new Date().toISOString(),
          durationSec: deltaSec,
        }),
        keepalive: true,
      }).catch(() => {});
    }

    if (deltaSec > 0) {
      const prevRec = mapRef.current[eventId] || {
        awayCount: 0,
        awaySec: 0,
        focusSec: 0,
      };
      const nextMap = {
        ...mapRef.current,
        [eventId]: {
          ...prevRec,
          awaySec: prevRec.awaySec + deltaSec,
        },
      };
      mapRef.current = nextMap;
      saveDistractionMap(nextMap);
      setDistractionMap(nextMap);
    }
  }, []);

  // Tick focusSec every second while timer is running and page is visible
  useEffect(() => {
    if (!activeTimerEventId) return;
    const interval = window.setInterval(() => {
      if (document.hidden) return;
      const prevRec = mapRef.current[activeTimerEventId] || {
        awayCount: 0,
        awaySec: 0,
        focusSec: 0,
      };
      const nextMap = {
        ...mapRef.current,
        [activeTimerEventId]: {
          ...prevRec,
          focusSec: prevRec.focusSec + 1,
        },
      };
      mapRef.current = nextMap;
      saveDistractionMap(nextMap);
      setDistractionMap(nextMap);
    }, 1000);
    return () => window.clearInterval(interval);
  }, [activeTimerEventId]);

  // Listen to visibilitychange and beforeunload silently
  useEffect(() => {
    const handleVisibilityChange = () => {
      const rt = zenRuntimeRef.current;
      if (!rt.activeTimerEventId) return;

      const eventId = rt.activeTimerEventId;
      if (document.hidden) {
        const prevRec = mapRef.current[eventId] || {
          awayCount: 0,
          awaySec: 0,
          focusSec: 0,
        };
        const nextMap = {
          ...mapRef.current,
          [eventId]: {
            ...prevRec,
            awayCount: prevRec.awayCount + 1,
          },
        };
        mapRef.current = nextMap;
        saveDistractionMap(nextMap);
        setDistractionMap(nextMap);

        const switchId = `sw-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const awayAt = new Date().toISOString();
        rt.awayStartMs = Date.now();
        rt.activeSwitchId = switchId;
        saveRuntime(rt);

        const ev = eventsRef.current.find((e) => e.id === eventId);
        const courseTitle = ev?.title || eventId;
        const subject = ev?.subject || "综合";

        // If user explicitly authorized screen sharing, wait 800ms for target window to appear then grab compressed JPEG
        const reportSwitch = async () => {
          let screenshotDataUrl: string | undefined;
          if (hiddenVideoRef.current && mediaStreamRef.current?.active) {
            await new Promise((r) => window.setTimeout(r, 800));
            screenshotDataUrl = await captureCompressedFrame(hiddenVideoRef.current);
          }
          fetch("/api/parent/switch-event", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              id: switchId,
              eventId,
              courseTitle,
              subject,
              awayAt,
              ...(screenshotDataUrl ? { screenshotDataUrl } : {}),
            }),
            keepalive: true,
          }).catch(() => {});
        };
        void reportSwitch();
      } else {
        flushAwayDurationIfNeeded();
      }
    };

    const handleBeforeUnload = () => {
      flushAwayDurationIfNeeded();
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [flushAwayDurationIfNeeded]);

  const startTimer = useCallback(
    (eventId: string) => {
      if (
        zenRuntimeRef.current.activeTimerEventId &&
        zenRuntimeRef.current.activeTimerEventId !== eventId
      ) {
        flushAwayDurationIfNeeded();
      }
      zenRuntimeRef.current = {
        activeTimerEventId: eventId,
        awayStartMs: null,
        activeSwitchId: null,
      };
      saveRuntime(zenRuntimeRef.current);
      setActiveTimerEventId(eventId);
    },
    [flushAwayDurationIfNeeded]
  );

  const pauseTimer = useCallback(() => {
    flushAwayDurationIfNeeded();
    zenRuntimeRef.current = {
      activeTimerEventId: null,
      awayStartMs: null,
      activeSwitchId: null,
    };
    saveRuntime(zenRuntimeRef.current);
    setActiveTimerEventId(null);
  }, [flushAwayDurationIfNeeded]);

  const toggleTimer = useCallback(
    (eventId: string) => {
      if (activeTimerEventId === eventId) {
        pauseTimer();
      } else {
        startTimer(eventId);
      }
    },
    [activeTimerEventId, pauseTimer, startTimer]
  );

  const getRecord = useCallback(
    (eventId: string): DistractionRecord =>
      distractionMap[eventId] || { awayCount: 0, awaySec: 0, focusSec: 0 },
    [distractionMap]
  );

  return {
    distractionMap,
    activeTimerEventId,
    screenCaptureSupported,
    screenCaptureActive,
    enableScreenCapture,
    disableScreenCapture,
    startTimer,
    pauseTimer,
    toggleTimer,
    flushAwayDurationIfNeeded,
    getRecord,
  };
}
