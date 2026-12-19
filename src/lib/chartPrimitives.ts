// Canvas plugins ("series primitives") for lightweight-charts:
// - CloudFill shades the area between two lines (Ichimoku cloud).
// - VolumeProfile draws a horizontal volume histogram of the visible candles.
import type {
  IChartApi,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  SeriesAttachedParameter,
  SeriesType,
  Time,
  UTCTimestamp,
} from "lightweight-charts";
import type { CanvasRenderingTarget2D } from "fancy-canvas";
import type { Candle } from "./binance";
import { volumeProfile } from "./indicators";

type Attached = SeriesAttachedParameter<Time, SeriesType>;

abstract class Base implements ISeriesPrimitive<Time> {
  protected chart: IChartApi | null = null;
  protected series: ISeriesApi<SeriesType> | null = null;
  private requestUpdate: (() => void) | null = null;
  private views: IPrimitivePaneView[];

  constructor(zOrder: "bottom" | "normal" | "top" = "bottom", foreground = false) {
    const renderer: IPrimitivePaneRenderer = foreground ? { draw: (t) => this.paint(t) } : { draw: () => {}, drawBackground: (t) => this.paint(t) };
    this.views = [{ zOrder: () => zOrder, renderer: () => renderer }];
  }

  attached(p: Attached) {
    this.chart = p.chart as IChartApi;
    this.series = p.series as ISeriesApi<SeriesType>;
    this.requestUpdate = p.requestUpdate;
  }
  detached() {
    this.chart = this.series = this.requestUpdate = null;
  }
  paneViews() {
    return this.views;
  }
  protected update() {
    this.requestUpdate?.();
  }
  protected abstract paint(target: CanvasRenderingTarget2D): void;
}

export type CloudPoint = { time: number; a: number; b: number };

export class CloudFill extends Base {
  private points: CloudPoint[] = [];
  constructor(
    private up: string,
    private down: string,
  ) {
    super("bottom");
  }
  setData(points: CloudPoint[], up = this.up, down = this.down) {
    this.points = points;
    this.up = up;
    this.down = down;
    this.update();
  }
  private visible = true;
  setVisible(v: boolean) {
    this.visible = v;
    this.update();
  }

  protected paint(target: CanvasRenderingTarget2D) {
    const { chart, series } = this;
    if (!chart || !series || !this.visible || this.points.length < 2) return;
    const ts = chart.timeScale();
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      // Map to screen once; skip points far off-screen.
      const pts: { x: number; ya: number; yb: number; bull: boolean }[] = [];
      for (const p of this.points) {
        const x = ts.timeToCoordinate(p.time as UTCTimestamp);
        const ya = series.priceToCoordinate(p.a);
        const yb = series.priceToCoordinate(p.b);
        if (x === null || ya === null || yb === null) continue;
        pts.push({ x, ya, yb, bull: p.a >= p.b });
      }
      for (let i = 1; i < pts.length; i++) {
        const p0 = pts[i - 1];
        const p1 = pts[i];
        if (p1.x < 0 && p0.x < 0) continue;
        if (p0.x > mediaSize.width && p1.x > mediaSize.width) break;
        if (p0.bull === p1.bull) {
          ctx.fillStyle = p0.bull ? this.up : this.down;
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.ya);
          ctx.lineTo(p1.x, p1.ya);
          ctx.lineTo(p1.x, p1.yb);
          ctx.lineTo(p0.x, p0.yb);
          ctx.closePath();
          ctx.fill();
        } else {
          // Lines cross inside this segment: split at the crossing point.
          const d0 = p0.ya - p0.yb;
          const d1 = p1.ya - p1.yb;
          const f = d0 / (d0 - d1);
          const xc = p0.x + (p1.x - p0.x) * f;
          const yc = p0.ya + (p1.ya - p0.ya) * f;
          ctx.fillStyle = p0.bull ? this.up : this.down;
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.ya);
          ctx.lineTo(xc, yc);
          ctx.lineTo(p0.x, p0.yb);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = p1.bull ? this.up : this.down;
          ctx.beginPath();
          ctx.moveTo(xc, yc);
          ctx.lineTo(p1.x, p1.ya);
          ctx.lineTo(p1.x, p1.yb);
          ctx.closePath();
          ctx.fill();
        }
      }
    });
  }
}

