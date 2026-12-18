// Page stale window: database capacity and Supabase product limits stay
// current for 75 minutes between hourly scrapes; every other component keeps 30.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  monitoringGap,
  serviceStatus,
  observationStaleMs,
  STALE_MS,
  METRICS_STALE_MS,
} from "../app/lib/service-status.ts";
const services = JSON.parse(
  fs.readFileSync(new URL("../config/services.json", import.meta.url), "utf8"),
);
const byId = (id) => services.find((s) => s.id === id);
const now = Date.parse("2026-09-10T01:52:00.000Z");
const minutesAgo = (m) => new Date(now - m * 60_000).toISOString();
const snapshot = (serviceId, ageMinutes) => ({
  schemaVersion: 2,
  generatedAt: minutesAgo(1),
  observations: [
    {
      serviceId,
      status: "operational",
      checkedAt: minutesAgo(ageMinutes),
      latencyMs: 400,
      message: "Healthy.",
      evidence: "direct",
    },
  ],
  history: [],
  incidents: [],
});
test("only capacity and limits get the 75 minute window", () => {
  assert.equal(METRICS_STALE_MS, 75 * 60_000);
  assert.equal(STALE_MS, 30 * 60_000);
  const wide = services
    .filter((s) => observationStaleMs(s) === METRICS_STALE_MS)
    .map((s) => s.id)
    .sort();
  assert.deepEqual(wide, ["database-capacity", "supabase-product-limits"]);
});
test("a 45 minute old capacity or limits check stays healthy", () => {
  for (const id of ["database-capacity", "supabase-product-limits"]) {
    const snap = snapshot(id, 45);
    assert.equal(serviceStatus(byId(id), snap, now), "operational", id);
    assert.equal(monitoringGap(byId(id), snap, now), null, id);
  }
});
test("an 80 minute old capacity check goes Unknown", () => {
  const snap = snapshot("database-capacity", 80);
  assert.equal(serviceStatus(byId("database-capacity"), snap, now), "unknown");
  assert.match(monitoringGap(byId("database-capacity"), snap, now), /fresh service check is missing/);
});
test("another component 45 minutes old still goes stale", () => {
  const other = services.find(
    (s) => observationStaleMs(s) === STALE_MS && s.check.kind !== "lifecycle",
  );
  const snap = snapshot(other.id, 45);
  assert.equal(serviceStatus(other, snap, now), "unknown");
  assert.match(monitoringGap(other, snap, now), /fresh service check is missing/);
});
test("a stale snapshot still fails every component, including capacity", () => {
  const snap = { ...snapshot("database-capacity", 10), generatedAt: minutesAgo(45) };
  assert.equal(serviceStatus(byId("database-capacity"), snap, now), "unknown");
});
