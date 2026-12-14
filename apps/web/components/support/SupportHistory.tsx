"use client";

import type { SleepSummary } from "@tishacare/bot-core/supportSleep";
import type { SupportHistoryDay } from "@/lib/supportLink";

// Two weeks of mood and sleep (and at the extended scope meds) for a
// supporter. A deliberately small cousin of WellbeingChart: mood is the line,
// words on the left axis (Плохо / Норма / Отлично, as in the patient's own
// chart), a soft band for the day's swing. Sleep shares the chart as pale bars
// behind the line, on its own hours axis on the right, with a dashed line at
// this person's usual. For a relative sleep is the plainest sign of how
// someone is doing, so it gets numbers, not a thin strip. No tags, no notes.

const W = 320;
const LEFT = 58;
const RIGHT = 28;
const COL = (W - LEFT - RIGHT) / 14;
const TOP = 8;
const H = 120;
const MEDS_Y = TOP + H + 18;
const SLEEP_MAX = 12;
const SLEEP_COLOR = "#a35fe0"; // as on the patient's own chart
const GAP = 2; // hours off usual that mark a night, as in bot-core supportSleep

const yMood = (mood: number) => TOP + ((2 - mood) / 4) * H;
const yHours = (h: number) => TOP + H - (Math.min(h, SLEEP_MAX) / SLEEP_MAX) * H;
const x = (i: number) => LEFT + COL * i + COL / 2;

const MEDS_COLOR: Record<string, string> = { yes: "#6cbf8a", partial: "#f0b45b", no: "#e07a7a" };

const fmt = (h: number) => String(Math.round(h * 10) / 10).replace(".", ",");

/** One plain sentence about sleep, or null. Shows, never judges. */
function sleepLine(s: SleepSummary | null, anySleep: boolean): string | null {
  if (!s) return null;
  if (s.state === "short" || s.state === "long") {
    return `Последние ночи: в среднем ${fmt(s.recentHours!)} ч, обычно около ${fmt(s.usualHours!)} ч.`;
  }
  if (s.state === "usual") return `Сон как обычно, около ${fmt(s.usualHours!)} ч.`;
  if (s.recentHours != null) return `Последние ночи: в среднем ${fmt(s.recentHours)} ч.`;
  return anySleep ? null : "Про сон за последние ночи записей нет.";
}