export type ProfileOptions = { rows: number; va: number; width: number; upColor: string; downColor: string; pocColor: string };

export class VolumeProfile extends Base {
  private candles: Candle[] = [];
  private visible = true;
  constructor(private opts: ProfileOptions) {
    super("bottom");
  }
  setData(candles: Candle[], opts = this.opts) {
    this.candles = candles;
    this.opts = opts;
    this.update();
  }
  setVisible(v: boolean) {
    this.visible = v;
    this.update();
  }
  /** Redraw on scroll/zoom (the profile depends on what is visible). */
  updateAllViews() {}

  protected paint(target: CanvasRenderingTarget2D) {
    const { chart, series } = this;
    if (!chart || !series || !this.visible || !this.candles.length) return;
    const ts = chart.timeScale();
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const onScreen = this.candles.filter((c) => {
        const x = ts.timeToCoordinate(c.time as UTCTimestamp);
        return x !== null && x >= 0 && x <= mediaSize.width;
      });
      const prof = volumeProfile(onScreen, this.opts.rows, this.opts.va);
      if (!prof || prof.max <= 0) return;
      const maxW = (mediaSize.width * this.opts.width) / 100;
      const right = mediaSize.width;
      prof.rows.forEach((r, i) => {
        const yTop = series.priceToCoordinate(r.hi);
        const yBot = series.priceToCoordinate(r.lo);
        if (yTop === null || yBot === null) return;
        const h = Math.max(1, yBot - yTop - 1);
        const total = r.up + r.down;
        const w = (total / prof.max) * maxW;
        const wUp = total > 0 ? (r.up / total) * w : 0;
        const alpha = r.inValueArea ? "66" : "2e";
        ctx.fillStyle = this.opts.upColor + alpha;
        ctx.fillRect(right - w, yTop, wUp, h);
        ctx.fillStyle = this.opts.downColor + alpha;
        ctx.fillRect(right - w + wUp, yTop, w - wUp, h);
        if (i === prof.poc) {
          ctx.strokeStyle = this.opts.pocColor;
          ctx.lineWidth = 1;
          ctx.beginPath();
          const y = Math.round(yTop + h / 2) + 0.5;
          ctx.moveTo(0, y);
          ctx.lineTo(right, y);
          ctx.stroke();
        }
      });
      if (prof.tickBased) {
        ctx.fillStyle = "#71717a";
        ctx.font = "10px sans-serif";
        ctx.textAlign = "right";
        ctx.fillText("tick-based (no volume data)", right - 4, mediaSize.height - 6);
      }
    });
  }
}

// ---------- TradeDesk Signals ----------

export type SignalMark = {
  time: number;
  side: "long" | "short";
  label: string; // short strategy code: PB, BO, RV, X
  high: number;
  low: number;
  /** finished result in R (undefined while running) */
  r?: number;
};
export type SignalLevels = {
  time: number;
  side: "long" | "short";
  entry: number;
  stop: number;
  tp1: number;
  tp2: number;
  label: string;
  /** line captions (default Stop / TP1 / TP2) */
  names?: { stop: string; tp1: string; tp2: string };
  /** entry line caption (default "<label> entry") */
  entryName?: string;
  /** a planned order not filled yet: lighter, dashed */
  pending?: boolean;
  /** only the plan card, no lines (nothing to trade right now) */
  panelOnly?: boolean;
  /** trading plan card in the top-right corner: title, then label / value / note rows */
  panel?: { title: string; color: string; rows: { k: string; v: string; note?: string; color?: string }[] };
};

/** Arrows under / over the signal bars, their results, and a position box for the latest running setup. */
export class SignalMarkers extends Base {
  private marks: SignalMark[] = [];
  private levels: SignalLevels | null = null;
  private visible = true;
  constructor() {
    super("top", true);
  }
  setData(marks: SignalMark[], levels: SignalLevels | null) {
    this.marks = marks;
    this.levels = levels;
    this.update();
  }
  setVisible(v: boolean) {
    this.visible = v;
    this.update();
  }

