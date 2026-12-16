"use client";

import { useEffect, useRef, useState } from "react";
import {
  Radar,
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  Legend,
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { miniAppAuthHeaders } from "@/lib/miniappClient";
import { useMediaQuery, PATIENT_WIDE } from "@/lib/useMediaQuery";
import type { WellbeingPoint } from "@/lib/wellbeing";
import type { QScoreSeries } from "@/lib/questionnaireSeries";
import { entriesLabel, type Connection } from "@/lib/connections";
import type { BalanceHistory } from "@/lib/balanceHistory";
import type { WeekRhythmDay } from "@/lib/weekRhythm";
import type { YearCompare as YearCompareData } from "@/lib/yearCompare";
import type { Baseline } from "@/lib/baseline";
import WellbeingChart from "@/components/WellbeingChart";
import QuestionnaireScoreChart from "@/components/QuestionnaireScoreChart";
import BackLink from "@/components/miniapp/BackLink";
import ChartGuide from "./ChartGuide";
import { seasonRuns, monthBreaks } from "@/lib/chartCalendar";
import { SeasonStrip, SeasonLegend, seasonNames, monthSeparators, SEASON_NAMES_TOP } from "@/components/SeasonStrip";

// 0 = all time
const RANGES = [7, 30, 90, 0];
// A period the patient picked by hand; without it the server picks one from
// check-in density (lib/progressRange.ts).
const RANGE_KEY = "tc.progress.days";

// Patient-facing view of their own trends. "Настроение" (default) is the
// check-in chart; the other tabs are the score history of any questionnaire the
// patient has completed at least once, plus — once the `balance` unlock is
// held — "Колесо баланса" (two wheels overlaid + a per-area было -> стало). No
// clinical interpretation beyond the band label the patient already saw.
export default function ProgressChart() {
  // Wide screen (left menu layout): taller charts to match the wider column.
  const wide = useMediaQuery(PATIENT_WIDE);
  // undefined = localStorage not read yet; null = no manual choice (auto)
  const [pref, setPref] = useState<number | null | undefined>(undefined);
  // the period actually shown (echoed by the server, auto or manual)
  const [days, setDays] = useState<number | null>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const [series, setSeries] = useState<WellbeingPoint[] | null>(null);
  const [questionnaires, setQuestionnaires] = useState<QScoreSeries[]>([]);
  const [connections, setConnections] = useState<Connection[] | null>(null);
  const [balance, setBalance] = useState<BalanceHistory | null>(null);
  const [weekRhythm, setWeekRhythm] = useState<WeekRhythmDay[] | null>(null);
  const [yearCompare, setYearCompare] = useState<YearCompareData | null>(null);
  const [unlocks, setUnlocks] = useState<string[]>([]);
  const [baseline, setBaseline] = useState<Baseline | null>(null);
  const [tab, setTab] = useState<"mood" | "balance" | string>("mood");
  // `compare` unlock: a second questionnaire scale overlaid on the score chart.
  const [overlay, setOverlay] = useState<string | null>(null);

  useEffect(() => {
    let saved: number | null = null;
    try {
      const v = Number(localStorage.getItem(RANGE_KEY));
      if (localStorage.getItem(RANGE_KEY) != null && RANGES.includes(v)) saved = v;
    } catch {
      // storage blocked: auto period every time
    }
    setPref(saved);
  }, []);

  useEffect(() => {
    if (pref === undefined) return;
    let active = true;
    setSeries(null);
    const qs = pref == null ? "" : `?days=${pref}`;
    fetch(`/api/miniapp/progress${qs}`, { headers: miniAppAuthHeaders() })
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        if (typeof data.days === "number") setDays(data.days);
        setSeries(data.series ?? []);
        setQuestionnaires(data.questionnaires ?? []);
        setConnections(data.connections ?? null);
        setBalance(data.balanceHistory ?? null);
        setWeekRhythm(data.weekRhythm ?? null);
        setYearCompare(data.yearCompare ?? null);
        setUnlocks(data.unlocks ?? []);
        setBaseline(data.baseline ?? null);
      })
      .catch(() => {
        if (active) setSeries([]);
      });
    return () => {
      active = false;
    };
  }, [pref]);

  function chooseRange(r: number) {
    setDays(r);
    setPref(r);
    try {
      localStorage.setItem(RANGE_KEY, String(r));
    } catch {
      // not remembered across visits, still applied now
    }
  }

  const FIXED_TABS = ["mood", "balance", "baseline"];
  const q = FIXED_TABS.includes(tab) ? null : questionnaires.find((x) => x.code === tab);
  const hasBalance = (balance?.entries.length ?? 0) > 0;
  const hasBaseline = (baseline?.rows.length ?? 0) > 0;
  // a selected tab that is no longer available falls back to mood
  const activeTab =
    tab === "mood"
      ? "mood"
      : tab === "balance"
        ? hasBalance
          ? "balance"
          : "mood"
        : tab === "baseline"
          ? hasBaseline
            ? "baseline"
            : "mood"
          : q
            ? tab
            : "mood";

  const showChips = questionnaires.length > 0 || hasBalance || hasBaseline;

  function selectTab(next: string) {
    setTab(next);
    setOverlay(null);
  }

  // keep the selected chip in view inside the horizontally scrolling row
  useEffect(() => {
    const row = tabsRef.current;
    const chip = row?.querySelector<HTMLElement>(".miniapp-word-chip.active");
    if (!row || !chip) return;
    const r = row.getBoundingClientRect();
    const c = chip.getBoundingClientRect();
    // 28px: the faded right edge of the row
    if (c.left < r.left || c.right > r.right - 28) {
      row.scrollBy({ left: c.left - r.left - 20, behavior: "smooth" });
    }
  }, [activeTab]);

  // scales available to overlay on the current questionnaire tab
  const otherScales =
    q && unlocks.includes("compare")
      ? questionnaires.filter((x) => x.code !== q.code && x.points.length > 0)
      : [];
  const overlaySeries =
    overlay && overlay !== activeTab
      ? questionnaires.find((x) => x.code === overlay && x.points.length > 0) ?? null
      : null;

  return (
    <div>
      <BackLink />
      <div className="miniapp-card">
        <h1 className="progress-title">Моя динамика</h1>

        {/* One horizontally scrolling row, always above the chart: the control
            never moves, takes one line however many scales the patient has. */}
        {showChips && (
          <div className="chip-scroll" ref={tabsRef} role="tablist" aria-label="Что показать">
            <button
              type="button"
              className={`miniapp-word-chip ${activeTab === "mood" ? "active" : ""}`}
              onClick={() => selectTab("mood")}
            >
              Настроение
            </button>
            {questionnaires.map((x) => (
              <button
                key={x.code}
                type="button"
                className={`miniapp-word-chip ${activeTab === x.code ? "active" : ""}`}
                onClick={() => selectTab(x.code)}
              >
                {x.label}
              </button>
            ))}
            {hasBalance && (
              <button
                type="button"
                className={`miniapp-word-chip ${activeTab === "balance" ? "active" : ""}`}
                onClick={() => selectTab("balance")}
              >
                Колесо баланса
              </button>
            )}
            {hasBaseline && (
              <button
                type="button"
                className={`miniapp-word-chip ${activeTab === "baseline" ? "active" : ""}`}
                onClick={() => selectTab("baseline")}
              >
                Точка отсчёта
              </button>
            )}
          </div>
        )}

        {activeTab === "mood" ? (
          <>
            <div className="range-seg" role="group" aria-label="Период">
              {RANGES.map((r) => (
                <button
                  key={r}
                  type="button"
                  className={days === r ? "active" : ""}
                  aria-pressed={days === r}
                  onClick={() => chooseRange(r)}
                >
                  {r === 0 ? "Всё время" : `${r} дней`}
                </button>
              ))}
            </div>
            {series === null ? (
              <p className="empty">Загрузка...</p>
            ) : (
              <WellbeingChart data={series} period={days} height={wide ? 300 : undefined} />
            )}
            <ChartGuide />

            {connections && connections.length > 0 && (
              <div className="connections-block">
                <h4 className="chart-subtitle">Связи</h4>
                <ul className="correlation-list">
                  {connections.map((c) => (
                    <li key={c.label}>
                      {c.label}: {c.strength} ({entriesLabel(c.n)})
                    </li>
                  ))}
                </ul>
                <p className="hint">
                  Это связь в ваших отметках, а не причина и следствие.
                </p>
              </div>
            )}

            {weekRhythm && <WeekRhythm days={weekRhythm} />}

            {yearCompare && <YearAgo data={yearCompare} />}
          </>
        ) : activeTab === "balance" && balance ? (
          <BalanceCompare balance={balance} wide={wide} />
        ) : activeTab === "baseline" && baseline ? (
          <BaselineView baseline={baseline} />
        ) : (
          q && (
            <>
              <p className="hint">
                История баллов по опроснику «{q.label}». Это самонаблюдение, не оценка и не диагноз.
              </p>
              <QuestionnaireScoreChart
                data={q.points}
                domain={[0, q.max]}
                thresholds={q.thresholds}
                color={q.color}
                height={wide ? 280 : undefined}
              />
              <p className="hint" style={{ marginTop: 8 }}>
                Последний результат: {q.latest.band} ({q.latest.date}).
              </p>
              {q.points.length === 1 && (
                <p className="hint">Пройдите опросник ещё раз, чтобы увидеть динамику.</p>
              )}

              {otherScales.length > 0 && (
                <div className="connections-block">
                  <h4 className="chart-subtitle">Сравнить с другой шкалой</h4>
                  <div className="miniapp-word-grid" style={{ margin: "0 0 8px" }}>
                    <button
                      type="button"
                      className={`miniapp-word-chip ${overlay == null ? "active" : ""}`}
                      onClick={() => setOverlay(null)}
                    >
                      Без сравнения
                    </button>
                    {otherScales.map((s) => (
                      <button
                        key={s.code}
                        type="button"
                        className={`miniapp-word-chip ${overlay === s.code ? "active" : ""}`}
                        onClick={() => setOverlay(s.code)}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                  {overlaySeries ? (
                    <>
                      <ScaleCompareChart a={q} b={overlaySeries} wide={wide} />
                      <p className="hint">
                        Обе шкалы приведены к проценту от своего максимума, поэтому их видно рядом.
                        Это самонаблюдение, не оценка и не диагноз.
                      </p>
                    </>
                  ) : (
                    <p className="hint">
                      Выберите шкалу, чтобы наложить её на график поверх «{q.label}».
                    </p>
                  )}
                </div>
              )}
            </>
          )
        )}
      </div>
    </div>
  );
}

// `compare` unlock: two questionnaire scales on one chart. Raw scores can't
// share an axis (Beck is 0..63, GAD-7 is 0..21), so each point is shown as a
// percent of that scale's own max. Points are merged onto one time axis by
// completion timestamp; gaps are bridged (connectNulls) since the two
// questionnaires are rarely taken on the same day.
function ScaleCompareChart({ a, b, wide }: { a: QScoreSeries; b: QScoreSeries; wide: boolean }) {
  const map = new Map<number, { t: number; date: string; a?: number; b?: number }>();
  for (const p of a.points) {
    const row = map.get(p.t) ?? { t: p.t, date: p.date };
    row.a = Math.round((p.score / a.max) * 100);
    map.set(p.t, row);
  }
  for (const p of b.points) {
    const row = map.get(p.t) ?? { t: p.t, date: p.date };
    row.b = Math.round((p.score / b.max) * 100);
    map.set(p.t, row);
  }
  const rows = [...map.values()].sort((x, y) => x.t - y.t).map((r, i) => ({ ...r, i }));
  // equal steps per run (x = index), seasons in a strip underneath
  const xDomain: [number, number] = [-0.5, rows.length - 0.5];
  const seasons = seasonRuns(rows.map((r) => r.t));
  const margin = { top: SEASON_NAMES_TOP, right: 12, bottom: 0, left: 0 };

  return (
    <div>
      <ResponsiveContainer width="100%" height={wide ? 300 : 220}>
        <LineChart data={rows} margin={margin}>
          <CartesianGrid strokeDasharray="3 3" stroke="#eef1f4" />
          {seasonNames(seasons, xDomain)}
          {monthSeparators(monthBreaks(rows.map((r) => r.t)))}
          <XAxis
            type="number"
            dataKey="i"
            domain={xDomain}
            ticks={rows.map((r) => r.i)}
            tickFormatter={(i) => rows[Math.round(i)]?.date ?? ""}
            interval="preserveStartEnd"
            minTickGap={8}
            fontSize={12}
            stroke="#9aa4b2"
          />
          <YAxis
            domain={[0, 100]}
            ticks={[0, 50, 100]}
            fontSize={12}
            stroke="#9aa4b2"
            width={34}
            unit="%"
          />
          <Tooltip
            formatter={(v: number) => `${Math.round(v)}%`}
            labelFormatter={(i) => rows[Math.round(Number(i))]?.date ?? ""}
          />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Line isAnimationActive={false}
            type="monotone"
            dataKey="a"
            name={a.label}
            stroke={a.color}
            strokeWidth={2}
            dot={{ r: 3 }}
            connectNulls
          />
          <Line isAnimationActive={false}
            type="monotone"
            dataKey="b"
            name={b.label}
            stroke={b.color}
            strokeWidth={2}
            dot={{ r: 3 }}
            connectNulls
          />
        </LineChart>
      </ResponsiveContainer>
      <SeasonStrip bands={seasons} domain={xDomain} axisWidth={34} margin={margin} />
      <div className="wb-legend">
        <SeasonLegend bands={seasons} />
      </div>
    </div>
  );
}

// `baseline` unlock: the frozen intake battery. было -> стало per scale, with a
// numeric delta shown but deliberately not coloured — this is a reference
// point, not a score. All five of these scales run "higher = more symptoms",
// but that judgement is left to the appointment, not the chart.
function BaselineView({ baseline }: { baseline: Baseline }) {
  return (
    <>
      <p className="hint">
        Первые результаты опросников к приёму, собраны {baseline.collectedOn}. Дальше есть с чем
        сравнивать. Это самонаблюдение, не оценка и не диагноз.
      </p>
      <ul className="baseline-list">
        {baseline.rows.map((r) => (
          <li key={r.code}>
            <span className="baseline-scale">{r.label}</span>
            <span className="baseline-line">
              Было: {r.first.score} из {r.max} — {r.first.band} ({r.first.date})
            </span>
            {r.count > 1 ? (
              <span className="baseline-line">
                Сейчас: {r.latest.score} из {r.max} — {r.latest.band} ({r.latest.date})
                <em>
                  {" "}
                  {r.delta === 0
                    ? "без изменений"
                    : `${r.delta > 0 ? "+" : ""}${r.delta} к первому разу`}
                </em>
              </span>
            ) : (
              <span className="baseline-line baseline-muted">
                Пройдите опросник ещё раз, чтобы увидеть сдвиг.
              </span>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

// Axis for runs that may share a day. Points sit at equal steps (x = run
// index), so the shape of the change reads even across long gaps; each day is
// labelled once, at its first run, dd.mm unless the runs span years. The
// tooltip adds the time only when the day had several runs.
function runAxis(ats: number[]) {
  const dayKey = (t: number) => new Date(t).toDateString();
  const perDay = new Map<string, number>();
  const ticks: number[] = [];
  ats.forEach((t, i) => {
    const k = dayKey(t);
    if (!perDay.has(k)) ticks.push(i);
    perDay.set(k, (perDay.get(k) ?? 0) + 1);
  });
  const years = new Set(ats.map((t) => new Date(t).getFullYear()));
  const day = (t: number, withYear: boolean) =>
    new Date(t).toLocaleDateString("ru-RU", {
      day: "2-digit",
      month: "2-digit",
      ...(withYear ? { year: "2-digit" as const } : {}),
    });
  const at = (i: number) => ats[i] ?? ats[0];
  return {
    ticks,
    tick: (i: number) => day(at(i), years.size > 1),
    label: (i: number) => {
      const t = at(i);
      return (perDay.get(dayKey(t)) ?? 0) > 1
        ? `${day(t, true)}, ${new Date(t).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}`
        : day(t, true);
    },
  };
}

const AVG_AXIS_W = 30;
const AVG_MARGIN = { top: SEASON_NAMES_TOP, right: 5, bottom: 0, left: 0 };

function BalanceCompare({ balance, wide }: { balance: BalanceHistory; wide: boolean }) {
  const { entries, areas } = balance;
  const multi = entries.length >= 2;
  const latest = entries[entries.length - 1];
  const previous = entries[entries.length - 2] ?? latest;

  const radarData = areas.map((a) => ({ area: a.label, previous: a.previous, latest: a.latest }));
  const avgData = entries.map((e, i) => ({ i, avg: e.average }));
  const avgAxis = runAxis(entries.map((e) => e.at));
  // runs as [i - 0.5, i + 0.5]; the strip clips them to the axis
  const avgSeasons = seasonRuns(entries.map((e) => e.at));

  return (
    <>
      <p className="hint">
        {multi
          ? `Прошлое колесо от ${previous.date} и последнее от ${latest.date}, наложены друг на друга.`
          : "Ваше колесо баланса. Пройдите его ещё раз, чтобы сравнить."}
      </p>

      <ResponsiveContainer width="100%" height={wide ? 360 : 260}>
        <RadarChart data={radarData} outerRadius="72%">
          <PolarGrid />
          <PolarAngleAxis dataKey="area" fontSize={11} />
          <PolarRadiusAxis domain={[0, 10]} tick={false} axisLine={false} />
          {multi && (
            <Radar isAnimationActive={false} name={previous.date} dataKey="previous" stroke="#c3c9d4" fill="#c3c9d4" fillOpacity={0.15} />
          )}
          <Radar isAnimationActive={false}
            name={multi ? latest.date : "Сейчас"}
            dataKey="latest"
            stroke="#4f6bfe"
            fill="#4f6bfe"
            fillOpacity={0.28}
          />
          {multi && <Legend wrapperStyle={{ fontSize: 12 }} />}
        </RadarChart>
      </ResponsiveContainer>

      {multi && (
        <ul className="balance-delta-list">
          {areas.map((a) => (
            <li key={a.label}>
              <span>{a.label}</span>
              <span>
                {a.previous} &rarr; {a.latest}
                {a.delta !== 0 && (
                  <em className={a.delta > 0 ? "up" : "down"}>
                    {" "}
                    ({a.delta > 0 ? "+" : ""}
                    {a.delta})
                  </em>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}

      {multi && (
        <>
          <h4 className="chart-subtitle" style={{ marginTop: 16 }}>
            Среднее по колесу
          </h4>
          <ResponsiveContainer width="100%" height={180}>
            <LineChart data={avgData} margin={AVG_MARGIN}>
              <CartesianGrid strokeDasharray="3 3" stroke="#eef1f4" />
              {seasonNames(avgSeasons, [0, entries.length - 1])}
              {monthSeparators(monthBreaks(entries.map((e) => e.at)))}
              <XAxis
                dataKey="i"
                type="number"
                domain={[0, entries.length - 1]}
                ticks={avgAxis.ticks}
                tickFormatter={avgAxis.tick}
                interval="preserveStartEnd"
                minTickGap={8}
                padding={{ left: 12, right: 12 }}
                fontSize={12}
                stroke="#9aa4b2"
              />
              <YAxis domain={[0, 10]} fontSize={12} stroke="#9aa4b2" width={AVG_AXIS_W} />
              <Tooltip labelFormatter={(v) => avgAxis.label(Number(v))} />
              <Line isAnimationActive={false}
                type="monotone"
                dataKey="avg"
                name="Среднее"
                stroke="#4f6bfe"
                strokeWidth={2}
                dot={{ r: 3 }}
              />
            </LineChart>
          </ResponsiveContainer>
          <SeasonStrip
            bands={avgSeasons}
            domain={[0, entries.length - 1]}
            axisWidth={AVG_AXIS_W}
            margin={AVG_MARGIN}
            padding={{ left: 12, right: 12 }}
          />
          <div className="wb-legend">
            <SeasonLegend bands={avgSeasons} />
          </div>
        </>
      )}
    </>
  );
}

function WeekRhythm({ days }: { days: WeekRhythmDay[] }) {
  const withData = days.filter((d) => d.moodRaw != null);
  const lowest = withData.reduce<WeekRhythmDay | null>(
    (m, d) => (m == null || (d.moodRaw ?? 0) < (m.moodRaw ?? 0) ? d : m),
    null,
  );
  const highest = withData.reduce<WeekRhythmDay | null>(
    (m, d) => (m == null || (d.moodRaw ?? 0) > (m.moodRaw ?? 0) ? d : m),
    null,
  );
  const spread =
    lowest && highest && lowest !== highest ? (highest.moodRaw ?? 0) - (lowest.moodRaw ?? 0) : 0;

  const data = days.map((d) => ({ label: d.label, moodPct: d.moodPct, n: d.n }));

  return (
    <div className="connections-block">
      <h4 className="chart-subtitle">Ритм недели</h4>
      <ResponsiveContainer width="100%" height={160}>
        <BarChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#eef1f4" vertical={false} />
          <XAxis dataKey="label" fontSize={12} stroke="#9aa4b2" />
          <YAxis domain={[0, 100]} ticks={[0, 50, 100]} fontSize={12} stroke="#9aa4b2" width={34} unit="%" />
          <Tooltip formatter={(v: number) => `${Math.round(v)}%`} />
          <Bar isAnimationActive={false} dataKey="moodPct" name="Настроение" fill="#4f6bfe" radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
      <p className="hint">
        {spread >= 0.4 && lowest && highest
          ? `Тяжелее всего по ${dayGenitive(lowest.label)}, легче по ${dayGenitive(highest.label)}.`
          : "Пока состояние по дням недели ровное."}
      </p>
    </div>
  );
}

const DAY_GEN: Record<string, string> = {
  Пн: "понедельникам",
  Вт: "вторникам",
  Ср: "средам",
  Чт: "четвергам",
  Пт: "пятницам",
  Сб: "субботам",
  Вс: "воскресеньям",
};
const dayGenitive = (label: string) => DAY_GEN[label] ?? label;

const MOOD_WORDS = ["Очень плохо", "Плохо", "Нормально", "Хорошо", "Отлично"];
function moodWord(n: number | null): string {
  if (n == null) return "—";
  const i = Math.round(n) + 2;
  return MOOD_WORDS[Math.min(4, Math.max(0, i))] ?? n.toFixed(1);
}

function YearAgo({ data }: { data: YearCompareData }) {
  const { nowAvg, nowN, thenAvg, thenN } = data;

  let verdict = "";
  if (nowAvg != null && thenAvg != null) {
    const d = nowAvg - thenAvg;
    verdict =
      Math.abs(d) < 0.4
        ? "Примерно как год назад."
        : d > 0
          ? "Сейчас настроение выше, чем год назад."
          : "Сейчас настроение ниже, чем год назад.";
  }

  return (
    <div className="connections-block">
      <h4 className="chart-subtitle">Год назад</h4>
      <ul className="correlation-list">
        <li>
          Последние две недели: {moodWord(nowAvg)}
          {nowN > 0 && ` (по ${nowN} записям)`}
        </li>
        <li>
          Те же дни год назад:{" "}
          {thenAvg != null ? `${moodWord(thenAvg)} (по ${thenN} записям)` : "записей не было"}
        </li>
      </ul>
      {verdict && <p className="hint">{verdict}</p>}
    </div>
  );
}
