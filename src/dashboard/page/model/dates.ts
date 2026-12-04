// Dates. Day strings are already local, so they are parsed by hand and never
// through `new Date("YYYY-MM-DD")`, which would read them as UTC.

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const MONTHS_LONG = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const WEEKDAYS_PLURAL = ["Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays", "Sundays"];

export const pad = (n: number) => String(n).padStart(2, "0");

export function dayParts(s: string) {
  const [y, m, d] = s.split("-").map(Number);
  return { y, m, d };
}

export function dayDate(s: string) {
  const { y, m, d } = dayParts(s);
  return new Date(y, m - 1, d);
}

export function dayString(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function addDays(s: string, n: number) {
  const date = dayDate(s);
  date.setDate(date.getDate() + n);

  return dayString(date);
}

// Monday is 0.
export function weekdayOf(s: string) {
  return (dayDate(s).getDay() + 6) % 7;
}

export function daysInMonth(y: number, m: number) {
  return new Date(y, m, 0).getDate();
}

// "Nov 4"
export function fmtMD(s: string) {
  const { m, d } = dayParts(s);
  return `${MONTHS[m - 1]} ${d}`;
}

// "Tue, Nov 4"
export function fmtWeekdayMD(s: string) {
  return `${WEEKDAYS[weekdayOf(s)]}, ${fmtMD(s)}`;
}

// "Nov 4, 2026"
export function fmtMDY(s: string) {
  return `${fmtMD(s)}, ${dayParts(s).y}`;
}

// "Jul 17 to Nov 11, 2026"
export function fmtSpan(a: string, b: string) {
  if (a === b) return fmtMDY(a);
  return dayParts(a).y === dayParts(b).y ? `${fmtMD(a)} to ${fmtMDY(b)}` : `${fmtMDY(a)} to ${fmtMDY(b)}`;
}

// Local date and time of an ISO instant in the data's time zone.
export interface Clock {
  date: string;
  time: string;
  atMidnight: boolean;
}

export function localClock(iso: string, timezone: string): Clock {
  const instant = new Date(iso);

  const parts = (timeZone: string | undefined) =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }).formatToParts(instant);

  let list;

  try {
    list = parts(timezone);
  } catch {
    list = parts(undefined);
  }

  const get = (type: string) => list.find((p) => p.type === type)?.value ?? "00";

  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    time: `${get("hour")}:${get("minute")}`,
    atMidnight:
      get("hour") === "00" && get("minute") === "00" && get("second") === "00" && instant.getUTCMilliseconds() === 0,
  };
}
