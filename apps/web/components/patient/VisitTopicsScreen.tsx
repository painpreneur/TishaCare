"use client";

import { useEffect, useState } from "react";
import { miniAppAuthHeaders } from "@/lib/miniappClient";
import BackLink from "@/components/miniapp/BackLink";
import { VISIT_TOPICS, TOPICS_TEXT_MAX, type VisitTopics } from "@/lib/visitTopics";

export interface UpcomingVisit {
  id: string;
  date: string;
  type: string;
  doctorName: string;
}

export const visitDay = (iso: string) => new Date(iso).toLocaleDateString("ru-RU", { day: "numeric", month: "long" });

// Before a planned appointment: what the patient wants to discuss. A few
// topic chips and a line in their own words; the doctor sees it when the
// appointment starts.
export default function VisitTopicsScreen() {
  const [visit, setVisit] = useState<UpcomingVisit | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [topics, setTopics] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [saved, setSaved] = useState<VisitTopics | null>(null);
  const [editing, setEditing] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/miniapp/visit-topics", { headers: miniAppAuthHeaders() })
      .then((r) => r.json())
      .then((d: { visit: UpcomingVisit | null; topics: VisitTopics | null }) => {
        setVisit(d.visit);
        if (d.topics) {
          setSaved(d.topics);
          setTopics(d.topics.topics);
          setText(d.topics.text);
          setEditing(false);
        }
      })
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, []);

  async function save() {
    if (!visit) return;
    setSaving(true);
    setError(null);
    const res = await fetch("/api/miniapp/visit-topics", {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...miniAppAuthHeaders() },
      body: JSON.stringify({ encounterId: visit.id, topics, text }),
    }).catch(() => null);
    setSaving(false);
    const d = await res?.json().catch(() => ({}));
    if (!res?.ok) {
      setError(d?.error || "Не получилось сохранить, попробуйте ещё раз");
      return;
    }
    setSaved(d.topics);
    setEditing(false);
  }

  const toggle = (t: string) => setTopics((cur) => (cur.includes(t) ? cur.filter((x) => x !== t) : [...cur, t]));

  if (!loaded) {
    return (
      <div>
        <BackLink />
        <div className="miniapp-card"><p className="empty">Загрузка...</p></div>
      </div>
    );
  }

  if (!visit) {
    return (
      <div>
        <BackLink />
        <div className="miniapp-card">
          <h1>Что обсудить на приёме</h1>
          <p className="hint">Ближайший приём пока не запланирован. Когда врач его назначит, здесь можно будет заранее отметить, о чём хочется поговорить.</p>
        </div>
      </div>
    );
  }

  const when = `${visitDay(visit.date)}, ${visit.doctorName}`;

  if (!editing && saved) {
    return (
      <div>
        <BackLink />
        <div className="miniapp-card">
          <h1>Что обсудить на приёме</h1>
          <p className="hint">Приём {when}. Врач увидит это в начале приёма.</p>
          {saved.topics.length > 0 && (
            <div className="miniapp-word-grid">
              {saved.topics.map((t) => (
                <span key={t} className="miniapp-word-chip static">{t}</span>
              ))}
            </div>
          )}
          {saved.text && <p className="safety-text">«{saved.text}»</p>}
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            <button className="link-btn" onClick={() => setEditing(true)}>Изменить</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      <BackLink />
      <div className="miniapp-card">
        <h1>Что обсудить на приёме</h1>
        <p className="hint">Приём {when}. Отметьте, о чём хочется поговорить: врач увидит это в начале приёма, и важное не забудется.</p>
        <div className="miniapp-word-grid">
          {VISIT_TOPICS.map((t) => (
            <button
              key={t}
              type="button"
              className={`miniapp-word-chip ${topics.includes(t) ? "active" : ""}`}
              aria-pressed={topics.includes(t)}
              onClick={() => toggle(t)}
            >
              {t}
            </button>
          ))}
        </div>
        <div className="field">
          <label htmlFor="visit-topics-text">Своими словами (по желанию)</label>
          <textarea
            id="visit-topics-text"
            rows={4}
            maxLength={TOPICS_TEXT_MAX}
            value={text}
            placeholder="Например, что беспокоит или какой вопрос хотите задать"
            onChange={(e) => setText(e.target.value)}
          />
        </div>
        {error && <p className="hint" style={{ color: "#a02828" }}>{error}</p>}
        <div style={{ display: "flex", gap: 8 }}>
          <button className="btn-primary btn-inline" onClick={save} disabled={saving || (!topics.length && !text.trim() && !saved)}>
            {saving ? "Сохраняем..." : "Сохранить"}
          </button>
          {saved && (
            <button className="link-btn" onClick={() => setEditing(false)} disabled={saving}>Отмена</button>
          )}
        </div>
      </div>
    </div>
  );
}
