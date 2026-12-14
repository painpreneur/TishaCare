"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { miniAppAuthHeaders, withDevTelegramIdParam } from "@/lib/miniappClient";
import SupportGuide from "./SupportGuide";
import {
  NO_ALERTS,
  SUPPORT_NEVER_VISIBLE,
  describeAlerts,
  isSupportScope,
  scopeSees,
  type SupportAlerts,
  type SupportScope,
} from "@/lib/supportScope";

// /miniapp/support/accept?t=<token>: opened from the bot's «Открыть
// приглашение» button. Shows whose invite it is and what will be visible;
// nothing is bound until «Принять».
export default function SupportAccept() {
  return (
    <Suspense fallback={<div className="miniapp-card"><p className="empty">Загрузка...</p></div>}>
      <SupportAcceptInner />
    </Suspense>
  );
}

function SupportAcceptInner() {
  const router = useRouter();
  const token = useSearchParams().get("t") ?? "";
  const [patientName, setPatientName] = useState<string | null>(null);
  const [scope, setScope] = useState<SupportScope>("signal");
  const [alerts, setAlerts] = useState<SupportAlerts>(NO_ALERTS);
  const [error, setError] = useState<string | null>(null);
  const [accepting, setAccepting] = useState(false);
  // The link can't be opened but this person already supports someone:
  // offer «Мои близкие» instead of a dead end.
  const [supporting, setSupporting] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/miniapp/support/invite", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...miniAppAuthHeaders() },
      body: JSON.stringify({ token }),
    })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!active) return;
        if (r.ok) {
          setPatientName(d.patientName);
          if (isSupportScope(d.scope)) setScope(d.scope);
          if (d.alerts) setAlerts(d.alerts);
        }
        else if (d.alreadyAccepted) router.replace(withDevTelegramIdParam("/miniapp/support"));
        else {
          setSupporting(Boolean(d.supporting));
          setError(d.error || "Откройте приглашение через бота TishaCare.");
        }
      })
      .catch(() => active && setError("Не удалось открыть приглашение"));
    return () => {
      active = false;
    };
  }, [token, router]);

  async function accept() {
    setAccepting(true);
    const res = await fetch("/api/miniapp/support/invite", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...miniAppAuthHeaders() },
      body: JSON.stringify({ token, accept: true }),
    });
    const d = await res.json().catch(() => ({}));
    setAccepting(false);
    if (!res.ok) {
      setError(d.error || "Не получилось принять приглашение");
      return;
    }
    router.replace(withDevTelegramIdParam("/miniapp/support"));
  }

  if (error) {
    return (
      <div className="support-page">
        <div className="miniapp-card">
          <h1>Приглашение</h1>
          <p className="error-text">{error}</p>
          {supporting && (
            <button
              className="btn-primary btn-block"
              style={{ marginTop: 12 }}
              onClick={() => router.replace(withDevTelegramIdParam("/miniapp/support"))}
            >
              Мои близкие
            </button>
          )}
        </div>
      </div>
    );
  }

  if (!patientName) {
    return (
      <div className="miniapp-card">
        <p className="empty">Загрузка...</p>
      </div>
    );
  }

  return (
    <div className="support-page">
      <div className="miniapp-card">
        <h1>{patientName} приглашает вас</h1>
        <p className="hint" style={{ marginTop: 0 }}>
          {patientName} ведёт дневник состояния в TishaCare и хочет, чтобы вы были рядом.
        </p>
        <p style={{ marginTop: 12 }}>Вы будете видеть:</p>
        <ul className="support-guide">
          {scopeSees(scope).map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        {describeAlerts(alerts).length > 0 && (
          <p style={{ marginTop: 12 }}>
            Тиша напишет вам в боте, если: {describeAlerts(alerts).join("; ")}.
          </p>
        )}
        <p className="hint">
          {SUPPORT_NEVER_VISIBLE} {patientName} может изменить, приостановить или отключить доступ в любой момент.
        </p>
        <button className="btn-primary btn-block" onClick={accept} disabled={accepting} style={{ marginTop: 12 }}>
          {accepting ? "Принимаем..." : "Принять приглашение"}
        </button>
      </div>
      <SupportGuide />
    </div>
  );
}
