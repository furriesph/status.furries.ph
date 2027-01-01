// Developer checks for the part of status.furries.ph that tests each service and prepares the published results.
// They use made-up services and pretend replies, so no real service is contacted. They are not part of the live site.

// Brings in the tool that names and runs each check.
import test from "node:test";
// Brings in the tool that fails a check when something is not as expected.
import assert from "node:assert/strict";
// Brings in the functions being checked.
import {
  // Checks the list of services.
  validateServices,
  // Checks the list of incidents.
  validateIncidents,
  // Checks the full set of results before it is published.
  validateSnapshot,
  // Carries over older results when the list of services has changed.
  reconcilePrevious,
  // Tests one service by visiting it.
  probe,
  // Tests all services.
  collect,
  // Adds new results to the daily history and drops old ones.
  retainHistory,
  // Builds the RSS feed, a list of updates that people can follow in a news reader.
  renderFeed,
} from "../scripts/status-core.mjs";
// A made-up service entry used in most checks.
const service = {
  // Its ID.
  id: "website",
  // Its name.
  name: "Website",
  // The group it is shown under.
  group: "Public",
  // A short description.
  description: "Public surface",
  // How it is tested: visit the page and look for the word "furries".
  check: { kind: "http", url: "https://furries.ph/", contains: "furries" },
};
// A fixed "current time", so that the checks always give the same result.
const now = Date.parse("2026-09-09T00:00:00Z");
// Check: the list of services must be sensible and safe.
test("service validation rejects duplicates, unsafe URLs and missing assertions", () => {
  // A single correct service is accepted.
  assert.equal(validateServices([service]).length, 1);
  // The same service twice is refused.
  assert.throws(() => validateServices([service, service]));
  // Goes through web addresses that must be refused.
  for (const url of [
    // One without a secure connection.
    "http://furries.ph/",
    // One that belongs to somebody else.
    "https://evil.example/",
    // One with extra information at the end, which could hold a secret.
    "https://furries.ph/?token=secret",
    // One with an unusual port, the number that picks a door on the server.
    "https://furries.ph:9999/",
    // One with a name and password in it.
    "https://name:pass@furries.ph/",
  ])
    // Expects each of them to be refused.
    assert.throws(() =>
      // Tries the service with that address in place of the good one.
      validateServices([{ ...service, check: { ...service.check, url } }]),
    );
  // Also expects a refusal in the next case.
  assert.throws(() =>
    // Tries a list of services.
    validateServices([
      // This service does not say which word the page should contain, so a broken page could look healthy.
      { ...service, check: { kind: "http", url: "https://furries.ph/" } },
    ]),
  );
});
// Check: a service counts as working only if the reply is a success and the page has the right words.
test("probes require both successful status and matching content", async () => {
  // Goes through reply codes, page texts and the state each should give.
  for (const [code, body, expected] of [
    // A success with the right words means working.
    [200, "Furries PH", "operational"],
    // A success with the wrong words means partly working.
    [200, "error", "degraded"],
    // A server failure means down.
    [503, "Furries", "outage"],
    // A refusal means partly working.
    [403, "Furries", "degraded"],
    // A reply that sends the visitor to another page means the state is unknown.
    [302, "", "unknown"],
  // Ends the list of cases. The steps below run once for each of them.
  ]) {
    // Tests the service with a pretend reply.
    const result = await probe(service, {
      // Stands in for the visit to the service.
      fetchImpl: async (_url, options) => {
        // Checks that the tester does not follow the service to another page.
        assert.equal(options.redirect, "manual");
        // Hands back the pretend reply.
        return new Response(body, { status: code });
      },
    });
    // Checks that the state is the expected one.
    assert.equal(result.status, expected);
  }
});
// Check: a failed connection never looks healthy, and its technical details stay private.
test("timeout/network failures never report healthy or expose errors", async () => {
  // Tests the service with a broken connection.
  const result = await probe(service, {
    // Stands in for the visit.
    fetchImpl: async () => {
      // Fails with a message that should not be made public.
      throw new Error("private upstream information");
    },
  });
  // Checks that the service counts as down.
  assert.equal(result.status, "outage");
  // Checks that the private message does not appear in the result.
  assert.ok(!result.message.includes("private"));
});
// Check: a page that is too big leaves the state unknown, and a page that breaks off is not healthy.
test("oversized bodies leave health unknown and stream failures are not healthy", async () => {
  // Compares two values for the first case.
  assert.equal(
    (
      // Tests the service.
      await probe(service, {
        // Replies with a huge page, a little over a million letters long.
        fetchImpl: async () => new Response("furries".repeat(160000)),
      })
    // Takes the state from the result.
    ).status,
    // Expects "unknown".
    "unknown",
  );
  // Compares two values for the second case.
  assert.equal(
    (
      // Tests the service.
      await probe(service, {
        // Stands in for the visit.
        fetchImpl: async () =>
          // Builds a reply.
          new Response(
            // Its page arrives bit by bit.
            new ReadableStream({
              // Runs when the page starts to arrive.
              start(controller) {
                // Breaks off at once with an error.
                controller.error(new Error("stream failure"));
              },
            }),
          ),
      })
    // Takes the state from the result.
    ).status,
    // Expects "outage", which means down.
    "outage",
  );
});
// Check: a service that reports by itself is never visited.
test("missing heartbeat checks never make HTTP requests", async () => {
  // Tests such a service.
  const result = await probe(
    // Changes it to one that sends its own sign of life, called a heartbeat.
    { ...service, check: { kind: "heartbeat", signal: "website" } },
    // Fails the check if a visit is made after all.
    { fetchImpl: () => assert.fail("unexpected request") },
  );
  // With no sign of life received, the state is unknown.
  assert.equal(result.status, "unknown");
});
// Check: only a few services are tested at once, and the results stay in order.
test("collector concurrency is bounded and order preserved", async () => {
  // Counts the visits going on now.
  let active = 0,
    // Remembers the highest number at one time.
    peak = 0;
  // Tests a whole list of services.
  const rows = await collect(
    // Makes eleven services with numbered IDs.
    Array.from({ length: 11 }, (_, i) => ({ ...service, id: `s-${i}` })),
    {
      // Stands in for each visit.
      fetchImpl: async () => {
        // Counts the visit as started.
        active++;
        // Updates the highest number.
        peak = Math.max(peak, active);
        // Waits a very short time, so that visits overlap.
        await new Promise((r) => setTimeout(r, 5));
        // Counts the visit as finished.
        active--;
        // Gives a healthy reply.
        return new Response("furries");
      },
    },
  );
  // Checks that there were never more than four at once.
  assert.ok(peak <= 4);
  // Checks that the last result belongs to the last service.
  assert.equal(rows[10].serviceId, "s-10");
});
// Check: the history drops results that are too old or in the future, and counts repeats once.
test("history prunes old and future samples and deduplicates", () => {
  // Makes results from 31 days ago, 29 days ago, yesterday and tomorrow.
  const rows = [-31, -29, -1, 1].map((days) => ({
    // Each belongs to the test service.
    serviceId: "website",
    // Each says the service was working.
    status: "operational",
    // Each took 20 thousandths of a second.
    latencyMs: 20,
    // Works out each date from the fixed "current time".
    checkedAt: new Date(now + days * 86400000).toISOString(),
  }));
  // With one result repeated, only the two valid days are kept.
  assert.equal(retainHistory([], [...rows, rows[2]], now).length, 2);
  // The repeated result is counted once.
  assert.equal(retainHistory([], [...rows, rows[2]], now)[1].checks, 1);
  // Results that were already counted last time are not added again.
  assert.equal(retainHistory([], rows, now, rows).length, 0);
});
// Check: each day keeps its worst state and true counts, and does not grow without limit.
test("daily aggregates retain worst status, honest counts and bounded size", () => {
  // Makes four results with different states on one day.
  const rows = ["operational", "degraded", "operational", "outage"].map(
    // Builds each result.
    (status, index) => ({
      // Each belongs to the test service.
      serviceId: "website",
      // Uses the state from the list.
      status,
      // Each took one thousandth of a second.
      latencyMs: 1,
      // Spaces them one second apart, shortly before the "current time".
      checkedAt: new Date(now - index * 1000 - 1000).toISOString(),
    }),
  );
  // Sums them up into days.
  const daily = retainHistory(
    // Starts with no earlier history.
    [],
    // Adds one result for another service that has no measured reply time.
    [...rows, { ...rows[0], serviceId: "manual", latencyMs: null }],
    // Uses the fixed "current time".
    now,
  );
  // Checks that only one entry is left, so the result without a measured time was not counted.
  assert.equal(daily.length, 1);
  // Checks that the day is marked with its worst state, "outage".
  assert.equal(daily[0].status, "outage");
  // Checks that all four results were counted.
  assert.equal(daily[0].checks, 4);
  // Checks that two of them were good.
  assert.equal(daily[0].operationalChecks, 2);
  // Expects a refusal in the next case.
  assert.throws(() =>
    // Adds results to an earlier history.
    retainHistory(
      // That history already has the largest count the program can safely hold.
      [{ ...daily[0], checks: Number.MAX_SAFE_INTEGER }],
      // Adds the four results to it.
      rows,
      // Uses the fixed "current time".
      now,
    ),
  );
  // Builds a full set of results as it would be published.
  const snapshot = {
    // The version of its format.
    schemaVersion: 2,
    // When it was made.
    generatedAt: new Date(now).toISOString(),
    // The latest result of the service.
    observations: [{ ...rows[0], message: "Sample" }],
    // The daily history made above.
    history: daily,
    // There are no incidents.
    incidents: [],
  };
  // Checks that this correct set is accepted.
  validateSnapshot(snapshot, [service]);
  // Goes through mistakes that must be refused.
  for (const update of [
    // A count below zero.
    { checks: -1 },
    // A count that is not a whole number.
    { checks: 1.5 },
    // More good checks than checks in total.
    { operationalChecks: 5 },
    // A day marked as working although some checks failed.
    { status: "operational" },
    // A date that does not exist, 30 February.
    { date: "2026-02-30" },
  ])
    // Expects each of them to be refused.
    assert.throws(() =>
      // Puts the mistake into the day's entry.
      validateSnapshot({ ...snapshot, history: [{ ...daily[0], ...update }] }, [
        // Uses the test service as the list of services.
        service,
      ]),
    );
});
// A made-up incident used in the checks below.
const incident = {
  // Its ID.
  id: "test",
  // Its title.
  title: "Delay",
  // The team is still looking into it.
  status: "investigating",
  // The service works, but not fully.
  impact: "degraded",
  // It affects the test service.
  serviceIds: ["website"],
  // When it started.
  startedAt: "2026-09-08T00:00:00Z",
  // The messages posted about it.
  updates: [
    // One message with special characters in it, for a later check.
    { at: "2026-09-08T00:00:00Z", message: "Investigating <issue> & impact" },
  ],
};
// Check: an incident must make sense in its state, its services and its times.
test("incident state, references and chronology are validated", () => {
  // Checks that the correct incident is accepted.
  validateIncidents([incident], [service], now);
  // Goes through mistakes that must be refused.
  for (const change of [
    // It names a service that does not exist.
    { serviceIds: ["missing"] },
    // It is marked as solved but has no time for that.
    { status: "resolved" },
    // It has no messages.
    { updates: [] },
    // Its start time is not a time.
    { startedAt: "bad" },
    // It is marked as planned but lacks what planned work needs.
    { status: "scheduled" },
    // It has a time for being solved but is not marked as solved.
    { resolvedAt: "2026-09-08T01:00:00Z" },
  ])
    // Expects each of them to be refused.
    assert.throws(() =>
      // Puts the mistake into the incident and checks it.
      validateIncidents([{ ...incident, ...change }], [service], now),
    );
  // Expects a refusal in the next case.
  assert.throws(() =>
    // Checks a list of incidents.
    validateIncidents(
      // This one starts on a date that does not exist.
      [{ ...incident, startedAt: "2026-02-30T00:00:00Z" }],
      // Uses the test service.
      [service],
      // Uses the fixed "current time".
      now,
    ),
  );
  // Expects a refusal in the next case.
  assert.throws(() =>
    // Checks a list of incidents.
    validateIncidents(
      // This one has an extra field that should never be published.
      [{ ...incident, privateToken: "never publish" }],
      // Uses the test service.
      [service],
      // Uses the fixed "current time".
      now,
    ),
  );
  // Expects a refusal in the next case.
  assert.throws(() =>
    // Checks a list of incidents.
    validateIncidents(
      // This one has the same message twice.
      [{ ...incident, updates: [incident.updates[0], incident.updates[0]] }],
      // Uses the test service.
      [service],
      // Uses the fixed "current time".
      now,
    ),
  );
});
// Check: text written by staff cannot break the feed.
test("RSS escapes operator content", () => {
  // Builds the feed with the test incident.
  const feed = renderFeed([incident]);
  // Checks that the special characters are written in their safe form.
  assert.ok(feed.includes("&lt;issue&gt; &amp; impact"));
  // Checks that they do not appear in their raw form.
  assert.ok(!feed.includes("<issue>"));
});
// Check: each entry in the feed links to its own incident.
test("RSS links to individual incidents with encoded identifiers", () => {
  // Expects the next statement to be true.
  assert.ok(
    // Builds the feed with an incident whose ID has spaces and a slash in it.
    renderFeed([{ ...incident, id: "maintenance / one" }]).includes(
      // Looks for the correct link, with those characters written in a form that web addresses allow.
      "https://status.furries.ph/#incident-maintenance%20%2F%20one",
    ),
  );
});
// Check: the very first results cannot claim that a service works, and must name every service.
test("initial snapshots cannot claim operational and must cover all services", () => {
  // Builds a first set of results, from before any test was made.
  const initial = {
    // The version of its format.
    schemaVersion: 2,
    // It has not been made by a real run yet.
    generatedAt: null,
    // The list of services in it.
    observations: [
      {
        // It names the test service.
        serviceId: "website",
        // Its state is "degraded", which means not fully working.
        status: "degraded",
        // The time of the entry.
        checkedAt: new Date(now).toISOString(),
        // No reply time was measured.
        latencyMs: null,
        // Says that the service is not being watched yet.
        message: "Not monitored",
      },
    ],
    // There is no history.
    history: [],
    // There are no incidents.
    incidents: [],
  };
  // Checks that this first set is accepted.
  validateSnapshot(initial, [service]);
  // Expects a refusal in the next case.
  assert.throws(() =>
    // Leaves the service out of the list.
    validateSnapshot({ ...initial, observations: [] }, [service]),
  );
  // Expects a refusal in the next case.
  assert.throws(() =>
    // Checks another set.
    validateSnapshot(
      {
        // Starts from the first set.
        ...initial,
        // Claims that the service works, although nothing was tested.
        observations: [{ ...initial.observations[0], status: "operational" }],
      },
      // Uses the test service.
      [service],
    ),
  );
});
// Check: services may be added or removed between runs, but damaged earlier results are refused.
test("registry reconciliation accepts additions and removals but rejects corruption", () => {
  // Makes a result for the test service.
  const row = {
    // It belongs to the test service.
    serviceId: "website",
    // It is not fully working.
    status: "degraded",
    // The time of the result.
    checkedAt: new Date(now).toISOString(),
    // No reply time was measured.
    latencyMs: null,
    // Says that the service is not being watched.
    message: "Not monitored",
  };
  // Makes a day in the history.
  const day = {
    // It belongs to the test service.
    serviceId: "website",
    // The date of that day.
    date: "2026-09-09",
    // The service was working.
    status: "operational",
    // One check was made.
    checks: 1,
    // That check was good.
    operationalChecks: 1,
  };
  // Builds the results of an earlier run.
  const old = {
    // The version of its format.
    schemaVersion: 2,
    // When it was made.
    generatedAt: new Date(now).toISOString(),
    // It has the test service and one that no longer exists.
    observations: [row, { ...row, serviceId: "retired" }],
    // It has a day for each of them.
    history: [day, { ...day, serviceId: "retired" }],
    // There are no incidents.
    incidents: [],
  };
  // The current list has the test service and a new one.
  const current = [service, { ...service, id: "added" }];
  // Checks that only the day of the service that still exists is kept.
  assert.deepEqual(reconcilePrevious(old, current), [day]);
  // Expects a refusal in the next case.
  assert.throws(() =>
    // Carries over earlier results.
    reconcilePrevious(
      // One day has a state that does not exist.
      { ...old, history: [{ ...day, status: "bogus" }] },
      // Uses the current list.
      current,
    ),
  );
  // Expects a refusal in the next case.
  assert.throws(() =>
    // Carries over earlier results.
    reconcilePrevious(
      // One day belongs to a service that the earlier results never listed.
      { ...old, history: [{ ...day, serviceId: "unrecorded" }] },
      // Uses the current list.
      current,
    ),
  );
  // Expects a refusal in the next case.
  assert.throws(() =>
    // The same service is listed twice in the earlier results.
    reconcilePrevious({ ...old, observations: [row, row] }, current),
  );
  // Expects a refusal in the next case.
  assert.throws(() =>
    // Carries over earlier results.
    reconcilePrevious(
      // One day has an extra field that is not allowed.
      { ...old, history: [{ ...day, unexpected: "not allowed" }] },
      // Uses the current list.
      current,
    ),
  );
  // Expects a refusal in the next case.
  assert.throws(() =>
    // The same day appears twice.
    reconcilePrevious({ ...old, history: [day, day] }, current),
  );
});
