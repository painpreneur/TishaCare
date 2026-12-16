"use client";

import DoseGridView from "@/components/DoseGridView";
import VisitMoodTiles from "@/components/VisitMoodTiles";
import VisitAnamnesis, { GrowTextarea } from "@/components/VisitAnamnesis";
import DiagnosisEditor from "@/components/DiagnosisEditor";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  VISIT_SECTIONS,
  STATUS_CHIPS,
  NOTE_TARGET_GROUPS,
  NOTE_TARGET_LABEL,
  VISIT_FIELD_LABEL,
  VISIT_FIELDS,
  composeFields,
  visitAnsweredFlags,
  statusChipsText,
  isSectionReady,
  fmtMood,
  fmtNum,
  fmtDate,
  minutesSince,
  type VisitFields,
  type VisitWorkspace,
  type VisitOverview,
  type VisitSectionId,
  type NoteTarget,
  type FlagAck,
} from "@/lib/visit";
import { parseDay } from "@tishacare/db/client";
import { decisionProblem, newMedProblem, therapyText } from "@/lib/visitTherapy";
import VisitTherapy, { therapyMeds, type StoppedMed } from "@/components/VisitTherapy";
import VisitPlan from "@/components/VisitPlan";
import type { PlanReview } from "@/lib/visitPlan";
import VisitScales from "@/components/VisitScales";
import VisitComplaints from "@/components/VisitComplaints";
import type { ComplaintBase, ComplaintsWorkspace } from "@/lib/visitComplaints";
import { scaleProtocolLines, type ScaleBase, type ScaleWorkspace } from "@/lib/visitScales";

interface PrevVisit {
  id: string;
  date: string;
  doctor: string;
  assessment: string | null;
  plan: string | null;
}

interface Props {
  patientId: string;
  patientName: string;
  doctorName: string;
  encounterId: string;
  startedAt: string;
  /** patient-local "YYYY-MM-DD", for therapy dates */
  today: string;
  initialFields: VisitFields;
  initialWorkspace: VisitWorkspace;
  overview: VisitOverview;
  /** the patient's anamnesis as it stands: the blocks section «Анамнез» edits */
  anamnesis: string | null;
  /** courses ended before the visit, newest first */
  stoppedMeds: StoppedMed[];
  /** last scale results before this visit */
  scaleBase: ScaleBase;
  /** the patient's records, tag counts and evidence for the complaints */
  complaintBase: ComplaintBase;
  prevVisit: PrevVisit | null;
}

type SaveState = "saved" | "dirty" | "saving" | "error";

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

// How long a section has to stay open to count as looked at when leaving it.
const AUTO_READY_MS = 3000;

