// Checks how the status page picks the one status shown in the large summary at the top.
// Developers run this test; it is not part of the live site.
// Brings in the tool for writing tests.
import test from "node:test";
// Brings in the tool that stops a test when a result is wrong.
import assert from "node:assert/strict";
// Brings in the rule being tested.
import { overallStatus } from "../app/lib/service-status.ts";

// Checks that a service that has not launched never makes the whole platform look troubled.
test("services that have not launched do not change the overall status", () => {
  // Everything that has launched works, so the summary says that all is well.
  assert.equal(overallStatus(["operational", "not_launched", "operational"]), "operational");
  // The place of the unlaunched service in the list makes no difference.
  assert.equal(overallStatus(["not_launched", "operational"]), "operational");
});

// Checks that real problems still show, also next to a service that has not launched.
test("the worst launched service decides the overall status", () => {
  // A missing check is still named as unknown.
  assert.equal(overallStatus(["not_launched", "unknown", "operational"]), "unknown");
  // Planned work is worse than a missing check.
  assert.equal(overallStatus(["unknown", "maintenance", "not_launched"]), "maintenance");
  // A full outage is worse than everything else.
  assert.equal(overallStatus(["degraded", "not_launched", "outage"]), "outage");
});
