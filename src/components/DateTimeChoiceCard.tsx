import { useEffect, useState } from "react";
import {
  type DateTimeChoice,
  formatDateTimeDisplay,
  initialDateTimeChoice,
  localDateISO,
  localTimeHM,
  resolveDateTime,
} from "../lib/dateTime";

/** Keeps a Today / Manual date-time choice, with "today" ticking along with the clock. */
export function useDateTimeChoice() {
  const [choice, setChoice] = useState<DateTimeChoice>(() => initialDateTimeChoice());
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    if (choice.mode !== "today") return;
    setNow(new Date());
    const id = window.setInterval(() => setNow(new Date()), 15000);
    return () => window.clearInterval(id);
  }, [choice.mode]);

  const setMode = (mode: DateTimeChoice["mode"]) => {
    const current = new Date();
    setNow(current);
    setChoice((prev) =>
      mode === "manual"
        ? // Pre-fill with the current date & time so only a small change is needed.
          { mode, date: prev.mode === "manual" && prev.date ? prev.date : localDateISO(current), time: prev.mode === "manual" && prev.time ? prev.time : localTimeHM(current) }
        : { ...prev, mode: "today" },
    );
  };

  /** Switch to manual with a specific date (and optional time), e.g. the date printed on an imported PDF. */
  const useManual = (date: string, time?: string) => {
    setChoice((prev) => ({ mode: "manual", date, time: time || prev.time || localTimeHM(new Date()) }));
  };

  const reset = () => {
    setNow(new Date());
    setChoice(initialDateTimeChoice());
  };

  const resolved = resolveDateTime(choice, now);
  return { choice, setChoice, setMode, useManual, reset, resolved };
}

export default function DateTimeChoiceCard({
  choice,
  resolved,
  onMode,
  onChange,
  idPrefix,
  tone = "slate",
}: {
  choice: DateTimeChoice;
  resolved: { date: string; time: string };
  onMode: (mode: DateTimeChoice["mode"]) => void;
  onChange: (patch: Partial<Pick<DateTimeChoice, "date" | "time">>) => void;
  idPrefix: string;
  tone?: "slate" | "blue";
}) {
  const active = tone === "blue" ? "bg-blue-700 text-white border-blue-700" : "bg-slate-900 text-white border-slate-900";
  const idle = "bg-white text-slate-700 border-slate-300 hover:bg-slate-50";
  const option = "flex-1 min-w-[150px] rounded-xl border px-3 py-2.5 text-sm font-bold transition-colors text-left";
  return (
    <section
      className="no-print print:hidden bg-white rounded-2xl border border-slate-200 shadow-sm p-4"
      aria-labelledby={`${idPrefix}-dt-title`}
      data-testid={`${idPrefix}-datetime-card`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2.5">
        <h2 id={`${idPrefix}-dt-title`} className="text-sm font-black text-slate-900">
          Which date &amp; time should go on this {idPrefix === "bill" ? "bill" : "consultation note"}?
        </h2>
        <p className="text-xs font-semibold text-slate-500" data-testid={`${idPrefix}-datetime-display`}>
          {choice.mode === "today" ? "Today: " : "Manual: "}
          <span className="text-slate-900 font-black">{formatDateTimeDisplay(resolved.date, resolved.time)}</span>
        </p>
      </div>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Date and time choice">
        <button
          type="button"
          role="radio"
          aria-checked={choice.mode === "today"}
          onClick={() => onMode("today")}
          className={`${option} ${choice.mode === "today" ? active : idle}`}
          data-testid={`${idPrefix}-mode-today`}
        >
          Use today's date &amp; time
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={choice.mode === "manual"}
          onClick={() => onMode("manual")}
          className={`${option} ${choice.mode === "manual" ? active : idle}`}
          data-testid={`${idPrefix}-mode-manual`}
        >
          Set date &amp; time manually
        </button>
      </div>
      {choice.mode === "manual" && (
        <div className="mt-3 grid grid-cols-2 gap-3">
          <label className="block">
            <span className="block text-xs font-semibold text-slate-600 mb-1">Date</span>
            <input
              type="date"
              value={choice.date}
              onChange={(e) => onChange({ date: e.target.value })}
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm font-semibold"
              data-testid={`${idPrefix}-manual-date`}
            />
          </label>
          <label className="block">
            <span className="block text-xs font-semibold text-slate-600 mb-1">Time</span>
            <input
              type="time"
              value={choice.time}
              onChange={(e) => onChange({ time: e.target.value })}
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm font-semibold"
              data-testid={`${idPrefix}-manual-time`}
            />
          </label>
          <p className="col-span-2 text-xs text-slate-500">
            Backdating a pending bill or consultation paper: the printed / PDF copy will show{" "}
            <span className="font-bold text-slate-800">{formatDateTimeDisplay(resolved.date, resolved.time)}</span>.
          </p>
        </div>
      )}
    </section>
  );
}
