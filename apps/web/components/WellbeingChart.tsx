"use client";

import { useEffect, useState } from "react";
import {
  ComposedChart,
  Line,
  Area,
  Bar,
  Scatter,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  TooltipProps,
} from "recharts";
import { aggregateWeekly, type WellbeingPoint } from "@/lib/wellbeing";
import { MEDS_LABEL, type MedsStatus } from "@/lib/checkin";

export type { WellbeingPoint };

/** A depot-coverage stretch, "YYYY-MM-DD" days, `to` exclusive. */
export interface CoverBand {
  from: string;
  to: string;
  kind: "covered" | "grace" | "gap";
}

const COVER_COLOR: Record<CoverBand["kind"], string> = {
  covered: "#22b8b0",
  grace: "#f2a93b",
  gap: "#d64545",
};
const PERIODS = [
  { days: 30, label: "30 дней" },
  { days: 90, label: "90 дней" },
  { days: 0, label: "Всё время" },
];

// "Всё время" at the doctor: faint seasonal backdrop, so a winter dip or a
// summer high is visible at a glance.
type Season = "winter" | "spring" | "summer" | "autumn";
const SEASON: Record<Season, { label: string; color: string }> = {
  winter: { label: "зима", color: "#cde3fa" },
  spring: { label: "весна", color: "#fde4c8" },
  summer: { label: "лето", color: "#f9c48a" },
  autumn: { label: "осень", color: "#ead6ac" },
};
const seasonOf = (month: number): Season => // month 0…11
  month === 11 || month <= 1 ? "winter" : month <= 4 ? "spring" : month <= 7 ? "summer" : "autumn";
const MONTH_SHORT = ["янв", "фев", "мар", "апр", "май", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];

