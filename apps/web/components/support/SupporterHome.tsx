"use client";

import { useCallback, useEffect, useState } from "react";
import { miniAppAuthHeaders } from "@/lib/miniappClient";
import SupportSignalCard, { type SupportedPersonView } from "./SupportSignalCard";
import SupportGuide from "./SupportGuide";

// /miniapp/support: the supporter's own screen. A supporter is any Telegram
// user with an accepted invite; they may have no Patient row at all.
export default function SupporterHome() {
  const [people, setPeople] = useState<SupportedPersonView[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    fetch("/api/miniapp/support", { headers: miniAppAuthHeaders() })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => setPeople(d.people))
      .catch(() => setError("Не удалось загрузить. Откройте приложение через бота TishaCare."));
  }, []);

  useEffect(load, [load]);

  async function leave(p: SupportedPersonView) {
    if (!window.confirm(`Больше не видеть отметки (${p.patientName})?`)) return;
    const res = await fetch(`/api/miniapp/support/${p.id}`, { method: "DELETE", headers: miniAppAuthHeaders() });
    if (!res.ok) setError("Не получилось");
    load();
  }

  return (
    <div className="support-page">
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
          <SupportSignalCard key={p.id} person={p} onLeave={() => leave(p)} />
        ))}
      </div>
      {people && people.length > 0 && <SupportGuide />}
    </div>
  );
}
