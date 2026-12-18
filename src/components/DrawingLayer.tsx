"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { IChartApi, ISeriesApi, Logical } from "lightweight-charts";
import type { Candle } from "@/lib/binance";
import {
  DEFAULT_COLORS,
  FIB_COLORS,
  FIB_LEVELS,
  INTERVAL_SECONDS,
  PALETTE,
  drawingId,
  logicalToTime,
  positionPoints,
  snapPrice,
  timeToLogical,
  toolDef,
  type Drawing,
  type Point,
  type ToolType,
} from "@/lib/drawings";
import { conditionText, type PriceAlert } from "@/lib/alerts";
import { BellIcon, LockIcon, TrashIcon, UnlockIcon } from "./icons";

type Px = { x: number; y: number };
type Drag =
  | { kind: "move"; id: string; start: { l: number; p: number }; orig: Point[] }
  | { kind: "point"; id: string; index: number };

const LINE_TYPES: ToolType[] = ["trendline", "ray", "extended", "hline", "hray"];

function fmt(p: number) {
  const a = Math.abs(p);
  const d = a >= 1000 ? 2 : a >= 1 ? 4 : 6;
  return p.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
}

export default function DrawingLayer({
  chart,
  series,
  candles,
  interval,
  drawings,
  onChange,
  tool,
  onToolDone,
  magnet,
  hidden,
  selectedId,
  onSelect,
  onCreateAlert,
  alertLines,
  onAlertMove,
  onAlertRemove,
}: {
  chart: IChartApi | null;
  series: ISeriesApi<"Candlestick"> | null;
  candles: Candle[];
  interval: string;
  drawings: Drawing[];
  onChange: (d: Drawing[]) => void;
  tool: ToolType | null;
  onToolDone: () => void;
  magnet: boolean;
  hidden: boolean;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onCreateAlert: (d: Drawing) => void;
  alertLines: PriceAlert[]; // active fixed-price alerts for this symbol
  onAlertMove: (id: string, price: number) => void;
  onAlertRemove: (id: string) => void;
}) {
  const [alertDrag, setAlertDrag] = useState<{ id: string; price: number } | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [, setVersion] = useState(0);
  const [draft, setDraft] = useState<Drawing | null>(null);
  const drag = useRef<Drag | null>(null);
  const downAt = useRef<Px | null>(null);
  const sec = INTERVAL_SECONDS[interval] ?? 3600;

  // Re-render when the chart scrolls, zooms or rescales (checked each animation frame, cheap).
  useEffect(() => {
    if (!chart || !series) return;
    let raf = 0;
    let sig = "";
    const loop = () => {
      const r = chart.timeScale().getVisibleLogicalRange();
      const ps = chart.paneSize(0);
      const ref = candles[candles.length - 1]?.close ?? 1;
      const s = `${r?.from},${r?.to},${series.priceToCoordinate(ref)},${series.priceToCoordinate(ref * 1.01)},${ps.width},${ps.height}`;
      if (s !== sig) {
        sig = s;
        setSize({ w: ps.width, h: ps.height });
        setVersion((v) => v + 1);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [chart, series, candles]);

  // ---- coordinate conversion ----
  const toPx = useCallback(
    (p: Point): Px | null => {
      if (!chart || !series) return null;
      const x = chart.timeScale().logicalToCoordinate(timeToLogical(candles, sec, p.time) as Logical);
      const y = series.priceToCoordinate(p.price);
      return x === null || y === null ? null : { x, y };
    },
    [chart, series, candles, sec],
  );

  const fromPx = useCallback(
    (x: number, y: number, snap: boolean): { point: Point; logical: number } | null => {
      if (!chart || !series) return null;
      const logical = chart.timeScale().coordinateToLogical(x);
      let price = series.coordinateToPrice(y);
      if (logical === null || price === null) return null;
      if (snap) price = snapPrice(candles, logical, price) as typeof price;
      return { point: { time: logicalToTime(candles, sec, logical), price }, logical };
    },
    [chart, series, candles, sec],
  );

  const local = (e: { clientX: number; clientY: number }): Px => {
    const r = svg.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  // ---- creating drawings ----
  const newDrawing = (type: ToolType, p: Point): Drawing => ({
    id: drawingId(),
    type,
    points: toolDef(type).points === 1 ? [p] : type === "long" || type === "short" ? positionPoints(p, p) : [p, p],
    color: DEFAULT_COLORS[type] ?? "#3b82f6",
    width: 2,
    text: type === "text" ? "Text" : undefined,
  });

  const updateDraftEnd = (d: Drawing, p: Point): Drawing => {
    if (d.type === "long" || d.type === "short") {
      // Drag sets the stop; for a long the stop should be below entry, for a short above.
      const entry = d.points[0];
      let stopPrice = p.price;
      if (d.type === "long" && stopPrice > entry.price) stopPrice = entry.price - (stopPrice - entry.price);
      if (d.type === "short" && stopPrice < entry.price) stopPrice = entry.price + (entry.price - stopPrice);
      return { ...d, points: positionPoints(entry, { time: Math.max(p.time, entry.time + sec * 10), price: stopPrice }) };
    }
    return { ...d, points: [d.points[0], p] };
  };

  const finish = (d: Drawing) => {
    onChange([...drawings, d]);
    setDraft(null);
    onSelect(d.id);
    onToolDone();
  };

  function onCanvasDown(e: React.PointerEvent) {
    if (!tool) return;
    e.preventDefault();
    const at = local(e);
    const hit = fromPx(at.x, at.y, magnet);
    if (!hit) return;
    if (draft) return finish(updateDraftEnd(draft, hit.point));
    const d = newDrawing(tool, hit.point);
    if (toolDef(tool).points === 1) return finish(d);
    downAt.current = at;
    setDraft(d);
  }

  function onCanvasMove(e: React.PointerEvent) {
    if (!draft) return;
    const at = local(e);
    const hit = fromPx(at.x, at.y, magnet);
    if (hit) setDraft(updateDraftEnd(draft, hit.point));
  }

  function onCanvasUp(e: React.PointerEvent) {
    if (!draft || !downAt.current) return;
    const at = local(e);
    const moved = Math.hypot(at.x - downAt.current.x, at.y - downAt.current.y) > 6;
    downAt.current = null;
    if (moved) {
      const hit = fromPx(at.x, at.y, magnet);
      finish(hit ? updateDraftEnd(draft, hit.point) : draft);
    }
    // otherwise wait for the second click
  }

  // ---- moving / editing existing drawings ----
  function startDrag(e: React.PointerEvent, d: Drawing, index: number | null) {
    e.stopPropagation();
    e.preventDefault();
    onSelect(d.id);
    if (d.locked || tool) return;
    const at = local(e);
    const hit = fromPx(at.x, at.y, false);
    if (!hit) return;
    drag.current =
      index === null
        ? { kind: "move", id: d.id, start: { l: hit.logical, p: hit.point.price }, orig: d.points.map((p) => ({ ...p })) }
        : { kind: "point", id: d.id, index };

    const onMove = (ev: PointerEvent) => {
      const g = drag.current;
      if (!g) return;
      const pos = local(ev);
      const cur = fromPx(pos.x, pos.y, g.kind === "point" && magnet);
      if (!cur) return;
      onChange(
        drawings.map((x) => {
          if (x.id !== g.id) return x;
          if (g.kind === "move") {
            const dl = cur.logical - g.start.l;
            const dp = cur.point.price - g.start.p;
            return {
              ...x,
              points: g.orig.map((p) => ({
                time: logicalToTime(candles, sec, timeToLogical(candles, sec, p.time) + dl),
                price: p.price + dp,
              })),
            };
          }
          const pts = x.points.map((p) => ({ ...p }));
          if (x.type === "long" || x.type === "short") {
            if (g.index === 0) pts[0] = cur.point;
            else {
              pts[g.index].price = cur.point.price;
              pts[1].time = pts[2].time = Math.max(cur.point.time, pts[0].time + sec);
            }
          } else pts[g.index] = cur.point;
          return { ...x, points: pts };
        }),
      );
    };
    const onUp = () => {
      drag.current = null;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  // Keyboard: Delete removes the selected drawing, Escape cancels.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") return;
      if (e.key === "Escape") {
        setDraft(null);
        onSelect(null);
        onToolDone();
      }
      if ((e.key === "Delete" || e.key === "Backspace") && selectedId) {
        const d = drawings.find((x) => x.id === selectedId);
        if (d && !d.locked) {
          onChange(drawings.filter((x) => x.id !== selectedId));
          onSelect(null);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawings, selectedId, onChange, onSelect, onToolDone]);

  if (!chart || !series || !size.w) return null;

  const W = size.w;
  const H = size.h;
  const all = draft ? [...drawings, draft] : drawings;

  // ---- render one drawing ----
  const render = (d: Drawing) => {
    const sel = d.id === selectedId || d === draft;
    const pts = d.points.map(toPx);
    if (pts.some((p) => !p)) return null;
    const P = pts as Px[];
    const stroke = { stroke: d.color, strokeWidth: d.width, fill: "none" };
    const hitProps = {
      onPointerDown: (e: React.PointerEvent) => startDrag(e, d, null),
      style: { pointerEvents: tool ? "none" : "auto", cursor: d.locked ? "default" : "move" } as React.CSSProperties,
    };
    const handles: Px[] = [];
    let body: React.ReactNode = null;
    let hit: React.ReactNode = null;

    const extend = (a: Px, b: Px, back: boolean) => {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const k = 5000 / (Math.hypot(dx, dy) || 1);
      const end = { x: b.x + dx * k, y: b.y + dy * k };
      const start = back ? { x: a.x - dx * k, y: a.y - dy * k } : a;
      return [start, end] as const;
    };

    switch (d.type) {
      case "trendline":
      case "ray":
      case "extended": {
        const [a, b] = d.type === "trendline" ? [P[0], P[1]] : extend(P[0], P[1], d.type === "extended");
        body = <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} {...stroke} />;
        hit = <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="transparent" strokeWidth={12} {...hitProps} />;
        handles.push(P[0], P[1]);
        break;
      }
      case "hline":
      case "hray": {
        const x0 = d.type === "hline" ? 0 : P[0].x;
        body = (
          <>
            <line x1={x0} y1={P[0].y} x2={W} y2={P[0].y} {...stroke} />
            <text x={W - 4} y={P[0].y - 4} fill={d.color} fontSize={11} textAnchor="end">{fmt(d.points[0].price)}</text>
          </>
        );
        hit = <line x1={x0} y1={P[0].y} x2={W} y2={P[0].y} stroke="transparent" strokeWidth={12} {...hitProps} />;
        handles.push(d.type === "hline" ? { x: W / 2, y: P[0].y } : P[0]);
        break;
      }
      case "vline": {
        body = <line x1={P[0].x} y1={0} x2={P[0].x} y2={H} {...stroke} />;
        hit = <line x1={P[0].x} y1={0} x2={P[0].x} y2={H} stroke="transparent" strokeWidth={12} {...hitProps} />;
        handles.push({ x: P[0].x, y: H / 2 });
        break;
      }
      case "rect": {
        const x = Math.min(P[0].x, P[1].x), y = Math.min(P[0].y, P[1].y);
        const w = Math.abs(P[1].x - P[0].x), h = Math.abs(P[1].y - P[0].y);
        body = <rect x={x} y={y} width={w} height={h} stroke={d.color} strokeWidth={d.width} fill={`${d.color}22`} />;
        hit = <rect x={x} y={y} width={w} height={h} fill="transparent" stroke="transparent" strokeWidth={10} {...hitProps} />;
        handles.push(P[0], P[1]);
        break;
      }
      case "measure": {
        const x = Math.min(P[0].x, P[1].x), y = Math.min(P[0].y, P[1].y);
        const w = Math.abs(P[1].x - P[0].x), h = Math.abs(P[1].y - P[0].y);
        const dp = d.points[1].price - d.points[0].price;
        const pct = (dp / d.points[0].price) * 100;
        const bars = Math.round(timeToLogical(candles, sec, d.points[1].time) - timeToLogical(candles, sec, d.points[0].time));
        const c = dp >= 0 ? "#3b82f6" : "#ef4444";
        body = (
          <>
            <rect x={x} y={y} width={w} height={h} fill={`${c}33`} />
            <line x1={P[0].x} y1={(P[0].y + P[1].y) / 2} x2={P[1].x} y2={(P[0].y + P[1].y) / 2} stroke={c} strokeWidth={1} />
            <line x1={(P[0].x + P[1].x) / 2} y1={P[0].y} x2={(P[0].x + P[1].x) / 2} y2={P[1].y} stroke={c} strokeWidth={1} />
            <g transform={`translate(${(P[0].x + P[1].x) / 2}, ${dp >= 0 ? y - 8 : y + h + 8})`}>
              <rect x={-80} y={-26} width={160} height={36} rx={4} fill={c} />
              <text y={-12} fill="#fff" fontSize={11} textAnchor="middle">{`${dp >= 0 ? "+" : ""}${fmt(dp)} (${pct.toFixed(2)}%)`}</text>
              <text y={3} fill="#fff" fontSize={11} textAnchor="middle">{`${bars} bars`}</text>
            </g>
          </>
        );
        hit = <rect x={x} y={y} width={w} height={h} fill="transparent" {...hitProps} />;
        handles.push(P[0], P[1]);
        break;
      }
      case "fib": {
        const x1 = Math.min(P[0].x, P[1].x), x2 = Math.max(P[0].x, P[1].x);
        const [a, b] = d.points;
        const levels = FIB_LEVELS.map((lvl) => {
          const price = b.price + (a.price - b.price) * lvl;
          return { lvl, price, y: series.priceToCoordinate(price) ?? 0 };
        });
        body = (
          <>
            {levels.slice(1).map((l, i) => (
              <rect key={l.lvl} x={x1} y={Math.min(l.y, levels[i].y)} width={x2 - x1} height={Math.abs(l.y - levels[i].y)} fill={`${FIB_COLORS[i + 1]}18`} />
            ))}
            {levels.map((l, i) => (
              <g key={l.lvl}>
                <line x1={x1} y1={l.y} x2={x2} y2={l.y} stroke={FIB_COLORS[i]} strokeWidth={1} />
                <text x={x1 - 4} y={l.y + 4} fill={FIB_COLORS[i]} fontSize={11} textAnchor="end">{`${l.lvl} (${fmt(l.price)})`}</text>
              </g>
            ))}
            <line x1={P[0].x} y1={P[0].y} x2={P[1].x} y2={P[1].y} stroke={d.color} strokeWidth={1} strokeDasharray="4 4" />
          </>
        );
        hit = <rect x={x1} y={Math.min(P[0].y, P[1].y)} width={x2 - x1} height={Math.abs(P[1].y - P[0].y)} fill="transparent" {...hitProps} />;
        handles.push(P[0], P[1]);
        break;
      }
      case "long":
      case "short": {
        const [entry, stop, target] = P;
        const x1 = Math.min(entry.x, stop.x), x2 = Math.max(entry.x, stop.x);
        const ep = d.points[0].price, sp = d.points[1].price, tp = d.points[2].price;
        const risk = Math.abs(ep - sp);
        const reward = Math.abs(tp - ep);
        const rr = risk ? reward / risk : 0;
        body = (
          <>
            <rect x={x1} y={Math.min(entry.y, target.y)} width={x2 - x1} height={Math.abs(target.y - entry.y)} fill="#22c55e33" />
            <rect x={x1} y={Math.min(entry.y, stop.y)} width={x2 - x1} height={Math.abs(stop.y - entry.y)} fill="#ef444433" />
            <line x1={x1} y1={entry.y} x2={x2} y2={entry.y} stroke="#a1a1aa" strokeWidth={1} />
            <text x={x1 + 4} y={target.y + (target.y < entry.y ? 14 : -6)} fill="#22c55e" fontSize={11}>{`Target ${fmt(tp)} (${((Math.abs(tp - ep) / ep) * 100).toFixed(2)}%)`}</text>
            <text x={x1 + 4} y={stop.y + (stop.y > entry.y ? -6 : 14)} fill="#ef4444" fontSize={11}>{`Stop ${fmt(sp)} (${((risk / ep) * 100).toFixed(2)}%)`}</text>
            <text x={x1 + 4} y={entry.y + (target.y < entry.y ? 14 : -6)} fill="#e4e4e7" fontSize={11}>{`${d.type === "long" ? "Long" : "Short"} ${fmt(ep)} · R:R ${rr.toFixed(2)}`}</text>
          </>
        );
        hit = <rect x={x1} y={Math.min(target.y, stop.y)} width={x2 - x1} height={Math.abs(target.y - stop.y)} fill="transparent" {...hitProps} />;
        handles.push(entry, stop, { x: stop.x, y: target.y });
        break;
      }
      case "text": {
        body = <text x={P[0].x} y={P[0].y} fill={d.color} fontSize={12 + d.width * 2}>{d.text || "Text"}</text>;
        hit = <rect x={P[0].x - 4} y={P[0].y - 14 - d.width * 2} width={Math.max(40, (d.text?.length ?? 4) * (7 + d.width))} height={20 + d.width * 2} fill="transparent" {...hitProps} />;
        if (sel) handles.push(P[0]);
        break;
      }
    }

    return (
      <g key={d.id} opacity={hidden && d !== draft ? 0 : 1}>
        {body}
        {!hidden && hit}
        {sel &&
          !hidden &&
          handles.map((h, i) => (
            <circle
              key={i}
              cx={h.x}
              cy={h.y}
              r={5}
              fill="#09090b"
              stroke={d.locked ? "#71717a" : "#3b82f6"}
              strokeWidth={2}
              style={{ pointerEvents: tool || d.locked ? "none" : "auto", cursor: "grab" }}
              onPointerDown={(e) => startDrag(e, d, i)}
            />
          ))}
      </g>
    );
  };

  // ---- alert lines: dashed amber line + label; drag to change the price, × to cancel ----
  function startAlertDrag(e: React.PointerEvent, a: PriceAlert) {
    e.stopPropagation();
    e.preventDefault();
    if (tool) return;
    let latest = a.price!;
    const onMove = (ev: PointerEvent) => {
      const y = local(ev).y;
      const p = series?.coordinateToPrice(y);
      if (p == null) return;
      latest = p;
      setAlertDrag({ id: a.id, price: p });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setAlertDrag(null);
      if (latest !== a.price) onAlertMove(a.id, Number(latest.toFixed(Math.abs(latest) >= 1000 ? 2 : Math.abs(latest) >= 1 ? 4 : 6)));
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  const renderAlert = (a: PriceAlert) => {
    const price = alertDrag?.id === a.id ? alertDrag.price : a.price!;
    const y = series.priceToCoordinate(price);
    if (y === null) return null;
    const label = `${conditionText[a.condition]} ${fmt(price)}`;
    const w = 34 + label.length * 6.4;
    const ev = { pointerEvents: tool ? "none" : "auto" } as React.CSSProperties;
    return (
      <g key={`alert-${a.id}`}>
        <line x1={0} y1={y} x2={W} y2={y} stroke="#f59e0b" strokeWidth={1} strokeDasharray="6 4" />
        <line x1={0} y1={y} x2={W} y2={y} stroke="transparent" strokeWidth={10} style={{ ...ev, cursor: "ns-resize" }} onPointerDown={(e) => startAlertDrag(e, a)} />
        <g transform={`translate(${W - w - 70}, ${y - 10})`}>
          <rect width={w} height={20} rx={3} fill="#f59e0b" style={{ ...ev, cursor: "ns-resize" }} onPointerDown={(e) => startAlertDrag(e, a)} />
          <text x={8} y={14} fontSize={11} fill="#18181b" style={{ pointerEvents: "none" }}>{`🔔 ${label}`}</text>
          <g
            transform={`translate(${w + 2}, 0)`}
            style={{ ...ev, cursor: "pointer" }}
            onPointerDown={(e) => {
              e.stopPropagation();
              onAlertRemove(a.id);
            }}
          >
            <rect width={20} height={20} rx={3} fill="#27272a" stroke="#f59e0b" />
            <path d="M6 6l8 8M14 6l-8 8" stroke="#f59e0b" strokeWidth={1.6} />
          </g>
        </g>
      </g>
    );
  };

  const selected = drawings.find((d) => d.id === selectedId);
  const update = (d: Drawing) => onChange(drawings.map((x) => (x.id === d.id ? d : x)));

  return (
    <>
      <svg
        ref={svg}
        width={W}
        height={H}
        className="absolute left-0 top-0 z-[5]"
        style={{ pointerEvents: tool ? "auto" : "none", cursor: tool ? "crosshair" : undefined }}
        onPointerDown={onCanvasDown}
        onPointerMove={onCanvasMove}
        onPointerUp={onCanvasUp}
      >
        {/* eslint-disable-next-line react-hooks/refs -- refs are only read inside pointer handlers */}
        {all.map(render)}
        {!hidden && alertLines.map(renderAlert)}
      </svg>

      {/* Floating toolbar for the selected drawing */}
      {selected && !hidden && (
        <div className="absolute left-1/2 top-10 z-20 flex -translate-x-1/2 items-center gap-1 rounded-md border border-zinc-700 bg-zinc-900/95 px-2 py-1 shadow-lg">
          {PALETTE.map((c) => (
            <button
              key={c}
              title={c}
              onClick={() => update({ ...selected, color: c })}
              className={`h-4 w-4 rounded-full border ${selected.color === c ? "border-white" : "border-transparent"}`}
              style={{ background: c }}
            />
          ))}
          <span className="mx-1 h-4 w-px bg-zinc-700" />
          {[1, 2, 3, 4].map((w) => (
            <button
              key={w}
              title={`Width ${w}`}
              onClick={() => update({ ...selected, width: w })}
              className={`grid h-6 w-6 place-items-center rounded ${selected.width === w ? "bg-zinc-700" : "hover:bg-zinc-800"}`}
            >
              <span className="w-3.5 rounded bg-zinc-300" style={{ height: w }} />
            </button>
          ))}
          {selected.type === "text" && (
            <input
              value={selected.text ?? ""}
              onChange={(e) => update({ ...selected, text: e.target.value })}
              className="ml-1 w-32 rounded border border-zinc-700 bg-zinc-950 px-1.5 py-0.5 text-xs outline-none"
            />
          )}
          <span className="mx-1 h-4 w-px bg-zinc-700" />
          {LINE_TYPES.includes(selected.type) && (
            <button title="Add alert on this line" onClick={() => onCreateAlert(selected)} className="rounded p-1 text-zinc-300 hover:bg-zinc-800">
              <BellIcon />
            </button>
          )}
          <button
            title={selected.locked ? "Unlock" : "Lock"}
            onClick={() => update({ ...selected, locked: !selected.locked })}
            className="rounded p-1 text-zinc-300 hover:bg-zinc-800"
          >
            {selected.locked ? <LockIcon /> : <UnlockIcon />}
          </button>
          <button
            title="Delete (Del)"
            onClick={() => {
              onChange(drawings.filter((x) => x.id !== selected.id));
              onSelect(null);
            }}
            className="rounded p-1 text-zinc-300 hover:bg-zinc-800 hover:text-red-400"
          >
            <TrashIcon />
          </button>
        </div>
      )}
    </>
  );
}


