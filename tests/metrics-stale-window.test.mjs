// Checks how old a health result may be before status.furries.ph stops trusting it and shows "Unknown".
// Two database measurements are taken only about once an hour, so they get longer than the rest. Developers run this test; it is not part of the live site.

// Page stale window: database capacity and Supabase product limits stay
// current for 75 minutes between hourly scrapes; every other component keeps 30.
// Brings in the tool for writing tests.
import test from "node:test";
// Brings in the tool that stops a test when a result is wrong.
import assert from "node:assert/strict";
// Brings in the tool for reading files.
import fs from "node:fs";
// Starts bringing in the pieces being tested.
import {
  // Explains why a service has no trusted result, if that is the case.
  monitoringGap,
  // Works out what state to show for a service.
  serviceStatus,
  // Tells how long a result for a service stays good.
  observationStaleMs,
  // The normal time limit.
  STALE_MS,
  // The longer time limit for the database measurements.
  METRICS_STALE_MS,
} from "../app/lib/service-status.ts";
// Loads the site's real list of services.
const services = JSON.parse(
  // Reads it from the settings file.
  fs.readFileSync(new URL("../config/services.json", import.meta.url), "utf8"),
);
// A helper that finds a service by its short ID.
const byId = (id) => services.find((s) => s.id === id);
// Fixes the "current time", so the test gives the same result every day.
const now = Date.parse("2026-09-10T01:52:00.000Z");
// A helper that gives the time a number of minutes before that.
const minutesAgo = (m) => new Date(now - m * 60_000).toISOString();
// A helper that makes a set of results holding one service, checked a given number of minutes ago.
const snapshot = (serviceId, ageMinutes) => ({
  // The version of the results format.
  schemaVersion: 2,
  // Says the whole set was made one minute ago.
  generatedAt: minutesAgo(1),
  // Starts the list of results.
  observations: [
    {
      // Which service the result is about.
      serviceId,
      // Says the service was working.
      status: "operational",
      // When it was checked.
      checkedAt: minutesAgo(ageMinutes),
      // How long it took to answer, in thousandths of a second.
      latencyMs: 400,
      // The message for visitors.
      message: "Healthy.",
      // Says the result was seen directly.
      evidence: "direct",
    },
  ],
  // No earlier results.
  history: [],
  // No known incidents.
  incidents: [],
});
// First test: only the two database measurements get the longer limit.
test("only capacity and limits get the 75 minute window", () => {
  // Checks that the longer limit is 75 minutes.
  assert.equal(METRICS_STALE_MS, 75 * 60_000);
  // Checks that the normal limit is 30 minutes.
  assert.equal(STALE_MS, 30 * 60_000);
  // Starts looking through all services.
  const wide = services
    // Keeps those with the longer limit.
    .filter((s) => observationStaleMs(s) === METRICS_STALE_MS)
    // Takes only their IDs.
    .map((s) => s.id)
    // Puts them in alphabetical order.
    .sort();
  // Checks that they are exactly database capacity and Supabase product limits. Supabase is the company that hosts the database.
  assert.deepEqual(wide, ["database-capacity", "supabase-product-limits"]);
});
// Second test: a 45 minute old result is still good for these two.
test("a 45 minute old capacity or limits check stays healthy", () => {
  // Goes through both services.
  for (const id of ["database-capacity", "supabase-product-limits"]) {
    // Makes a result that is 45 minutes old.
    const snap = snapshot(id, 45);
    // Checks that the service still shows as working.
    assert.equal(serviceStatus(byId(id), snap, now), "operational", id);
    // Checks that no gap in the monitoring is reported.
    assert.equal(monitoringGap(byId(id), snap, now), null, id);
  }
});
// Third test: 80 minutes is too old even for these.
test("an 80 minute old capacity check goes Unknown", () => {
  // Makes a result that is 80 minutes old.
  const snap = snapshot("database-capacity", 80);
  // Checks that the service shows as "unknown".
  assert.equal(serviceStatus(byId("database-capacity"), snap, now), "unknown");
  // Checks that the page explains that a fresh check is missing.
  assert.match(monitoringGap(byId("database-capacity"), snap, now), /fresh service check is missing/);
});
// Fourth test: any other service is out of date after 45 minutes.
test("another component 45 minutes old still goes stale", () => {
  // Finds one of the other services.
  const other = services.find(
    // It must have the normal limit and be a service that is really checked.
    (s) => observationStaleMs(s) === STALE_MS && s.check.kind !== "lifecycle",
  );
  // Makes a 45 minute old result for it.
  const snap = snapshot(other.id, 45);
  // Checks that it shows as "unknown".
  assert.equal(serviceStatus(other, snap, now), "unknown");
  // Checks that the page explains that a fresh check is missing.
  assert.match(monitoringGap(other, snap, now), /fresh service check is missing/);
});
// Fifth test: if the whole set of results is old, nothing in it is trusted.
test("a stale snapshot still fails every component, including capacity", () => {
  // Makes a set that is 45 minutes old, holding a result that is only 10 minutes old.
  const snap = { ...snapshot("database-capacity", 10), generatedAt: minutesAgo(45) };
  // Checks that even database capacity shows as "unknown".
  assert.equal(serviceStatus(byId("database-capacity"), snap, now), "unknown");
});