  protected paint(target: CanvasRenderingTarget2D) {
    const { chart, series } = this;
    if (!chart || !series || !this.visible) return;
    const ts = chart.timeScale();
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const L = this.levels;
      if (L) {
        const x0 = ts.timeToCoordinate(L.time as UTCTimestamp);
        const y = (p: number) => series.priceToCoordinate(p);
        const ye = y(L.entry), ys = y(L.stop), y1 = y(L.tp1), y2 = y(L.tp2);
        if (!L.panelOnly && x0 !== null && ye !== null && ys !== null && y1 !== null && y2 !== null) {
          const right = mediaSize.width - 4;
          // at least 140 px wide so the levels stay readable when the setup is on the last bars
          const left = Math.max(0, Math.min(x0, right - 140));
          const alpha = L.pending ? 0.06 : 0.12;
          ctx.fillStyle = `rgba(239,68,68,${alpha})`;
          ctx.fillRect(left, Math.min(ye, ys), right - left, Math.abs(ys - ye));
          ctx.fillStyle = `rgba(16,185,129,${alpha})`;
          ctx.fillRect(left, Math.min(ye, y2), right - left, Math.abs(y2 - ye));
          const line = (yy: number, color: string, dash: number[], text: string) => {
            ctx.strokeStyle = color;
            ctx.lineWidth = 1;
            ctx.setLineDash(dash);
            ctx.beginPath();
            ctx.moveTo(left, Math.round(yy) + 0.5);
            ctx.lineTo(right, Math.round(yy) + 0.5);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.font = "10px sans-serif";
            ctx.fillStyle = color;
            ctx.textAlign = "right";
            ctx.fillText(text, right - 2, yy - 3);
          };
          line(ye, "#e4e4e7", L.pending ? [6, 3] : [], L.entryName ?? `${L.label} entry`);
          line(ys, "#ef4444", [4, 3], L.names?.stop ?? "Stop");
          line(y1, L.names ? "#a1a1aa" : "#10b981", [4, 3], L.names?.tp1 ?? "TP1");
          line(y2, "#10b981", L.pending ? [6, 3] : [], L.names?.tp2 ?? "TP2");
        }
        if (L.panel) {
          // trading plan card, top-right of the price pane
          const P = L.panel;
          const rowH = 15;
          ctx.font = "bold 11px ui-monospace, monospace";
          const w = Math.max(210, ...P.rows.map((r) => 62 + ctx.measureText(r.v).width + (r.note ? 70 : 0) + 12));
          const h = 22 + P.rows.length * rowH + 4;
          const px = mediaSize.width - w - 8;
          const py = 8;
          ctx.fillStyle = "rgba(9,9,11,0.88)";
          ctx.strokeStyle = "rgba(63,63,70,0.9)";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.roundRect(px + 0.5, py + 0.5, w, h, 6);
          ctx.fill();
          ctx.stroke();
          ctx.textAlign = "left";
          ctx.font = "bold 11px sans-serif";
          ctx.fillStyle = P.color;
          ctx.fillText(P.title, px + 10, py + 16);
          P.rows.forEach((r, k) => {
            const yy = py + 22 + (k + 1) * rowH - 3;
            ctx.textAlign = "left";
            ctx.font = "10px sans-serif";
            ctx.fillStyle = "#a1a1aa";
            ctx.fillText(r.k, px + 10, yy);
            ctx.font = "bold 11px ui-monospace, monospace";
            ctx.fillStyle = r.color ?? "#e4e4e7";
            ctx.fillText(r.v, px + 62, yy);
            if (r.note) {
              ctx.textAlign = "right";
              ctx.font = "10px sans-serif";
              ctx.fillStyle = "#71717a";
              ctx.fillText(r.note, px + w - 8, yy);
            }
          });
        }
      }
      ctx.textAlign = "center";
      // labels only when bars are wide enough to read them
      const vr = ts.getVisibleLogicalRange();
      const spacing = vr ? mediaSize.width / Math.max(1, vr.to - vr.from) : 6;
      const showText = spacing >= 6;
      const size = spacing >= 5 ? 6 : 4;
      for (const m of this.marks) {
        const x = ts.timeToCoordinate(m.time as UTCTimestamp);
        if (x === null || x < -20 || x > mediaSize.width + 20) continue;
        const long = m.side === "long";
        const py = series.priceToCoordinate(long ? m.low : m.high);
        if (py === null) continue;
        const color = long ? "#10b981" : "#ef4444";
        const tip = long ? py + 6 : py - 6;
        const dir = long ? 1 : -1;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(x, tip);
        ctx.lineTo(x - size, tip + dir * (size + 3));
        ctx.lineTo(x + size, tip + dir * (size + 3));
        ctx.closePath();
        ctx.fill();
        if (!showText) continue;
        ctx.font = "bold 9px sans-serif";
        const ty = tip + dir * 19;
        ctx.fillText(m.label, x, ty + (long ? 0 : 6));
        if (m.r !== undefined) {
          ctx.font = "9px sans-serif";
          ctx.fillStyle = m.r > 0 ? "#34d399" : m.r < 0 ? "#f87171" : "#a1a1aa";
          ctx.fillText(`${m.r > 0 ? "+" : ""}${m.r.toFixed(1)}R`, x, ty + dir * 11 + (long ? 0 : 6));
        }
      }
    });
  }
}

