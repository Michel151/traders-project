"use client";

import { useEffect, useRef } from "react";
import { AreaSeries, ColorType, HistogramSeries, LineSeries, createChart, type UTCTimestamp } from "lightweight-charts";
import type { Pt } from "@/lib/insights/types";

export type SeriesSpec = {
  kind: "line" | "area" | "histogram";
  data: (Pt & { color?: string })[];
  color: string;
  /** "left" puts the series on its own scale on the left (e.g. price next to a ratio). */
  scale?: "right" | "left";
  /** histogram: green for >= 0, red for < 0 unless points carry their own color */
  signed?: boolean;
  format?: (n: number) => string;
  lines?: { value: number; color: string; title: string }[];
};

/** Small read-only chart for the insights cards. */
export default function MiniChart({ series, height = 180 }: { series: SeriesSpec[]; height?: number }) {
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const hasLeft = series.some((s) => s.scale === "left");
    const chart = createChart(el, {
      height,
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: "#a1a1aa", fontSize: 10, attributionLogo: false },
      grid: { vertLines: { visible: false }, horzLines: { color: "#18181b" } },
      rightPriceScale: { borderColor: "#27272a" },
      leftPriceScale: { visible: hasLeft, borderColor: "#27272a" },
      timeScale: { borderColor: "#27272a" },
      crosshair: { horzLine: { labelBackgroundColor: "#27272a" }, vertLine: { labelBackgroundColor: "#27272a" } },
      handleScroll: false,
      handleScale: false,
    });
    for (const s of series) {
      const fmt = s.format ? { priceFormat: { type: "custom" as const, formatter: s.format, minMove: 0.0000001 } } : {};
      const common = { priceLineVisible: false, priceScaleId: s.scale ?? "right", ...fmt };
      // one point per time, ascending (lightweight-charts requires it)
      const byTime = new Map<number, Pt & { color?: string }>();
      for (const p of s.data) if (Number.isFinite(p.value)) byTime.set(p.time, p);
      const rows = [...byTime.values()].sort((a, b) => a.time - b.time);
      const api =
        s.kind === "histogram"
          ? chart.addSeries(HistogramSeries, { ...common, color: s.color })
          : s.kind === "area"
            ? chart.addSeries(AreaSeries, { ...common, lineColor: s.color, topColor: `${s.color}44`, bottomColor: `${s.color}05`, lineWidth: 2 })
            : chart.addSeries(LineSeries, { ...common, color: s.color, lineWidth: 2 });
      api.setData(
        rows.map((p) => ({
          time: p.time as UTCTimestamp,
          value: p.value,
          ...(s.kind === "histogram" ? { color: p.color ?? (s.signed ? (p.value >= 0 ? "#10b981" : "#ef4444") : s.color) } : {}),
        })),
      );
      for (const l of s.lines ?? []) api.createPriceLine({ price: l.value, color: l.color, lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: l.title });
    }
    chart.timeScale().fitContent();
    return () => chart.remove();
  }, [series, height]);

  return <div ref={box} className="w-full" style={{ height }} />;
}
