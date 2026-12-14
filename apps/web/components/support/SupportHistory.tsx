"use client";

import type { SupportHistoryDay } from "@/lib/supportLink";

// Two weeks of mood (and sleep, and at the extended scope meds) for a
// supporter. A deliberately small cousin of WellbeingChart: mood is the only
// line, words on the axis (Плохо / Норма / Отлично, as in the patient's own
// chart), a soft band for the day's swing, sleep bars and meds dots below on
// the same columns. No tags, no notes, no tooltip with content.

const W = 320;
const LEFT = 58;
const COL = (W - LEFT) / 14;
const MOOD_TOP = 8;
const MOOD_H = 84;
const SLEEP_TOP = MOOD_TOP + MOOD_H + 18;
const SLEEP_H = 28;
const MEDS_Y = SLEEP_TOP + SLEEP_H + 16;

const y = (mood: number) => MOOD_TOP + ((2 - mood) / 4) * MOOD_H;
const x = (i: number) => LEFT + COL * i + COL / 2;

const MEDS_COLOR: Record<string, string> = { yes: "#6cbf8a", partial: "#f0b45b", no: "#e07a7a" };

export default function SupportHistory({
  history,
  showMeds,
}: {
  history: SupportHistoryDay[];
  showMeds: boolean;
}) {
  const cols = history.slice(-14);
  const height = showMeds ? MEDS_Y + 10 : SLEEP_TOP + SLEEP_H + 4;
  const anyMood = cols.some((d) => d.mood != null);
  const anySleep = cols.some((d) => d.sleepHours != null);

  // Line segments only between consecutive days that both have a mood.
  const segments: string[] = [];
  cols.forEach((d, i) => {
    const prev = cols[i - 1];
    if (i > 0 && d.mood != null && prev?.mood != null) {
      segments.push(`M${x(i - 1)},${y(prev.mood)}L${x(i)},${y(d.mood)}`);
    }
  });

  return (
    <div className="support-history">
      <p className="support-history__title">Настроение за 2 недели</p>
      <svg viewBox={`0 0 ${W} ${height}`} width="100%" role="img" aria-label="Настроение, сон и лекарства за 2 недели">
        <rect x={LEFT} y={y(2)} width={W - LEFT} height={y(0) - y(2)} fill="#eef7ee" />
        {[2, 0, -2].map((m) => (
          <line key={m} x1={LEFT} x2={W} y1={y(m)} y2={y(m)} stroke="#e6eaf0" strokeDasharray={m === 0 ? "3 3" : undefined} />
        ))}
        <text x={LEFT - 6} y={y(2) + 4} textAnchor="end" className="support-history__axis">Отлично</text>
        <text x={LEFT - 6} y={y(0) + 4} textAnchor="end" className="support-history__axis">Норма</text>
        <text x={LEFT - 6} y={y(-2) + 4} textAnchor="end" className="support-history__axis">Плохо</text>

        {cols.map((d, i) =>
          d.moodMin != null && d.moodMax != null && d.moodMax > d.moodMin ? (
            <rect
              key={`band-${d.date}`}
              x={x(i) - 4}
              width={8}
              y={y(d.moodMax)}
              height={y(d.moodMin) - y(d.moodMax)}
              rx={4}
              fill="#c9d3f5"
            />
          ) : null
        )}
        {segments.map((p) => (
          <path key={p} d={p} stroke="#5b6cf0" strokeWidth={2} fill="none" />
        ))}
        {cols.map((d, i) =>
          d.mood != null ? <circle key={`m-${d.date}`} cx={x(i)} cy={y(d.mood)} r={3.5} fill="#5b6cf0" /> : null
        )}

        <text x={LEFT - 6} y={SLEEP_TOP + SLEEP_H / 2 + 4} textAnchor="end" className="support-history__axis">Сон</text>
        {cols.map((d, i) =>
          d.sleepHours != null ? (
            <rect
              key={`s-${d.date}`}
              x={x(i) - 5}
              width={10}
              y={SLEEP_TOP + SLEEP_H - (Math.min(d.sleepHours, 12) / 12) * SLEEP_H}
              height={Math.max((Math.min(d.sleepHours, 12) / 12) * SLEEP_H, 1)}
              rx={2}
              fill="#9fb3d9"
            >
              <title>{`${d.sleepHours} ч`}</title>
            </rect>
          ) : (
            <rect key={`s-${d.date}`} x={x(i) - 5} width={10} y={SLEEP_TOP + SLEEP_H - 1} height={1} fill="#e6eaf0" />
          )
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
      <p className="support-signal__legend">
        {anyMood ? "справа сегодня" : "за 2 недели нет отметок настроения"}
        {anySleep ? ", столбики: часы сна" : ""}
        {showMeds ? ". Лекарства: зелёный принял(а), жёлтый частично, красный пропуск" : ""}
      </p>
    </div>
  );
}
