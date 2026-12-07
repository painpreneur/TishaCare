"use client";

import type { DamHomeData } from "@/lib/damClient";

// Small "when did I last log, how often lately" summary near the top of the
// home screen, one compact line like a header. Deliberately minimal:
// descriptive, no assessment.

const DAY = 24 * 60 * 60 * 1000;

function lastEntryLabel(ts: number | null): string {
  if (ts == null) return "записей пока нет";
  const days = Math.floor((Date.now() - ts) / DAY);
  if (days <= 0) return "сегодня";
  if (days === 1) return "вчера";
  return new Date(ts).toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric" });
}

export default function ActivityBlock({ data }: { data: DamHomeData | null }) {
  if (!data) return null;

  return (
    <div className="activity-block">
      <span className="activity-title">Активность</span>
      <span className="activity-line">Последняя запись: {lastEntryLabel(data.lastEntryAt)}</span>
      <span className="activity-line">За 30 дней: {data.entriesLast30} из 30</span>
    </div>
  );
}
