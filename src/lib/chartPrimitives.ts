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
export type SignalLevels = { time: number; side: "long" | "short"; entry: number; stop: number; tp1: number; tp2: number; label: string };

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
        if (x0 !== null && ye !== null && ys !== null && y1 !== null && y2 !== null) {
          const right = mediaSize.width - 4;
          // at least 140 px wide so the levels stay readable when the setup is on the last bars
          const left = Math.max(0, Math.min(x0, right - 140));
          ctx.fillStyle = "rgba(239,68,68,0.12)";
          ctx.fillRect(left, Math.min(ye, ys), right - left, Math.abs(ys - ye));
          ctx.fillStyle = "rgba(16,185,129,0.12)";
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
          line(ye, "#a1a1aa", [], `${L.label} entry`);
          line(ys, "#ef4444", [4, 3], "Stop");
          line(y1, "#10b981", [4, 3], "TP1");
          line(y2, "#10b981", [], "TP2");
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
