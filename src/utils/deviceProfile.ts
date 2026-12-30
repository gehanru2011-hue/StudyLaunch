export type DeviceType = "phone" | "tablet" | "desktop";
export type DeviceOrientation = "portrait" | "landscape";
export type DpiTier = "1x" | "2x" | "3x";

export interface DeviceClassificationInput {
  ua: string;
  width: number;
  height?: number;
  touchPoints: number;
  coarse: boolean;
}

export interface DeviceScaleMetrics {
  dpr: number;
  dpiTier: DpiTier;
  estimatedDpi: number;
  fontBasePx: number;
  uiScale: number;
  containerPadPx: number;
  tapMinPx: number;
}

export interface DeviceProfile extends DeviceScaleMetrics {
  type: DeviceType;
  typeLabel: string;
  orientation: DeviceOrientation;
  width: number;
  height: number;
  screenWidth: number;
  screenHeight: number;
  os: string;
  browser: string;
  label: string;
  isTouch: boolean;
  isStandalone: boolean;
}

/**
 * Pure, deterministic device classifier supporting iPhone, iPad (including iPadOS
 * desktop-mode UA with maxTouchPoints > 1), Android phones/tablets, touch laptops,
 * and standard desktop viewports.
 */
export function classifyDevice(input: DeviceClassificationInput): DeviceType {
  const ua = input.ua || "";
  const width = Math.max(0, input.width || 0);
  const height = Math.max(0, input.height || 0);
  const minSide = height > 0 ? Math.min(width, height) : width;

  // 1. Explicit iPad or iPadOS (reports Macintosh + multi-touch)
  const isIpad =
    /\biPad\b/i.test(ua) || (/\bMacintosh\b/i.test(ua) && input.touchPoints > 1);
  if (isIpad) {
    return "tablet";
  }

  // 2. Explicit iPhone / iPod / mobile phone UAs
  if (/\biPhone\b|\biPod\b|\bWindows Phone\b|\bHarmonyOS\b.*\bMobile\b/i.test(ua)) {
    return "phone";
  }

  // 3. Android devices: "Mobile" token distinguishes phones from tablets, with
  //    minSide sanity fallback for foldables or weird WebViews.
  if (/\bAndroid\b/i.test(ua)) {
    if (/\bMobile\b/i.test(ua)) {
      return minSide >= 640 ? "tablet" : "phone";
    }
    return minSide < 520 ? "phone" : "tablet";
  }

  // 4. Explicit tablet keywords (e.g. Kindle, Silk, PlayBook, Tablet)
  if (/\bTablet\b|\bPlayBook\b|\bSilk\b/i.test(ua)) {
    return "tablet";
  }

  // 5. Coarse touch pointer heuristics (e.g. generic tablets / touch devices)
  if (input.coarse && input.touchPoints > 0) {
    if (width < 640) return "phone";
    if (width < 1180) return "tablet";
    return "desktop";
  }

  // 6. Viewport fallback (handles narrow desktop windows / responsive emulation)
  if (width < 640) return "phone";
  if (width < 1024 && input.touchPoints > 0) return "tablet";
  return "desktop";
}

/**
 * Computes DPI-aware root typography, UI scale, spacing, and touch target metrics
 * for phone, tablet, and desktop screens.
 */
export function computeDeviceScale(
  type: DeviceType,
  dprInput: number,
  viewportWidth: number
): DeviceScaleMetrics {
  const dpr = Math.max(1, Math.min(4, Number((dprInput || 1).toFixed(2))));
  const dpiTier: DpiTier = dpr >= 2.75 ? "3x" : dpr >= 1.75 ? "2x" : "1x";
  const estimatedDpi = Math.round(96 * dpr);

  let fontBasePx = 16;
  let containerPadPx = 24;
  let tapMinPx = 38;

  if (type === "phone") {
    // Compact phones (<=375px, e.g. iPhone SE) vs standard/large phones (>=414px)
    if (viewportWidth <= 360) {
      fontBasePx = 14.5;
      containerPadPx = 12;
    } else if (viewportWidth >= 420) {
      fontBasePx = dpr >= 3 ? 15.75 : 15.5;
      containerPadPx = 14;
    } else {
      fontBasePx = dpr >= 3 ? 15.25 : 15;
      containerPadPx = 12;
    }
    tapMinPx = 44; // Apple HIG minimum 44pt tap target
  } else if (type === "tablet") {
    fontBasePx = viewportWidth >= 1024 ? 16.25 : 16;
    if (dpr >= 2) {
      fontBasePx = Number((fontBasePx + 0.25).toFixed(2));
    }
    containerPadPx = 20;
    tapMinPx = 44;
  } else {
    // Desktop: scale gently on 2K/4K/high-DPI ultra-wide monitors so UI stays crisp & legible
    if (viewportWidth >= 2200) {
      fontBasePx = 17.5;
      containerPadPx = 32;
    } else if (viewportWidth >= 1800) {
      fontBasePx = dpr >= 2 ? 17 : 16.75;
      containerPadPx = 28;
    } else if (viewportWidth >= 1440 && dpr >= 2) {
      fontBasePx = 16.25;
      containerPadPx = 24;
    } else {
      fontBasePx = 16;
      containerPadPx = 24;
    }
    tapMinPx = 38;
  }

  const uiScale = Number((fontBasePx / 16).toFixed(3));
  return {
    dpr,
    dpiTier,
    estimatedDpi,
    fontBasePx,
    uiScale,
    containerPadPx,
    tapMinPx,
  };
}

