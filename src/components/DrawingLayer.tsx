"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { IChartApi, ISeriesApi, Logical } from "lightweight-charts";
import type { Candle } from "@/lib/binance";
import { conditionText, type PriceAlert } from "@/lib/alerts";
import { formatDateTime } from "@/lib/chartTime";
import {
  DASH,
  FIBEXT_LEVELS,
  FIB_COLORS,
  FIB_LEVELS,
  INTERVAL_SECONDS,
  LINE_TOOLS,
  PALETTE,
  drawingId,
  logicalToTime,
  newDrawing,
  positionPoints,
  snapPrice,
  timeToLogical,
  toolDef,
  type Drawing,
  type LineStyleName,
  type Point,
  type ToolType,
} from "@/lib/drawings";
import { BellIcon, CopyIcon, GearIcon, LockIcon, TrashIcon, UnlockIcon } from "./icons";

type Px = { x: number; y: number };
export type ChangeMode = "commit" | "transient" | "end";

function fmt(p: number) {
  const a = Math.abs(p);
  const d = a >= 1000 ? 2 : a >= 1 ? 4 : 6;
  return p.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
}
const roundP = (p: number) => Number(p.toFixed(Math.abs(p) >= 1000 ? 2 : Math.abs(p) >= 1 ? 5 : 8));

function fmtDuration(sec: number) {
  const s = Math.abs(sec);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return [d && `${d}d`, h && `${h}h`, m && `${m}m`].filter(Boolean).join(" ") || "0m";
}

/** Extend segment a→b in pixel space (far beyond the screen). */
function far(a: Px, b: Px, k = 6000): Px {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  return { x: b.x + (dx / len) * k, y: b.y + (dy / len) * k };
}

