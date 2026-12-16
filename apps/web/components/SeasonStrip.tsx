"use client";

import { ComposedChart, XAxis, YAxis, ReferenceArea, ResponsiveContainer } from "recharts";
import { SEASON, seasonLabel, type Season } from "@/lib/chartCalendar";

type Band = { x1: number; x2: number; season?: Season; key: string };

/**
 * A thin season-coloured strip drawn under a chart (see lib/chartCalendar).
 * It must get the chart's own x domain, left axis width and side margins so
 * the bands line up with the points above.
 */
export function SeasonStrip({
  bands,
  domain,
  axisWidth,
  margin,
  height = 14,
  padding,
}: {
  bands: Band[];
  domain: [number, number];
  axisWidth: number;
  margin: { left: number; right: number };
  height?: number;
  /** the chart's XAxis padding, if it has one */
  padding?: { left: number; right: number };
}) {
  if (bands.length === 0) return null;
  const pts = [{ x: domain[0] }, { x: domain[1] }];
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={pts} margin={{ top: 0, bottom: 0, left: margin.left, right: margin.right }}>
        <XAxis type="number" dataKey="x" domain={domain} padding={padding} hide allowDataOverflow />
        <YAxis yAxisId="s" domain={[0, 1]} width={axisWidth} tick={false} axisLine={false} tickLine={false} />
        {bands.map((b) => (
          <ReferenceArea
            key={b.key}
            yAxisId="s"
            x1={Math.max(b.x1, domain[0])}
            x2={Math.min(b.x2, domain[1])}
            y1={0}
            y2={1}
            fill={SEASON[b.season!].color}
            fillOpacity={0.6}
            stroke="none"
            ifOverflow="hidden"
            label={seasonLabel(b, domain)}
          />
        ))}
      </ComposedChart>
    </ResponsiveContainer>
  );
}

/** Legend swatches for the seasons that actually appear, in calendar order. */
export function SeasonLegend({ bands }: { bands: { season?: Season }[] }) {
  const present = (Object.keys(SEASON) as Season[]).filter((k) => bands.some((b) => b.season === k));
  if (present.length === 0) return null;
  return (
    <span>
      {present.map((k) => (
        <span key={k} style={{ marginRight: 8 }}>
          <i className="wb-swatch" style={{ background: SEASON[k].color }} /> {SEASON[k].label}
        </span>
      ))}
    </span>
  );
}
