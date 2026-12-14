"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { miniAppAuthHeaders, withDevTelegramIdParam } from "@/lib/miniappClient";
import { usePatientBasePath } from "@/lib/patientPortal";

// «Мои близкие» on the safety plan: in a hard moment, one tap asks a close
// person (an accepted «Близкие» link) to reach out. Sent by the bot with the
// emergency numbers. No confirm step on purpose: in a bad moment fewer taps
// matter more, and a mistaken ask only means a caring message arrives.

interface Person {
  id: string;
  label: string;
  status: string;
  supportRequestedAt: string | null;
}

export default function SafetyReachOut() {
  const base = usePatientBasePath();
  const [people, setPeople] = useState<Person[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<Record<string, { ok: boolean; text: string }>>({});

  useEffect(() => {
    fetch("/api/miniapp/support-links?lite=1", { headers: miniAppAuthHeaders() })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setPeople((d?.links ?? []).filter((l: Person) => l.status === "active" || l.status === "paused")))
      .catch(() => setPeople([]));
  }, []);

  async function ask(p: Person) {
    setBusy(p.id);
    const res = await fetch(`/api/miniapp/support-links/${p.id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...miniAppAuthHeaders() },
      body: JSON.stringify({ action: "ask" }),
    });
    const d = await res.json().catch(() => ({}));
    setBusy(null);
    setResult((r) => ({
      ...r,
      [p.id]: res.ok
        ? { ok: true, text: `Отправлено. ${p.label} получит сообщение в Telegram.` }
        : { ok: false, text: d.error || "Не получилось. Позвоните или напишите сами." },
    }));
  }

  if (people === null) return null;

  return (
    <div className="miniapp-card safety-reach">
      <h2>Мои близкие</h2>
      {people.length === 0 ? (
        <p className="hint" style={{ margin: 0 }}>
          Пригласите близкого человека в TishaCare, и отсюда можно будет одним нажатием попросить его написать вам.{" "}
          <Link href={withDevTelegramIdParam(`${base}/people`)}>Пригласить</Link>
        </p>
      ) : (
        <>
          <p className="hint" style={{ marginTop: 0 }}>
            Тиша попросит этого человека написать или позвонить вам.
          </p>
          <ul className="safety-reach__list">
            {people.map((p) => (
              <li key={p.id}>
                <span className="care-link-name">{p.label}</span>
                <button
                  className="btn-primary btn-inline"
                  disabled={busy !== null || result[p.id]?.ok}
                  onClick={() => ask(p)}
                >
                  {busy === p.id ? "Отправляем..." : "Попросить о поддержке"}
                </button>
                {result[p.id] && (
                  <p className={result[p.id].ok ? "safety-reach__ok" : "error-text"}>{result[p.id].text}</p>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