// ---------- Supply & Demand ----------

export type SdDrawing = {
  zones: {
    kind: "demand" | "supply";
    top: number;
    bottom: number;
    from: number;
    tested: boolean;
    label: string;
  }[];
  /** major = swing (big picture) structure, drawn stronger than internal structure */
  labels: { time: number; price: number; text: string; above: boolean; major?: boolean }[];
  breaks: {
    from: number;
    to: number;
    price: number;
    text: string;
    up: boolean;
    major?: boolean;
  }[];
  fib: {
    /** clean view: just the 50% line and the OTE band, captions at the right edge */
    minimal?: boolean;
    from: number;
    up: boolean;
    lines: { r: number; price: number }[];
  } | null;
  /** short: a small mark at the right edge instead of a long line (clean view) */
  keys: { text: string; price: number; kind: "high" | "low" | "close"; short?: boolean }[];
  trend: {
    a: { time: number; price: number };
    b: { time: number; price: number };
    dir: "up" | "down";
    brokenTime?: number;
    end: number;
  } | null;
};

/** Supply / demand zones, structure labels and breaks, Fibonacci of the current leg, key levels and the trendline. */
export class SdLayer extends Base {
  private d: SdDrawing | null = null;
  private visible = true;
  constructor() {
    super("bottom");
  }
  setData(d: SdDrawing) {
    this.d = d;
    this.update();
  }
  setVisible(v: boolean) {
    this.visible = v;
    this.update();
  }

  protected paint(target: CanvasRenderingTarget2D) {
    const { chart, series, d } = this;
    if (!chart || !series || !this.visible || !d) return;
    const ts = chart.timeScale();
    const X = (t: number) => ts.timeToCoordinate(t as UTCTimestamp);
    const Y = (p: number) => series.priceToCoordinate(p);
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const right = mediaSize.width;
      const text = (s: string, x: number, y: number, color: string, align: CanvasTextAlign = "left", font = "10px sans-serif") => {
        ctx.font = font;
        ctx.fillStyle = color;
        ctx.textAlign = align;
        ctx.fillText(s, x, y);
      };
      const hline = (x0: number, x1: number, y: number, color: string, dash: number[] = [], width = 1) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.setLineDash(dash);
        ctx.beginPath();
        ctx.moveTo(x0, Math.round(y) + 0.5);
        ctx.lineTo(x1, Math.round(y) + 0.5);
        ctx.stroke();
        ctx.setLineDash([]);
      };

