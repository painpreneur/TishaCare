"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { miniAppAuthHeaders, withDevTelegramIdParam } from "@/lib/miniappClient";
import type { VisitTopics } from "@/lib/visitTopics";
import { visitDay, type UpcomingVisit } from "./VisitTopicsScreen";

const SHOW_DAYS = 3;

// On the patient home in the last days before a planned appointment: a nudge
// to note what to discuss, or what they already noted.
export default function UpcomingVisitCard({ base }: { base: string }) {
  const [data, setData] = useState<{ visit: UpcomingVisit | null; topics: VisitTopics | null } | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/miniapp/visit-topics", { headers: miniAppAuthHeaders() })
      .then((r) => r.json())
      .then((d) => active && setData(d))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const visit = data?.visit;
  if (!visit || Date.parse(visit.date) - Date.now() > SHOW_DAYS * 24 * 60 * 60 * 1000) return null;
  const t = data.topics;

  return (
    <div className="doctor-messages">
      <h3>Приём {visitDay(visit.date)}, {visit.doctorName}</h3>
      <p className="doctor-message-body">
        {t ? `Вы хотите обсудить: ${[...t.topics, t.text ? "своё сообщение" : ""].filter(Boolean).join(", ")}.` : "О чём хочется поговорить? Отметьте заранее, врач увидит это в начале приёма."}
      </p>
      <div className="doctor-message-foot">
        <span />
        <Link href={withDevTelegramIdParam(`${base}/visit`)} className="link-btn">
          {t ? "Изменить" : "Отметить темы"}
        </Link>
      </div>
    </div>
  );
}
