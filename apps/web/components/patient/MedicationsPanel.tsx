"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { miniAppAuthHeaders, withDevTelegramIdParam } from "@/lib/miniappClient";
import { usePatientBasePath } from "@/lib/patientPortal";
import { SIDE_EFFECT_TAGS, tagsToLabels } from "@/lib/medication";
import BackLink from "@/components/miniapp/BackLink";
import TodayDoses from "./TodayDoses";
import DrugFields from "@/components/DrugFields";
import DoseScheduleFields, {
  EMPTY_SCHEDULE,
  scheduleBody,
  scheduleError,
  type DoseSchedule,
} from "@/components/DoseScheduleFields";
import { medScheduleLabel, readSteps, titrationLabel, dateOnly } from "@tishacare/db/client";

interface Report {
  id: string;
  date: string;
  tolerability: number | null;
  perceivedBenefit: number | null;
  sideEffects: string | null;
  sideEffectTags: string | null;
  note: string | null;
}
interface Medication {
  id: string;
  name: string;
  dosage: string;
  frequency: number;
  form: string;
  intervalDays: number | null;
  nextDoseOn: string | null;
  titrationSteps: unknown;
  status: string;
  reason: string | null;
  startedAt: string;
  endedAt: string | null;
  reports: Report[];
  // Effective intake times ("HH:MM"): the patient's own, else frequency defaults.
  times: string[];
  customTimes: boolean;
}

const d = (iso: string) => new Date(iso).toLocaleDateString("ru-RU");

function ScalePick({ value, onChange }: { value: number | null; onChange: (n: number) => void }) {
  return (
    <div className="miniapp-word-grid" style={{ margin: "6px 0" }}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          className={`miniapp-word-chip ${value === n ? "active" : ""}`}
          onClick={() => onChange(n)}
        >
          {n}
        </button>
      ))}
    </div>
  );
}

