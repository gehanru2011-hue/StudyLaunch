import { useEffect, useState } from "react";
import {
  applyDeviceProfileToDom,
  readCurrentDeviceProfile,
  type DeviceProfile,
} from "../utils/deviceProfile.js";

/**
 * React hook that continuously detects device class (phone / tablet / desktop),
 * viewport dimensions, orientation, and screen DPR/DPI, syncing DOM data-attributes
 * and CSS scale variables on resize, orientationchange, and display DPI switches.
 */
export function useDeviceProfile(): DeviceProfile {
  const [profile, setProfile] = useState<DeviceProfile>(() => {
    const initial = readCurrentDeviceProfile();
    applyDeviceProfileToDom(initial);
    return initial;
  });

  useEffect(() => {
    let rafId: number | null = null;
    let dprMql: MediaQueryList | null = null;

    const refresh = () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        const next = readCurrentDeviceProfile();
        applyDeviceProfileToDom(next);
        setProfile((prev) => {
          if (
            prev.type === next.type &&
            prev.orientation === next.orientation &&
            prev.dpr === next.dpr &&
            prev.width === next.width &&
            prev.height === next.height
          ) {
            return prev;
          }
          return next;
        });
      });
    };

    const bindDprListener = () => {
      if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
        return;
      }
      if (dprMql) {
        dprMql.removeEventListener("change", onDprChange);
      }
      const dpr = window.devicePixelRatio || 1;
      dprMql = window.matchMedia(`(resolution: ${dpr}dppx)`);
      dprMql.addEventListener("change", onDprChange);
    };

    const onDprChange = () => {
      refresh();
      bindDprListener();
    };

    refresh();
    bindDprListener();
    window.addEventListener("resize", refresh, { passive: true });
    window.addEventListener("orientationchange", refresh, { passive: true });

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      window.removeEventListener("resize", refresh);
      window.removeEventListener("orientationchange", refresh);
      if (dprMql) {
        dprMql.removeEventListener("change", onDprChange);
      }
    };
  }, []);

  return profile;
}
