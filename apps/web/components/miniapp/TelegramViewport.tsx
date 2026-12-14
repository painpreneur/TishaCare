"use client";

import { useEffect } from "react";

// Telegram chrome setup for the whole Mini App, once per launch.
// On phones the app goes fullscreen (Bot API 8.0): no Telegram header, the
// page runs up to the status bar and Telegram's «Close» / «⌄ …» buttons float
// over it. The CSS keeps content clear of them via --tg-safe-area-inset-* and
// --tg-content-safe-area-inset-*, which telegram-web-app.js sets on <html>.
// Desktop clients stay windowed: fullscreen there would take the whole monitor.

const PAGE_BG = "#f4f6f8"; // body / .miniapp background
const TABBAR_BG = "#ffffff"; // .patient-tabbar

export default function TelegramViewport() {
  useEffect(() => {
    const wa = window.Telegram?.WebApp;
    if (!wa) return;
    const at = (v: string) => wa.isVersionAtLeast?.(v) ?? false;
    try {
      wa.ready();
      wa.expand();
      if (at("6.1")) {
        wa.setHeaderColor?.(PAGE_BG);
        wa.setBackgroundColor?.(PAGE_BG);
      }
      if (at("7.10")) wa.setBottomBarColor?.(TABBAR_BG);
      // A pull-down while scrolling a long chart shouldn't fold the app away.
      if (at("7.7")) wa.disableVerticalSwipes?.();
      const phone = wa.platform === "ios" || wa.platform === "android";
      if (phone && at("8.0") && !wa.isFullscreen) wa.requestFullscreen?.();
    } catch {
      // Older clients throw on unsupported methods; the app works windowed.
    }
  }, []);

  return null;
}
