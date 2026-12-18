"use client";

import { useEffect, useRef } from "react";
import { BaselineSeries, ColorType, HistogramSeries, createChart, type UTCTimestamp } from "lightweight-charts";

export type EquityPoint = { time: number; equity: number; drawdown: number };

/** Cumulative P/L line (green above 0, red below) with the drawdown underneath. */
export default function EquityChart({ points, height = 260 }: { points: EquityPoint[]; height?: number }) {
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const chart = createChart(el, {
      height,
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: "#a1a1aa", fontSize: 11, attributionLogo: false },
      grid: { vertLines: { color: "#18181b" }, horzLines: { color: "#18181b" } },
      rightPriceScale: { borderColor: "#27272a" },
      timeScale: { borderColor: "#27272a", timeVisible: true },
      handleScroll: false,
      handleScale: false,
    });
    const eq = chart.addSeries(BaselineSeries, {
      baseValue: { type: "price", price: 0 },
      topLineColor: "#10b981",
      topFillColor1: "rgba(16,185,129,0.28)",
      topFillColor2: "rgba(16,185,129,0.02)",
      bottomLineColor: "#ef4444",
      bottomFillColor1: "rgba(239,68,68,0.02)",
      bottomFillColor2: "rgba(239,68,68,0.28)",
      lineWidth: 2,
      priceLineVisible: false,
    });
    const dd = chart.addSeries(HistogramSeries, { color: "rgba(239,68,68,0.45)", priceLineVisible: false, lastValueVisible: false, priceScaleId: "dd" });
    chart.priceScale("dd").applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
    // one point per timestamp (several trades closing in the same second keep the last value)
    const byTime = new Map<number, EquityPoint>();
    for (const p of points) byTime.set(p.time, p);
    const pts = [...byTime.values()].sort((a, b) => a.time - b.time);
    eq.setData(pts.map((p) => ({ time: p.time as UTCTimestamp, value: Math.round(p.equity * 100) / 100 })));
    dd.setData(pts.map((p) => ({ time: p.time as UTCTimestamp, value: Math.round(p.drawdown * 100) / 100 })));
    chart.timeScale().fitContent();
    return () => chart.remove();
  }, [points, height]);

  if (!points.length) return <div className="grid h-40 place-items-center text-sm text-zinc-500">No closed trades in this period.</div>;
  return <div ref={box} style={{ height }} />;
}
