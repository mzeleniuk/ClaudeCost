import { test } from "node:test";
import assert from "node:assert/strict";

import {
  addDays,
  daysInMonth,
  dayParts,
  fmtMD,
  fmtMDY,
  fmtSpan,
  fmtWeekdayMD,
  localClock,
  pad,
  weekdayOf,
} from "../src/dashboard/page/model/dates.ts";

test("day strings are split by hand and formatted without a time zone", () => {
  assert.deepEqual(dayParts("2026-03-09"), { y: 2026, m: 3, d: 9 });
  assert.equal(pad(7), "07");
  assert.equal(fmtMD("2026-11-04"), "Nov 4");
  assert.equal(fmtMDY("2026-11-04"), "Nov 4, 2026");
  assert.equal(fmtWeekdayMD("2026-11-04"), "Wed, Nov 4");
});

test("fmtSpan leaves the year off the first date when both are in one year", () => {
  assert.equal(fmtSpan("2026-07-17", "2026-11-11"), "Jul 17 to Nov 11, 2026");
  assert.equal(fmtSpan("2025-12-30", "2026-01-02"), "Dec 30, 2025 to Jan 2, 2026");
  assert.equal(fmtSpan("2026-07-17", "2026-07-17"), "Jul 17, 2026");
});

test("day arithmetic crosses month ends and counts Monday as weekday 0", () => {
  assert.equal(addDays("2026-02-27", 3), "2026-03-02");
  assert.equal(addDays("2026-03-01", -1), "2026-02-28");
  assert.equal(weekdayOf("2026-11-02"), 0);
  assert.equal(weekdayOf("2026-11-08"), 6);
  assert.equal(daysInMonth(2026, 2), 28);
  assert.equal(daysInMonth(2028, 2), 29);
});

test("localClock reads an instant in the given time zone", () => {
  assert.deepEqual(localClock("2026-03-01T05:00:00.000Z", "America/New_York"), {
    date: "2026-03-01",
    time: "00:00",
    atMidnight: true,
  });
  assert.equal(localClock("2026-03-01T05:00:00.001Z", "America/New_York").atMidnight, false);
  assert.equal(localClock("2026-03-01T05:01:00.000Z", "America/New_York").atMidnight, false);
  assert.deepEqual(localClock("2026-03-13T23:30:00Z", "Pacific/Auckland"), {
    date: "2026-03-14",
    time: "12:30",
    atMidnight: false,
  });
});

test("localClock falls back to the machine's time zone when the name is unknown", () => {
  const clock = localClock("2026-03-13T12:00:00Z", "Not/AZone");

  assert.match(clock.date, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(clock.time, /^\d{2}:\d{2}$/);
});