/** Shift-drag: snap the end point to horizontal, vertical or 45° from the anchor. */
function snapAngle(anchor: Px, p: Px): Px {
  const dx = p.x - anchor.x;
  const dy = p.y - anchor.y;
  const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
  const len = Math.hypot(dx, dy);
  return { x: anchor.x + Math.cos(ang) * len, y: anchor.y + Math.sin(ang) * len };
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
  stayInDrawing,
  magnet,
  hidden,
  lockAll,
  selectedId,
  onSelect,
  onCreateAlert,
  onOpenSettings,
  alertLines,
  onAlertMove,
  onAlertRemove,
  tz = "local",
  active = true,
}: {
  chart: IChartApi | null;
  series: ISeriesApi<"Candlestick"> | null;
  candles: Candle[];
  interval: string;
  drawings: Drawing[];
  onChange: (d: Drawing[], mode?: ChangeMode) => void;
  tool: ToolType | null;
  onToolDone: () => void;
  stayInDrawing: boolean;
  magnet: boolean;
  hidden: boolean;
  lockAll: boolean;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onCreateAlert: (d: Drawing) => void;
  onOpenSettings: (d: Drawing) => void;
  alertLines: PriceAlert[];
  onAlertMove: (id: string, price: number) => void;
  onAlertRemove: (id: string) => void;
  tz?: string;
  active?: boolean;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0, axisTop: 0 });
  const [, setVersion] = useState(0);
  const [draft, setDraft] = useState<Drawing | null>(null);
  const [stage, setStage] = useState(1); // which point of the draft is following the mouse
  const [alertDrag, setAlertDrag] = useState<{ id: string; price: number } | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; id: string } | null>(null);
  const [pop, setPop] = useState<"color" | "width" | "style" | null>(null);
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
      const axisTop = chart.chartElement().clientHeight - chart.timeScale().height();
      const s = `${r?.from},${r?.to},${series.priceToCoordinate(ref)},${series.priceToCoordinate(ref * 1.01)},${ps.width},${ps.height},${axisTop}`;
      if (s !== sig) {
        sig = s;
        setSize({ w: ps.width, h: ps.height, axisTop });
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
      return { point: { time: logicalToTime(candles, sec, logical), price: roundP(price) }, logical };
    },
    [chart, series, candles, sec],
  );

  const local = (e: { clientX: number; clientY: number }): Px => {
    const r = svg.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  /** Mouse position → chart point, with magnet and Shift angle snapping relative to an anchor point. */
  const pointAt = (at: Px, shift: boolean, anchor: Point | null, useMagnet: boolean) => {
    let pos = at;
    if (shift && anchor) {
      const a = toPx(anchor);
      if (a) pos = snapAngle(a, at);
    }
    return fromPx(pos.x, pos.y, useMagnet && !shift);
  };

  // ---- creating drawings ----
  const totalPoints = (t: ToolType) => {
    const n = toolDef(t).points;
    return n === "free" ? 0 : n;
  };

  const placePoint = (d: Drawing, idx: number, p: Point): Drawing => {
    if (d.type === "long" || d.type === "short") {
      const entry = d.points[0];
      let stopPrice = p.price;
      if (d.type === "long" && stopPrice > entry.price) stopPrice = entry.price - (stopPrice - entry.price);
      if (d.type === "short" && stopPrice < entry.price) stopPrice = entry.price + (entry.price - stopPrice);
      return { ...d, points: positionPoints(entry, { time: Math.max(p.time, entry.time + sec * 10), price: stopPrice }) };
    }
    const pts = d.points.slice(0, idx);
    pts[idx] = p;
    // channel / fib extension / pitchfork: keep a placeholder third point until it's placed
    return { ...d, points: pts };
  };

  const finish = (d: Drawing) => {
    onChange([...drawings, d], "commit");
    setDraft(null);
    setStage(1);
    onSelect(d.id);
    if (!stayInDrawing) onToolDone();
  };

  function onCanvasDown(e: React.PointerEvent) {
    if (!tool || e.button !== 0) return;
    e.preventDefault();
    const at = local(e);
    if (toolDef(tool).points === "free") {
      const hit = fromPx(at.x, at.y, false);
      if (!hit) return;
      const d = newDrawing(tool, hit.point, drawingId());
      d.points = [hit.point];
      setDraft(d);
      downAt.current = at;
      return;
    }
    if (draft) {
      const hit = pointAt(at, e.shiftKey, draft.points[stage - 1] ?? null, magnet);
      if (!hit) return;
      const next = placePoint(draft, stage, hit.point);
      if (stage + 1 >= totalPoints(tool) || tool === "long" || tool === "short") return finish(next);
      setDraft({ ...next, points: [...next.points, hit.point] });
      setStage(stage + 1);
      return;
    }
    const hit = fromPx(at.x, at.y, magnet);
    if (!hit) return;
    const d = newDrawing(tool, hit.point, drawingId());
    if (totalPoints(tool) === 1) return finish(d);
    downAt.current = at;
    setDraft(d);
    setStage(1);
  }

  function onCanvasMove(e: React.PointerEvent) {
    if (!draft) return;
    const at = local(e);
    if (draft.type === "brush") {
      if (!downAt.current) return;
      const hit = fromPx(at.x, at.y, false);
      if (hit) setDraft({ ...draft, points: [...draft.points, hit.point] });
      return;
    }
    const hit = pointAt(at, e.shiftKey, draft.points[stage - 1] ?? null, magnet);
    if (hit) setDraft(placePoint(draft, stage, hit.point));
  }

  function onCanvasUp(e: React.PointerEvent) {
    if (!draft || !downAt.current) return;
    const at = local(e);
    const moved = Math.hypot(at.x - downAt.current.x, at.y - downAt.current.y) > 6;
    downAt.current = null;
    if (draft.type === "brush") {
      if (draft.points.length > 1) finish(draft);
      else setDraft(null);
      return;
    }
    // Drag-to-create: releasing after a drag places point 2.
    if (moved && stage === 1) {
      const hit = pointAt(at, e.shiftKey, draft.points[0], magnet);
      const next = hit ? placePoint(draft, 1, hit.point) : draft;
      if (totalPoints(draft.type) <= 2 || draft.type === "long" || draft.type === "short") finish(next);
      else {
        setDraft({ ...next, points: [...next.points, next.points[1]] });
        setStage(2);
      }
    }
  }

  // ---- moving / editing existing drawings ----
  function startDrag(e: React.PointerEvent, d: Drawing, index: number | null) {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    onSelect(d.id);
    setMenu(null);
    if (d.locked || lockAll || tool) return;
    const start = local(e);
    const startHit = fromPx(start.x, start.y, false);
    if (!startHit) return;
    const orig = d.points.map((p) => ({ ...p }));
    let moved = false;

    const onMove = (ev: PointerEvent) => {
      const pos = local(ev);
      if (!moved && Math.hypot(pos.x - start.x, pos.y - start.y) < 3) return;
      moved = true;
      const pts = orig.map((p) => ({ ...p }));
      if (index === null) {
        const cur = fromPx(pos.x, pos.y, false);
        if (!cur) return;
        const dl = cur.logical - startHit.logical;
        const dp = cur.point.price - startHit.point.price;
        pts.forEach((p, i) => {
          pts[i] = { time: logicalToTime(candles, sec, timeToLogical(candles, sec, orig[i].time) + dl), price: roundP(orig[i].price + dp) };
        });
      } else {
        const anchorIdx = d.points.length === 2 ? 1 - index : null;
        const cur = pointAt(pos, ev.shiftKey, anchorIdx !== null ? orig[anchorIdx] : null, magnet);
        if (!cur) return;
        if (d.type === "long" || d.type === "short") {
          if (index === 0) pts[0] = cur.point;
          else {
            pts[index].price = cur.point.price;
            pts[1].time = pts[2].time = Math.max(cur.point.time, pts[0].time + sec);
          }
        } else pts[index] = cur.point;
      }
      onChange(
        drawings.map((x) => (x.id === d.id ? { ...x, points: pts } : x)),
        "transient",
      );
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      if (moved) onChange(latest.current, "end");
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }
  // latest drawings for the drag "end" commit
  const latest = useRef(drawings);
  useEffect(() => {
    latest.current = drawings;
  }, [drawings]);

  function openMenu(e: React.MouseEvent, d: Drawing) {
    e.preventDefault();
    e.stopPropagation();
    onSelect(d.id);
    const r = svg.current!.getBoundingClientRect();
    setMenu({ x: e.clientX - r.left, y: e.clientY - r.top, id: d.id });
  }

  // Keyboard: Delete removes, Escape cancels, Ctrl+D clones.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (!active || el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT") return;
      if (e.key === "Escape") {
        if (draft && draft.type !== "brush" && stage > 1 && totalPoints(draft.type) === 3) {
          // finish a 3-point tool early is not meaningful; cancel it
        }
        setDraft(null);
        setStage(1);
        setMenu(null);
        onSelect(null);
        onToolDone();
      }
      const sel = drawings.find((x) => x.id === selectedId);
      if (!sel) return;
      if ((e.key === "Delete" || e.key === "Backspace") && !sel.locked) {
        onChange(drawings.filter((x) => x.id !== sel.id), "commit");
        onSelect(null);
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") {
        e.preventDefault();
        clone(sel);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function clone(d: Drawing) {
    const c: Drawing = {
      ...d,
      id: drawingId(),
      locked: false,
      points: d.points.map((p) => ({ time: p.time + sec * 5, price: p.price })),
    };
    onChange([...drawings, c], "commit");
    onSelect(c.id);
  }

  const update = (d: Drawing) => onChange(drawings.map((x) => (x.id === d.id ? d : x)), "commit");

  if (!chart || !series || !size.w) return null;
  const W = size.w;
  const H = size.h;
  const all = draft ? [...drawings, draft] : drawings;
  const interactive = !tool;

  // ---- rendering ----
  const render = (d: Drawing) => {
    const isDraft = d === draft;
    const sel = d.id === selectedId || isDraft;
    const P = d.points.map(toPx);
    if (P.some((p) => !p)) return null;
    const pts = P as Px[];
    const dash = DASH[d.lineStyle ?? "solid"];
    const st = { stroke: d.color, strokeWidth: d.width, strokeDasharray: dash, fill: "none" };
    const hitStyle: React.CSSProperties = { pointerEvents: interactive ? "auto" : "none", cursor: d.locked || lockAll ? "pointer" : "move" };
    const hp = {
      onPointerDown: (e: React.PointerEvent) => startDrag(e, d, null),
      onContextMenu: (e: React.MouseEvent) => openMenu(e, d),
      style: hitStyle,
    };
    const hitLine = (a: Px, b: Px, key?: string) => (
      <line key={key} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="transparent" strokeWidth={12} {...hp} />
    );
    let handles: Px[] = pts;
    let body: React.ReactNode = null;
    let hit: React.ReactNode = null;
    const fillA = d.fillOpacity ?? 0.15;
    const hex = (a: number) => Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16).padStart(2, "0");

    switch (d.type) {
      case "trendline":
      case "ray":
      case "extended":
      case "infoline":
      case "arrow": {
        if (pts.length < 2) return null;
        let a = pts[0];
        let b = pts[1];
        const extR = d.type === "ray" || d.type === "extended" || d.extendRight;
        const extL = d.type === "extended" || d.extendLeft;
        if (extR) b = far(pts[0], pts[1]);
        if (extL) a = far(pts[1], pts[0]);
        body = (
          <>
            {d.type === "arrow" && (
              <defs>
                <marker id={`ah-${d.id}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth={4 + d.width} markerHeight={4 + d.width} orient="auto-start-reverse">
                  <path d="M0,0 L10,5 L0,10 z" fill={d.color} />
                </marker>
              </defs>
            )}
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} {...st} markerEnd={d.type === "arrow" ? `url(#ah-${d.id})` : undefined} />
          </>
        );
        if (d.type === "infoline") {
          const [p0, p1] = d.points;
          const dp = p1.price - p0.price;
          const bars = Math.round(timeToLogical(candles, sec, p1.time) - timeToLogical(candles, sec, p0.time));
          const ang = (Math.atan2(-(pts[1].y - pts[0].y), pts[1].x - pts[0].x) * 180) / Math.PI;
          const lines = [`${dp >= 0 ? "+" : ""}${fmt(dp)} (${((dp / p0.price) * 100).toFixed(2)}%)`, `${bars} bars, ${fmtDuration(p1.time - p0.time)}`, `${ang.toFixed(1)}°`];
          body = (
            <>
              {body}
              <g transform={`translate(${pts[1].x + 10}, ${pts[1].y + 6})`}>
                <rect width={150} height={50} rx={4} fill="#18181bee" stroke={d.color} />
                {lines.map((l, i) => (
                  <text key={i} x={8} y={16 + i * 14} fontSize={11} fill="#e4e4e7">{l}</text>
                ))}
              </g>
            </>
          );
        }
        hit = hitLine(a, b);
        break;
      }
      case "hline":
      case "hray": {
        const x0 = d.type === "hline" ? 0 : pts[0].x;
        body = (
          <>
            <line x1={x0} y1={pts[0].y} x2={W} y2={pts[0].y} {...st} />
            <text x={W - 4} y={pts[0].y - 4} fill={d.color} fontSize={11} textAnchor="end">{fmt(d.points[0].price)}</text>
          </>
        );
        hit = hitLine({ x: x0, y: pts[0].y }, { x: W, y: pts[0].y });
        handles = [d.type === "hline" ? { x: W / 2, y: pts[0].y } : pts[0]];
        break;
      }
      case "vline": {
        body = <line x1={pts[0].x} y1={0} x2={pts[0].x} y2={H} {...st} />;
        hit = hitLine({ x: pts[0].x, y: 0 }, { x: pts[0].x, y: H });
        handles = [{ x: pts[0].x, y: H / 2 }];
        break;
      }
      case "crossline": {
        body = (
          <>
            <line x1={0} y1={pts[0].y} x2={W} y2={pts[0].y} {...st} />
            <line x1={pts[0].x} y1={0} x2={pts[0].x} y2={H} {...st} />
          </>
        );
        hit = (
          <>
            {hitLine({ x: 0, y: pts[0].y }, { x: W, y: pts[0].y }, "h")}
            {hitLine({ x: pts[0].x, y: 0 }, { x: pts[0].x, y: H }, "v")}
          </>
        );
        break;
      }
      case "channel": {
        if (pts.length < 2) return null;
        const [a, b] = pts;
        const c = pts[2] ?? b;
        // offset of the third point from the base line, in pixels (vertical)
        const t = b.x === a.x ? 0 : (c.x - a.x) / (b.x - a.x);
        const off = c.y - (a.y + (b.y - a.y) * t);
        const a2 = { x: a.x, y: a.y + off };
        const b2 = { x: b.x, y: b.y + off };
        body = (
          <>
            <polygon points={`${a.x},${a.y} ${b.x},${b.y} ${b2.x},${b2.y} ${a2.x},${a2.y}`} fill={`${d.color}${hex(fillA)}`} stroke="none" />
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} {...st} />
            <line x1={a2.x} y1={a2.y} x2={b2.x} y2={b2.y} {...st} />
            <line x1={a.x} y1={a.y + off / 2} x2={b.x} y2={b.y + off / 2} stroke={d.color} strokeWidth={1} strokeDasharray="4 4" />
          </>
        );
        hit = (
          <polygon points={`${a.x},${a.y} ${b.x},${b.y} ${b2.x},${b2.y} ${a2.x},${a2.y}`} fill="transparent" stroke="transparent" strokeWidth={10} {...hp} />
        );
        handles = pts.length > 2 ? [a, b, { x: (a2.x + b2.x) / 2, y: (a2.y + b2.y) / 2 }] : [a, b];
        break;
      }
      case "rect": {
        if (pts.length < 2) return null;
        const x = Math.min(pts[0].x, pts[1].x), y = Math.min(pts[0].y, pts[1].y);
        const w = Math.abs(pts[1].x - pts[0].x), h = Math.abs(pts[1].y - pts[0].y);
        body = <rect x={x} y={y} width={w} height={h} {...st} fill={`${d.color}${hex(fillA)}`} />;
        hit = <rect x={x} y={y} width={w} height={h} fill="transparent" stroke="transparent" strokeWidth={10} {...hp} />;
        break;
      }
      case "brush": {
        const path = pts.map((p, i) => `${i ? "L" : "M"}${p.x},${p.y}`).join(" ");
        body = <path d={path} {...st} strokeLinejoin="round" strokeLinecap="round" />;
        hit = <path d={path} fill="none" stroke="transparent" strokeWidth={12} {...hp} />;
        handles = [];
        break;
      }
      case "arrowup":
      case "arrowdown": {
        const up = d.type === "arrowup";
        const { x, y } = pts[0];
        const s = 8 + d.width * 2;
        const pathD = up
          ? `M${x},${y} l${s},${s} h${-s / 2} v${s} h${-s} v${-s} h${-s / 2} z`
          : `M${x},${y} l${s},${-s} h${-s / 2} v${-s} h${-s} v${s} h${-s / 2} z`;
        body = <path d={pathD} fill={d.color} />;
        hit = <path d={pathD} fill="transparent" {...hp} />;
        break;
      }
      case "text": {
        const fs = d.fontSize ?? 14;
        const lines = (d.text || "Text").split("\n");
        const w = Math.max(...lines.map((l) => l.length)) * fs * 0.6 + 12;
        const h = lines.length * fs * 1.25 + 8;
        body = (
          <g transform={`translate(${pts[0].x}, ${pts[0].y})`}>
            {d.textBg && <rect x={-6} y={-fs - 4} width={w} height={h} rx={4} fill={`${d.color}33`} stroke={d.color} />}
            {lines.map((l, i) => (
              <text key={i} y={i * fs * 1.25} fill={d.color} fontSize={fs}>{l}</text>
            ))}
          </g>
        );
        hit = <rect x={pts[0].x - 6} y={pts[0].y - fs - 4} width={w} height={h} fill="transparent" {...hp} />;
        handles = sel ? [pts[0]] : [];
        break;
      }
      case "fib":
      case "fibext": {
        if (pts.length < 2) return null;
        const ext = d.type === "fibext";
        if (ext && pts.length < 3) {
          body = <line x1={pts[0].x} y1={pts[0].y} x2={pts[1].x} y2={pts[1].y} stroke={d.color} strokeDasharray="4 4" />;
          break;
        }
        const [a, b] = d.points;
        const base = ext ? d.points[2] : b;
        const x1 = ext ? pts[2].x : Math.min(pts[0].x, pts[1].x);
        const x2 = ext ? pts[2].x + Math.max(60, Math.abs(pts[1].x - pts[0].x)) : Math.max(pts[0].x, pts[1].x);
        const xr = d.extendRight ? W : x2;
        const lv = (ext ? FIBEXT_LEVELS : FIB_LEVELS).map((l) => {
          const price = ext ? base.price + (b.price - a.price) * l : b.price + (a.price - b.price) * l;
          return { l, price, y: series.priceToCoordinate(price) ?? 0 };
        });
        body = (
          <>
            {lv.slice(1).map((l, i) => (
              <rect key={l.l} x={x1} y={Math.min(l.y, lv[i].y)} width={xr - x1} height={Math.abs(l.y - lv[i].y)} fill={`${FIB_COLORS[(i + 1) % FIB_COLORS.length]}14`} />
            ))}
            {lv.map((l, i) => (
              <g key={l.l}>
                <line x1={x1} y1={l.y} x2={xr} y2={l.y} stroke={FIB_COLORS[i % FIB_COLORS.length]} strokeWidth={d.width} />
                <text x={x1 - 4} y={l.y + 4} fill={FIB_COLORS[i % FIB_COLORS.length]} fontSize={11} textAnchor="end">{`${l.l} (${fmt(l.price)})`}</text>
              </g>
            ))}
            <polyline points={pts.map((p) => `${p.x},${p.y}`).join(" ")} fill="none" stroke={d.color} strokeWidth={1} strokeDasharray="4 4" />
          </>
        );
        const top = Math.min(...lv.map((l) => l.y));
        const bot = Math.max(...lv.map((l) => l.y));
        hit = (
          <>
            <rect x={x1} y={top} width={xr - x1} height={bot - top} fill="transparent" {...hp} />
            {hitLine(pts[0], pts[1], "t")}
          </>
        );
        break;
      }
      case "pitchfork": {
        if (pts.length < 2) return null;
        if (pts.length < 3) {
          body = <line x1={pts[0].x} y1={pts[0].y} x2={pts[1].x} y2={pts[1].y} {...st} />;
          break;
        }
        const [p0, p1, p2] = pts;
        const m = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
        const dir = { x: m.x - p0.x, y: m.y - p0.y };
        const end = (p: Px) => far(p, { x: p.x + dir.x, y: p.y + dir.y });
        const e0 = far(p0, m), e1 = end(p1), e2 = end(p2);
        body = (
          <>
            <polygon points={`${p1.x},${p1.y} ${e1.x},${e1.y} ${e2.x},${e2.y} ${p2.x},${p2.y}`} fill={`${d.color}14`} />
            <line x1={p0.x} y1={p0.y} x2={e0.x} y2={e0.y} {...st} />
            <line x1={p1.x} y1={p1.y} x2={e1.x} y2={e1.y} {...st} />
            <line x1={p2.x} y1={p2.y} x2={e2.x} y2={e2.y} {...st} />
            <line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} {...st} />
          </>
        );
        hit = (
          <>
            {hitLine(p0, e0, "a")}
            {hitLine(p1, e1, "b")}
            {hitLine(p2, e2, "c")}
            {hitLine(p1, p2, "d")}
          </>
        );
        break;
      }
      case "measure":
      case "pricerange":
      case "daterange": {
        if (pts.length < 2) return null;
        const [a, b] = pts;
        const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
        const w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y);
        const dp = d.points[1].price - d.points[0].price;
        const bars = Math.round(timeToLogical(candles, sec, d.points[1].time) - timeToLogical(candles, sec, d.points[0].time));
        const c = d.type === "daterange" ? d.color : dp >= 0 ? "#3b82f6" : "#ef4444";
        const label: string[] = [];
        if (d.type !== "daterange") label.push(`${dp >= 0 ? "+" : ""}${fmt(dp)} (${((dp / d.points[0].price) * 100).toFixed(2)}%)`);
        if (d.type !== "pricerange") label.push(`${bars} bars, ${fmtDuration(d.points[1].time - d.points[0].time)}`);
        const cx = (a.x + b.x) / 2;
        const cy = (a.y + b.y) / 2;
        body = (
          <>
            <rect x={x} y={y} width={w} height={h} fill={`${c}2a`} />
            {d.type !== "pricerange" && <line x1={a.x} y1={cy} x2={b.x} y2={cy} stroke={c} strokeWidth={1} />}
            {d.type !== "daterange" && <line x1={cx} y1={a.y} x2={cx} y2={b.y} stroke={c} strokeWidth={1} />}
            <g transform={`translate(${cx}, ${dp >= 0 || d.type === "daterange" ? y - 8 : y + h + 8 + label.length * 15})`}>
              <rect x={-85} y={-label.length * 15 - 6} width={170} height={label.length * 15 + 8} rx={4} fill={c} />
              {label.map((l, i) => (
                <text key={i} y={-label.length * 15 + 6 + i * 15} fill="#fff" fontSize={11} textAnchor="middle">{l}</text>
              ))}
            </g>
          </>
        );
        hit = <rect x={x} y={y} width={Math.max(w, 6)} height={Math.max(h, 6)} fill="transparent" {...hp} />;
        break;
      }
      case "long":
      case "short": {
        const [entry, stop, target] = pts;
        const x1 = Math.min(entry.x, stop.x), x2 = Math.max(entry.x, stop.x);
        const ep = d.points[0].price, sp = d.points[1].price, tp = d.points[2].price;
        const risk = Math.abs(ep - sp);
        const rr = risk ? Math.abs(tp - ep) / risk : 0;
        const tUp = target.y < entry.y;
        body = (
          <>
            <rect x={x1} y={Math.min(entry.y, target.y)} width={x2 - x1} height={Math.abs(target.y - entry.y)} fill="#22c55e33" />
            <rect x={x1} y={Math.min(entry.y, stop.y)} width={x2 - x1} height={Math.abs(stop.y - entry.y)} fill="#ef444433" />
            <line x1={x1} y1={entry.y} x2={x2} y2={entry.y} stroke="#a1a1aa" strokeWidth={1} />
            <text x={x1 + 4} y={target.y + (tUp ? 14 : -6)} fill="#22c55e" fontSize={11}>{`Target ${fmt(tp)} (${((Math.abs(tp - ep) / ep) * 100).toFixed(2)}%)`}</text>
            <text x={x1 + 4} y={stop.y + (tUp ? -6 : 14)} fill="#ef4444" fontSize={11}>{`Stop ${fmt(sp)} (${((risk / ep) * 100).toFixed(2)}%)`}</text>
            <text x={x1 + 4} y={entry.y + (tUp ? 14 : -6)} fill="#e4e4e7" fontSize={11}>{`${d.type === "long" ? "Long" : "Short"} ${fmt(ep)} · R:R ${rr.toFixed(2)}`}</text>
          </>
        );
        hit = <rect x={x1} y={Math.min(target.y, stop.y)} width={x2 - x1} height={Math.abs(target.y - stop.y)} fill="transparent" {...hp} />;
        handles = [entry, stop, { x: stop.x, y: target.y }];
        break;
      }
    }

    const showHandles = sel && !hidden && !isDraft;
    return (
      <g key={d.id} opacity={hidden && !isDraft ? 0 : 1}>
        {body}
        {!hidden && hit}
        {showHandles &&
          handles.map((h, i) => (
            <circle
              key={i}
              cx={h.x}
              cy={h.y}
              r={5}
              fill="#09090b"
              stroke={d.locked || lockAll ? "#71717a" : "#3b82f6"}
              strokeWidth={2}
              style={{ pointerEvents: interactive && !d.locked && !lockAll ? "auto" : "none", cursor: "grab" }}
              onPointerDown={(e) => startDrag(e, d, i)}
              onContextMenu={(e) => openMenu(e, d)}
            />
          ))}
      </g>
    );
  };

  // ---- alert lines (drag to change price, × to cancel) ----
  function startAlertDrag(e: React.PointerEvent, a: PriceAlert) {
    e.stopPropagation();
    e.preventDefault();
    if (tool) return;
    let last = a.price!;
    const onMove = (ev: PointerEvent) => {
      const p = series?.coordinateToPrice(local(ev).y);
      if (p == null) return;
      last = roundP(p);
      setAlertDrag({ id: a.id, price: last });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setAlertDrag(null);
      if (last !== a.price) onAlertMove(a.id, last);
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
  const menuDrawing = menu ? drawings.find((d) => d.id === menu.id) : undefined;

  // Axis labels for the selected drawing (price on the right scale, time on the bottom scale).
  const axisLabels: { kind: "price" | "time"; pos: number; text: string }[] = [];
  if (selected && !hidden) {
    const ps = new Set<number>();
    const ts = new Set<number>();
    selected.points.forEach((p) => {
      if (selected.type !== "vline" && selected.type !== "daterange") ps.add(p.price);
      if (!["hline", "hray", "pricerange"].includes(selected.type)) ts.add(p.time);
    });
    if (selected.type === "brush") {
      ps.clear();
      ts.clear();
    }
    ps.forEach((p) => {
      const y = series.priceToCoordinate(p);
      if (y !== null && y >= 0 && y <= H) axisLabels.push({ kind: "price", pos: y, text: fmt(p) });
    });
    ts.forEach((t) => {
      const px = toPx({ time: t, price: selected.points[0].price });
      if (px && px.x >= 0 && px.x <= W)
        axisLabels.push({
          kind: "time",
          pos: px.x,
          text: formatDateTime(tz, t),
        });
    });
  }

  const tbBtn = "grid h-7 min-w-7 place-items-center rounded px-1 text-zinc-300 hover:bg-zinc-800";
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
        onContextMenu={(e) => {
          if (tool) {
            e.preventDefault();
            setDraft(null);
            onToolDone();
          }
        }}
      >
        {all.map(render)}
        {!hidden && alertLines.map(renderAlert)}
      </svg>

      {axisLabels.map((l, i) =>
        l.kind === "price" ? (
          <div key={i} className="pointer-events-none absolute z-20 rounded-sm bg-blue-600 px-1 font-mono text-[11px] text-white" style={{ left: W + 1, top: l.pos - 8 }}>
            {l.text}
          </div>
        ) : (
          <div
            key={i}
            className="pointer-events-none absolute z-20 -translate-x-1/2 rounded-sm bg-blue-600 px-1 text-[11px] text-white"
            style={{ left: l.pos, top: size.axisTop + 4 }}
          >
            {l.text}
          </div>
        ),
      )}

      {/* Floating toolbar for the selected drawing */}
      {selected && !hidden && !draft && (
        <div
          className="absolute left-1/2 top-10 z-20 flex -translate-x-1/2 items-center gap-0.5 rounded-md border border-zinc-700 bg-zinc-900/95 px-1 py-1 text-xs shadow-lg"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="relative">
            <button title="Colour" onClick={() => setPop(pop === "color" ? null : "color")} className={tbBtn}>
              <span className="h-4 w-4 rounded-sm border border-zinc-600" style={{ background: selected.color }} />
            </button>
            {pop === "color" && (
              <div className="absolute left-0 top-8 z-30 grid w-40 grid-cols-5 gap-1.5 rounded-md border border-zinc-700 bg-zinc-900 p-2">
                {PALETTE.map((c) => (
                  <button
                    key={c}
                    onClick={() => {
                      update({ ...selected, color: c });
                      setPop(null);
                    }}
                    className={`h-5 w-5 rounded ${selected.color === c ? "ring-2 ring-white" : ""}`}
                    style={{ background: c }}
                  />
                ))}
                <input
                  type="color"
                  value={selected.color.slice(0, 7)}
                  onChange={(e) => update({ ...selected, color: e.target.value })}
                  className="col-span-5 h-6 w-full cursor-pointer rounded bg-transparent"
                  title="Custom colour"
                />
              </div>
            )}
          </div>
          <div className="relative">
            <button title="Line width" onClick={() => setPop(pop === "width" ? null : "width")} className={`${tbBtn} gap-1`}>
              <span className="w-4 rounded bg-zinc-300" style={{ height: selected.width }} />
              <span className="text-[10px] text-zinc-400">{selected.width}px</span>
            </button>
            {pop === "width" && (
              <div className="absolute left-0 top-8 z-30 w-24 rounded-md border border-zinc-700 bg-zinc-900 py-1">
                {[1, 2, 3, 4].map((w) => (
                  <button
                    key={w}
                    onClick={() => {
                      update({ ...selected, width: w });
                      setPop(null);
                    }}
                    className={`flex w-full items-center gap-2 px-2 py-1.5 hover:bg-zinc-800 ${selected.width === w ? "text-emerald-400" : ""}`}
                  >
                    <span className="w-8 rounded bg-current" style={{ height: w }} /> {w}px
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="relative">
            <button title="Line style" onClick={() => setPop(pop === "style" ? null : "style")} className={tbBtn}>
              <svg width="20" height="8"><line x1="0" y1="4" x2="20" y2="4" stroke="currentColor" strokeWidth="2" strokeDasharray={DASH[selected.lineStyle ?? "solid"]} /></svg>
            </button>
            {pop === "style" && (
              <div className="absolute left-0 top-8 z-30 w-28 rounded-md border border-zinc-700 bg-zinc-900 py-1">
                {(["solid", "dashed", "dotted"] as LineStyleName[]).map((s) => (
                  <button
                    key={s}
                    onClick={() => {
                      update({ ...selected, lineStyle: s });
                      setPop(null);
                    }}
                    className={`flex w-full items-center gap-2 px-2 py-1.5 capitalize hover:bg-zinc-800 ${(selected.lineStyle ?? "solid") === s ? "text-emerald-400" : ""}`}
                  >
                    <svg width="28" height="6"><line x1="0" y1="3" x2="28" y2="3" stroke="currentColor" strokeWidth="2" strokeDasharray={DASH[s]} /></svg>
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>
          <span className="mx-0.5 h-4 w-px bg-zinc-700" />
          <button title="Settings" onClick={() => onOpenSettings(selected)} className={tbBtn}>
            <GearIcon />
          </button>
          {LINE_TOOLS.includes(selected.type) && (
            <button title="Add alert on this line" onClick={() => onCreateAlert(selected)} className={tbBtn}>
              <BellIcon />
            </button>
          )}
          <button title="Clone (Ctrl+D)" onClick={() => clone(selected)} className={tbBtn}>
            <CopyIcon />
          </button>
          <button title={selected.locked ? "Unlock" : "Lock"} onClick={() => update({ ...selected, locked: !selected.locked })} className={tbBtn}>
            {selected.locked ? <LockIcon /> : <UnlockIcon />}
          </button>
          <button
            title="Remove (Del)"
            onClick={() => {
              onChange(drawings.filter((x) => x.id !== selected.id), "commit");
              onSelect(null);
            }}
            className={`${tbBtn} hover:text-red-400`}
          >
            <TrashIcon />
          </button>
        </div>
      )}

      {/* Right-click menu */}
      {menu && menuDrawing && (
        <>
          <div className="fixed inset-0 z-30" onPointerDown={() => setMenu(null)} onContextMenu={(e) => { e.preventDefault(); setMenu(null); }} />
          <div className="absolute z-40 w-52 rounded-md border border-zinc-700 bg-zinc-900 py-1 text-sm shadow-2xl" style={{ left: Math.min(menu.x, W - 215), top: Math.min(menu.y, H - 250) }}>
            {[
              { label: "Settings…", act: () => onOpenSettings(menuDrawing) },
              { label: "Clone", hint: "Ctrl+D", act: () => clone(menuDrawing) },
              { label: menuDrawing.locked ? "Unlock" : "Lock", act: () => update({ ...menuDrawing, locked: !menuDrawing.locked }) },
              ...(LINE_TOOLS.includes(menuDrawing.type) ? [{ label: "Add alert", act: () => onCreateAlert(menuDrawing) }] : []),
              { label: "Bring to front", act: () => onChange([...drawings.filter((x) => x.id !== menuDrawing.id), menuDrawing], "commit") },
              { label: "Send to back", act: () => onChange([menuDrawing, ...drawings.filter((x) => x.id !== menuDrawing.id)], "commit") },
              {
                label: "Remove",
                hint: "Del",
                danger: true,
                act: () => {
                  onChange(drawings.filter((x) => x.id !== menuDrawing.id), "commit");
                  onSelect(null);
                },
              },
            ].map((it) => (
              <button
                key={it.label}
                onClick={() => {
                  it.act();
                  setMenu(null);
                }}
                className={`flex w-full items-center px-3 py-1.5 text-left hover:bg-zinc-800 ${"danger" in it && it.danger ? "text-red-400" : ""}`}
              >
                {it.label}
                {"hint" in it && it.hint && <span className="ml-auto text-xs text-zinc-500">{it.hint}</span>}
              </button>
            ))}
          </div>
        </>
      )}
    </>
  );
}
