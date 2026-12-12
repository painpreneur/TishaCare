"use client";

// Hours slept as a big readout with − / + in 0.5 h steps, plus a range slider
// and «Не помню». Value is a string: "" = untouched, SLEEP_UNKNOWN = the
// patient said they don't remember; both save as null (a gap on the chart),
// never as whatever number the slider happened to rest on.

export const SLEEP_UNKNOWN = "unknown";

/** Hours to save from the stepper's value, or null for a gap. */
export function sleepHoursValue(v: string): number | null {
  if (v === "" || v === SLEEP_UNKNOWN) return null;
  const n = Number(v.replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

const MIN = 0;
const MAX = 14;
const STEP = 0.5;

export default function SleepStepper({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  const unknown = value === SLEEP_UNKNOWN;
  const num = sleepHoursValue(value);
  const set = (n: number) => onChange(String(Math.max(MIN, Math.min(MAX, n))));

  return (
    <div className={`sleep-stepper${unknown ? " is-unknown" : ""}`}>
      <div className="sleep-stepper-row">
        <button
          type="button"
          className="sleep-step-btn"
          aria-label="Меньше"
          onClick={() => set((num ?? 7.5) - STEP)}
        >
          −
        </button>
        <div className="sleep-readout" aria-live="polite">
          {unknown ? (
            <span className="sleep-readout-unknown">не помню</span>
          ) : num == null ? (
            "?"
          ) : (
            <>
              {Number.isInteger(num) ? num : num.toFixed(1)}
              <span className="sleep-readout-unit">ч</span>
            </>
          )}
        </div>
        <button
          type="button"
          className="sleep-step-btn"
          aria-label="Больше"
          onClick={() => set((num ?? 7) + STEP)}
        >
          +
        </button>
      </div>
      <input
        type="range"
        className="sleep-range"
        min={MIN}
        max={MAX}
        step={STEP}
        value={num ?? 7}
        aria-label="Часы сна"
        onChange={(e) => onChange(e.target.value)}
      />
      <div className="sleep-unknown-row">
        <button
          type="button"
          className={`miniapp-word-chip ${unknown ? "active" : ""}`}
          aria-pressed={unknown}
          onClick={() => onChange(unknown ? "" : SLEEP_UNKNOWN)}
        >
          Не помню
        </button>
      </div>
    </div>
  );
}