      // Fibonacci of the current leg: discount (longs) / premium (shorts) half shaded, OTE band stronger
      if (d.fib?.minimal) {
        const x0 = X(d.fib.from);
        const at = (r: number) => d.fib!.lines.find((l) => l.r === r)?.price;
        const y5 = at(0.5) !== undefined ? Y(at(0.5)!) : null;
        const ya = at(0.618) !== undefined ? Y(at(0.618)!) : null;
        const yb = at(0.786) !== undefined ? Y(at(0.786)!) : null;
        if (x0 !== null && x0 < right) {
          const left = Math.max(0, x0);
          if (ya !== null && yb !== null) {
            ctx.fillStyle = "rgba(245,158,11,0.07)";
            ctx.fillRect(left, Math.min(ya, yb), right - left, Math.abs(yb - ya));
            text("OTE", right - 4, Math.max(ya, yb) - 3, "rgba(245,158,11,0.7)", "right", "9px sans-serif");
          }
          if (y5 !== null) {
            hline(left, right, y5, "rgba(245,158,11,0.55)", [4, 4]);
            text("50%", right - 4, y5 - 3, "rgba(245,158,11,0.8)", "right", "9px sans-serif");
          }
        }
      } else if (d.fib) {
        const x0 = X(d.fib.from);
        const at = (r: number) => d.fib!.lines.find((l) => l.r === r)?.price;
        const p5 = at(0.5),
          p1 = at(1),
          o1 = at(0.618),
          o2 = at(0.786);
        if (x0 !== null && p5 !== undefined && p1 !== undefined) {
          const left = Math.max(0, x0);
          const y5 = Y(p5),
            y1 = Y(p1);
          if (y5 !== null && y1 !== null) {
            ctx.fillStyle = d.fib.up ? "rgba(16,185,129,0.05)" : "rgba(239,68,68,0.05)";
            ctx.fillRect(left, Math.min(y5, y1), right - left, Math.abs(y1 - y5));
          }
          if (o1 !== undefined && o2 !== undefined) {
            const ya = Y(o1),
              yb = Y(o2);
            if (ya !== null && yb !== null) {
              ctx.fillStyle = "rgba(245,158,11,0.08)";
              ctx.fillRect(left, Math.min(ya, yb), right - left, Math.abs(yb - ya));
            }
          }
          for (const l of d.fib.lines) {
            const y = Y(l.price);
            if (y === null) continue;
            const strong = l.r === 0.5;
            hline(left, right, y, strong ? "rgba(245,158,11,0.8)" : "rgba(161,161,170,0.45)", strong ? [] : [2, 3]);
            text(`${(l.r * 100).toFixed(1).replace(".0", "")}%${l.r === 0.5 ? " equilibrium" : l.r === 0.618 ? " OTE" : ""}`, left + 4, y - 3, strong ? "#f59e0b" : "#a1a1aa");
          }
          text(d.fib.up ? "Discount (buy zone) below 50%" : "Premium (sell zone) above 50%", left + 4, (Y(p1) ?? 0) + (d.fib.up ? 12 : -6), d.fib.up ? "#34d399" : "#f87171");
        }
      }

      // supply / demand zones, extended to the right edge
      for (const z of d.zones) {
        const x0 = X(z.from);
        const yt = Y(z.top),
          yb = Y(z.bottom);
        if (x0 === null || yt === null || yb === null || x0 > right) continue;
        const left = Math.max(0, x0);
        const demand = z.kind === "demand";
        const a = z.tested ? 0.06 : 0.12;
        ctx.fillStyle = demand ? `rgba(16,185,129,${a})` : `rgba(239,68,68,${a})`;
        ctx.fillRect(left, yt, right - left, yb - yt);
        ctx.strokeStyle = demand ? "rgba(16,185,129,0.45)" : "rgba(239,68,68,0.45)";
        ctx.lineWidth = 1;
        ctx.setLineDash(z.tested ? [3, 3] : []);
        ctx.strokeRect(left + 0.5, yt + 0.5, right - left - 1, yb - yt);
        ctx.setLineDash([]);
        if (yb - yt >= 9) text(`${z.label}${z.tested ? " · tested" : " · fresh"}`, left + 4, (yt + yb) / 2 + 3.5, demand ? "#34d399" : "#f87171");
      }

