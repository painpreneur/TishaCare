"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { miniAppAuthHeaders, withDevTelegramIdParam } from "@/lib/miniappClient";
import SupportSignalCard, { type SupportedPersonView } from "./SupportSignalCard";
import SupportGuide from "./SupportGuide";

// /miniapp/support: the supporter's own screen. A supporter is any Telegram
// user with an accepted invite; they may have no Patient row at all.
export default function SupporterHome() {
  const [people, setPeople] = useState<SupportedPersonView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // This screen has no tab bar. A supporter who is also a patient gets a way
  // back to their own diary.
  const [isPatient, setIsPatient] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/miniapp/session", { headers: miniAppAuthHeaders() })
      .then((r) => active && setIsPatient(r.ok))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const load = useCallback(() => {
    // Telegram can hand over initData a moment after the page starts (seen
    // on Telegram Desktop): a 401 then is retried a few times before giving
    // up. The status goes into the message so a failure can be told apart.
    let attempt = 0;
    const run = () => {
      fetch("/api/miniapp/support", { headers: miniAppAuthHeaders() })
        .then(async (r) => {
          if (r.ok) {
            const d = await r.json();
            setError(null);
            setPeople(d.people);
            return;
          }
          if (r.status === 401 && attempt < 3) {
            attempt += 1;
            setTimeout(run, 400 * attempt);
            return;
          }
          setError(
            r.status === 401
              ? "Не удалось войти. Закройте окно и откройте приложение через бота TishaCare. (код 401)"
              : `Не удалось загрузить. Попробуйте ещё раз чуть позже. (код ${r.status})`
          );
        })
        .catch(() => setError("Нет связи с сервером. Проверьте интернет и откройте приложение ещё раз."));
    };
    run();
  }, []);

  useEffect(load, [load]);

  async function leave(p: SupportedPersonView) {
    if (!window.confirm(`Больше не видеть отметки (${p.patientName})?`)) return;
    const res = await fetch(`/api/miniapp/support/${p.id}`, { method: "DELETE", headers: miniAppAuthHeaders() });
    if (!res.ok) setError("Не получилось");
    load();
  }

  async function sendSupport(p: SupportedPersonView, preset: string): Promise<string | null> {
    const res = await fetch(`/api/miniapp/support/${p.id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...miniAppAuthHeaders() },
      body: JSON.stringify({ preset }),
    });
    const d = await res.json().catch(() => ({}));
    load();
    return res.ok ? null : d.error || "Не получилось отправить";
  }

  return (
    <div className="support-page">
      {isPatient && (
        <Link href={withDevTelegramIdParam("/miniapp/care")} className="support-back">
          ← В мой дневник
        </Link>
      )}
      <div className="miniapp-card">
        <h1>Мои близкие</h1>
        {error && <p className="error-text">{error}</p>}
        {people === null && !error && <p className="empty">Загрузка...</p>}
        {people?.length === 0 && (
          <p className="hint">
            Здесь пока никого. Когда близкий человек пришлёт вам приглашение из TishaCare, откройте ссылку, и он
            появится здесь.
          </p>
        )}
        {people?.map((p) => (
          <SupportSignalCard
            key={p.id}
            person={p}
            onLeave={() => leave(p)}
            onSend={(preset) => sendSupport(p, preset)}
          />
        ))}
      </div>
      {people && people.length > 0 && <SupportGuide />}
    </div>
  );
}
