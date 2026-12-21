import { describe, expect, it } from "vitest";
import {
  formatDateDMY,
  formatDateTimeDisplay,
  formatTime12,
  initialDateTimeChoice,
  localDateISO,
  resolveDateTime,
} from "./dateTime";

describe("date/time helpers", () => {
  it("uses the local calendar day just after midnight IST (no UTC off-by-one)", () => {
    // 22 Dec 2026 00:30 IST == 21 Dec 2026 19:00 UTC
    const justAfterMidnight = new Date(2026, 11, 22, 0, 30);
    expect(localDateISO(justAfterMidnight)).toBe("2026-12-22");
    expect(initialDateTimeChoice(justAfterMidnight)).toEqual({ mode: "today", date: "2026-12-22", time: "00:30" });
  });

  it("today mode follows the live clock", () => {
    const now = new Date(2026, 11, 21, 14, 5);
    expect(resolveDateTime({ mode: "today", date: "2026-12-01", time: "01:00" }, now)).toEqual({ date: "2026-12-21", time: "14:05" });
  });

  it("manual mode keeps the chosen past date & time", () => {
    const now = new Date(2026, 11, 21, 14, 5);
    expect(resolveDateTime({ mode: "manual", date: "2026-12-18", time: "18:30" }, now)).toEqual({ date: "2026-12-18", time: "18:30" });
  });

  it("switching back to today snaps to the current date & time", () => {
    const now = new Date(2026, 11, 21, 9, 0);
    const manual = { mode: "manual" as const, date: "2026-12-10", time: "20:15" };
    expect(resolveDateTime({ ...manual, mode: "today" }, now)).toEqual({ date: "2026-12-21", time: "09:00" });
  });

  it("formats as 18 Dec 2026, 06:30 PM", () => {
    expect(formatDateDMY("2026-12-18")).toBe("18 Dec 2026");
    expect(formatDateDMY("2027-01-01")).toBe("1 Jan 2027");
    expect(formatTime12("18:30")).toBe("06:30 PM");
    expect(formatTime12("00:05")).toBe("12:05 AM");
    expect(formatTime12("12:00")).toBe("12:00 PM");
    expect(formatDateTimeDisplay("2026-12-18", "18:30")).toBe("18 Dec 2026, 06:30 PM");
  });
});
