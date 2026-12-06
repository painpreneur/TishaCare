"use client";

import { useEffect, useRef } from "react";
import { DEPOT_INTERVALS, findRefDrug } from "@tishacare/db/client";

export interface DoseSchedule {
  form: "oral" | "depot";
  /** oral: times a day, as typed */
  frequency: string;
  /** depot: days between injections */
  intervalDays: number;
  /** depot: "YYYY-MM-DD" */
  nextDoseOn: string;
}

export const EMPTY_SCHEDULE: DoseSchedule = { form: "oral", frequency: "", intervalDays: 28, nextDoseOn: "" };

/** Client-side check; returns an error text or null. */
export function scheduleError(s: DoseSchedule): string | null {
  if (s.form === "depot") return s.nextDoseOn ? null : "Укажите дату следующего укола";
  const f = Number(s.frequency);
  return Number.isInteger(f) && f > 0 ? null : "Укажите, сколько раз в день";
}

/** Request body fields for the medication POST APIs. */
export function scheduleBody(s: DoseSchedule) {
  return s.form === "depot"
    ? { form: "depot", frequency: 1, intervalDays: s.intervalDays, nextDoseOn: s.nextDoseOn }
    : { form: "oral", frequency: Number(s.frequency) };
}

// "Таблетки N раз в день" or "укол-депо every N weeks, next on <date>". Picking
// a long-acting drug from the reference switches to depot with its usual
// interval (a default the prescriber can change).
export default function DoseScheduleFields({
  drugName,
  value,
  onChange,
}: {
  drugName: string;
  value: DoseSchedule;
  onChange: (v: DoseSchedule) => void;
}) {
  // Skip the first run: an edit form opens with the course's saved schedule,
  // which must not be overwritten by the reference default.
  const mounted = useRef(false);
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    const ref = findRefDrug(drugName)?.drug;
    if (ref?.depotIntervalDays) {
      onChange({ ...value, form: "depot", intervalDays: ref.depotIntervalDays });
    } else if (ref && value.form === "depot") {
      onChange({ ...value, form: "oral" });
    }
    // only when the picked drug changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drugName]);

  const set = (patch: Partial<DoseSchedule>) => onChange({ ...value, ...patch });

  return (
    <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-start" }}>
      <div className="field" style={{ flex: "0 0 auto" }}>
        <label>Форма</label>
        <div className="miniapp-word-grid" style={{ margin: 0 }}>
          <button
            type="button"
            className={`miniapp-word-chip ${value.form === "oral" ? "active" : ""}`}
            onClick={() => set({ form: "oral" })}
          >
            Таблетки
          </button>
          <button
            type="button"
            className={`miniapp-word-chip ${value.form === "depot" ? "active" : ""}`}
            onClick={() => set({ form: "depot" })}
          >
            Укол-депо
          </button>
        </div>
      </div>
      {value.form === "oral" ? (
        <div className="field" style={{ flex: "0 0 100px" }}>
          <label>Раз в день</label>
          <input
            type="number"
            min={1}
            value={value.frequency}
            onChange={(e) => set({ frequency: e.target.value })}
            placeholder="2"
          />
        </div>
      ) : (
        <>
          <div className="field" style={{ flex: "0 0 170px" }}>
            <label>Как часто</label>
            <select value={value.intervalDays} onChange={(e) => set({ intervalDays: Number(e.target.value) })}>
              {DEPOT_INTERVALS.map((i) => (
                <option key={i.days} value={i.days}>
                  {i.label}
                </option>
              ))}
            </select>
          </div>
          <div className="field" style={{ flex: "0 0 160px" }}>
            <label>Следующий укол</label>
            <input type="date" value={value.nextDoseOn} onChange={(e) => set({ nextDoseOn: e.target.value })} />
          </div>
        </>
      )}
    </div>
  );
}