export default function MedicationsPanel() {
  const base = usePatientBasePath();
  const [meds, setMeds] = useState<Medication[] | null>(null);
  // When a doctor is connected they own the list — the patient can record
  // tolerability but not add / stop / delete courses.
  const [managedByDoctor, setManagedByDoctor] = useState(false);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [dosage, setDosage] = useState("");
  const [schedule, setSchedule] = useState<DoseSchedule>(EMPTY_SCHEDULE);
  const [dateFor, setDateFor] = useState<string | null>(null);
  const [draftDate, setDraftDate] = useState("");
  const [reportFor, setReportFor] = useState<string | null>(null);
  const [tolerability, setTolerability] = useState<number | null>(null);
  const [benefit, setBenefit] = useState<number | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  const [sideText, setSideText] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [reminderOn, setReminderOn] = useState<boolean | null>(null);
  const [discreet, setDiscreet] = useState(true);
  const [timesFor, setTimesFor] = useState<string | null>(null);
  const [draftTimes, setDraftTimes] = useState<string[]>([]);

  function load() {
    fetch("/api/miniapp/medications", { headers: miniAppAuthHeaders() })
      .then((r) => r.json())
      .then((data) => {
        setMeds(data.medications ?? []);
        setManagedByDoctor(!!data.managedByDoctor);
      })
      .catch(() => setMeds([]));
  }
  useEffect(load, []);

  useEffect(() => {
    fetch("/api/miniapp/med-reminders", { headers: miniAppAuthHeaders() })
      .then((r) => r.json())
      .then((d) => {
        setReminderOn(!!d.enabled);
        setDiscreet(d.discreet !== false);
      })
      .catch(() => setReminderOn(false));
  }, []);

  async function saveReminder(patch: { enabled?: boolean; discreet?: boolean }) {
    // The device's timezone rides along, so intake times are in the patient's
    // local time even if they travel.
    let timezone: string | undefined;
    try {
      timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch {}
    const res = await fetch("/api/miniapp/med-reminders", {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...miniAppAuthHeaders() },
      body: JSON.stringify({ ...patch, timezone }),
    });
    return res.ok;
  }

  async function toggleReminder(next: boolean) {
    setReminderOn(next);
    if (!(await saveReminder({ enabled: next }))) setReminderOn(!next);
  }

  async function toggleDiscreet(next: boolean) {
    setDiscreet(next);
    if (!(await saveReminder({ discreet: next }))) setDiscreet(!next);
  }

  function editTimes(m: Medication) {
    setTimesFor(timesFor === m.id ? null : m.id);
    setDraftTimes(m.times);
  }

  async function saveTimes(id: string, times: string[]) {
    if (await api(`/api/miniapp/medications/${id}/times`, { times }, "PUT")) {
      setTimesFor(null);
      load();
    }
  }

  async function api(path: string, body?: unknown, method = "POST") {
    setError(null);
    const res = await fetch(path, {
      method,
      headers: { "Content-Type": "application/json", ...miniAppAuthHeaders() },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error || "Не удалось выполнить");
      return false;
    }
    return true;
  }

  async function addMedication() {
    if (!name.trim() || !dosage.trim()) {
      setError("Заполните название и дозировку");
      return;
    }
    const schedErr = scheduleError(schedule);
    if (schedErr) {
      setError(schedErr);
      return;
    }
    if (await api("/api/miniapp/medications", { name, dosage, ...scheduleBody(schedule) })) {
      setName("");
      setDosage("");
      setSchedule(EMPTY_SCHEDULE);
      setAdding(false);
      load();
    }
  }

  function resetReport() {
    setReportFor(null);
    setTolerability(null);
    setBenefit(null);
    setTags([]);
    setSideText("");
    setNote("");
  }

  async function submitReport(id: string) {
    if (
      await api(`/api/miniapp/medications/${id}/reports`, {
        tolerability,
        perceivedBenefit: benefit,
        sideEffectTags: tags,
        sideEffects: sideText,
        note,
      })
    ) {
      resetReport();
      load();
    }
  }

  const active = (meds ?? []).filter((m) => m.status === "active");
  const inactive = (meds ?? []).filter((m) => m.status !== "active");

  function medRow(m: Medication) {
    const last = m.reports[0];
    return (
      <li key={m.id}>
        <div>
          <strong>{m.name}</strong>, {m.dosage}, {medScheduleLabel(m)}
        </div>
        {m.status === "active" &&
          (() => {
            const steps = readSteps(m.titrationSteps);
            if (!steps) return null;
            const t = new Date();
            return (
              <div className="hint">
                Доза по шагам: {titrationLabel(steps, dateOnly(t.getFullYear(), t.getMonth() + 1, t.getDate()))}
              </div>
            );
          })()}
        <div className="hint">
          с {d(m.startedAt)}
          {m.endedAt && ` по ${d(m.endedAt)}`}
          {m.reason && ` · ${m.reason}`}
        </div>
        {m.status === "active" && m.form === "depot" && (
          <div className="hint">
            Следующий укол{" "}
            {m.nextDoseOn ? new Date(m.nextDoseOn).toLocaleDateString("ru-RU", { timeZone: "UTC" }) : "не указан"}{" "}
            <button
              className="link-btn"
              onClick={() => {
                setDateFor(dateFor === m.id ? null : m.id);
                setDraftDate(m.nextDoseOn ? m.nextDoseOn.slice(0, 10) : "");
              }}
            >
              {dateFor === m.id ? "Свернуть" : "Изменить дату"}
            </button>
          </div>
        )}
        {dateFor === m.id && (
          <div style={{ display: "flex", gap: 8, alignItems: "center", margin: "6px 0 8px" }}>
            <input type="date" value={draftDate} onChange={(e) => setDraftDate(e.target.value)} />
            <button
              className="btn-primary btn-inline"
              onClick={async () => {
                if (await api(`/api/miniapp/medications/${m.id}/next-dose`, { date: draftDate }, "PUT")) {
                  setDateFor(null);
                  load();
                }
              }}
            >
              Сохранить
            </button>
          </div>
        )}
        {m.status === "active" && m.form !== "depot" && (
          <div className="hint">
            Приём в {m.times.join(", ")}{" "}
            <button className="link-btn" onClick={() => editTimes(m)}>
              {timesFor === m.id ? "Свернуть" : "Изменить время"}
            </button>
          </div>
        )}
        {timesFor === m.id && (
          <div style={{ margin: "6px 0 8px" }}>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              {draftTimes.map((t, i) => (
                <span key={i} style={{ display: "inline-flex", gap: 4, alignItems: "center" }}>
                  <input
                    type="time"
                    value={t}
                    onChange={(e) =>
                      setDraftTimes((prev) => prev.map((x, j) => (j === i ? e.target.value : x)))
                    }
                    style={{ width: 110 }}
                  />
                  {draftTimes.length > 1 && (
                    <button
                      className="link-btn"
                      aria-label="Убрать время"
                      onClick={() => setDraftTimes((prev) => prev.filter((_, j) => j !== i))}
                    >
                      ✕
                    </button>
                  )}
                </span>
              ))}
              {draftTimes.length < 6 && (
                <button className="link-btn" onClick={() => setDraftTimes((prev) => [...prev, "12:00"])}>
                  + время
                </button>
              )}
            </div>
            <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
              <button
                className="btn-primary btn-inline"
                onClick={() => saveTimes(m.id, draftTimes.filter(Boolean))}
              >
                Сохранить
              </button>
              {m.customTimes && (
                <button className="link-btn" onClick={() => saveTimes(m.id, [])}>
                  По умолчанию
                </button>
              )}
            </div>
          </div>
        )}
        {last && (
          <div className="hint">
            Переносимость {last.tolerability ?? "?"}/5, польза {last.perceivedBenefit ?? "?"}/5
            {tagsToLabels(last.sideEffectTags).length > 0 && ` · ${tagsToLabels(last.sideEffectTags).join(", ")}`}
          </div>
        )}
        <div className="care-link-actions">
          {m.status === "active" && (
            <button className="link-btn" onClick={() => setReportFor(reportFor === m.id ? null : m.id)}>
              Отметить переносимость
            </button>
          )}
          {!managedByDoctor && m.status === "active" && (
            <button
              className="link-btn danger"
              onClick={async () => {
                if (await api(`/api/miniapp/medications/${m.id}`, { status: "stopped" }, "PATCH")) load();
              }}
            >
              Остановить
            </button>
          )}
          {!managedByDoctor && m.status !== "active" && (
            <button
              className="link-btn"
              onClick={async () => {
                if (await api(`/api/miniapp/medications/${m.id}`, { status: "active" }, "PATCH")) load();
              }}
            >
              Возобновить
            </button>
          )}
        </div>

        {reportFor === m.id && (
          <div style={{ marginTop: 8 }}>
            <div className="field">
              <label>Как переносится? (1 = плохо, 5 = отлично)</label>
              <ScalePick value={tolerability} onChange={setTolerability} />
            </div>
            <div className="field">
              <label>Помогает? (1 = нет, 5 = сильно)</label>
              <ScalePick value={benefit} onChange={setBenefit} />
            </div>
            <div className="field">
              <label>Побочные эффекты</label>
              <div className="miniapp-word-grid">
                {SIDE_EFFECT_TAGS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className={`miniapp-word-chip ${tags.includes(t.id) ? "active" : ""}`}
                    onClick={() =>
                      setTags((prev) => (prev.includes(t.id) ? prev.filter((x) => x !== t.id) : [...prev, t.id]))
                    }
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <textarea
                rows={2}
                placeholder="Опишите подробнее, если нужно"
                value={sideText}
                onChange={(e) => setSideText(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Заметка</label>
              <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button className="btn-primary btn-inline" onClick={() => submitReport(m.id)}>
                Сохранить
              </button>
              <button className="link-btn" onClick={resetReport}>
                Отмена
              </button>
            </div>
          </div>
        )}
      </li>
    );
  }

  return (
    <div>
      <BackLink />
      {/* Wide screen: today's doses next to the list (globals.css, .meds-layout). */}
      <div className="meds-layout">
        <TodayDoses />
        <div className="meds-layout__side">
          <div className="miniapp-card">
            <h1>Медикаменты</h1>
            {managedByDoctor && (
              <p className="hint" style={{ marginTop: 0 }}>
                Список препаратов ведёт ваш врач. Вы можете отмечать переносимость по каждому.
              </p>
            )}
            {meds === null ? (
              <p className="empty">Загрузка...</p>
            ) : active.length === 0 && inactive.length === 0 ? (
              <p className="empty">
                {managedByDoctor
                  ? "Врач пока не добавил препараты."
                  : "У вас пока нет сохранённых медикаментов."}
              </p>
            ) : (
              <>
                {active.length > 0 && <ul className="care-link-list">{active.map(medRow)}</ul>}
                {inactive.length > 0 && (
                  <details className="stopped-meds">
                    <summary>Отменённые ({inactive.length})</summary>
                    <ul className="care-link-list">{inactive.map(medRow)}</ul>
                  </details>
                )}
              </>
            )}
            {error && <p className="error-text">{error}</p>}

            {managedByDoctor ? null : adding ? (
              <div style={{ marginTop: 16 }}>
                <p className="hint" style={{ marginTop: 0 }}>
                  Добавляйте препараты, которые уже принимаете. Если вас наблюдает врач, лучше
                  подключить его в{" "}
                  <Link href={withDevTelegramIdParam(`${base}/care`)}>«Мои врачи и близкие»</Link>, тогда
                  назначения и контроль переносимости ведёт он.
                </p>
                <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-start" }}>
                  <DrugFields name={name} dosage={dosage} onName={setName} onDosage={setDosage} />
                </div>
                <DoseScheduleFields drugName={name} value={schedule} onChange={setSchedule} />
                <div style={{ display: "flex", gap: 8 }}>
                  <button className="btn-primary btn-inline" onClick={addMedication}>
                    Сохранить
                  </button>
                  <button className="link-btn" onClick={() => setAdding(false)}>
                    Отмена
                  </button>
                </div>
              </div>
            ) : (
              <button className="btn-primary btn-inline" style={{ marginTop: 16 }} onClick={() => setAdding(true)}>
                + Добавить
              </button>
            )}

            {!managedByDoctor && meds !== null && meds.length > 0 && !adding && (
              <p className="hint">
                Список ведёте вы.{" "}
                <Link href={withDevTelegramIdParam(`${base}/care`)}>Подключить врача</Link>, чтобы
                назначения вёл он.
              </p>
            )}
          </div>

          <div className="miniapp-card" style={{ marginTop: 16 }}>
            <h2>Напоминание о приёме</h2>
            <label className="med-reminder-toggle">
              <input
                type="checkbox"
                checked={!!reminderOn}
                disabled={reminderOn === null}
                onChange={(e) => toggleReminder(e.target.checked)}
              />
              <span>Напоминать в боте во время приёма</span>
            </label>
            {reminderOn && (
              <label className="med-reminder-toggle" style={{ marginTop: 8 }}>
                <input type="checkbox" checked={discreet} onChange={(e) => toggleDiscreet(e.target.checked)} />
                <span>Не показывать названия препаратов в уведомлении</span>
              </label>
            )}
            <p className="hint" style={{ marginTop: 6 }}>
              Бот напишет в указанное у препарата время. Отметить приём можно прямо в сообщении, одной
              кнопкой. Про уколы бот напомнит накануне вечером и спросит в день укола. Уведомление видно на заблокированном экране, поэтому по умолчанию названия
              скрыты.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
