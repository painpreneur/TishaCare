"use client";

import { useRef, useState } from "react";
import {
  COMPLAINT_GROUPS,
  MAX_COMPLAINTS,
  PREV_STATUSES,
  complaintWording,
  suggestComplaint,
  type ComplaintBase,
  type ComplaintItem,
  type ComplaintsWorkspace,
} from "@/lib/visitComplaints";

const ddmm = (iso: string) => new Date(iso).toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" });

export default function VisitComplaints({
  base,
  cw,
  setCw,
  extra,
  setExtra,
}: {
  base: ComplaintBase;
  cw: ComplaintsWorkspace;
  setCw: (f: (c: ComplaintsWorkspace) => ComplaintsWorkspace) => void;
  extra: string;
  setExtra: (v: string) => void;
}) {
  const [draft, setDraft] = useState("");
  // a record the doctor wants to name in their own words: its quote and origin
  // ride along with whatever they type
  const [pending, setPending] = useState<{ quote: string; origin: string } | null>(null);
  const draftRef = useRef<HTMLInputElement>(null);

  const has = (t: string) => cw.items.some((c) => c.text.toLowerCase() === t.toLowerCase());
  const add = (item: Omit<ComplaintItem, "since" | "quote"> & Partial<ComplaintItem>) =>
    setCw((c) =>
      c.items.some((x) => x.text.toLowerCase() === item.text.toLowerCase()) || c.items.length >= MAX_COMPLAINTS
        ? c
        : { ...c, items: [...c.items, { since: "", quote: "", ...item }] },
    );
  const toggleQuick = (t: string) =>
    has(t) ? setCw((c) => ({ ...c, items: c.items.filter((x) => x.text !== t) })) : add({ text: t, origin: "быстрая формулировка" });
  const setItem = (i: number, patch: Partial<ComplaintItem>) =>
    setCw((c) => ({ ...c, items: c.items.map((x, j) => (j === i ? { ...x, ...patch } : x)) }));
  const addDraft = () => {
    const t = complaintWording(draft);
    if (!t) return;
    add({ text: t, origin: pending?.origin ?? "вручную", quote: pending?.quote ?? "" });
    setDraft("");
    setPending(null);
  };

  const periodLabel = base.sinceLastVisit ? `с ${ddmm(base.from)}` : "за 30 дней";

  return (
    <div className="visit-compl">
      {base.wants && (
        <div className="visit-compl-wants">
          <span className="visit-label">Пациент хочет обсудить · ответ в боте {ddmm(base.wants.at)}</span>
          {base.wants.topics.length > 0 && (
            <div className="visit-compl-tags">
              {base.wants.topics.map((t) => (
                <span key={t} className="visit-compl-want">
                  {t}
                </span>
              ))}
            </div>
          )}
          {base.wants.text && <p className="visit-compl-want-text">«{base.wants.text}»</p>}
        </div>
      )}
      {base.prev && (
        <div className="visit-compl-block">
          <span className="visit-label">Жалобы с прошлого приёма {ddmm(base.prev.date)}</span>
          {base.prev.items.map((t) => (
            <div key={t} className="visit-chip-row">
              <span className="visit-compl-prev">{t}</span>
              {PREV_STATUSES.map(([k, label]) => {
                const on = cw.prevStatus[t] === k;
                return (
                  <button
                    key={k}
                    type="button"
                    className={`visit-chip small${on ? " on" : ""}`}
                    aria-pressed={on}
                    onClick={() =>
                      setCw((c) => {
                        const prevStatus = { ...c.prevStatus };
                        if (on) delete prevStatus[t];
                        else prevStatus[t] = k;
                        return { ...c, prevStatus };
                      })
                    }
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}

      <div className="visit-compl-block">
        <div className="visit-compl-head">
          <span className="visit-label">Жалобы на этом приёме</span>
          {cw.items.length > 0 && <span className="visit-muted">{cw.items.length} шт.</span>}
        </div>
        {cw.items.map((c, i) => (
          <div key={c.text} className="visit-compl-item">
            <div className="visit-compl-item-head">
              <strong>{c.text}</strong>
              <span className="visit-muted">{c.origin}</span>
              <button
                type="button"
                className="visit-btn visit-compl-remove"
                aria-label={`Убрать жалобу «${c.text}»`}
                onClick={() => setCw((w) => ({ ...w, items: w.items.filter((_, j) => j !== i) }))}
              >
                ✕
              </button>
            </div>
            <div className="visit-compl-inputs">
              <input
                className="visit-compl-input since"
                value={c.since}
                maxLength={100}
                placeholder="С какого времени"
                aria-label={`${c.text}: с какого времени`}
                onChange={(e) => setItem(i, { since: e.target.value })}
              />
              <input
                className="visit-compl-input"
                value={c.quote}
                maxLength={300}
                placeholder="Цитата пациента (по желанию)"
                aria-label={`${c.text}: цитата пациента`}
                onChange={(e) => setItem(i, { quote: e.target.value })}
              />
            </div>
            {base.evidence[c.text] && <div className="visit-compl-evidence">Данные: {base.evidence[c.text]}</div>}
          </div>
        ))}
        {cw.items.length === 0 && (
          <p className="visit-muted">Добавьте из записей пациента, из быстрых формулировок или своей строкой</p>
        )}
      </div>

      <div className="visit-compl-block">
        <span className="visit-label">Из записей пациента {periodLabel}</span>
        {base.tagFreq.length > 0 && (
          <div className="visit-compl-tags">
            <span className="visit-muted">Состояние в отметках:</span>
            {base.tagFreq.map((t) => (
              <span key={t.label} className="visit-tag">
                {t.label} · {t.n}
              </span>
            ))}
          </div>
        )}
        {base.records.length === 0 && <p className="visit-muted">Заметок и записей в дневнике мыслей за этот период нет.</p>}
        {base.records.map((r) => {
          const strong = (r.intensity ?? 0) >= 7;
          const sug = suggestComplaint(r.text);
          const origin = `из записи ${ddmm(r.date)}`;
          const taken = sug ? has(sug) : cw.items.some((c) => c.origin === origin && c.quote === r.text);
          return (
            <div key={r.id} className={`visit-compl-record${strong ? " strong" : ""}`}>
              <span className="visit-muted visit-compl-record-when">
                {ddmm(r.date)} · {r.kind}
              </span>
              <span className="visit-compl-record-text">«{r.text}»</span>
              {strong && <span className="visit-compl-strong">сильная эмоция · {r.intensity}/10</span>}
              <button
                type="button"
                className={`visit-btn${taken ? " visit-compl-taken" : ""}`}
                disabled={taken}
                onClick={() => {
                  if (sug) {
                    add({ text: sug, origin, quote: r.text });
                    return;
                  }
                  setPending({ quote: r.text, origin });
                  draftRef.current?.focus();
                }}
              >
                {taken ? `✓ ${sug ?? "в жалобах"}` : sug ? `+ ${sug}` : "+ Назвать жалобу"}
              </button>
            </div>
          );
        })}
      </div>

      <div className="visit-compl-block">
        <span className="visit-label">Быстрые формулировки</span>
        {COMPLAINT_GROUPS.map(([label, items]) => (
          <div key={label} className="visit-chip-row">
            <span className="visit-compl-group">{label}</span>
            {items.map((t) => (
              <button
                key={t}
                type="button"
                className={`visit-chip small${has(t) ? " on" : ""}`}
                aria-pressed={has(t)}
                onClick={() => toggleQuick(t)}
              >
                {t}
              </button>
            ))}
          </div>
        ))}
        {pending && (
          <p className="visit-compl-pending">
            Как назвать жалобу для записи «{pending.quote.length > 60 ? `${pending.quote.slice(0, 59)}…` : pending.quote}»?{" "}
            <button type="button" className="visit-link" onClick={() => setPending(null)}>
              Отменить
            </button>
          </p>
        )}
        <form
          className="visit-compl-inputs"
          onSubmit={(e) => {
            e.preventDefault();
            addDraft();
          }}
        >
          <input
            ref={draftRef}
            className="visit-compl-input"
            value={draft}
            maxLength={300}
            placeholder={pending ? "Например, «Тревога в транспорте»" : "Своя жалоба"}
            aria-label="Своя жалоба"
            onChange={(e) => setDraft(e.target.value)}
          />
          <button type="submit" className="visit-btn" disabled={!draft.trim()}>
            Добавить
          </button>
        </form>
      </div>

      <div className="visit-compl-block">
        <label htmlFor="v-complaints" className="visit-label">
          Дополнительно (по желанию)
        </label>
        <textarea id="v-complaints" className="visit-ta" rows={3} value={extra} onChange={(e) => setExtra(e.target.value)} />
      </div>
    </div>
  );
}
