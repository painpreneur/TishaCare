"use client";

import { useState } from "react";
import DrugFields from "@/components/DrugFields";
import { parseDay } from "@tishacare/db/client";
import { fmtMood, fmtNum, type VisitOverview } from "@/lib/visit";
import {
  MED_DECISION_LABEL,
  decidedCount,
  decisionProblem,
  emptyDecision,
  moveLabel,
  newMedProblem,
  nextStepIndex,
  therapyText,
  type MedDecision,
  type MedDecisionKind,
  type NewMedDraft,
  type TherapyMed,
  type TherapyWorkspace,
  type TitrationMove,
} from "@/lib/visitTherapy";

type OverviewMed = VisitOverview["meds"][number];
export type VisitMed = TherapyMed & OverviewMed;

/** Overview courses that carry what a decision needs (all fresh ones do). */
export function therapyMeds(overview: VisitOverview): VisitMed[] {
  return overview.meds
    .filter((m) => m.id)
    .map((m) => ({
      ...m,
      id: m.id!,
      frequency: m.frequency ?? 1,
      form: m.form ?? "oral",
      steps: m.steps ?? null,
    }));
}

/** Reasons offered from the visit data; the doctor can always type their own. */
function reasonOptions(overview: VisitOverview, med: VisitMed | null, kind: MedDecisionKind | "start"): string[] {
  const out: string[] = [];
  if (kind !== "stop") out.push("Недостаточный эффект");
  if (overview.mood.value !== null) {
    out.push(
      `Настроение в среднем ${fmtMood(overview.mood.value)}` +
        (overview.mood.prev !== null ? `, было ${fmtMood(overview.mood.prev)}` : ""),
    );
  }
  if (overview.sleep.value !== null && overview.sleep.value < 7) out.push(`Сон в среднем ${fmtNum(overview.sleep.value)} ч`);
  for (const s of overview.scales ?? []) out.push(`${s.title}: ${s.score}${s.prev !== null ? `, было ${s.prev}` : ""}`);
  for (const f of overview.flags) out.push(f.label);
  if (med) {
    for (const se of med.sideEffects ?? []) out.push(`Побочный эффект: ${se.toLowerCase()}`);
    if (med.takenPct !== null && med.takenPct < 90) out.push(`Пропуски приёма: принято ${med.takenPct}%`);
  }
  if (kind === "titration") out.push("Плановый шаг, переносит хорошо");
  if (kind === "stop") out.push("Ремиссия, курс завершён");
  out.push("По просьбе пациента");
  return [...new Set(out)];
}

export interface StoppedMed {
  name: string;
  dosage: string;
  startedAt: string;
  endedAt: string | null;
  stopReason: string | null;
}

const monthYear = (iso: string) => new Date(iso).toLocaleDateString("ru-RU", { month: "2-digit", year: "numeric" });
const drugKey = (name: string) => name.trim().toLowerCase().replace(/ё/g, "е").split(/\s+/)[0] ?? "";

/** "03.2023–05.2023 · сыпь"; imported history's "(дата … примерная)" left out */
function stoppedLine(m: StoppedMed): string {
  const span = m.endedAt ? `${monthYear(m.startedAt)}–${monthYear(m.endedAt)}` : `с ${monthYear(m.startedAt)}`;
  const reason = m.stopReason?.replace(/\s*\([^)]*примерн[^)]*\)/g, "").trim();
  return [span, reason].filter(Boolean).join(" · ");
}

/** Courses grouped by drug, in the order of each drug's latest course. */
function groupStopped(list: StoppedMed[]): { name: string; courses: StoppedMed[] }[] {
  const groups = new Map<string, { name: string; courses: StoppedMed[] }>();
  for (const m of list) {
    const k = drugKey(m.name);
    if (!groups.has(k)) groups.set(k, { name: m.name, courses: [] });
    groups.get(k)!.courses.push(m);
  }
  return [...groups.values()];
}

const STOPPED_SHOWN = 5;