export default function VisitMode(props: Props) {
  const { patientId, encounterId, startedAt, overview, prevVisit, today, scaleBase, complaintBase } = props;
  const router = useRouter();
  const [fields, setFields] = useState<VisitFields>(props.initialFields);
  const [ws, setWs] = useState<VisitWorkspace>(props.initialWorkspace);
  const [section, setSection] = useState<VisitSectionId>("overview");
  const [screen, setScreen] = useState<"sections" | "assemble">("sections");
  const [draft, setDraft] = useState("");
  const [save, setSave] = useState<SaveState>("saved");
  const [finishing, setFinishing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date().toISOString());

  const flagKeyList = useMemo(() => overview.flags.map((f) => f.key), [overview.flags]);
  const readyOf = (id: VisitSectionId) => isSectionReady(id, ws, overview.flags.length, flagKeyList);
  const readyCount = VISIT_SECTIONS.filter((s) => readyOf(s.id)).length;
  const flagsLeft = overview.flags.filter((f) => !ws.flagAcks[f.key]).length;

  // ── autosave ────────────────────────────────────────────────────────────
  // Compare with what was last sent rather than skipping the first run: dev
  // StrictMode runs effects twice, and a reload must not look "unsaved".
  const lastSent = useRef(JSON.stringify({ fields: props.initialFields, ws: props.initialWorkspace }));
  const latest = useRef({ fields, ws });
  latest.current = { fields, ws };
  const persist = useCallback(async () => {
    setSave("saving");
    lastSent.current = JSON.stringify(latest.current);
    try {
      const res = await fetch(`/api/patients/${patientId}/visits/${encounterId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fields: latest.current.fields, workspace: latest.current.ws }),
      });
      if (!res.ok) throw new Error(String(res.status));
      setSave("saved");
    } catch {
      // keep the label honest ("повторю"): mark unsent and try again shortly
      lastSent.current = "";
      setSave("error");
      setTimeout(() => persistRef.current(), 5000);
    }
  }, [patientId, encounterId]);
  const persistRef = useRef(persist);
  persistRef.current = persist;

  useEffect(() => {
    if (JSON.stringify({ fields, ws }) === lastSent.current) return;
    setSave("dirty");
    const t = setTimeout(persist, 1200);
    return () => clearTimeout(t);
  }, [fields, ws, persist]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (save === "dirty" || save === "saving" || save === "error") e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [save]);

  // a PHQ-9 taken at the visit answers its own item-9 flag
  useEffect(() => {
    const add = visitAnsweredFlags(overview.flags, ws);
    if (Object.keys(add).length) setWs((w) => ({ ...w, flagAcks: { ...w.flagAcks, ...add } }));
  }, [overview.flags, ws]);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date().toISOString()), 30000);
    return () => clearInterval(t);
  }, []);

  // ── updates ─────────────────────────────────────────────────────────────
  const setField = (f: keyof VisitFields) => (e: React.ChangeEvent<HTMLTextAreaElement>) =>
    setFields((prev) => ({ ...prev, [f]: e.target.value }));
  // Leaving a section marks it ready by itself, so the doctor doesn't press a
  // button after every part of the talk. Only if the section was really looked
  // at: open for AUTO_READY_MS, or something in it was changed; clicking
  // through the list marks nothing. «Обзор» has nothing to fill in and counts
  // at once. «Флаги» never: each flag needs its own answer. A section the
  // doctor un-marked by hand stays un-marked until they mark it again.
  const entered = useRef({ at: Date.now(), snap: "" });
  const unmarked = useRef(new Set<VisitSectionId>());
  const contentSnap = () => {
    const { ready: _ready, flagAcks: _acks, ...rest } = latest.current.ws;
    return JSON.stringify({ fields: latest.current.fields, rest });
  };
  useEffect(() => {
    entered.current = { at: Date.now(), snap: contentSnap() };
    // only on section change: the snapshot is the section's starting point
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section]);
  const leaveSection = () => {
    if (section === "flags" || unmarked.current.has(section)) return;
    const looked =
      section === "overview" ||
      Date.now() - entered.current.at >= AUTO_READY_MS ||
      contentSnap() !== entered.current.snap;
    if (!looked) return;
    setWs((w) => (w.ready.includes(section) ? w : { ...w, ready: [...w.ready, section] }));
  };
  const goToSection = (id: VisitSectionId) => {
    if (id !== section) leaveSection();
    setSection(id);
  };
  const toggleReady = (id: VisitSectionId) => {
    if (ws.ready.includes(id)) unmarked.current.add(id);
    else unmarked.current.delete(id);
    setWs((w) => ({ ...w, ready: w.ready.includes(id) ? w.ready.filter((x) => x !== id) : [...w.ready, id] }));
  };
  const ackFlag = (key: string, a: FlagAck) =>
    setWs((w) => {
      const flagAcks = { ...w.flagAcks };
      if (flagAcks[key] === a) delete flagAcks[key];
      else flagAcks[key] = a;
      return { ...w, flagAcks };
    });
  const toggleChip = (groupId: string, option: string, multi?: boolean) =>
    setWs((w) => {
      const cur = w.statusChips[groupId] ?? [];
      const on = cur.includes(option);
      const next = multi ? (on ? cur.filter((x) => x !== option) : [...cur, option]) : on ? [] : [option];
      return { ...w, statusChips: { ...w.statusChips, [groupId]: next } };
    });
  const addNote = () => {
    const text = draft.trim();
    if (!text) return;
    const id = `n${Date.now().toString(36)}`;
    setWs((w) => ({ ...w, notes: [...w.notes, { id, at: new Date().toISOString(), text, to: [] }] }));
    setDraft("");
  };
  const toggleTarget = (noteId: string, t: NoteTarget) =>
    setWs((w) => ({
      ...w,
      notes: w.notes.map((n) => {
        if (n.id !== noteId) return n;
        const on = n.to.includes(t);
        let to = on ? n.to.filter((x) => x !== t) : [...n.to, t];
        if (!on && t === "draft") to = ["draft"];
        else if (!on) to = to.filter((x) => x !== "draft");
        return { ...n, to };
      }),
    }));
  const setScales = useCallback(
    (f: (s: ScaleWorkspace) => ScaleWorkspace) => setWs((w) => ({ ...w, scales: f(w.scales) })),
    [],
  );
  const setComplaints = useCallback(
    (f: (c: ComplaintsWorkspace) => ComplaintsWorkspace) => setWs((w) => ({ ...w, complaints: f(w.complaints) })),
    [],
  );
  const removeNote = (noteId: string) => setWs((w) => ({ ...w, notes: w.notes.filter((n) => n.id !== noteId) }));

  async function finish() {
    setFinishing(true);
    setError(null);
    const res = await fetch(`/api/patients/${patientId}/visits/${encounterId}/finish`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fields, workspace: ws }),
    });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      setError(d.error || "Не удалось завершить приём");
      setFinishing(false);
      return;
    }
    setSave("saved");
    router.push(`/dashboard/patients/${patientId}/encounters/${encounterId}?saved=1`);
  }

  async function abort() {
    if (!window.confirm("Прервать приём? Записанное в разделах и заметки будут удалены.")) return;
    setSave("saved");
    await fetch(`/api/patients/${patientId}/visits/${encounterId}`, { method: "DELETE" });
    router.push(`/dashboard/patients/${patientId}?focus=encounters`);
  }

  const protocol = composeFields(fields, ws, startedAt);
  const diagnoses = ws.diagnoses?.list ?? overview.diagnoses;
  const todayDate = parseDay(today)!;
  const tMeds = therapyMeds(overview);
  const therapyLines = therapyText(tMeds, ws.therapy, todayDate);
  const therapyIssue =
    tMeds
      .map((m) => ws.therapy.decisions[m.id] && decisionProblem(m, ws.therapy.decisions[m.id], todayDate) && m.name)
      .find(Boolean) || ws.therapy.newMeds.map((n) => newMedProblem(n) && (n.name || "новое назначение")).find(Boolean);
  const scaleLines = scaleProtocolLines(ws.scales, scaleBase);
  const unfiled = ws.notes.filter((n) => n.to.length === 0).length;
  const notReady = VISIT_SECTIONS.filter((s) => !readyOf(s.id)).map((s) => s.label);
  const elapsed = minutesSince(startedAt, now);
  const saveLabel = { saved: "Сохранено", dirty: "Есть изменения", saving: "Сохраняю…", error: "Не сохранилось, повторю" }[save];

  const sectionLabel = VISIT_SECTIONS.find((s) => s.id === section)!.label;

  return (
    <div className="visit">
      <header className="visit-head">
        <div className="visit-head-who">
          <Link href={`/dashboard/patients/${patientId}`} className="back-link">
            ← Карточка пациента
          </Link>
          <div className="visit-head-name">{props.patientName}</div>
          <div className="visit-muted">
            Режим приёма · {fmtDate(startedAt)} · {props.doctorName} · идёт {elapsed}
          </div>
        </div>
        <div className="visit-progress" aria-label={`Готово разделов: ${readyCount} из ${VISIT_SECTIONS.length}`}>
          <div className="visit-progress-bar">
            <div style={{ width: `${Math.round((readyCount / VISIT_SECTIONS.length) * 100)}%` }} />
          </div>
          <span>
            {readyCount} из {VISIT_SECTIONS.length}
          </span>
        </div>
        <span className={`visit-save visit-save-${save}`}>{saveLabel}</span>
        {screen === "sections" ? (
          <button type="button" className="visit-btn visit-btn-primary" onClick={() => {
              leaveSection();
              setScreen("assemble");
            }}>
            Собрать протокол
          </button>
        ) : (
          <button type="button" className="visit-btn" onClick={() => setScreen("sections")}>
            Вернуться к разделам
          </button>
        )}
        <button type="button" className="visit-btn visit-btn-danger" onClick={abort}>
          Прервать приём
        </button>
      </header>

      {screen === "sections" ? (
        <div className="visit-body">
          <nav className="visit-nav" aria-label="Разделы приёма">
            {VISIT_SECTIONS.map((s, i) => {
              const ready = readyOf(s.id);
              return (
                <button
                  key={s.id}
                  type="button"
                  className={`visit-tab${section === s.id ? " active" : ""}`}
                  aria-current={section === s.id ? "step" : undefined}
                  onClick={() => goToSection(s.id)}
                >
                  <span className={`visit-tab-mark${ready ? " ready" : ""}`}>{ready ? "✓" : i + 1}</span>
                  <span className="visit-tab-label">{s.label}</span>
                  {s.id === "flags" && flagsLeft > 0 && <span className="visit-tab-req">обязательно</span>}
                </button>
              );
            })}
          </nav>

          <section className="visit-main">
            <div className="visit-main-head">
              <h1>{sectionLabel}</h1>
              {section !== "flags" && (
                <div className="visit-ready">
                  {readyOf(section) ? (
                    <span className="visit-ready-mark">✓ Раздел готов</span>
                  ) : (
                    unmarked.current.has(section) || (
                      <span className="visit-ready-hint">Отметится сам, когда перейдёте к другому разделу</span>
                    )
                  )}
                  <button type="button" className="visit-btn" onClick={() => toggleReady(section)}>
                    {readyOf(section) ? "Снять отметку" : "Отметить готовым"}
                  </button>
                </div>
              )}
            </div>

            {section === "overview" && (
              <OverviewSection
                overview={overview}
                review={ws.plan.review}
                asked={ws.plan.asked}
                onReview={(id, v) =>
                  setWs((w) => {
                    const review = { ...w.plan.review };
                    if (review[id] === v) delete review[id];
                    else review[id] = v;
                    return { ...w, plan: { ...w.plan, review } };
                  })
                }
                onAsked={(id) =>
                  setWs((w) => ({
                    ...w,
                    plan: {
                      ...w.plan,
                      asked: w.plan.asked.includes(id) ? w.plan.asked.filter((x) => x !== id) : [...w.plan.asked, id],
                    },
                  }))
                }
              />
            )}

            {section === "flags" &&
              (overview.flags.length === 0 ? (
                <p className="visit-muted">Флагов триажа сейчас нет.</p>
              ) : (
                <>
                  <p className="visit-muted">Без отметки по каждому флагу приём не завершить. Отметка сохранится в карточке приёма.</p>
                  {overview.flags.map((f) => (
                    <div key={f.key} className="visit-flag">
                      <strong>{f.label}</strong>
                      {(["noted", "discussed"] as FlagAck[]).map((a) => (
                        <button
                          key={a}
                          type="button"
                          className={`visit-chip${ws.flagAcks[f.key] === a ? " on" : ""}`}
                          aria-pressed={ws.flagAcks[f.key] === a}
                          onClick={() => ackFlag(f.key, a)}
                        >
                          {a === "noted" ? "Учтено" : "Обсудили с пациентом"}
                        </button>
                      ))}
                      {f.grid && <DoseGridView grid={f.grid} />}
                    </div>
                  ))}
                </>
              ))}

            {section === "complaints" && (
              <VisitComplaints
                base={complaintBase}
                cw={ws.complaints}
                setCw={setComplaints}
                extra={fields.complaints}
                setExtra={(v) => setFields((prev) => ({ ...prev, complaints: v }))}
              />
            )}

            {section === "status" && (
              <>
                <p className="visit-muted">Нажмите на формулировки: из них соберётся абзац протокола.</p>
                {STATUS_CHIPS.map((g) => (
                  <div key={g.id} className="visit-chip-row">
                    <span className="visit-chip-row-label">{g.label}</span>
                    {g.options.map((o) => {
                      const on = (ws.statusChips[g.id] ?? []).includes(o);
                      return (
                        <button
                          key={o}
                          type="button"
                          className={`visit-chip${on ? " on" : ""}`}
                          aria-pressed={on}
                          onClick={() => toggleChip(g.id, o, g.multi)}
                        >
                          {o}
                        </button>
                      );
                    })}
                  </div>
                ))}
                {(ws.statusChips.suicide ?? []).some((x) => x !== "отрицает") && (
                  <div className="visit-alert">Отмечены суицидальные мысли: проверьте план безопасности пациента.</div>
                )}
                <div className="visit-preview">
                  <span className="visit-label">Получится в протоколе</span>
                  <p>{statusChipsText(ws.statusChips) || "Ничего не выбрано"}</p>
                </div>
                <label htmlFor="v-observations" className="visit-label">
                  Дополнительно
                </label>
                <textarea id="v-observations" className="visit-ta" rows={3} value={fields.observations} onChange={setField("observations")} />
              </>
            )}

            {section === "anamnesis" && (
              <>
                <VisitAnamnesis
                  base={props.anamnesis}
                  edit={ws.anamnesis}
                  setEdit={(blocks) =>
                    setWs((w) => ({ ...w, anamnesis: { base: w.anamnesis?.base ?? props.anamnesis ?? "", blocks } }))
                  }
                />
                <p className="visit-muted">При завершении приёма блоки сохранятся в анамнез пациента, а что изменилось попадёт в протокол.</p>
                <span className="visit-label">К этому приёму</span>
                <div className="anamnesis-blocks visit-anamnesis">
                  {fields.anamnesisUpdate.trim() && (
                    <section className="anamnesis-block">
                      <label htmlFor="v-anamnesis" className="anamnesis-heading">
                        Что нового
                      </label>
                      <GrowTextarea
                        id="v-anamnesis"
                        className="anamnesis-body visit-anamnesis-ta"
                        value={fields.anamnesisUpdate}
                        onChange={setField("anamnesisUpdate")}
                      />
                    </section>
                  )}
                  <section className="anamnesis-block">
                    <label htmlFor="v-somatic" className="anamnesis-heading">
                      СОМАТИКА И ПОБОЧНЫЕ ЭФФЕКТЫ
                    </label>
                    <GrowTextarea
                      id="v-somatic"
                      className="anamnesis-body visit-anamnesis-ta"
                      value={fields.somatic}
                      placeholder="Только в протокол приёма"
                      onChange={setField("somatic")}
                    />
                  </section>
                  <section className="anamnesis-block">
                    <label htmlFor="v-resources" className="anamnesis-heading">
                      РЕСУРСЫ И ЦЕЛИ
                    </label>
                    <GrowTextarea
                      id="v-resources"
                      className="anamnesis-body visit-anamnesis-ta"
                      value={fields.resources}
                      placeholder="Что помогает, чего хочет пациент. Сохранится и в карточке, с датой"
                      onChange={setField("resources")}
                    />
                  </section>
                </div>
              </>
            )}

            {section === "scales" && (
              <>
                <VisitScales patientId={patientId} encounterId={encounterId} base={scaleBase} sc={ws.scales} setSc={setScales} />
                <div className="visit-dx-edit">
                  <span className="visit-label">Диагноз</span>
                  <DiagnosisEditor
                    value={diagnoses}
                    onChange={(list) => setWs((w) => ({ ...w, diagnoses: { base: w.diagnoses?.base ?? overview.diagnoses, list } }))}
                  />
                  <p className="visit-muted">Относится к анамнезу: при завершении приёма сохранится в карточке пациента.</p>
                </div>
              </>
            )}

            {section === "assessment" && (
              <>
                {diagnoses.length > 0 && (
                  <div className="visit-diag">
                    {diagnoses.map((d) => (
                      <div key={d.code}>
                        <span className="visit-code">{d.code}</span> {d.name}
                      </div>
                    ))}
                  </div>
                )}
                <label htmlFor="v-assessment" className="visit-label">
                  Оценка
                </label>
                <textarea id="v-assessment" className="visit-ta" rows={5} value={fields.assessment} onChange={setField("assessment")} />
                <VisitTherapy
                  overview={overview}
                  th={ws.therapy}
                  setTh={(f) => setWs((w) => ({ ...w, therapy: f(w.therapy) }))}
                  today={today}
                  stopped={props.stoppedMeds}
                />
              </>
            )}

            {section === "plan" && (
              <>
                <div className="visit-next">
                  <label htmlFor="v-next" className="visit-label">
                    Следующий приём
                  </label>
                  <input
                    id="v-next"
                    type="date"
                    min={todayIso()}
                    value={ws.nextDate ?? ""}
                    onChange={(e) => setWs((w) => ({ ...w, nextDate: e.target.value || null }))}
                  />
                  <span className="visit-muted">при завершении создастся запланированный приём, пациенту придёт напоминание накануне</span>
                </div>
                <VisitPlan overview={overview} ws={ws} setWs={setWs} today={today} startedAt={startedAt} />
                <label htmlFor="v-plan" className="visit-label">
                  Комментарий к плану (по желанию)
                </label>
                <textarea id="v-plan" className="visit-ta" rows={2} value={fields.plan} onChange={setField("plan")} />
              </>
            )}
          </section>

          <aside className="visit-side">
            <div className="visit-card">
              <div className="visit-card-head">
                <strong>Заметки по ходу беседы</strong>
                <span className="visit-muted">{ws.notes.length || ""}</span>
              </div>
              <form
                className="visit-note-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  addNote();
                }}
              >
                <input
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder="Коротко, разложим потом"
                  aria-label="Новая заметка"
                  maxLength={500}
                />
                <button type="submit" className="visit-btn visit-btn-primary" aria-label="Добавить заметку">
                  +
                </button>
              </form>
              <ul className="visit-notes">
                {[...ws.notes].reverse().map((n) => (
                  <li key={n.id}>
                    <span className="visit-muted">{minutesSince(startedAt, n.at)}</span> {n.text}
                  </li>
                ))}
              </ul>
            </div>
            {prevVisit && (
              <div className="visit-card">
                <strong>Прошлый приём · {fmtDate(prevVisit.date)}</strong>
                {prevVisit.assessment && (
                  <p className="visit-clip">
                    <span className="visit-muted">Оценка:</span> {prevVisit.assessment}
                  </p>
                )}
                {prevVisit.plan && (
                  <p className="visit-clip">
                    <span className="visit-muted">План:</span> {prevVisit.plan}
                  </p>
                )}
                <Link href={`/dashboard/patients/${patientId}/encounters/${prevVisit.id}`} target="_blank">
                  Открыть полностью
                </Link>
              </div>
            )}
          </aside>
        </div>
      ) : (
        <div className="visit-body">
          <section className="visit-main visit-assemble-notes">
            <h1>Разложите заметки</h1>
            <p className="visit-muted">
              Одну заметку можно отправить в несколько разделов. {unfiled ? `Не разложено: ${unfiled}.` : "Все заметки разложены."}
            </p>
            {ws.notes.length === 0 && <p className="visit-muted">Заметок по ходу беседы нет.</p>}
            {ws.notes.map((n) => (
              <div key={n.id} className={`visit-note-card${n.to.length ? "" : " unfiled"}`}>
                <div className="visit-note-card-head">
                  <span>
                    <span className="visit-muted">{minutesSince(startedAt, n.at)}</span> {n.text}
                  </span>
                  <button type="button" className="link-btn danger" onClick={() => removeNote(n.id)}>
                    Удалить
                  </button>
                </div>
                {NOTE_TARGET_GROUPS.map((g) => (
                  <div key={g.label} className="visit-chip-row">
                    <span className="visit-target-group">{g.label}</span>
                    {g.targets.map((t) => (
                      <button
                        key={t}
                        type="button"
                        className={`visit-chip small${n.to.includes(t) ? " on" : ""}`}
                        aria-pressed={n.to.includes(t)}
                        onClick={() => toggleTarget(n.id, t)}
                      >
                        {NOTE_TARGET_LABEL[t]}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            ))}
          </section>
          <section className="visit-main">
            <h1>Протокол приёма</h1>
            {VISIT_FIELDS.map((f) => (
              <div key={f}>
                <div className="visit-proto-row">
                  <span className="visit-label">{VISIT_FIELD_LABEL[f]}</span>
                  {protocol[f] ? <p>{protocol[f]}</p> : <p className="visit-muted">Пусто</p>}
                </div>
                {f === "resources" && (
                  <div className="visit-proto-row">
                    <span className="visit-label">Шкалы</span>
                    {scaleLines.length ? <p className="visit-pre">{scaleLines.join("\n")}</p> : <p className="visit-muted">Не проводились</p>}
                  </div>
                )}
                {f === "assessment" && (
                  <div className="visit-proto-row">
                    <span className="visit-label">Терапия</span>
                    {therapyLines ? <p className="visit-pre">{therapyLines}</p> : <p className="visit-muted">Без решений</p>}
                  </div>
                )}
              </div>
            ))}
            <div className="visit-proto-row">
              <span className="visit-label">Следующий приём</span>
              <p>{ws.nextDate ? fmtDate(ws.nextDate) : <span className="visit-muted">не назначен</span>}</p>
            </div>
            <div className="visit-finish">
              <span className={flagsLeft || therapyIssue ? "visit-error" : "visit-muted"}>
                {flagsLeft
                  ? `Отметьте флаги (${flagsLeft}), чтобы завершить приём`
                  : therapyIssue
                    ? `Терапия: решение по «${therapyIssue}» не дозаполнено`
                    : notReady.length
                    ? `Не отмечены готовыми: ${notReady.join(", ")}`
                    : "Все разделы готовы"}
              </span>
              <button
                type="button"
                className="visit-btn visit-btn-primary"
                disabled={finishing || flagsLeft > 0 || !!therapyIssue}
                onClick={finish}
              >
                {finishing ? "Сохраняю…" : "Завершить и сохранить"}
              </button>
            </div>
            {error && <p className="visit-error">{error}</p>}
          </section>
        </div>
      )}
    </div>
  );
}

function OverviewSection({
  overview,
  review,
  asked,
  onReview,
  onAsked,
}: {
  overview: VisitOverview;
  review: Record<string, PlanReview>;
  asked: string[];
  onReview: (id: string, v: PlanReview) => void;
  onAsked: (id: string) => void;
}) {
  const was = (v: number | null, f: (x: number | null) => string) => (v === null ? "раньше нет данных" : `было ${f(v)}`);
  const prevPlan = (overview.prevPlan ?? []).filter((p) => p.kind !== "next");
  const asks = (overview.prevPlan ?? []).filter((p) => p.kind === "next");
  return (
    <>
      {prevPlan.length > 0 && (
        <div className="visit-card visit-prevplan">
          <span className="visit-label">Выполнение плана с {fmtDate(overview.periodFrom)}</span>
          {prevPlan.map((p) => {
            const verdict = review[p.id] ?? (p.ok === null ? null : p.ok ? "done" : "not_done");
            return (
              <div key={p.id} className="visit-prevplan-row">
                <span className={`visit-prevplan-mark${verdict === "done" ? " ok" : verdict === "not_done" ? " bad" : ""}`}>
                  {verdict === "done" ? "✓" : verdict === "not_done" ? "!" : "?"}
                </span>
                <span className="visit-plan-title">
                  {p.title}
                  {p.who === "doctor" && <span className="visit-muted"> · задача врачу</span>}
                </span>
                {p.result && <span className="visit-muted">{p.result}</span>}
                {p.ok === null && (
                  <span className="visit-chip-row">
                    {(["done", "not_done"] as PlanReview[]).map((v) => (
                      <button
                        key={v}
                        type="button"
                        className={`visit-chip small${review[p.id] === v ? " on" : ""}`}
                        aria-pressed={review[p.id] === v}
                        onClick={() => onReview(p.id, v)}
                      >
                        {v === "done" ? "Сделано" : "Не сделано"}
                      </button>
                    ))}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}
      {asks.length > 0 && (
        <div className="visit-card visit-prevplan">
          <span className="visit-label">Просили спросить на этом приёме</span>
          {asks.map((p) => (
            <label key={p.id} className="visit-check">
              <input type="checkbox" checked={asked.includes(p.id)} onChange={() => onAsked(p.id)} />
              {p.title}
            </label>
          ))}
        </div>
      )}
      <p className="visit-muted">
        {overview.sinceLastVisit ? `С прошлого приёма ${fmtDate(overview.periodFrom)}` : "За последние 30 дней"} прошло{" "}
        {overview.days} дн. Эти данные сохранятся в карточке приёма такими, какими вы их видели.
      </p>
      <div className="visit-tiles">
        <VisitMoodTiles overview={overview} />
        <div className="visit-tile">
          <span className="visit-label">Сон, среднее</span>
          <strong>{overview.sleep.value === null ? "нет данных" : `${fmtNum(overview.sleep.value)} ч`}</strong>
          <span className="visit-muted">{was(overview.sleep.prev, (v) => `${fmtNum(v)} ч`)}</span>
        </div>
      </div>
      {!overview.moodDays?.strip && overview.weeklyMood.some((v) => v !== null) && (
        <div>
          <span className="visit-label">Настроение по неделям</span>
          <div className="visit-bars" role="img" aria-label="Среднее настроение по неделям">
            {overview.weeklyMood.map((v, i) => (
              <div
                key={i}
                className={`visit-bar${v !== null && v < 0 ? " low" : ""}`}
                style={{ height: v === null ? 2 : `${Math.max(4, ((v + 2) / 4) * 100)}%` }}
                title={v === null ? "нет данных" : fmtMood(v)}
              />
            ))}
          </div>
          <div className="visit-bars-axis visit-muted">
            <span>{fmtDate(overview.periodFrom)}</span>
            <span>{fmtDate(overview.periodTo)}</span>
          </div>
        </div>
      )}
      {overview.meds.length > 0 && (
        <div>
          <span className="visit-label">Приём препаратов за период</span>
          <ul className="visit-meds">
            {overview.meds.map((m) => (
              <li key={m.name + m.dosage}>
                <strong>{m.name}</strong> {m.dosage}:{" "}
                {m.takenPct === null ? (
                  <span className="visit-muted">нет отметок</span>
                ) : (
                  <>
                    {m.takenPct}% принято
                    {m.skipped > 0 && `, пропущено ${m.skipped}`}
                    {m.answeredPct !== null && m.answeredPct < 70 && (
                      <span className="visit-muted"> (отвечено только на {m.answeredPct}% напоминаний)</span>
                    )}
                  </>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
