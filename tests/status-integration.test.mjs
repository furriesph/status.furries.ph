// Checks that the program behind status.furries.ph judges services honestly: real problems show, and missing proof is never called healthy.
// Developers run these tests with pretend answers, so no real service is contacted.

// Brings in the tool that defines a test.
import test from "node:test";
// Brings in the tool that stops a test when a result is wrong.
import assert from "node:assert/strict";
// Brings in the tool that reads files.
import fs from "node:fs";
// Brings in the parts of the checking program that are tested here.
import {
  // Checks one service.
  probe,
  // Checks a whole list of services.
  collect,
  // Passes a problem on from one service to those that rely on it.
  propagateDependencies,
  // Checks that the list of services is written correctly.
  validateServices,
  // Checks that a set of published results is complete and well formed.
  validateSnapshot,
  // Turns results in the old form into the new form.
  migrateLegacySnapshot,
} from "../scripts/status-core.mjs";
// A sample service used in the tests.
const service = {
  // Its short ID.
  id: "api",
  // Its name.
  name: "API",
  // The group it belongs to.
  group: "Infrastructure",
  // Its description.
  description: "API route",
  // How it should be checked.
  check: {
    // By opening a web address.
    kind: "http",
    // The address to open, which lists countries.
    url: "https://api.furries.ph/api/geo/countries",
    // A word the answer must contain to count as working.
    contains: "Philippines",
  },
};
// Checks that several kinds of trouble with an answer are noticed and explained.
test("HTTP limits, Retry-After, edge failures and low request headroom are visible", async () => {
  // Lists the kinds of trouble. Each has a result number, extra details, the text returned and words expected in the explanation.
  const scenarios = [
    // The service refuses because it has had too many requests, and asks to wait 30 seconds.
    [429, { "retry-after": "30" }, "limited", "API request limit reached"],
    // The answer is fine, but no more requests are left.
    [200, { "x-ratelimit-remaining": "0" }, "Philippines", "headroom"],
    // Starts the next case.
    [
      // The answer itself is fine.
      200,
      // But only 5 of 100 requests are left.
      { "ratelimit-remaining": "5", "ratelimit-limit": "100" },
      // The expected word is there.
      "Philippines",
      // The explanation should still mention that little room is left.
      "headroom",
    ],
    // Cloudflare cannot reach the service, and the reply contains private details.
    [522, {}, "private upstream trace", "Cloudflare edge/origin failure"],
  ];
  // Goes through each case.
  for (const [status, headers, body, message] of scenarios) {
    // Checks the sample service.
    const result = await probe(service, {
      // Gives it the pretend answer instead of contacting anything.
      fetchImpl: async () => new Response(body, { status, headers }),
    });
    // Expects the service not to be called working.
    assert.notEqual(result.status, "operational");
    // Expects the explanation to contain the right words.
    assert.ok(result.message.includes(message));
    // Expects the private details to stay out of it.
    assert.ok(!result.message.includes("private"));
  }
  // Now checks an answer with plenty of room left.
  const safe = await probe(service, {
    // Uses a pretend answer again.
    fetchImpl: async () =>
      // The answer contains the expected word.
      new Response("Philippines", {
        // And 75 of 100 requests are left.
        headers: { "x-ratelimit-remaining": "75", "x-ratelimit-limit": "100" },
      }),
  });
  // Expects the service to be called working.
  assert.equal(safe.status, "operational");
});
// Checks the real list of services, with no keys supplied, to see that anything that cannot be checked is not called healthy.
test("actual registry dispatch covers every adapter and keeps missing evidence unknown", async () => {
  // Loads the list and checks that it is written correctly.
  const services = validateServices(
    // Turns the file's text into usable data.
    JSON.parse(
      // Reads the file.
      fs.readFileSync(
        // The file where every monitored service is listed.
        new URL("../config/services.json", import.meta.url),
        // Reads it as ordinary text.
        "utf8",
      ),
    ),
  );
  // Checks every service.
  const observations = await collect(services, {
    // Supplies no keys or settings.
    env: {},
    // Gives the same empty answer to every request.
    fetchImpl: async () => Response.json({ components: [] }),
  });
  // Expects exactly one result for each service.
  assert.equal(observations.length, services.length);
  // Expects at least one service to be marked unknown.
  assert.ok(observations.some((o) => o.status === "unknown"));
  // Compares one particular service.
  assert.equal(
    // Finds the outside checkout service.
    observations.find((o) => o.serviceId === "external-checkout").status,
    // Expects it to be marked as not launched yet.
    "not_launched",
  );
  // Goes through services that need a key to be checked.
  for (const id of [
    // The database.
    "database",
    // Signing in.
    "auth",
    // Space in the database.
    "database-capacity",
    // The backend programs on Cloudflare.
    "cloudflare-workers",
    // The limits on requests.
    "request-limits",
  ])
    // Compares each one.
    assert.equal(
      // Finds how its result was reached.
      observations.find((o) => o.serviceId === id).evidence,
      // Expects it to say that the service could not be checked.
      "monitoring-gap",
    );
});
// Checks how a failure spreads to services that rely on the broken one.
test("dependencies escalate failures but do not turn missing workflow evidence healthy", () => {
  // Prepares two sample services.
  const services = [
    // A database.
    { id: "database", name: "Database" },
    // An event system that relies on the database.
    { id: "ems", dependencies: ["database"] },
  ];
  // Prepares their results.
  const rows = [
    // The database's result.
    {
      // Belongs to the database.
      serviceId: "database",
      // It is down.
      status: "outage",
      // This was seen directly.
      evidence: "direct",
      // The reason given.
      message: "Read failed",
    },
    // The event system's result.
    {
      // Belongs to the event system.
      serviceId: "ems",
      // It is having problems.
      status: "degraded",
      // But it could not be checked properly.
      evidence: "monitoring-gap",
      // The reason given is that it sent no sign of life.
      message: "No heartbeat",
    },
  ];
  // Expects the event system to be shown as down too, because its database is down.
  assert.equal(propagateDependencies(services, rows)[1].status, "outage");
  // Now the database works again.
  rows[0].status = "operational";
  // Expects the event system still to show problems. A healthy database does not prove that it works.
  assert.equal(propagateDependencies(services, rows)[1].status, "degraded");
  // The database is down again.
  rows[0].status = "outage";
  // But this time only because of something it relies on, not because the failure was seen directly.
  rows[0].evidence = "dependency";
  // The event system itself works.
  rows[1].status = "operational";
  // Expects the event system to stay marked as working.
  assert.equal(propagateDependencies(services, rows)[1].status, "operational");
});
// Checks that mistakes in the list of who relies on whom are refused.
test("dependency registry rejects cycles and missing IDs", () => {
  // Expects an error.
  assert.throws(() =>
    // A service relies on one that does not exist.
    validateServices([{ ...service, dependencies: ["missing"] }]),
  );
  // Expects another error.
  assert.throws(() =>
    // Two services rely on each other in a circle.
    validateServices([
      // The first relies on the second.
      { ...service, dependencies: ["b"] },
      // The second relies on the first.
      { ...service, id: "b", dependencies: ["api"] },
    ]),
  );
});
// Checks that old published results can be converted without making them look better than they were.
test("legacy snapshot migration preserves failed counts and retains unknown in new feeds", () => {
  // Prepares a sample result.
  const sample = {
    // For the sample service.
    serviceId: "api",
    // Its state is unknown.
    status: "unknown",
    // The time of the check.
    checkedAt: "2026-09-09T00:00:00Z",
    // The reason given.
    message: "No evidence",
    // The time the answer took.
    latencyMs: 1,
  };
  // Prepares a full set of results in the old form.
  const legacy = {
    // Marks it as the first form.
    schemaVersion: 1,
    // Uses the same time.
    generatedAt: sample.checkedAt,
    // Contains the one sample result.
    observations: [sample],
    // Contains one day of history.
    history: [
      {
        // For the sample service.
        serviceId: "api",
        // The day.
        date: "2026-09-09",
        // Its state that day.
        status: "unknown",
        // It was checked three times.
        checks: 3,
        // None of the checks found it working.
        operationalChecks: 0,
      },
    ],
    // There are no incidents.
    incidents: [],
  };
  // Converts it to the new form.
  const migrated = migrateLegacySnapshot(legacy);
  // Checks that the converted set is well formed.
  validateSnapshot(migrated, [service]);
  // Expects the three checks to be kept.
  assert.equal(migrated.history[0].checks, 3);
  // Expects zero successful checks to be kept.
  assert.equal(migrated.history[0].operationalChecks, 0);
  // Expects the state to remain unknown.
  assert.equal(migrated.observations[0].status, "unknown");
  // Expects no error in the next check.
  assert.doesNotThrow(() =>
    // The same content marked as the second form is accepted, unknown state included.
    validateSnapshot({ ...legacy, schemaVersion: 2 }, [service]),
  );
});
