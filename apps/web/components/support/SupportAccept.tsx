"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { miniAppAuthHeaders, withDevTelegramIdParam } from "@/lib/miniappClient";
import SupportGuide from "./SupportGuide";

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
  const [error, setError] = useState<string | null>(null);
  const [accepting, setAccepting] = useState(false);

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
        if (r.ok) setPatientName(d.patientName);
        else setError(d.error || "Откройте приглашение через бота TishaCare.");
      })
      .catch(() => active && setError("Не удалось открыть приглашение"));
    return () => {
      active = false;
    };
  }, [token]);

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
          <li>делал(а) ли {patientName} отметку сегодня;</li>
          <li>когда была последняя отметка;</li>
          <li>в какие из последних 7 дней были отметки.</li>
        </ul>
        <p className="hint">
          Настроение, записи, лекарства и общение с врачом вам не видны. {patientName} может приостановить или
          отключить доступ в любой момент.
        </p>
        <button className="btn-primary btn-block" onClick={accept} disabled={accepting} style={{ marginTop: 12 }}>
          {accepting ? "Принимаем..." : "Принять приглашение"}
        </button>
      </div>
      <SupportGuide />
    </div>
  );
}
