"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { miniAppAuthHeaders, withDevTelegramIdParam } from "@/lib/miniappClient";
import { PATIENT_START_PATH, usePatientBasePath } from "@/lib/patientPortal";
import { INTRO_SEEN_KEY } from "@/lib/intro";

function introSeen(): boolean {
  try {
    return localStorage.getItem(INTRO_SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

// Entry point for /miniapp and /app. There is no home screen any more (the
// bottom bar in PatientShell is the menu): this runs the consent -> onboarding
// gate and then opens the start screen, «Динамика».
export default function PatientHome() {
  const router = useRouter();
  const base = usePatientBasePath();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Guards against React StrictMode's double-invoke in dev and against the
    // fetch resolving after the user has already navigated away (a late
    // router.replace would yank them off the page they moved to).
    let active = true;

    fetch("/api/miniapp/session", { headers: miniAppAuthHeaders() })
      .then((res) => {
        if (!res.ok) throw new Error();
        return res.json();
      })
      .then((data) => {
        if (!active) return;
        if (data.needsConsent) {
          // New patient: show the one-time intro before the consent step
          // (Mini App only, once per device). Everyone else skips straight
          // to consent.
          const next = base === "/miniapp" && !introSeen() ? "/intro" : "/consent";
          router.replace(withDevTelegramIdParam(`${base}${next}`));
          return;
        }
        if (data.needsOnboarding) {
          router.replace(withDevTelegramIdParam(`${base}/profile?onboarding=1`));
          return;
        }
        router.replace(withDevTelegramIdParam(`${base}${PATIENT_START_PATH}`));
      })
      .catch(async () => {
        if (!active) return;
        if (base === "/miniapp") {
          // Not a patient: maybe a relative who opened the app from the bot menu.
          const r = await fetch("/api/miniapp/support", { headers: miniAppAuthHeaders() }).catch(() => null);
          const d = r?.ok ? await r.json().catch(() => null) : null;
          if (!active) return;
          if (d?.people?.length) {
            router.replace(withDevTelegramIdParam("/miniapp/support"));
            return;
          }
        }
        setError(
          base === "/app"
            ? "Сессия истекла. Войдите заново."
            : "Не удалось определить пациента. Откройте это приложение через бота TishaCare."
        );
      });

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (error) {
    return (
      <div className="miniapp-card">
        <p className="error-text">{error}</p>
        {base === "/app" && (
          <Link href="/app/login" className="btn-primary btn-inline" style={{ marginTop: 12 }}>
            Войти
          </Link>
        )}
      </div>
    );
  }

  return (
    <div className="miniapp-card">
      <p className="empty">Загрузка...</p>
    </div>
  );
}