      // key levels: previous month / week / day high, low, close
      // levels a few pixels apart share one caption ("PWH · PDH")
      const keys = d.keys
        .map((k) => ({ ...k, y: Y(k.price) }))
        .filter((k): k is typeof k & { y: number } => k.y !== null)
        .sort((a, b) => a.y - b.y);
      let lastY = -Infinity;
      let group: string[] = [];
      keys.forEach((k, i) => {
        if (k.short) {
          hline(right - 70, right, k.y, "rgba(161,161,170,0.35)", [2, 3]);
          text(k.text, right - 72, k.y + 3, "rgba(161,161,170,0.55)", "right", "9px sans-serif");
          return;
        }
        const color = k.kind === "high" ? "rgba(244,114,182,0.7)" : k.kind === "low" ? "rgba(96,165,250,0.7)" : "rgba(161,161,170,0.55)";
        hline(right * 0.55, right, k.y, color, k.kind === "close" ? [1, 3] : [6, 3]);
        group = k.y - lastY < 10 ? [...group, k.text] : [k.text];
        lastY = k.y;
        const next = keys[i + 1];
        if (!next || next.y - k.y >= 10) text(group.join(" · "), right * 0.55 + 2, k.y - 3, color);
      });

      // trendline through the last two higher lows / lower highs, extended to the last bar
      if (d.trend) {
        const t = d.trend;
        const slope = (t.b.price - t.a.price) / (t.b.time - t.a.time);
        const endT = t.brokenTime ?? t.end;
        const xa = X(t.a.time),
          xe = X(endT);
        const ya = Y(t.a.price),
          ye = Y(t.b.price + slope * (endT - t.b.time));
        if (xa !== null && xe !== null && ya !== null && ye !== null) {
          ctx.strokeStyle = t.brokenTime ? "rgba(161,161,170,0.6)" : "#38bdf8";
          ctx.lineWidth = 1.5;
          ctx.setLineDash(t.brokenTime ? [4, 3] : []);
          ctx.beginPath();
          ctx.moveTo(xa, ya);
          ctx.lineTo(xe, ye);
          ctx.stroke();
          ctx.setLineDash([]);
          text(t.brokenTime ? "Trendline broken" : t.dir === "up" ? "Uptrend line" : "Downtrend line", xe + 4, ye, t.brokenTime ? "#a1a1aa" : "#38bdf8");
        }
      }

      // structure: BOS / CHoCH lines and swing labels
      for (const b of d.breaks) {
        const x0 = X(b.from),
          x1 = X(b.to),
          y = Y(b.price);
        if (x0 === null || x1 === null || y === null) continue;
        const color = b.text === "CHoCH" ? "#f59e0b" : b.up ? "#10b981" : "#ef4444";
        if (b.major) {
          hline(x0, x1, y, color, [], 1.5);
          // caption on the other side of the line from the HH / LL label, so they don't overlap
          text(b.text, (x0 + x1) / 2, b.up ? y + 12 : y - 4, color, "center", "bold 10px sans-serif");
        } else {
          hline(x0, x1, y, color, [2, 3]);
          text(b.text, (x0 + x1) / 2, b.up ? y - 3 : y + 10, color, "center", "8px sans-serif");
        }
      }
      const vr = ts.getVisibleLogicalRange();
      const spacing = vr ? mediaSize.width / Math.max(1, vr.to - vr.from) : 6;
      for (const l of d.labels) {
        // internal labels only when zoomed in; swing labels always
        if (!l.major && spacing < 3) continue;
        const x = X(l.time),
          y = Y(l.price);
        if (x === null || y === null || x < -10 || x > right + 10) continue;
        const good = l.text === "HH" || l.text === "HL";
        if (l.major) text(l.text, x, l.above ? y - 6 : y + 15, good ? "#34d399" : "#f87171", "center", "bold 11px sans-serif");
        else text(l.text, x, l.above ? y - 5 : y + 12, good ? "rgba(110,231,183,0.6)" : "rgba(252,165,165,0.6)", "center", "8px sans-serif");
      }
    });
  }
}
