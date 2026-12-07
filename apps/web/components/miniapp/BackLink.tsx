"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { usePatientHomeHref } from "@/lib/patientPortal";

// Right-edge pull-in swipe = "back": start within a few mm of the right edge
// and drag left. Goes to the previous screen, or to the start screen
// («Динамика») when there is no history. No visible button: the bottom bar in
// PatientShell is the navigation. The edge-start requirement keeps this from
// clashing with content swipes (e.g. the check-in wizard changing steps).
const EDGE_START_PX = 28;
const MIN_DX = 60;
const MAX_DY = 50;
const MAX_MS = 600;

export default function BackLink() {
  const href = usePatientHomeHref();
  const router = useRouter();

  useEffect(() => {
    let sx = 0;
    let sy = 0;
    let st = 0;
    let armed = false;

    function onStart(e: TouchEvent) {
      const t = e.touches[0];
      armed = t.clientX >= window.innerWidth - EDGE_START_PX;
      sx = t.clientX;
      sy = t.clientY;
      st = Date.now();
    }
    function onEnd(e: TouchEvent) {
      if (!armed) return;
      armed = false;
      const t = e.changedTouches[0];
      const dx = t.clientX - sx;
      const dy = t.clientY - sy;
      if (dx <= -MIN_DX && Math.abs(dy) <= MAX_DY && Date.now() - st <= MAX_MS) {
        if (window.history.length > 1) router.back();
        else router.push(href);
      }
    }

    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchend", onEnd, { passive: true });
    return () => {
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchend", onEnd);
    };
  }, [href, router]);

  return null;
}
