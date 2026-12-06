"use client";

import { findRefDrug, stepsFromTemplate, parseDay, MAX_TITRATION_STEPS } from "@tishacare/db/client";

export interface StepDraft {
  from: string;
  dosage: string;
  /** as typed */
  frequency: string;
}

const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** Client check; an error text or null. */
export function stepsError(steps: StepDraft[] | null): string | null {
  if (!steps) return null;
  if (steps.length < 2) return "Титрация: нужно хотя бы два шага";
  let prev = "";
  for (const [i, s] of steps.entries()) {
    if (!parseDay(s.from)) return `Титрация, шаг ${i + 1}: укажите дату`;
    if (!s.dosage.trim()) return `Титрация, шаг ${i + 1}: укажите дозу`;
    const f = Number(s.frequency);
    if (!Number.isInteger(f) || f < 1 || f > 6) return `Титрация, шаг ${i + 1}: раз в день от 1 до 6`;
    if (prev && s.from <= prev) return "Титрация: даты шагов должны идти по возрастанию";
    prev = s.from;
  }
  return null;
}

export function stepsBody(steps: StepDraft[] | null) {
  return steps
    ? { titration: steps.map((s) => ({ from: s.from, dosage: s.dosage.trim(), frequency: Number(s.frequency) })) }
    : {};
}

// Dose steps for a tablet course: "from <date> take <dose> N times a day". The
// prescriber writes the plan (a reference template only fills the rows in);
// the app switches to each step on its date and warns the patient the evening
// before.
export default function TitrationFields({
  drugName,
  value,
  onChange,
}: {
  drugName: string;
  value: StepDraft[] | null;
  onChange: (v: StepDraft[] | null) => void;
}) {
  const templates = findRefDrug(drugName)?.drug.titration ?? [];

  function enable(on: boolean) {
    if (!on) return onChange(null);
    const start = todayKey();
    onChange([
      { from: start, dosage: "", frequency: "1" },
      { from: "", dosage: "", frequency: "1" },
    ]);
  }

  function applyTemplate(i: number) {
    const start = parseDay(value?.[0]?.from) ?? parseDay(todayKey())!;
    onChange(
      stepsFromTemplate(templates[i], start).map((s) => ({ ...s, frequency: String(s.frequency) }))
    );
  }

  const set = (i: number, patch: Partial<StepDraft>) =>
    onChange(value!.map((s, j) => (j === i ? { ...s, ...patch } : s)));

  return (
    <div className="titration-fields">
      <label className="titration-toggle">
        <input type="checkbox" checked={value != null} onChange={(e) => enable(e.target.checked)} /> Повышать
        дозу по шагам (титрация)
      </label>
      {value && (
        <>
          {templates.length > 0 && (
            <div className="titration-templates">
              {templates.map((t, i) => (
                <button key={i} type="button" className="link-btn" onClick={() => applyTemplate(i)}>
                  Подставить схему: {t.label}
                </button>
              ))}
              <span className="hint">Схема только заполняет шаги, проверьте их. Начало берётся из даты первого шага.</span>
            </div>
          )}
          <table className="titration-table">
            <thead>
              <tr>
                <th>С даты</th>
                <th>Доза</th>
                <th>Раз в день</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {value.map((s, i) => (
                <tr key={i}>
                  <td>
                    <input type="date" value={s.from} onChange={(e) => set(i, { from: e.target.value })} />
                  </td>
                  <td>
                    <input value={s.dosage} placeholder="25 мг" onChange={(e) => set(i, { dosage: e.target.value })} />
                  </td>
                  <td>
                    <input
                      type="number"
                      min={1}
                      max={6}
                      value={s.frequency}
                      onChange={(e) => set(i, { frequency: e.target.value })}
                    />
                  </td>
                  <td>
                    {value.length > 2 && (
                      <button
                        type="button"
                        className="link-btn danger"
                        aria-label="Убрать шаг"
                        onClick={() => onChange(value.filter((_, j) => j !== i))}
                      >
                        ✕
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {value.length < MAX_TITRATION_STEPS && (
            <button
              type="button"
              className="link-btn"
              onClick={() => onChange([...value, { from: "", dosage: "", frequency: value.at(-1)?.frequency ?? "1" }])}
            >
              + Шаг
            </button>
          )}
          <p className="hint" style={{ margin: "4px 0 0" }}>
            Доза и частота курса берутся из шага, который действует сегодня. Накануне нового шага пациент получит
            сообщение, а в напоминаниях до 4 недель после последнего шага есть кнопка «Появилась сыпь».
          </p>
        </>
      )}
    </div>
  );
}
