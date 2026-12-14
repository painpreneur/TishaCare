"use client";

import { useEffect, useState } from "react";
import { miniAppAuthHeaders } from "@/lib/miniappClient";

interface Dose {
  kind: "oral" | "depot_due" | "depot_soon";
  overdueSince?: string;
  medicationId: string;
  name: string;
  dosage: string;
  scheduledFor: string;
  time: string;
  day: "today" | "yesterday";
  status: string;
}

// "Приём препаратов": today's doses by time plus yesterday's, each marked (or
// corrected) with one tap. Same rows the bot reminder writes, so a dose marked
// here is never asked about again. Yesterday is folded away once it is all
// marked, but stays there to fix a wrong mark.
export default function TodayDoses() {
  const [doses, setDoses] = useState<Dose[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // depot injections marked done this visit: "DD.MM" of the next one
  const [nextDepot, setNextDepot] = useState<Record<string, string | null>>({});
  const [rashWatch, setRashWatch] = useState<{ medicationId: string; name: string }[]>([]);
  const [rashSent, setRashSent] = useState<"idle" | "busy" | "done">("idle");
  const [yesterdayHadOpen, setYesterdayHadOpen] = useState<boolean | null>(null);

  useEffect(() => {
    fetch("/api/miniapp/intakes", { headers: miniAppAuthHeaders() })
      .then((r) => (r.ok ? r.json() : { doses: [] }))
      .then((d) => {
        const list: Dose[] = d.doses ?? [];
        setYesterdayHadOpen(
          list.some((x) => x.day === "yesterday" && x.status !== "taken" && x.status !== "skipped")
        );
        setDoses(list);
        setRashWatch(d.rashWatch ?? []);
      })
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
    } else if (d.kind === "depot_due" && status === "taken") {
      const data = await res.json().catch(() => ({}));
      setNextDepot((m) => ({ ...m, [k]: data.next ?? null }));
    }
    setBusy(null);
  }

  async function reportRash() {
    if (!window.confirm("Отметить, что появилась сыпь? Врач увидит это у себя.")) return;
    setRashSent("busy");
    const results = await Promise.all(
      rashWatch.map((m) =>
        fetch(`/api/miniapp/medications/${m.medicationId}/reports`, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...miniAppAuthHeaders() },
          body: JSON.stringify({ sideEffectTags: ["rash"], note: "Отмечено в «Лекарствах» во время титрации" }),
        })
          .then((r) => r.ok)
          .catch(() => false)
      )
    );
    setRashSent(results.some(Boolean) ? "done" : "idle");
  }

  const now = Date.now();
  const yesterday = doses.filter((d) => d.day === "yesterday");
  // Decided on load, so marking the last open dose doesn't fold the list away mid-tap.
  const yesterdayOpen = yesterdayHadOpen ?? yesterday.some((d) => d.status !== "taken" && d.status !== "skipped");
  const today = doses.filter((d) => d.day === "today");

  function depotRow(d: Dose) {
    const k = key(d);
    if (d.kind === "depot_soon") {
      return (
        <li key={k} className="today-dose">
          <div className="today-dose-name">
            <span className="today-dose-time">Завтра укол 💉</span> {d.name}, {d.dosage}
          </div>
          <div className="hint">Не забудьте про запись. Дату можно поменять в «Медикаментах».</div>
        </li>
      );
    }
    if (k in nextDepot) {
      return (
        <li key={k} className="today-dose">
          <div className="today-dose-name">
            ✅ Укол сделан{nextDepot[k] ? `, следующий ${nextDepot[k]}` : ""}
          </div>
        </li>
      );
    }
    return (
      <li key={k} className="today-dose">
        <div className="today-dose-name">
          <span className="today-dose-time">Укол 💉</span> {d.name}, {d.dosage}
        </div>
        {d.overdueSince && <div className="hint">По плану был {d.overdueSince}</div>}
        <div className="today-dose-actions">
          <button
            type="button"
            className="miniapp-word-chip"
            disabled={busy === k}
            onClick={() => mark(d, "taken")}
          >
            Сделан
          </button>
          <button
            type="button"
            className={`miniapp-word-chip ${d.status === "skipped" ? "active" : ""}`}
            disabled={busy === k}
            onClick={() => mark(d, "skipped")}
          >
            Не сделан
          </button>
        </div>
      </li>
    );
  }

  function row(d: Dose) {
    if (d.kind !== "oral") return depotRow(d);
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
            {d.status === "skipped" ? "✖️ Не принял" : "Не принял"}
          </button>
        </div>
        {upcoming && <div className="hint">ещё не время, но можно отметить заранее</div>}
      </li>
    );
  }

  return (
    <div className="miniapp-card today-doses" style={{ marginBottom: 12 }}>
      <h2 style={{ marginTop: 0 }}>Приём препаратов</h2>
      {yesterday.length > 0 &&
        (yesterdayOpen ? (
          <>
            <p className="hint" style={{ margin: "0 0 6px" }}>
              Вчера: есть приёмы без отметки. Если принимали, отметьте сейчас.
            </p>
            <ul className="today-dose-list">{yesterday.map(row)}</ul>
            <p className="hint" style={{ margin: "10px 0 6px" }}>Сегодня</p>
          </>
        ) : (
          <details className="today-dose-yesterday">
            <summary className="hint">Вчера всё отмечено. Исправить</summary>
            <ul className="today-dose-list">{yesterday.map(row)}</ul>
          </details>
        ))}
      <ul className="today-dose-list">{today.map(row)}</ul>
      {rashWatch.length > 0 &&
        (rashSent === "done" ? (
          <p className="today-dose-rash-note">
            Записали, врач увидит. Сыпь при повышении дозы важно показать врачу: свяжитесь с ним сегодня. Если сыпь
            быстро распространяется, поднялась температура или появились язвочки во рту или на губах, обратитесь за
            неотложной помощью (103).
          </p>
        ) : (
          <button
            type="button"
            className="link-btn danger today-dose-rash"
            disabled={rashSent === "busy"}
            onClick={reportRash}
          >
            ⚠️ Появилась сыпь
          </button>
        ))}
    </div>
  );
}
