import test from "node:test";
import assert from "node:assert/strict";
import process from "node:process";
import { addDays } from "date-fns/addDays";
import { wallTimeToPickerDate, pickerDateToWallTime, parsePickerInput, formatPickerValue } from "../../src/utils/datePicker.js";

test("calendar wall-clock values survive device DST gaps and date-fns arithmetic", () => {
  const original = process.env.TZ;
  try {
    for (const zone of ["Australia/Sydney", "America/Los_Angeles", "Europe/Zurich"]) {
      process.env.TZ = zone;
      for (const wall of ["2026-10-04T02:30", "2026-03-08T02:30", "2026-03-29T02:30", "2026-12-10T19:15"]) {
        const date = wallTimeToPickerDate(wall);
        assert.equal(pickerDateToWallTime(date), wall);
        assert.equal(pickerDateToWallTime(addDays(date, 1)).slice(11), wall.slice(11));
        assert.equal(parsePickerInput(formatPickerValue(wall)), wall);
      }
    }
    for (const value of ["2026-02-30T19:00", "not-a-date", ""]) assert.equal(wallTimeToPickerDate(value), null);
  } finally {
    if (original === undefined) delete process.env.TZ; else process.env.TZ = original;
  }
});
