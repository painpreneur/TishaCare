"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { miniAppAuthHeaders } from "@/lib/miniappClient";
import { visitDay, type UpcomingVisit } from "./VisitTopicsScreen";

// «Сегодня»: the right column of the patient app on a wide screen (≥1280px).
// Read-only glance built from the Mini App APIs the screens already use:
// whether today's state is noted, the next open dose, the next planned visit
// and unread doctor messages. It says whether today is noted, never how many
// days in a row: we reward the act of recording, not a streak.

const WIDE = "(min-width: 1280px)";

interface Dose {
  kind: "oral" | "depot_due" | "depot_soon";
  name: string;
  dosage: string;
  time: string;
  day: "today" | "yesterday";
  status: string;
}

interface Note {
  id: string;
  body: string;
  doctorName: string;
  read: boolean;
}

interface TodayData {
  checkedToday: boolean;
  dose: Dose | null;
  openDoses: number;
  visit: UpcomingVisit | null;
  unread: Note[];
}

const json = (url: string) =>
  fetch(url, { headers: miniAppAuthHeaders() })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);

const sameLocalDay = (iso: string, now: Date) => {
  const d = new Date(iso);
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
};

const isOpen = (d: Dose) => d.status !== "taken" && d.status !== "skipped";

export default function PatientToday({ href, refreshKey }: { href: (path: string) => string; refreshKey: string }) {
  // Phones never see the column, so they never pay for its requests.
  const [wide, setWide] = useState(false);
  const [data, setData] = useState<TodayData | null>(null);

  useEffect(() => {
    const mq = window.matchMedia(WIDE);
    const update = () => setWide(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (!wide) return;
    let active = true;
    Promise.all([
      json("/api/miniapp/checkin"),
      json("/api/miniapp/intakes"),
      json("/api/miniapp/visit-topics"),
      json("/api/miniapp/doctor-notes"),
    ]).then(([checkin, intakes, visit, notes]) => {
      if (!active) return;
      const now = new Date();
      const last = checkin?.checkIns?.[0]?.date as string | undefined;
      // Today's open doses in time order; the first one not yet due, else the
      // earliest still unmarked.
      const today: Dose[] = (intakes?.doses ?? []).filter((d: Dose) => d.day === "today" && isOpen(d));
      const hhmm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
      const timed = today.filter((d) => /^\d\d:\d\d$/.test(d.time)).sort((a, b) => a.time.localeCompare(b.time));
      const dose = timed.find((d) => d.time >= hhmm) ?? timed[0] ?? today[0] ?? null;
      setData({
        checkedToday: !!last && sameLocalDay(last, now),
        dose,
        openDoses: today.length,
        visit: visit?.visit ?? null,
        unread: ((notes?.notes ?? []) as Note[]).filter((n) => !n.read),
      });
    });
    return () => {
      active = false;
    };
  }, [wide, refreshKey]);

  if (!wide) return null;

  return (
    <aside className="patient-today" aria-label="Сегодня">
      <h2 className="patient-today__title">Сегодня</h2>

      {!data ? (
        <p className="patient-today__muted">Загружаем…</p>
      ) : (
        <>
          <section className="patient-today__card">
            <p className="patient-today__label">Состояние</p>
            {data.checkedToday ? (
              <>
                <p className="patient-today__text">Сегодня уже отмечено. Спасибо, что записали.</p>
                <Link href={href("/checkin")} className="patient-today__link">
                  Отметить ещё раз
                </Link>
              </>
            ) : (
              <>
                <p className="patient-today__text">Сегодня пока без отметки.</p>
                <Link href={href("/checkin")} className="patient-today__btn">
                  Сделать чек-ин
                </Link>
              </>
            )}
          </section>

          {data.dose && (
            <section className="patient-today__card">
              <p className="patient-today__label">Лекарства</p>
              <p className="patient-today__text">
                {data.dose.kind === "oral" ? (
                  <>
                    <b>{data.dose.time}</b> {data.dose.name}, {data.dose.dosage}
                  </>
                ) : (
                  <>
                    Инъекция: {data.dose.name}
                    {data.dose.kind === "depot_soon" ? " (завтра)" : ""}
                  </>
                )}
              </p>
              {data.openDoses > 1 && (
                <p className="patient-today__muted">Ещё не отмечено сегодня: {data.openDoses}</p>
              )}
              <Link href={href("/medications")} className="patient-today__link">
                Отметить приём
              </Link>
            </section>
          )}

          {data.visit && (
            <section className="patient-today__card">
              <p className="patient-today__label">Приём у врача</p>
              <p className="patient-today__text">
                {visitDay(data.visit.date)}, {data.visit.doctorName}
              </p>
              <Link href={href("/visit")} className="patient-today__link">
                О чём поговорить
              </Link>
            </section>
          )}

          {data.unread.length > 0 && (
            <section className="patient-today__card patient-today__card--note">
              <p className="patient-today__label">
                <span className="patient-side__dot" aria-hidden />
                {data.unread.length === 1 ? "Сообщение от врача" : `Сообщения от врача: ${data.unread.length}`}
              </p>
              <p className="patient-today__text patient-today__quote">
                {data.unread[0].doctorName}: {data.unread[0].body}
              </p>
              <Link href={href("/care")} className="patient-today__link">
                Прочитать
              </Link>
            </section>
          )}
        </>
      )}
    </aside>
  );
}