/** "YYYY-MM-DD" -> UTC ms and back */
const dayMs = (key: string) => Date.parse(`${key}T00:00:00Z`);
const ddmm = (ms: number) => {
  const d = new Date(ms);
  return `${String(d.getUTCDate()).padStart(2, "0")}.${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

type Segment = { x1: number; x2: number; label: string; key: string; season?: Season };

/**
 * Splits the axis [t0, t1] into calendar months (90 days) or seasons (all
 * time). `t` counts days; `baseT`/`baseDay` pin one t to its calendar day.
 * x2 is the start of the next segment (exclusive), clipped to the axis.
 */
function calendarSegments(
  t0: number,
  t1: number,
  baseT: number,
  baseDay: string,
  by: "month" | "season",
  narrow: boolean
): Segment[] {
  const DAY = 86_400_000;
  const base = dayMs(baseDay);
  const msOf = (t: number) => base + Math.round(t - baseT) * DAY;
  const tOf = (ms: number) => baseT + Math.round((ms - base) / DAY);
  const out: Segment[] = [];
  const start = new Date(msOf(t0));
  let y = start.getUTCFullYear();
  let m = start.getUTCMonth();
  if (by === "season") {
    // step back to the season's first month (winter starts in December)
    while (seasonOf((m + 11) % 12) === seasonOf(m)) {
      m -= 1;
      if (m < 0) { m = 11; y -= 1; }
    }
  }
  for (let guard = 0; guard < 400; guard++) {
    const from = Date.UTC(y, m, 1);
    const span = by === "month" ? 1 : 3;
    const next = Date.UTC(y, m + span, 1);
    const x1 = Math.max(tOf(from), t0);
    const x2 = Math.min(tOf(next), t1);
    if (tOf(from) > t1) break;
    if (x2 > x1 || (x2 === x1 && x1 === t1)) {
      const season = seasonOf(m);
      const label =
        by === "month"
          ? narrow
            ? MONTH_SHORT[m]
            : `${ddmm(msOf(x1))} - ${ddmm(Math.min(next - DAY, msOf(t1)))}`
          : SEASON[season].label;
      out.push({ x1, x2, label, key: `${y}-${m}`, season });
    }
    m += span;
    y += Math.floor(m / 12);
    m %= 12;
  }
  return out;
}

const COVER_Y: [number, number] = [-2.6, -0.8]; // thin band under the sleep bars

const MOOD_LABEL: Record<number, string> = {
  [-2]: "Очень плохо",
  [-1]: "Плохо",
  [0]: "Нормально",
  [1]: "Хорошо",
  [2]: "Отлично",
};
const moodWord = (n: number) => MOOD_LABEL[Math.round(n)] ?? n.toFixed(1);

// «1 отметка», «3 отметки», «7 отметок»
function pluralMark(n: number): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return "отметка";
  if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return "отметки";
  return "отметок";
}
// Y axis: full words only at the three anchor points, blanks keep the gridlines.
const AXIS_WORD: Record<number, string> = { [-2]: "Плохо", [0]: "Норма", [2]: "Отлично" };

const MOOD_COLOR = "#4f6bfe";
const ENERGY_COLOR = "#f2a93b";
const SLEEP_COLOR = "#a35fe0";
const MEDS_STRIP_Y = 10.6; // meds dots ride near the top of the 0…12 sleep strip

type Row = {
  t: number;
  date: string;
  mood: number;
  moodMin: number;
  moodMax: number;
  /** [min, max] band around the mean — the day's (or week's) spread */
  moodRange: [number, number];
  swing: boolean;
  energy: number | null;
  sleep: number | null;
  meds: number | null;
  medsUnanswered: number | null;
  medsY: number | null;
  count: number;
};

function toRows(points: WellbeingPoint[]): Row[] {
  return points.map((p) => ({
    t: p.t,
    date: p.date,
    mood: p.moodRaw,
    moodMin: p.moodMin,
    moodMax: p.moodMax,
    moodRange: [p.moodMin, p.moodMax],
    swing: Math.round(p.moodMin) !== Math.round(p.moodMax),
    energy: p.energyRaw,
    sleep: p.sleepRaw,
    meds: p.medsAdherence,
    medsUnanswered: p.medsUnanswered,
    medsY: p.medsAdherence == null ? null : MEDS_STRIP_Y,
    count: p.count,
  }));
}

function medsColor(a: number): { fill: string; stroke: string } {
  if (a >= 0.75) return { fill: "#22b8b0", stroke: "#22b8b0" }; // принял
  if (a >= 0.25) return { fill: "#f2a93b", stroke: "#f2a93b" }; // частично
  return { fill: "#fff", stroke: "#c3c9d4" }; // пропуск
}

function MedsDot(props: { cx?: number; cy?: number; payload?: Row }) {
  const { cx, cy, payload } = props;
  if (cx == null || cy == null || payload?.meds == null) return null;
  const c = medsColor(payload.meds);
  // Unanswered doses are missing data: the dot fades with how much is missing
  // instead of reading as a miss.
  const opacity = 1 - 0.65 * (payload.medsUnanswered ?? 0);
  return <circle cx={cx} cy={cy} r={3.5} fill={c.fill} stroke={c.stroke} strokeWidth={1.5} opacity={opacity} />;
}

function WellbeingTooltip({
  active,
  payload,
  weekly,
}: TooltipProps<number, string> & { weekly: boolean }) {
  if (!active || !payload || payload.length === 0) return null;
  const r = payload[0]?.payload as Row | undefined;
  if (!r) return null;

  const swingText = r.swing ? ` (${moodWord(r.moodMin)} → ${moodWord(r.moodMax)})` : "";
  const extras: string[] = [];
  if (r.energy != null) extras.push(`энергия ${Math.round(r.energy * 10) / 10}/5`);
  if (r.sleep != null) extras.push(`сон ${r.sleep.toFixed(1)} ч`);
  if (r.meds != null) {
    const key: MedsStatus = r.meds >= 0.75 ? "yes" : r.meds >= 0.25 ? "partial" : "no";
    extras.push(`приём ${MEDS_LABEL[key]}`);
    if (r.medsUnanswered) extras.push(`без отметки ${Math.round(r.medsUnanswered * 100)}% приёмов`);
  }

  return (
    <div
      style={{
        background: "#fff",
        border: "1px solid #eef1f4",
        borderRadius: 8,
        padding: "7px 10px",
        fontSize: 12,
        lineHeight: 1.4,
        boxShadow: "0 4px 12px rgba(20, 30, 50, 0.1)",
        maxWidth: 220,
      }}
    >
      <div style={{ fontWeight: 600 }}>{r.date}</div>
      <div>
        Настроение: {moodWord(r.mood)}
        <span style={{ color: "#9aa4b2" }}>{swingText}</span>
      </div>
      {r.count > 1 && (
        <div style={{ color: "#9aa4b2" }}>
          {r.count} {pluralMark(r.count)} за {weekly ? "неделю" : "день"}
        </div>
      )}
      {extras.length > 0 && <div style={{ color: "#6b7684" }}>{extras.join(" · ")}</div>}
    </div>
  );
}

export default function WellbeingChart({
  data,
  coverage = [],
  coverageName,
  markers = [],
  periodPicker = false,
  height = 196,
}: {
  data: WellbeingPoint[];
  /** depot injection coverage, drawn as a band under the sleep strip */
  coverage?: CoverBand[];
  coverageName?: string;
  /** dose changes (titration steps), "YYYY-MM-DD" */
  markers?: { day: string; label: string; title?: string }[];
  /** doctor view: 30 / 90 days / all time chips over the full history */
  periodPicker?: boolean;
  /** mood chart height in px (the patient app makes it taller on a wide screen) */
  height?: number;
}) {
  const [showEnergy, setShowEnergy] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const [period, setPeriod] = useState(0); // days, 0 = all time

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 480px)");
    const sync = () => setNarrow(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  if (data.length === 0) {
    return <p className="empty">Пока нет данных чек-инов.</p>;
  }

  const picker = periodPicker && (
    <div className="wb-periods">
      {PERIODS.map((p) => (
        <button
          key={p.days}
          type="button"
          className={`wb-toggle ${period === p.days ? "on" : ""}`}
          onClick={() => setPeriod(p.days)}
        >
          {p.label}
        </button>
      ))}
    </div>
  );
  const todayKey = new Date().toISOString().slice(0, 10);
  const cutoff = new Date(Date.now() - period * 86_400_000).toISOString().slice(0, 10);
  if (period > 0) {
    data = data.filter((p) => p.day >= cutoff);
    if (data.length === 0) {
      return (
        <div className="wb-chart">
          {picker}
          <p className="empty">За этот период чек-инов нет.</p>
        </div>
      );
    }
  }

  const weekly = data.length > 45;
  const points = weekly ? aggregateWeekly(data) : data;
  const rows = toRows(points);

  const DAY = 86_400_000;
  const toT = (key: string) => data[0].t + Math.round((Date.parse(key) - Date.parse(data[0].day)) / DAY);
  const byMonth = periodPicker && period === 90;
  // On 90 days the axis is the whole window, so the month columns are true
  // calendar months even when the patient wrote only a few times.
  const xDomain: [number, number] = byMonth
    ? [Math.min(toT(cutoff), points[0].t), Math.max(toT(todayKey), points[points.length - 1].t)]
    : [points[0].t, points[points.length - 1].t];
  // Doctor view: months on 90 days, seasons on all time.
  const months =
    byMonth
      ? calendarSegments(xDomain[0], xDomain[1], data[0].t, data[0].day, "month", narrow)
      : [];
  const seasons =
    periodPicker && period === 0
      ? calendarSegments(xDomain[0], xDomain[1], data[0].t, data[0].day, "season", narrow)
      : [];
  // Month boundaries inside the axis, drawn as "|" separators.
  const monthLines = months.slice(1).map((s) => s.x1);

  const tickByT = new Map<number, string>();
  let xTicks: number[];
  const labelled = months.filter((s) => s.x2 - s.x1 >= (narrow ? 6 : 9));
  if (labelled.length > 0) {
    // one centred tick per month, label = its date range; slivers stay unlabelled
    xTicks = labelled.map((s) => (s.x1 + s.x2) / 2);
    labelled.forEach((s, i) => tickByT.set(xTicks[i], s.label));
  } else {
    points.forEach((p) => tickByT.set(p.t, p.date));
    const step = Math.max(1, Math.ceil(points.length / 6));
    xTicks = points
      .filter((_, i) => i % step === 0 || i === points.length - 1)
      .map((p) => p.t);
  }
  const span = Math.max(1, xDomain[1] - xDomain[0]);
  const hasSleep = rows.some((r) => r.sleep != null);
  const hasMeds = rows.some((r) => r.meds != null);

  // Coverage days -> chart t (days since the first check-in), clipped to the axis.
  const bands = coverage
    .map((b) => ({
      kind: b.kind,
      x1: Math.max(toT(b.from), xDomain[0]),
      x2: Math.min(toT(b.to), xDomain[1]),
    }))
    .filter((b) => b.x2 > b.x1);
  const hasCover = bands.length > 0;
  const coverKinds = new Set(bands.map((b) => b.kind));
  const doseLines = markers
    .map((m) => ({ ...m, x: toT(m.day) }))
    .filter((m) => m.x >= xDomain[0] && m.x <= xDomain[1]);

  const AXIS_W = 62;
  const margin = { top: 6, right: 12, bottom: 0, left: 0 };

  return (
    <div className="wb-chart">
      {picker}
      <ResponsiveContainer width="100%" height={height}>
        <ComposedChart data={rows} margin={margin}>
          {seasons.map((s) => (
            <ReferenceArea
              key={s.key}
              yAxisId="mood"
              x1={s.x1}
              x2={s.x2}
              fill={SEASON[s.season!].color}
              fillOpacity={0.6}
              stroke="none"
              label={
                (s.x2 - s.x1) / span >= 0.07
                  ? { value: s.label, position: "insideTopLeft", fontSize: 10, fill: "#6b7684" }
                  : undefined
              }
            />
          ))}
          <ReferenceArea yAxisId="mood" y1={0} y2={2} fill="#e7f4ec" fillOpacity={seasons.length > 0 ? 0.35 : 0.6} />
          <CartesianGrid strokeDasharray="3 3" stroke="#eef1f4" vertical={false} />
          <XAxis
            type="number"
            dataKey="t"
            domain={xDomain}
            ticks={xTicks}
            tickFormatter={(t) => tickByT.get(t) ?? tickByT.get(Math.round(t)) ?? ""}
            interval={labelled.length > 0 ? 0 : "preserveEnd"}
            fontSize={11}
            stroke="#9aa4b2"
          />
          <YAxis
            yAxisId="mood"
            domain={[-2, 2]}
            ticks={[-2, -1, 0, 1, 2]}
            tickFormatter={(v) => AXIS_WORD[v] ?? ""}
            width={AXIS_W}
            fontSize={11}
            stroke="#9aa4b2"
          />
          {showEnergy && <YAxis yAxisId="energy" domain={[1, 5]} hide />}
          <Tooltip
            content={<WellbeingTooltip weekly={weekly} />}
            position={narrow ? { x: 8, y: 8 } : undefined}
            allowEscapeViewBox={{ x: false, y: false }}
            wrapperStyle={{ zIndex: 10 }}
          />
          {showEnergy && (
            <Line
              yAxisId="energy"
              type="monotone"
              dataKey="energy"
              stroke={ENERGY_COLOR}
              strokeWidth={1.5}
              strokeOpacity={0.7}
              dot={false}
              connectNulls
              isAnimationActive={false}
            />
          )}
          {monthLines.map((x) => (
            <ReferenceLine key={`m${x}`} yAxisId="mood" x={x} stroke="#c3c9d4" strokeWidth={1} />
          ))}
          {doseLines.map((m, i) => (
            <ReferenceLine
              key={i}
              yAxisId="mood"
              x={m.x}
              stroke="#8a94a6"
              strokeDasharray="3 3"
              label={{ value: m.label, position: "insideTopRight", fontSize: 10, fill: "#6b7684" }}
            />
          ))}
          <Area
            yAxisId="mood"
            type="monotone"
            dataKey="moodRange"
            stroke="none"
            fill={MOOD_COLOR}
            fillOpacity={0.12}
            connectNulls
            isAnimationActive={false}
            activeDot={false}
          />
          <Line
            yAxisId="mood"
            type="monotone"
            dataKey="mood"
            stroke={MOOD_COLOR}
            strokeWidth={2}
            dot={{ r: 2.5 }}
            activeDot={{ r: 5 }}
            connectNulls
            isAnimationActive={false}
          />
        </ComposedChart>
      </ResponsiveContainer>

      {(hasSleep || hasMeds || hasCover) && (
        <ResponsiveContainer width="100%" height={hasCover ? 62 : 52}>
          <ComposedChart data={rows} margin={{ ...margin, top: 2 }}>
            <XAxis
              type="number"
              dataKey="t"
              domain={xDomain}
              ticks={xTicks}
              tick={false}
              axisLine={false}
              height={1}
            />
            <YAxis
              yAxisId="strip"
              domain={[hasCover ? COVER_Y[0] : 0, 12]}
              width={AXIS_W}
              tick={false}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip
              content={<WellbeingTooltip weekly={weekly} />}
              position={narrow ? { x: 8, y: 8 } : undefined}
              allowEscapeViewBox={{ x: false, y: false }}
              wrapperStyle={{ zIndex: 10 }}
            />
            {seasons.map((s) => (
              <ReferenceArea
                key={s.key}
                yAxisId="strip"
                x1={s.x1}
                x2={s.x2}
                fill={SEASON[s.season!].color}
                fillOpacity={0.6}
                stroke="none"
              />
            ))}
            {monthLines.map((x) => (
              <ReferenceLine key={`m${x}`} yAxisId="strip" x={x} stroke="#c3c9d4" strokeWidth={1} />
            ))}
            {hasSleep && (
              <Bar
                yAxisId="strip"
                dataKey="sleep"
                fill={SLEEP_COLOR}
                fillOpacity={0.22}
                radius={[2, 2, 0, 0]}
                isAnimationActive={false}
              />
            )}
            {bands.map((b, i) => (
              <ReferenceArea
                key={i}
                yAxisId="strip"
                x1={b.x1}
                x2={b.x2}
                y1={COVER_Y[0]}
                y2={COVER_Y[1]}
                fill={COVER_COLOR[b.kind]}
                fillOpacity={b.kind === "covered" ? 0.45 : 0.6}
                stroke="none"
              />
            ))}
            {hasMeds && (
              <Scatter yAxisId="strip" dataKey="medsY" shape={<MedsDot />} isAnimationActive={false} />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      )}

      <div className="wb-legend">
        <span>
          <i className="wb-swatch" style={{ background: MOOD_COLOR }} /> Настроение
        </span>
        {hasSleep && (
          <span>
            <i className="wb-swatch" style={{ background: SLEEP_COLOR, opacity: 0.35 }} /> сон, часы
          </span>
        )}
        {hasMeds && (
          <span>
            <i className="wb-dot" style={{ background: "#22b8b0" }} /> приём
            <i className="wb-dot" style={{ background: "#f2a93b" }} /> частично
            <i className="wb-dot wb-dot--empty" /> пропуск
          </span>
        )}
        {doseLines.length > 0 && (
          <span title={doseLines.map((m) => m.title ?? m.label).join("\n")}>
            <i className="wb-swatch" style={{ background: "#8a94a6", height: 2 }} /> смена дозы
          </span>
        )}
        {hasCover && (
          <span title="От отметки «укол сделан» до плановой даты следующего, затем окно допуска, которое задал врач">
            <i className="wb-swatch" style={{ background: COVER_COLOR.covered, opacity: 0.6 }} />{" "}
            {coverageName ? `${coverageName}: ` : ""}под действием укола
            {coverKinds.has("grace") && (
              <>
                {" "}
                <i className="wb-swatch" style={{ background: COVER_COLOR.grace, opacity: 0.7 }} /> допуск
              </>
            )}
            {coverKinds.has("gap") && (
              <>
                {" "}
                <i className="wb-swatch" style={{ background: COVER_COLOR.gap, opacity: 0.7 }} /> перерыв
              </>
            )}
          </span>
        )}
        <button
          type="button"
          className={`wb-toggle ${showEnergy ? "on" : ""}`}
          onClick={() => setShowEnergy((v) => !v)}
        >
          {showEnergy ? "Скрыть энергию" : "Показать энергию"}
        </button>
      </div>

      {weekly && (
        <p className="hint">Длинный период показан по неделям: линия показывает среднее, полоса размах (от минимума до максимума).</p>
      )}
    </div>
  );
}
