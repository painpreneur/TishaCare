"use client";

import type { SupportedPerson } from "@/lib/supportLink";
import { SAFETY_PLAN_FIELDS, SAFETY_PLAN_FIELD_LABEL } from "@/lib/safetyPlan";
import { describeAlerts } from "@/lib/supportScope";
import SupportHistory from "./SupportHistory";
import SupportSendBox from "./SupportSendBox";

// One supported person, at the link's scope. Always: did they check in today,
// when last, seven dots for the past week (no streak counter, same rule as the
// dam: reward the act, no pressure on gaps). "mood": + two weeks of mood and
// sleep. "extended": + meds dots and the safety plan. Also rendered on the
// patient's invite form as «так это увидит близкий».

export type SupportedPersonView = SupportedPerson;

const DAY = 24 * 60 * 60 * 1000;

function lastLine(iso: string | null): string {
  if (!iso) return "Отметок пока не было";
  const d = new Date(iso);
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const time = d.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
  if (d >= startOfToday) return `Последняя отметка сегодня в ${time}`;
  if (d.getTime() >= startOfToday.getTime() - DAY) return `Последняя отметка вчера в ${time}`;
  const days = Math.floor((startOfToday.getTime() - d.getTime()) / DAY) + 1;
  return `Последняя отметка ${days} ${plural(days, "день", "дня", "дней")} назад`;
}

function plural(n: number, one: string, few: string, many: string) {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

export default function SupportSignalCard({
  person,
  preview = false,
  onLeave,
  onSend,
}: {
  person: SupportedPersonView;
  preview?: boolean;
  onLeave?: () => void;
  onSend?: (preset: string) => Promise<string | null>;
}) {
  const s = person.signal;
  return (
    <div className={`support-signal${preview ? " support-signal--preview" : ""}`}>
      <div className="support-signal__name">{person.patientName}</div>
      {person.status === "paused" || !s ? (
        <p className="hint" style={{ marginTop: 4 }}>
          {person.patientName} временно приостановил(а) доступ. Это нормально: иногда хочется побыть наедине
          с собой.
        </p>
      ) : (
        <>
          <p className="support-signal__today">
            {s.checkedInToday ? "Сегодня уже отметился(ась)" : "Сегодня пока без отметки"}
          </p>
          <p className="hint" style={{ marginTop: 2 }}>{lastLine(s.lastCheckInAt)}</p>
          <div className="support-signal__week" aria-label="Отметки за последние 7 дней">
            {s.days.map((d, i) => (
              <span
                key={d.date}
                className={`support-signal__dot${d.checkedIn ? " is-on" : ""}${
                  i === s.days.length - 1 ? " is-today" : ""
                }`}
                title={d.checkedIn ? "Была отметка" : "Без отметки"}
              />
            ))}
          </div>
          <p className="support-signal__legend">последние 7 дней, справа сегодня</p>
          {person.history && <SupportHistory history={person.history} sleep={person.sleep} showMeds={person.hasMeds} />}
          {person.safetyPlan && (
            <details className="support-plan" open={preview || undefined}>
              <summary>План на трудный момент</summary>
              {SAFETY_PLAN_FIELDS.map((f) =>
                person.safetyPlan?.[f] ? (
                  <div key={f} className="support-plan__field">
                    <div className="support-plan__label">{SAFETY_PLAN_FIELD_LABEL[f]}</div>
                    <p>{person.safetyPlan[f]}</p>
                  </div>
                ) : null
              )}
            </details>
          )}
        </>
      )}
      {!preview && onSend && person.status === "active" && person.messages && (
        <SupportSendBox patientName={person.patientName} messages={person.messages} onSend={onSend} />
      )}
      {!preview && describeAlerts(person.alerts).length > 0 && (
        <p className="hint" style={{ marginTop: 10 }}>
          Тиша напишет вам в боте, если: {describeAlerts(person.alerts).join("; ")}.
        </p>
      )}
      {onLeave && (
        <button className="link-btn danger" style={{ marginTop: 8 }} onClick={onLeave}>
          Больше не следить
        </button>
      )}
    </div>
  );
}
