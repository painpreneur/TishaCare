"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { STAGES } from "@/lib/gamification";
import { UNLOCKS } from "@/lib/unlocks";
import { fetchDamHome } from "@/lib/damClient";
import { PROGRESS_EVENT, withDevTelegramIdParam } from "@/lib/miniappClient";
import { usePatientBasePath } from "@/lib/patientPortal";

// A small, dismissible "Тиша заметил" toast for a fresh unlock or dam stage,
// shown on whatever patient screen is open (mounted in PatientShell). It sits
// under the top row, never over the tab bar or the «＋» sheet, lets taps pass
// through everywhere except its own card, and slides away to the left by itself
// after 5 s, so it cannot get in the way of keeping the diary. A tap on the card
// opens «Открытия», where the unlock or stage is described in full. "Seen" lives in localStorage, like before:
// codes for unlocks, stage numbers for milestones. Confetti stays reserved for
// a freshly crossed dam stage (never for unlocks, never with reduced motion).

const UNLOCK_SEEN_KEY = "tc_unlock_seen";
const STAGE_SEEN_KEY = "tc_milestone_seen";
const AUTO_HIDE_MS = 5_000;
const FRESH_MS = 7 * 24 * 60 * 60 * 1000;
// app palette: indigo accent, one soft green, warm browns, not rainbow
const CONFETTI_COLORS = ["#4f6bfe", "#6fbf8f", "#9b6b43", "#c8a06b"];

type Toast =
  | { kind: "unlock"; code: string; title: string; copy: string; img: string }
  | { kind: "stage"; stage: number; title: string; copy: string; img: string };

function readList<T>(key: string, ok: (v: unknown) => v is T): T[] {
  try {
    const raw = localStorage.getItem(key);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.filter(ok) : [];
  } catch {
    return [];
  }
}

function writeList<T>(key: string, items: T[]) {
  try {
    localStorage.setItem(key, JSON.stringify([...new Set(items)]));
  } catch {
    // ignore unavailable storage
  }
}

async function burst() {
  try {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const confetti = (await import("canvas-confetti")).default;
    confetti({
      colors: CONFETTI_COLORS,
      particleCount: 90,
      spread: 70,
      startVelocity: 32,
      gravity: 0.9,
      scalar: 0.9,
      ticks: 160,
      origin: { y: 0.3 },
      disableForReducedMotion: true,
    });
  } catch {
    // confetti is optional sugar; the toast carries the meaning
  }
}

const isStr = (v: unknown): v is string => typeof v === "string";
const isInt = (v: unknown): v is number => Number.isInteger(v);

export default function AchievementToast() {
  const pathname = usePathname();
  const base = usePatientBasePath();
  // true while the card plays its slide-out; the queue advances when it ends
  const [leaving, setLeaving] = useState(false);
  const [queue, setQueue] = useState<Toast[]>([]);
  const checking = useRef(false);

  const check = useCallback(async () => {
    if (checking.current) return;
    checking.current = true;
    try {
      const data = await fetchDamHome();
      if (!data) return;

      const found: Toast[] = [];

      const seenStages = readList(STAGE_SEEN_KEY, isInt);
      const unseenStages = data.milestones.filter((m) => !seenStages.includes(m.stage));
      if (unseenStages.length > 0) {
        // only the latest crossed stage pops; lower skipped ones are marked seen
        const latest = unseenStages.reduce((a, b) => (b.stage > a.stage ? b : a));
        writeList(STAGE_SEEN_KEY, [...seenStages, ...data.milestones.map((m) => m.stage)]);
        const info = STAGES[Math.min(latest.stage, STAGES.length) - 1];
        found.push({
          kind: "stage",
          stage: latest.stage,
          title: info.title,
          copy: info.milestoneCopy,
          img: `/gamification/stage-${latest.stage}.png`,
        });
        if (Date.now() - new Date(latest.reachedAt).getTime() < FRESH_MS) void burst();
      }

      const seenUnlocks = readList(UNLOCK_SEEN_KEY, isStr);
      const earned = data.unlocks;
      const fresh = UNLOCKS.filter(
        (u) => u.card && earned.includes(u.code) && !seenUnlocks.includes(u.code),
      );
      // mark every earned code seen so cosmetic unlocks never pop later
      writeList(UNLOCK_SEEN_KEY, [...seenUnlocks, ...earned]);
      for (const u of fresh) {
        found.push({
          kind: "unlock",
          code: u.code,
          title: u.title,
          copy: u.copy,
          img: `/gamification/unlock-${u.code}.png`,
        });
      }

      if (found.length > 0) setQueue((q) => [...q, ...found]);
    } finally {
      checking.current = false;
    }
  }, []);

  // on arrival at a screen, after a write that can earn something, and when the
  // app comes back to the foreground
  useEffect(() => {
    void check();
  }, [pathname, check]);

  useEffect(() => {
    const onProgress = () => void check();
    const onVisible = () => document.visibilityState === "visible" && void check();
    window.addEventListener(PROGRESS_EVENT, onProgress);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener(PROGRESS_EVENT, onProgress);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [check]);

  const current = queue[0];
  const dismiss = useCallback(() => {
    setLeaving(false);
    setQueue((q) => q.slice(1));
  }, []);
  // A tap opens «Открытия», which lists everything still queued: drop it all.
  const open = useCallback(() => {
    setLeaving(false);
    setQueue([]);
  }, []);
  // Slide out, then drop. With reduced motion there is no animation to wait for.
  const leave = useCallback(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) dismiss();
    else setLeaving(true);
  }, [dismiss]);

  useEffect(() => {
    if (!current || leaving) return;
    const t = setTimeout(leave, AUTO_HIDE_MS);
    return () => clearTimeout(t);
  }, [current, leaving, leave]);

  if (!current) return null;

  return (
    <div className="achievement-toast-wrap" role="status" aria-live="polite">
      <div
        className={`achievement-toast${leaving ? " is-leaving" : ""}`}
        key={current.kind === "unlock" ? current.code : `s${current.stage}`}
        onAnimationEnd={(e) => e.animationName === "achievement-out" && dismiss()}
      >
        <Link
          href={withDevTelegramIdParam(`${base}/discoveries`)}
          className="achievement-toast__link"
          onClick={open}
        >
          <Image src={current.img} width={48} height={48} alt="" />
          <div className="achievement-toast__text">
            <p className="achievement-toast__kicker">
              {current.kind === "stage" ? "Плотина Тиши" : "Тиша заметил"}
            </p>
            <p className="achievement-toast__title">{current.title}</p>
            <p className="achievement-toast__copy">{current.copy}</p>
          </div>
        </Link>
        <button
          type="button"
          className="achievement-toast__close"
          onClick={leave}
          aria-label="Закрыть"
        >
          ×
        </button>
      </div>
    </div>
  );
}
