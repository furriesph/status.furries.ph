// Checks how the status page reads the health reports of outside companies the platform depends on, and of services that send in their own health signal.
// A developer check for status.furries.ph; it uses made-up reports and never contacts the real companies.

// Brings in the tool for writing checks.
import test from "node:test";
// Brings in the tool that compares results with what is expected.
import assert from "node:assert/strict";
// Brings in the ability to read a file.
import { readFile } from "node:fs/promises";
// Brings in the pieces being checked.
import {
  // The piece that asks a provider, an outside company, whether its parts are working.
  probeProvider,
  // The piece that turns a provider's reported problems into entries for the status page.
  providerIncidents,
  // The piece that updates the stored list of problems with the newest ones.
  reconcileProviderIncidents,
// These pieces come from the script that watches providers.
} from "../scripts/probes/provider.mjs";
// Brings in the piece that judges the health signal a service sends in itself.
import { probeHeartbeat } from "../scripts/probes/heartbeat.mjs";
// A sample entry in the list of watched services.
const service = {
  // Its made-up name.
  id: "provider",
  // It watches two parts of Supabase, the company that hosts the database.
  check: { provider: "supabase", components: ["Database", "API Gateway"] },
};
// Checks that only the parts we depend on decide the status, not a problem elsewhere at that company.
test("provider components determine status without using unrelated global incidents", async () => {
  // Goes through each state the provider may report and the state our page should show.
  for (const [state, expected] of [
    // A working part should show as operational.
    ["operational", "operational"],
    // A slow part should show as degraded.
    ["degraded_performance", "degraded"],
    // A part that is down should show as an outage.
    ["major_outage", "outage"],
    // A part under maintenance should show as maintenance.
    ["under_maintenance", "maintenance"],
  // Runs the steps below once for each of these states.
  ]) {
    // Asks about the provider, using a made-up reply.
    const result = await probeProvider(service, {
      // Stands in for the real internet request.
      fetchImpl: async () =>
        // Builds the made-up reply.
        Response.json({
          // Says the company as a whole is in a critical state, which should be ignored.
          status: { indicator: "critical" },
          // Lists the parts and their states.
          components: [
            // The first watched part is always working.
            { name: "Database", status: "operational" },
            // The second watched part has the state being tried.
            { name: "API Gateway", status: state },
          ],
        }),
    });
    // The status must be the expected one.
    assert.equal(result.status, expected);
    // The result must be marked as coming from the provider's own report.
    assert.equal(result.evidence, "dependency");
  }
});
// Checks that a watched part missing from the provider's list is named, while the other parts still count.
test("a component the provider no longer lists is named and does not hide the others", async () => {
  // Shortcut that gives a made-up reply in which one of the watched parts is missing.
  const listed = (status) =>
    // Asks about the provider.
    probeProvider(service, {
      // Stands in for the real internet request.
      fetchImpl: async () =>
        // Lists the database part with the state being tried, and one part we do not watch.
        Response.json({ components: [{ name: "Database", status }, { name: "Billing", status: "operational" }] }),
    });
  // Tries it with a working database.
  const healthy = await listed("operational");
  // The status must be operational.
  assert.equal(healthy.status, "operational");
  // It must still count as the provider's own report.
  assert.equal(healthy.evidence, "dependency");
  // The message must name both the working part and the missing part.
  assert.match(healthy.message, /Provider components Database report operational.*No usable provider status for API Gateway\./);
  // Tries it with the database down.
  const failing = await listed("major_outage");
  // The status must be an outage.
  assert.equal(failing.status, "outage");
  // The message must name the part that is down and the missing part.
  assert.match(failing.message, /outage for Database.*No usable provider status for API Gateway\./);
});
// Checks that the real settings for Supabase ask for parts that Supabase lists.
test("the Supabase inventory entry asks for components the provider lists", async () => {
  // Reads the real list of watched services.
  const services = JSON.parse(
    // Opens the settings file of the status page.
    await readFile(new URL("../config/services.json", import.meta.url), "utf8"),
  );
  // Finds the entry for Supabase.
  const entry = services.find(({ id }) => id === "supabase-provider");
  // Component names on status.supabase.com, December 2026.
  // The part names used by Supabase's status page at the time of writing.
  const names = ["Auth", "Billing & Payments", "Dashboard", "Logging & Observability", "Realtime"];
  // Asks about the provider using the real settings.
  const result = await probeProvider(entry, {
    // Stands in for the real internet request.
    fetchImpl: async () =>
      // Reports every one of those parts as working.
      Response.json({ components: names.map((name) => ({ name, status: "operational" })) }),
  });
  // The status must be operational.
  assert.equal(result.status, "operational");
  // No watched part may be reported as missing.
  assert.doesNotMatch(result.message, /No usable provider status/);
});
// Checks that a missing or unusable report shows as unknown and is never mistaken for good news.
test("missing, invalid, rate-limited and failed provider feeds degrade monitoring", async () => {
  // Goes through five kinds of bad reply.
  for (const response of [
    // A reply with no parts listed.
    Response.json({ components: [] }),
    // A reply with a state nobody knows.
    Response.json({ components: [{ name: "Database", status: "mystery" }] }),
    // A reply saying we asked too often.
    new Response("private error", { status: 429 }),
    // A reply saying the service cannot answer now.
    new Response("private error", { status: 503 }),
    // A reply that is cut off and cannot be read.
    new Response("{"),
  // Runs the steps below once for each bad reply.
  ]) {
    // Asks about the provider.
    const result = await probeProvider(service, {
      // Gives the bad reply being tried.
      fetchImpl: async () => response,
    });
    // The status must be unknown.
    assert.equal(result.status, "unknown");
    // It must be marked as a gap in our monitoring.
    assert.equal(result.evidence, "monitoring-gap");
    // The provider's own error text must not be shown to the public.
    assert.ok(!result.message.includes("private"));
  }
});
// Checks that every reported problem becomes an entry on our page, without copying the provider's full text.
test("all provider incidents become scoped generated records without provider payload bodies", () => {
  // A fixed time for this check.
  const checkedAt = "2026-09-10T01:00:00.000Z";
  // Turns the made-up report into entries.
  const incidents = providerIncidents(
    // Uses the sample watched service.
    service,
    {
      // The list of problems the provider reported.
      incidents: [
        {
          // The provider's ID for the first problem.
          id: "supabase-api-42",
          // Its title.
          name: "API Gateway latency",
          // The cause has been found but the problem is not yet solved.
          status: "identified",
          // It is a small problem.
          impact: "minor",
          // It began at the fixed time.
          started_at: checkedAt,
          // It affects a part we watch.
          components: [{ name: "API Gateway" }],
          // It comes with longer text that must not be copied.
          incident_updates: [{ body: "private provider payload" }],
        },
        {
          // The provider's ID for the second problem.
          id: "unrelated-incident",
          // Its title, about something we do not watch.
          name: "Unrelated service",
          // Its cause has been found too.
          status: "identified",
          // It is a large problem.
          impact: "major",
          // It began at the same time.
          started_at: checkedAt,
          // It affects a part we do not watch.
          components: [{ name: "Storage" }],
        },
      ],
    },
    // Passes the time of the check.
    checkedAt,
  );
  // Both problems must become entries.
  assert.equal(incidents.length, 2);
  // The first entry's ID must name the provider and the problem.
  assert.equal(incidents[0].id, "provider-supabase-supabase-api-42");
  // A small problem must show as degraded.
  assert.equal(incidents[0].impact, "degraded");
  // The second entry's ID must follow the same pattern.
  assert.equal(incidents[1].id, "provider-supabase-unrelated-incident");
  // A large problem must show as an outage.
  assert.equal(incidents[1].impact, "outage");
  // The entry must be linked to our watched service.
  assert.deepEqual(incidents[0].serviceIds, ["provider"]);
  // The longer text must not appear anywhere in the entries.
  assert.ok(!JSON.stringify(incidents).includes("private provider payload"));
});
// Checks that a problem is marked as solved only when a complete report no longer lists it.
test("provider incident history resolves only after a successful absence", () => {
  // The time when the problem began.
  const startedAt = "2026-09-10T01:00:00.000Z";
  // The time of the later check.
  const resolvedAt = "2026-09-10T02:00:00.000Z";
  // The problem as it was stored earlier.
  const previous = [{
    // Its ID.
    id: "provider-supabase-api-42",
    // Its title.
    title: "Supabase provider incident: API Gateway latency",
    // Its stage, not yet solved.
    status: "identified",
    // How serious it is.
    impact: "degraded",
    // The service it affects.
    serviceIds: ["provider"],
    // When it began.
    startedAt,
    // The one update stored so far.
    updates: [{ at: startedAt, message: "Provider reported impact." }],
  }];
  // Updates the list when no provider report could be fetched.
  const unavailable = reconcileProviderIncidents(previous, [], resolvedAt);
  // The problem must stay open, since nothing is known.
  assert.equal(unavailable[0].status, "identified");
  // Updates the list with a successful report.
  const resolved = reconcileProviderIncidents(previous, [{
    // Says which service the report is about.
    serviceId: "provider",
    // Says that the report is complete.
    complete: true,
    // The report lists no problems.
    incidents: [],
  // Uses the later time as the moment of this check.
  }], resolvedAt);
  // The problem must now be marked as solved.
  assert.equal(resolved[0].status, "resolved");
  // The time it was solved must be the time of the check.
  assert.equal(resolved[0].resolvedAt, resolvedAt);
  // A second update must have been added.
  assert.equal(resolved[0].updates.length, 2);
  // Updates the list with a report that still has the problem.
  const retained = reconcileProviderIncidents(previous, [{
    // Says which service the report is about.
    serviceId: "provider",
    // Says that the report is complete.
    complete: true,
    // The report still lists the problem.
    incidents: previous,
  // Uses the later time as the moment of this check.
  }], resolvedAt);
  // The problem must stay open.
  assert.equal(retained[0].status, "identified");
});
// Checks that long dashes in titles become plain hyphens, for new and for stored problems.
test("provider incident titles use plain hyphens, new and stored", () => {
  // A fixed time for this check.
  const at = "2026-12-02T01:00:00.000Z";
  // Turns one made-up problem into an entry.
  const [fresh] = providerIncidents(
    // Uses the sample watched service.
    service,
    // The title contains two kinds of long dash.
    { incidents: [{ id: "a1", name: "Dallas\u2013Fort Worth \u2014 slow", status: "identified", impact: "minor", started_at: at }] },
    // Passes the time of the check.
    at,
  );
  // Both must have become plain hyphens.
  assert.equal(fresh.title, "Supabase provider incident: Dallas-Fort Worth - slow");
  // Updates a list holding an already stored problem.
  const [stored] = reconcileProviderIncidents(
    // The stored title still has a long dash, and the problem is solved.
    [{ ...fresh, title: "Supabase provider incident: API \u2013 Delayed", status: "resolved", resolvedAt: at }],
    // No new reports came in.
    [],
    // Passes the time of the check.
    at,
  );
  // The stored title must have been corrected too.
  assert.equal(stored.title, "Supabase provider incident: API - Delayed");
  // The problem must still be marked as solved.
  assert.equal(stored.status, "resolved");
});
// Checks that solved problems disappear after 90 days while open ones stay.
test("resolved provider incidents leave the snapshot after 90 days, active ones stay", () => {
  // The date treated as today.
  const nowIso = "2026-12-22T00:00:00.000Z";
  // Shortcut that makes a sample problem with a given ID, stage and dates.
  const incident = (id, status, startedAt, resolvedAt) => ({
    // Its ID.
    id: `provider-supabase-${id}`,
    // Its title.
    title: "Supabase provider incident: API",
    // Its stage.
    status,
    // How serious it is.
    impact: "degraded",
    // The service it affects.
    serviceIds: ["provider"],
    // When it began.
    startedAt,
    // Adds the time it was solved, only if one was given.
    ...(resolvedAt ? { resolvedAt } : {}),
    // Adds one update, dated when solved or otherwise when it began.
    updates: [{ at: resolvedAt ?? startedAt, message: "Provider reported impact." }],
  });
  // Updates a list of four stored problems.
  const kept = reconcileProviderIncidents(
    [
      // An old problem that is still open.
      incident("active", "identified", "2026-01-01T00:00:00.000Z"),
      // A problem solved 89 days ago.
      incident("recent", "resolved", "2026-01-01T00:00:00.000Z", "2026-09-24T00:00:00.000Z"),
      // A problem solved 91 days ago.
      incident("old", "resolved", "2026-09-01T00:00:00.000Z", "2026-09-22T00:00:00.000Z"),
      // A solved problem with no solved date, which began more than 90 days ago.
      incident("undated", "resolved", "2026-09-01T00:00:00.000Z"),
    ],
    // No new reports came in.
    [],
    // Passes the date treated as today.
    nowIso,
  );
  // Only two problems may be left.
  assert.deepEqual(kept.map(({ id }) => id).sort(), [
    // The one still open.
    "provider-supabase-active",
    // The one solved within 90 days.
    "provider-supabase-recent",
  ]);
});
// Checks that a service's own health signal is not trusted if it is missing, old, repeated, unknown or contains private details.
test("heartbeat rejects absent, expired, duplicate, unsupported and sensitive signals", () => {
  // A fixed time treated as now.
  const now = () => new Date("2026-09-10T01:00:00Z");
  // The sample service that sends its own signal.
  const target = { id: "ems", check: { signal: "ems" } };
  // A signal that is good in every way.
  const valid = {
    // Names the service it is about.
    serviceId: "ems",
    // Says the service is working.
    status: "operational",
    // Was sent just now.
    checkedAt: now().toISOString(),
    // Carries a harmless message.
    message: "Synthetic health checks passed.",
  };
  // Goes through seven bad cases.
  for (const signals of [
    // No signal at all.
    [],
    // The same signal twice.
    [valid, valid],
    // A signal whose state is not accepted.
    [{ ...valid, status: "unknown" }],
    // A signal that is one hour old.
    [{ ...valid, checkedAt: "2026-09-10T00:00:00Z" }],
    // A signal dated 30 seconds in the future.
    [{ ...valid, checkedAt: "2026-09-10T01:00:30Z" }],
    // A message that looks as if it holds a secret pass.
    [{ ...valid, message: "Bearer secret" }],
    // A message that holds an email address.
    [{ ...valid, message: "owner@example.com" }],
  // Runs the steps below once for each bad case.
  ]) {
    // Judges the bad signal.
    const result = probeHeartbeat(target, { now, signals });
    // The status must be unknown.
    assert.equal(result.status, "unknown");
    // It must be marked as a gap in our monitoring.
    assert.equal(result.evidence, "monitoring-gap");
  }
  // Finally checks the good signal.
  assert.equal(
    // Judges it and takes the status.
    probeHeartbeat(target, { now, signals: [valid] }).status,
    // It must be accepted as operational.
    "operational",
  );
});
