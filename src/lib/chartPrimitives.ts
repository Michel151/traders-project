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

  constructor(zOrder: "bottom" | "normal" | "top" = "bottom") {
    const renderer: IPrimitivePaneRenderer = { draw: () => {}, drawBackground: (t) => this.paint(t) };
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