export default function SupportHistory({
  history,
  sleep,
  showMeds,
}: {
  history: SupportHistoryDay[];
  sleep: SleepSummary | null;
  showMeds: boolean;
}) {
  const cols = history.slice(-14);
  const height = showMeds ? MEDS_Y + 10 : TOP + H + 6;
  const anyMood = cols.some((d) => d.mood != null);
  const anySleep = cols.some((d) => d.sleepHours != null);
  const usual = sleep?.usualHours ?? null;
  const line = sleepLine(sleep, anySleep);
  const offState = sleep?.state === "short" || sleep?.state === "long";

  // Line segments only between consecutive days that both have a mood.
  const segments: string[] = [];
  cols.forEach((d, i) => {
    const prev = cols[i - 1];
    if (i > 0 && d.mood != null && prev?.mood != null) {
      segments.push(`M${x(i - 1)},${yMood(prev.mood)}L${x(i)},${yMood(d.mood)}`);
    }
  });

  return (
    <div className="support-history">
      <p className="support-history__title">Настроение и сон за 2 недели</p>
      {line && <p className={`support-history__sleep${offState ? " is-off" : ""}`}>{line}</p>}
      <svg viewBox={`0 0 ${W} ${height}`} width="100%" role="img" aria-label="Настроение, сон и лекарства за 2 недели">
        <rect x={LEFT} y={yMood(2)} width={W - LEFT - RIGHT} height={yMood(0) - yMood(2)} fill="#eef7ee" />
        {[2, 0, -2].map((m) => (
          <line
            key={m}
            x1={LEFT}
            x2={W - RIGHT}
            y1={yMood(m)}
            y2={yMood(m)}
            stroke="#e6eaf0"
            strokeDasharray={m === 0 ? "3 3" : undefined}
          />
        ))}
        <text x={LEFT - 6} y={yMood(2) + 4} textAnchor="end" className="support-history__axis">Отлично</text>
        <text x={LEFT - 6} y={yMood(0) + 4} textAnchor="end" className="support-history__axis">Норма</text>
        <text x={LEFT - 6} y={yMood(-2) + 4} textAnchor="end" className="support-history__axis">Плохо</text>

        {/* Sleep: right axis in hours, bars behind the mood line. */}
        {[0, 6, 12].map((h) => (
          <text key={`h-${h}`} x={W - RIGHT + 5} y={yHours(h) + 4} className="support-history__axis support-history__axis--sleep">
            {h} ч
          </text>
        ))}
        {cols.map((d, i) => {
          if (d.sleepHours == null) return null;
          const off = usual != null && Math.abs(d.sleepHours - usual) >= GAP;
          return (
            <rect
              key={`s-${d.date}`}
              x={x(i) - COL * 0.32}
              width={COL * 0.64}
              y={yHours(d.sleepHours)}
              height={Math.max(TOP + H - yHours(d.sleepHours), 1)}
              rx={2}
              fill={SLEEP_COLOR}
              fillOpacity={off ? 0.42 : 0.2}
            >
              <title>{`${fmt(d.sleepHours)} ч`}</title>
            </rect>
          );
        })}
        {usual != null && anySleep && (
          <line
            x1={LEFT}
            x2={W - RIGHT}
            y1={yHours(usual)}
            y2={yHours(usual)}
            stroke={SLEEP_COLOR}
            strokeOpacity={0.55}
            strokeDasharray="4 3"
          />
        )}

        {segments.map((p) => (
          <path key={p} d={p} stroke="#5b6cf0" strokeWidth={2} fill="none" />
        ))}
        {cols.map((d, i) =>
          d.moodMin != null && d.moodMax != null && d.moodMax > d.moodMin ? (
            <rect
              key={`band-${d.date}`}
              x={x(i) - 4}
              width={8}
              y={yMood(d.moodMax)}
              height={yMood(d.moodMin) - yMood(d.moodMax)}
              rx={4}
              fill="#c9d3f5"
              fillOpacity={0.8}
            />
          ) : null
        )}
        {cols.map((d, i) =>
          d.mood != null ? <circle key={`m-${d.date}`} cx={x(i)} cy={yMood(d.mood)} r={3.5} fill="#5b6cf0" /> : null
        )}

        {showMeds && (
          <>
            <text x={LEFT - 6} y={MEDS_Y + 4} textAnchor="end" className="support-history__axis">Лекарства</text>
            {cols.map((d, i) => (
              <circle
                key={`d-${d.date}`}
                cx={x(i)}
                cy={MEDS_Y}
                r={4.5}
                fill={d.meds ? MEDS_COLOR[d.meds] ?? "#e6eaf0" : "#eef1f4"}
              />
            ))}
          </>
        )}
      </svg>
      <p className="support-history__legend">
        <span>
          <i className="support-history__swatch" style={{ background: "#5b6cf0" }} /> настроение
        </span>
        {anySleep && (
          <span>
            <i className="support-history__swatch" style={{ background: SLEEP_COLOR, opacity: 0.35 }} /> сон, часы
            (шкала справа)
          </span>
        )}
        {anySleep && usual != null && (
          <span>
            <i className="support-history__swatch support-history__swatch--dash" /> обычно
          </span>
        )}
      </p>
      <p className="support-signal__legend">
        {anyMood ? "справа сегодня" : "за 2 недели нет отметок настроения"}
        {showMeds ? ". Лекарства: зелёный принял(а), жёлтый частично, красный пропуск" : ""}
      </p>
    </div>
  );
}
