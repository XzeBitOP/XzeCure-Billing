/**
 * Local (device / IST) date & time helpers for Billing and Consultation Notes.
 *
 * Never use Date#toISOString() for calendar dates: it converts to UTC, so between
 * 00:00 and 05:29 IST it returns the previous day. Everything here reads the
 * local clock fields instead.
 */

export type DateMode = "today" | "manual";

export type DateTimeChoice = {
  mode: DateMode;
  /** YYYY-MM-DD (used only in manual mode). */
  date: string;
  /** HH:MM 24-hour (used only in manual mode). */
  time: string;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const pad = (n: number) => String(n).padStart(2, "0");

/** Local calendar date as YYYY-MM-DD. */
export function localDateISO(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Local clock time as HH:MM (24-hour). */
export function localTimeHM(d: Date = new Date()): string {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function initialDateTimeChoice(now: Date = new Date()): DateTimeChoice {
  return { mode: "today", date: localDateISO(now), time: localTimeHM(now) };
}

/** The date & time that should appear on the bill / consultation record. */
export function resolveDateTime(choice: DateTimeChoice, now: Date = new Date()): { date: string; time: string } {
  if (choice.mode === "manual" && choice.date) {
    return { date: choice.date, time: choice.time || localTimeHM(now) };
  }
  return { date: localDateISO(now), time: localTimeHM(now) };
}

/** "2026-12-18" -> "18 Dec 2026". Unknown formats are returned unchanged. */
export function formatDateDMY(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((iso || "").trim());
  if (!m) return iso || "";
  const month = MONTHS[Number(m[2]) - 1];
  if (!month) return iso;
  return `${Number(m[3])} ${month} ${m[1]}`;
}

/** "18:30" -> "06:30 PM". Unknown formats are returned unchanged. */
export function formatTime12(hm: string): string {
  const m = /^(\d{1,2}):(\d{2})/.exec((hm || "").trim());
  if (!m) return hm || "";
  const h = Number(m[1]);
  if (h > 23) return hm;
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${pad(h12)}:${m[2]} ${suffix}`;
}

/** "18 Dec 2026, 06:30 PM" */
export function formatDateTimeDisplay(date: string, time: string): string {
  const d = formatDateDMY(date);
  const t = time ? formatTime12(time) : "";
  return [d, t].filter(Boolean).join(", ");
}
