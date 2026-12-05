"use client";

import { useEffect, useState } from "react";
import { miniAppAuthHeaders } from "@/lib/miniappClient";

interface Dose {
  medicationId: string;
  name: string;
  dosage: string;
  scheduledFor: string;
  time: string;
  day: "today" | "yesterday";
  status: string;
}

// "Приём препаратов" on the home screen: today's doses by time plus
// yesterday's still-unmarked ones, each marked with one tap. Same rows the bot
// reminder writes, so a dose marked here is never asked about again.
export default function TodayDoses() {
  const [doses, setDoses] = useState<Dose[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/miniapp/intakes", { headers: miniAppAuthHeaders() })
      .then((r) => (r.ok ? r.json() : { doses: [] }))
      .then((d) => setDoses(d.doses ?? []))
      .catch(() => setDoses([]));
  }, []);

  if (!doses || doses.length === 0) return null;

  const key = (d: Dose) => `${d.medicationId}|${d.scheduledFor}`;

  async function mark(d: Dose, status: "taken" | "skipped") {
    const k = key(d);
    const prev = d.status;
    setBusy(k);
    setDoses((list) => list?.map((x) => (key(x) === k ? { ...x, status } : x)) ?? null);
    const res = await fetch("/api/miniapp/intakes", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...miniAppAuthHeaders() },
      body: JSON.stringify({ medicationId: d.medicationId, scheduledFor: d.scheduledFor, status }),
    }).catch(() => null);
    if (!res?.ok) {
      setDoses((list) => list?.map((x) => (key(x) === k ? { ...x, status: prev } : x)) ?? null);
    }
    setBusy(null);
  }

  const now = Date.now();
  const yesterday = doses.filter((d) => d.day === "yesterday");
  const today = doses.filter((d) => d.day === "today");

  function row(d: Dose) {
    const upcoming = new Date(d.scheduledFor).getTime() > now && d.status === "pending";
    return (
      <li key={key(d)} className="today-dose">
        <div className="today-dose-name">
          <span className="today-dose-time">{d.time}</span> {d.name}, {d.dosage}
        </div>
        <div className="today-dose-actions">
          <button
            type="button"
            className={`miniapp-word-chip ${d.status === "taken" ? "active" : ""}`}
            disabled={busy === key(d)}
            onClick={() => mark(d, "taken")}
          >
            {d.status === "taken" ? "✅ Принял" : "Принял"}
          </button>
          <button
            type="button"
            className={`miniapp-word-chip ${d.status === "skipped" ? "active" : ""}`}
            disabled={busy === key(d)}
            onClick={() => mark(d, "skipped")}
          >
            Пропустил
          </button>
        </div>
        {upcoming && <div className="hint">ещё не время, но можно отметить заранее</div>}
      </li>
    );
  }

  return (
    <div className="miniapp-card today-doses" style={{ marginBottom: 12 }}>
      <h2 style={{ marginTop: 0 }}>Приём препаратов</h2>
      {yesterday.length > 0 && (
        <>
          <p className="hint" style={{ margin: "0 0 6px" }}>
            Вчера без отметки. Если принимали, отметьте сейчас.
          </p>
          <ul className="today-dose-list">{yesterday.map(row)}</ul>
          <p className="hint" style={{ margin: "10px 0 6px" }}>Сегодня</p>
        </>
      )}
      <ul className="today-dose-list">{today.map(row)}</ul>
    </div>
  );
}
