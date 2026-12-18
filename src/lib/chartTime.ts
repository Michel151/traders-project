// Time-zone aware formatting for the chart axis, crosshair and labels.
import { TickMarkType, type Time } from "lightweight-charts";

export const TIMEZONES: { id: string; label: string }[] = [
  { id: "local", label: "Local" },
  { id: "UTC", label: "UTC" },
  { id: "Asia/Jakarta", label: "Jakarta (UTC+7)" },
  { id: "Asia/Singapore", label: "Singapore (UTC+8)" },
  { id: "Asia/Tokyo", label: "Tokyo (UTC+9)" },
  { id: "Australia/Sydney", label: "Sydney" },
  { id: "Europe/London", label: "London" },
  { id: "Europe/Berlin", label: "Frankfurt" },
  { id: "America/New_York", label: "New York" },
  { id: "America/Chicago", label: "Chicago" },
];

const cache = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string, opts: Intl.DateTimeFormatOptions) {
  const key = tz + JSON.stringify(opts);
  let f = cache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat("en-GB", { ...opts, ...(tz === "local" ? {} : { timeZone: tz }) });
    cache.set(key, f);
  }
  return f;
}

const sec = (t: Time) => (typeof t === "number" ? t : 0);

/** Crosshair / label format: "18 Dec '26 22:00". */
export function formatDateTime(tz: string, t: number) {
  const d = new Date(t * 1000);
  const date = fmt(tz, { day: "2-digit", month: "short", year: "2-digit" }).format(d).replace(/ (\d\d)$/, " '$1");
  const time = fmt(tz, { hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
  return `${date} ${time}`;
}

export function tickFormatter(tz: string) {
  return (time: Time, type: TickMarkType) => {
    const d = new Date(sec(time) * 1000);
    switch (type) {
      case TickMarkType.Year:
        return fmt(tz, { year: "numeric" }).format(d);
      case TickMarkType.Month:
        return fmt(tz, { month: "short" }).format(d);
      case TickMarkType.DayOfMonth:
        return fmt(tz, { day: "numeric" }).format(d);
      case TickMarkType.Time:
        return fmt(tz, { hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
      default:
        return fmt(tz, { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).format(d);
    }
  };
}

export function localZoneName() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}