export function detectOsAndBrowser(ua: string, touchPoints: number): {
  os: string;
  browser: string;
} {
  let os = "未知系统";
  if (/\biPad\b/i.test(ua) || (/\bMacintosh\b/i.test(ua) && touchPoints > 1)) {
    os = "iPadOS";
  } else if (/\biPhone\b|\biPod\b/i.test(ua)) {
    os = "iOS";
  } else if (/\bAndroid\b/i.test(ua)) {
    os = "Android";
  } else if (/\bWindows\b/i.test(ua)) {
    os = "Windows";
  } else if (/\bMac OS X\b|\bMacintosh\b/i.test(ua)) {
    os = "macOS";
  } else if (/\bCrOS\b/i.test(ua)) {
    os = "ChromeOS";
  } else if (/\bLinux\b/i.test(ua)) {
    os = "Linux";
  }

  let browser = "浏览器";
  if (/\bEdgA?\//i.test(ua)) {
    browser = "Edge";
  } else if (/\bCriOS\//i.test(ua) || (/\bChrome\//i.test(ua) && !/\bOPR\//i.test(ua))) {
    browser = "Chrome";
  } else if (/\bFxiOS\//i.test(ua) || /\bFirefox\//i.test(ua)) {
    browser = "Firefox";
  } else if (/\bSafari\//i.test(ua)) {
    browser = "Safari";
  }

  return { os, browser };
}

export function getDeviceTypeLabel(type: DeviceType): string {
  if (type === "phone") return "手机";
  if (type === "tablet") return "平板";
  return "电脑";
}

export function readCurrentDeviceProfile(): DeviceProfile {
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  const width = typeof window !== "undefined" ? window.innerWidth : 1440;
  const height = typeof window !== "undefined" ? window.innerHeight : 900;
  const touchPoints =
    typeof navigator !== "undefined" ? navigator.maxTouchPoints || 0 : 0;
  const coarse =
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(pointer: coarse)").matches
      : false;
  const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
  const screenWidth =
    typeof screen !== "undefined" ? screen.width || width : width;
  const screenHeight =
    typeof screen !== "undefined" ? screen.height || height : height;
  const isStandalone =
    typeof window !== "undefined" &&
    (window.matchMedia?.("(display-mode: standalone)").matches ||
      Boolean((navigator as Navigator & { standalone?: boolean }).standalone));

  const type = classifyDevice({ ua, width, height, touchPoints, coarse });
  const scale = computeDeviceScale(type, dpr, width);
  const { os, browser } = detectOsAndBrowser(ua, touchPoints);
  const typeLabel = getDeviceTypeLabel(type);
  const orientation: DeviceOrientation =
    height >= width ? "portrait" : "landscape";

  return {
    ...scale,
    type,
    typeLabel,
    orientation,
    width,
    height,
    screenWidth,
    screenHeight,
    os,
    browser,
    label: `${typeLabel} · ${os} · ${browser}`,
    isTouch: coarse || touchPoints > 0,
    isStandalone,
  };
}

export function applyDeviceProfileToDom(profile: DeviceProfile): void {
  if (typeof document === "undefined") return;
  const el = document.documentElement;
  el.dataset.device = profile.type;
  el.dataset.orientation = profile.orientation;
  el.dataset.dpr = profile.dpiTier;
  el.dataset.touch = profile.isTouch ? "true" : "false";
  el.style.setProperty("--device-dpr", String(profile.dpr));
  el.style.setProperty("--device-font-base", `${profile.fontBasePx}px`);
  el.style.setProperty("--device-ui-scale", String(profile.uiScale));
  el.style.setProperty("--device-pad", `${profile.containerPadPx}px`);
  el.style.setProperty("--device-tap-min", `${profile.tapMinPx}px`);
}

export function applyDeviceProfile(): DeviceProfile {
  const profile = readCurrentDeviceProfile();
  applyDeviceProfileToDom(profile);
  return profile;
}
