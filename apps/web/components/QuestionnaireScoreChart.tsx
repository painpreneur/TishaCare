"use client";

import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine, ResponsiveContainer } from "recharts";
import { seasonRuns, monthBreaks } from "@/lib/chartCalendar";
import { SeasonStrip, SeasonLegend, seasonNames, monthSeparators, SEASON_NAMES_TOP } from "@/components/SeasonStrip";

interface Point {
  date: string;
  score: number;
  /** completion time, ms; with it the chart gets the season strip */
  t?: number;
}

const AXIS_W = 40;
const MARGIN = { top: 5, right: 12, bottom: 0, left: 0 };

// No draw-in animation (same as WellbeingChart): the line and its dots only
// appear when the animation finishes, and a stalled animation frame left the
// chart showing just the grid.
//
// Points sit at equal steps (x = run index), as before; the questionnaires
// have no period picker, so they always show "all time": seasons as a thin
// strip under the chart (lib/chartCalendar).
export default function QuestionnaireScoreChart({
  data,
  domain,
  thresholds = [],
  color = "#4f6bfe",
  height = 200,
}: {
  data: Point[];
  domain: [number, number];
  thresholds?: number[];
  color?: string;
  height?: number;
}) {
  if (data.length === 0) return null;

  const rows = data.map((p, i) => ({ ...p, i }));
  const xDomain: [number, number] = [-0.5, data.length - 0.5];
  const timed = data.every((p) => p.t != null);
  const seasons = timed ? seasonRuns(data.map((p) => p.t!)) : [];
  const breaks = timed ? monthBreaks(data.map((p) => p.t!)) : [];

  return (
    <div>
      <ResponsiveContainer width="100%" height={height}>
        <LineChart data={rows} margin={seasons.length > 0 ? { ...MARGIN, top: SEASON_NAMES_TOP } : MARGIN}>
          <CartesianGrid strokeDasharray="3 3" stroke="#eef1f4" />
          {seasonNames(seasons, xDomain)}
          {monthSeparators(breaks)}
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
          <YAxis domain={domain} fontSize={12} stroke="#9aa4b2" width={AXIS_W} />
          <Tooltip labelFormatter={(i) => rows[Math.round(Number(i))]?.date ?? ""} />
          {thresholds.map((t) => (
            <ReferenceLine key={t} y={t} stroke="#d8dee6" strokeDasharray="4 4" />
          ))}
          <Line isAnimationActive={false} type="monotone" dataKey="score" name="Балл" stroke={color} strokeWidth={2} dot={{ r: 3 }} />
        </LineChart>
      </ResponsiveContainer>
      {seasons.length > 0 && (
        <>
          <SeasonStrip bands={seasons} domain={xDomain} axisWidth={AXIS_W} margin={MARGIN} />
          <div className="wb-legend">
            <SeasonLegend bands={seasons} />
          </div>
        </>
      )}
    </div>
  );
}