export default function VisitTherapy({
  overview,
  th,
  setTh,
  today,
  stopped = [],
}: {
  overview: VisitOverview;
  th: TherapyWorkspace;
  setTh: (f: (t: TherapyWorkspace) => TherapyWorkspace) => void;
  /** patient-local "YYYY-MM-DD" */
  today: string;
  /** courses ended before, newest first */
  stopped?: StoppedMed[];
}) {
  const todayDate = parseDay(today)!;
  const meds = therapyMeds(overview);
  const [newOpen, setNewOpen] = useState(false);
  const [draft, setDraft] = useState<NewMedDraft>(() => blankNew());
  const [allStopped, setAllStopped] = useState(false);

  const setDecision = (id: string, patch: Partial<MedDecision> | null) =>
    setTh((t) => {
      const decisions = { ...t.decisions };
      if (patch === null) delete decisions[id];
      else decisions[id] = { ...(decisions[id] ?? emptyDecision("keep", today)), ...patch };
      return { ...t, decisions };
    });
  const pickKind = (id: string, kind: MedDecisionKind) => {
    const cur = th.decisions[id];
    if (cur?.kind === kind) setDecision(id, null);
    else setDecision(id, { ...emptyDecision(kind, today), reasons: cur?.reasons ?? [], other: cur?.other ?? "" });
  };
  const toggleIn = (arr: string[], x: string) => (arr.includes(x) ? arr.filter((y) => y !== x) : [...arr, x]);

  const lines = therapyText(meds, th, todayDate).split("\n").filter(Boolean);
  const decided = decidedCount(meds, th, todayDate);

  return (
    <div className="visit-therapy">
      <div className="visit-therapy-head">
        <span className="visit-label">Терапия: решение по каждому препарату</span>
        {meds.length > 0 && (
          <span className={decided === meds.length ? "visit-ok" : "visit-muted"}>
            Решение принято: {decided} из {meds.length}
          </span>
        )}
      </div>
      {meds.length === 0 && <p className="visit-muted">Активных препаратов нет.</p>}

      {meds.map((m) => {
        const d = th.decisions[m.id];
        const problem = d ? decisionProblem(m, d, todayDate) : null;
        const canTitrate = m.form !== "depot" && nextStepIndex(m.steps, todayDate) >= 0;
        const kinds: MedDecisionKind[] = ["keep", "dose", ...(canTitrate ? (["titration"] as const) : []), "stop"];
        return (
          <div key={m.id} className={`visit-med${d ? (problem ? " pending" : " ok") : ""}`}>
            <div className="visit-med-head">
              <strong>{m.name}</strong> <span>{m.dosage}</span>
              <span className="visit-muted">
                {m.schedule}
                {m.titration ? ` · титрация, ${m.titration}` : ""}
              </span>
            </div>
            <div className="visit-med-facts">
              {m.takenPct !== null && (
                <span className={`visit-pill${m.takenPct < 90 ? " warn" : " good"}`}>
                  Приём {m.takenPct}%{m.skipped > 0 ? ` · пропущено ${m.skipped}` : ""}
                </span>
              )}
              {(m.sideEffects ?? []).length > 0 && (
                <span className="visit-pill bad">Побочные по отчётам: {m.sideEffects!.join(", ").toLowerCase()}</span>
              )}
            </div>
            <div className="visit-chip-row">
              {kinds.map((k) => (
                <button
                  key={k}
                  type="button"
                  className={`visit-chip${d?.kind === k ? " on" : ""}`}
                  aria-pressed={d?.kind === k}
                  onClick={() => pickKind(m.id, k)}
                >
                  {MED_DECISION_LABEL[k]}
                </button>
              ))}
            </div>

            {d?.kind === "dose" && (
              <div className="visit-med-row">
                <label>
                  Новая доза
                  <input
                    value={d.dosage}
                    maxLength={60}
                    placeholder="например, 100 мг"
                    onChange={(e) => setDecision(m.id, { dosage: e.target.value })}
                  />
                </label>
                <label>
                  С даты
                  <input
                    type="date"
                    min={today}
                    value={d.from}
                    disabled={m.form === "depot"}
                    onChange={(e) => setDecision(m.id, { from: e.target.value })}
                  />
                </label>
                <span className="visit-muted">
                  {m.form === "depot"
                    ? "Доза укола меняется с сегодняшнего дня."
                    : d.from > today
                      ? "До этой даты пациент принимает прежнюю дозу, накануне придёт напоминание."
                      : m.steps
                        ? "С сегодняшнего дня; оставшиеся шаги титрации отменятся."
                        : "С сегодняшнего дня."}
                </span>
              </div>
            )}

            {d?.kind === "titration" && m.steps && (
              <div className="visit-chip-row">
                {(["advance", "delay", "hold"] as TitrationMove[]).map((mv) => (
                  <button
                    key={mv}
                    type="button"
                    className={`visit-chip${d.move === mv ? " on" : ""}`}
                    aria-pressed={d.move === mv}
                    onClick={() => setDecision(m.id, { move: mv })}
                  >
                    {moveLabel(m.steps!, todayDate, mv)}
                  </button>
                ))}
              </div>
            )}

            {d?.kind === "stop" && (
              <p className="visit-muted">Курс завершится сегодня, напоминания пациенту прекратятся.</p>
            )}

            {d && d.kind !== "keep" && (
              <Reasons
                options={reasonOptions(overview, m, d.kind)}
                picked={d.reasons}
                other={d.other}
                onToggle={(r) => setDecision(m.id, { reasons: toggleIn(d.reasons, r) })}
                onOther={(v) => setDecision(m.id, { other: v })}
              />
            )}
            {problem && <p className="visit-warn">Чтобы применить: {problem}.</p>}
          </div>
        );
      })}

      {th.newMeds.map((n) => (
        <div key={n.id} className={`visit-med${newMedProblem(n) ? " pending" : " ok"}`}>
          <div className="visit-med-head">
            <strong>Новое: {n.name}</strong> <span>{n.dosage}</span>
            <span className="visit-muted">{n.frequency} р. в день</span>
            <button
              type="button"
              className="link-btn danger"
              onClick={() => setTh((t) => ({ ...t, newMeds: t.newMeds.filter((x) => x.id !== n.id) }))}
            >
              Убрать
            </button>
          </div>
          {(() => {
            const key = drugKey(draft.name);
            const again = key ? stopped.filter((m) => drugKey(m.name) === key) : [];
            return again.length > 0 ? (
              <div className="visit-alert">
                {draft.name.trim()} уже отменяли: {again.map((m) => `${m.dosage}, ${stoppedLine(m)}`).join("; ")}
              </div>
            ) : null;
          })()}
          {stopped.length > 0 && (
            <div className="visit-stopped">
              <span className="visit-label">Раньше отменяли</span>
              <ul>
                {groupStopped(stopped)
                  .slice(0, allStopped ? undefined : STOPPED_SHOWN)
                  .map((g) => (
                    <li key={g.name}>
                      <strong>{g.name}</strong>
                      {g.courses.map((m, i) => (
                        <span key={i} className="visit-muted">
                          {m.dosage}, {stoppedLine(m)}
                        </span>
                      ))}
                    </li>
                  ))}
              </ul>
              {groupStopped(stopped).length > STOPPED_SHOWN && (
                <button type="button" className="link-btn" onClick={() => setAllStopped((v) => !v)}>
                  {allStopped ? "Свернуть" : `Показать все (${groupStopped(stopped).length})`}
                </button>
              )}
            </div>
          )}
          <Reasons
            options={reasonOptions(overview, null, "start")}
            picked={n.reasons}
            other={n.other}
            onToggle={(r) =>
              setTh((t) => ({ ...t, newMeds: t.newMeds.map((x) => (x.id === n.id ? { ...x, reasons: toggleIn(x.reasons, r) } : x)) }))
            }
            onOther={(v) => setTh((t) => ({ ...t, newMeds: t.newMeds.map((x) => (x.id === n.id ? { ...x, other: v } : x)) }))}
          />
        </div>
      ))}

      {newOpen ? (
        <div className="visit-med">
          <strong>Новое назначение</strong>
          <div className="visit-med-row">
            {/* the same reference pickers as prescribing from the card */}
            <DrugFields
              name={draft.name}
              dosage={draft.dosage}
              onName={(name) => setDraft((d) => ({ ...d, name: name.slice(0, 80) }))}
              onDosage={(dosage) => setDraft((d) => ({ ...d, dosage: dosage.slice(0, 60) }))}
            />
            <label>
              Раз в день
              <select value={draft.frequency} onChange={(e) => setDraft({ ...draft, frequency: Number(e.target.value) })}>
                {[1, 2, 3, 4].map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {(() => {
            const key = drugKey(draft.name);
            const again = key ? stopped.filter((m) => drugKey(m.name) === key) : [];
            return again.length > 0 ? (
              <div className="visit-alert">
                {draft.name.trim()} уже отменяли: {again.map((m) => `${m.dosage}, ${stoppedLine(m)}`).join("; ")}
              </div>
            ) : null;
          })()}
          {stopped.length > 0 && (
            <div className="visit-stopped">
              <span className="visit-label">Раньше отменяли</span>
              <ul>
                {groupStopped(stopped)
                  .slice(0, allStopped ? undefined : STOPPED_SHOWN)
                  .map((g) => (
                    <li key={g.name}>
                      <strong>{g.name}</strong>
                      {g.courses.map((m, i) => (
                        <span key={i} className="visit-muted">
                          {m.dosage}, {stoppedLine(m)}
                        </span>
                      ))}
                    </li>
                  ))}
              </ul>
              {groupStopped(stopped).length > STOPPED_SHOWN && (
                <button type="button" className="link-btn" onClick={() => setAllStopped((v) => !v)}>
                  {allStopped ? "Свернуть" : `Показать все (${groupStopped(stopped).length})`}
                </button>
              )}
            </div>
          )}
          <Reasons
            options={reasonOptions(overview, null, "start")}
            picked={draft.reasons}
            other={draft.other}
            onToggle={(r) => setDraft({ ...draft, reasons: toggleIn(draft.reasons, r) })}
            onOther={(v) => setDraft({ ...draft, other: v })}
          />
          <p className="visit-muted">Курс начнётся после завершения приёма: время приёма и напоминания как при обычном назначении.</p>
          <div className="visit-chip-row">
            <button
              type="button"
              className="visit-btn visit-btn-primary"
              disabled={!draft.name.trim() || !draft.dosage.trim()}
              onClick={() => {
                setTh((t) => ({ ...t, newMeds: [...t.newMeds, { ...draft, name: draft.name.trim(), dosage: draft.dosage.trim() }] }));
                setDraft(blankNew());
                setNewOpen(false);
              }}
            >
              Назначить
            </button>
            <button type="button" className="visit-btn" onClick={() => setNewOpen(false)}>
              Отмена
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="visit-btn" onClick={() => setNewOpen(true)}>
          + Назначить новый препарат
        </button>
      )}

      <div className="visit-preview">
        <span className="visit-label">Изменения на приёме</span>
        {lines.length ? lines.map((l) => <p key={l}>{l}</p>) : <p className="visit-muted">Пока решений нет</p>}
        {lines.length > 0 && (
          <p className="visit-muted">
            Применятся к курсам при завершении приёма. Пациенту придёт сообщение в бот с изменениями (без причин).
          </p>
        )}
      </div>
    </div>
  );
}

function blankNew(): NewMedDraft {
  return { id: `m${Date.now().toString(36)}`, name: "", dosage: "", frequency: 1, reasons: [], other: "" };
}

function Reasons({
  options,
  picked,
  other,
  onToggle,
  onOther,
}: {
  options: string[];
  picked: string[];
  other: string;
  onToggle: (r: string) => void;
  onOther: (v: string) => void;
}) {
  // a picked reason that is no longer offered (data moved on) stays visible
  const all = [...new Set([...options, ...picked])];
  return (
    <div className="visit-reasons">
      <span className="visit-muted">Причина: выберите из данных приёма или напишите свою</span>
      <div className="visit-chip-row">
        {all.map((r) => (
          <button
            key={r}
            type="button"
            className={`visit-chip small${picked.includes(r) ? " on" : ""}`}
            aria-pressed={picked.includes(r)}
            onClick={() => onToggle(r)}
          >
            {r}
          </button>
        ))}
      </div>
      <input
        className="visit-reason-other"
        value={other}
        maxLength={300}
        placeholder="Своя причина"
        aria-label="Своя причина"
        onChange={(e) => onOther(e.target.value)}
      />
    </div>
  );
}
