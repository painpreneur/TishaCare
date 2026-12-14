"use client";

import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine, ResponsiveContainer } from "recharts";

interface Point {
  date: string;
  score: number;
}

// No draw-in animation (same as WellbeingChart): the line and its dots only
// appear when the animation finishes, and a stalled animation frame left the
// chart showing just the grid.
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

  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data}>
        <CartesianGrid strokeDasharray="3 3" stroke="#eef1f4" />
        <XAxis dataKey="date" fontSize={12} stroke="#9aa4b2" />
        <YAxis domain={domain} fontSize={12} stroke="#9aa4b2" />
        <Tooltip />
        {thresholds.map((t) => (
          <ReferenceLine key={t} y={t} stroke="#d8dee6" strokeDasharray="4 4" />
        ))}
        <Line isAnimationActive={false} type="monotone" dataKey="score" name="Балл" stroke={color} strokeWidth={2} dot={{ r: 3 }} />
      </LineChart>
    </ResponsiveContainer>
  );
}
