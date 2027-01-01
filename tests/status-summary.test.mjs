// Checks the single database summary that status.furries.ph uses to judge 19 of its services in one go.
// Developers run these tests with a pretend database. They make sure that a slow or broken summary shows as unknown, not as a failure.

// Brings in the tool that defines a test.
import test from "node:test";
// Brings in the tool that stops a test when a result is wrong.
import assert from "node:assert/strict";
// Brings in the tool that reads files.
import fs from "node:fs";
// Brings in the function that checks all services and the one that checks the list of services.
import { collect, validateServices } from "../scripts/status-core.mjs";
// Brings in the names of the database tables that the platform checks look at.
import { PLATFORM_TABLES } from "../scripts/probes/platform-targets.mjs";
// Brings in the parts that ask for and read the summary.
import {
  // Asks for the summary, only once per run.
  createStatusSummaryLoader,
  // Reads chosen counts from one part of the summary.
  summaryCounts,
  // Reads the figures of a waiting line of jobs, such as emails to be sent.
  summaryQueue,
} from "../scripts/probes/status-summary.mjs";
// Brings in the summary's address, a sample time-out answer and a sample summary.
import { RPC_PATH, statementTimeout, summaryBody } from "./summary-fixture.mjs";
// Prepares made-up settings.
const env = {
  // A made-up database address.
  SUPABASE_URL: "https://example.supabase.co",
  // A made-up key, with a word that is easy to spot if it leaks.
  SUPABASE_SECRET_KEY: "sb_secret_PRIVATE",
};
// Loads the real list of services and checks that it is written correctly.
const services = validateServices(
  // Turns the file's text into usable data.
  JSON.parse(
    // Reads the file that lists every monitored service.
    fs.readFileSync(new URL("../config/services.json", import.meta.url), "utf8"),
  ),
);
// Picks out the services that rely on the summary.
const summaryServices = services.filter((s) =>
  // These are the ones of the operations and platform kinds.
  ["operations", "platform"].includes(s.check.kind),
);
// Makes a pretend database. Unless told otherwise, it answers with a summary in which all is quiet.
function database(respond = () => Response.json(summaryBody())) {
  // Keeps a list of the requests it receives.
  const requests = [];
  // Gives back that list and the way to answer requests.
  return {
    // The list of requests.
    requests,
    // Answers one request.
    fetchImpl: async (url, init = {}) => {
      // Reads the address that was asked for.
      const target = new URL(url);
      // Checks whether it is the pretend database.
      if (target.hostname === "example.supabase.co") {
        // Notes what kind of request it was and what it asked for.
        requests.push(`${init.method} ${target.pathname}`);
        // For the summary, gives the chosen answer.
        if (target.pathname === RPC_PATH) return respond();
        // For the list of organisers, gives an empty list.
        if (target.pathname === "/rest/v1/partners") return Response.json([]);
        // For anything else in the database, says that it was not found.
        return new Response(null, { status: 404 });
      }
      // For all other services, gives an empty answer.
      return Response.json({ components: [], events: [], paths: [] });
    },
  };
}
// Checks how many services rely on the summary.
test("the registry still routes 7 operations and 12 platform services through the summary", () => {
  // Expects seven of the operations kind.
  assert.equal(services.filter((s) => s.check.kind === "operations").length, 7);
  // Expects twelve of the platform kind.
  assert.equal(services.filter((s) => s.check.kind === "platform").length, 12);
});
// Checks that one full run asks the database for the summary only once.
test("one collector run sends one summary request and no per-table database reads", async () => {
  // Prepares a pretend database.
  const db = database();
  // Checks every service.
  const observations = await collect(services, {
    // Uses the made-up settings.
    env,
    // Pretends that it is a fixed time.
    now: () => new Date("2026-09-10T00:00:00Z"),
    // Sends all requests to the pretend database.
    fetchImpl: db.fetchImpl,
  });
  // Expects exactly one request for the summary.
  assert.equal(db.requests.filter((d) => d === `POST ${RPC_PATH}`).length, 1);
  // Expects no separate quick look at each table.
  assert.equal(db.requests.filter((d) => d.startsWith("HEAD")).length, 0);
  // Only the database probe still reads a table through the REST API.
  // Compares the tables that were read directly.
  assert.deepEqual(
    // Picks out those requests.
    db.requests.filter((d) => d.startsWith("GET /rest/v1/")),
    // Expects only the list of organisers.
    ["GET /rest/v1/partners"],
  );
  // Summary-backed services produce evidence (dependency escalation from the
  // mocked HTTP checks may still apply), never a monitoring gap.
  // Goes through several services that rely on the summary.
  for (const id of ["jobs", "federation", "lan", "payments", "admin", "eps"])
    // Compares how each result was reached.
    assert.notEqual(
      // Finds the service's result.
      observations.find((o) => o.serviceId === id).evidence,
      // It must not say that the service could not be checked.
      "monitoring-gap",
      // Shows the service's ID if this fails.
      id,
    );
  // Expects the offline event system to be marked as working.
  assert.equal(observations.find((o) => o.serviceId === "lan").status, "operational");
});
// Checks that a summary which takes too long is not reported as services being down.
test("a statement timeout on the shared summary never marks a summary-backed service as an outage", async () => {
  // Prepares a database that always runs out of time.
  const db = database(statementTimeout);
  // Checks only the services that rely on the summary.
  const observations = await collect(summaryServices, {
    // Uses the made-up settings.
    env,
    // Sends all requests to the pretend database.
    fetchImpl: db.fetchImpl,
  });
  // Expects only one request, with no repeated tries.
  assert.equal(db.requests.length, 1);
  // Goes through every result.
  for (const observation of observations) {
    // Expects the state to be unknown.
    assert.equal(observation.status, "unknown", observation.serviceId);
    // Expects it to say that the service could not be checked.
    assert.equal(observation.evidence, "monitoring-gap", observation.serviceId);
  }
});
// Checks what happens if the database does not have the summary yet.
test("a missing summary function shows the 19 summary-backed services as Unknown", async () => {
  // Prepares a pretend database.
  const db = database(() =>
    // It answers that the summary does not exist, with a private message inside.
    Response.json({ code: "PGRST202", message: "PRIVATE" }, { status: 404 }),
  );
  // Checks the services that rely on the summary.
  const observations = await collect(summaryServices, {
    // Uses the made-up settings.
    env,
    // Sends all requests to the pretend database.
    fetchImpl: db.fetchImpl,
  });
  // Expects results for all 19 services.
  assert.equal(observations.length, 19);
  // Goes through every result.
  for (const observation of observations) {
    // Expects the state to be unknown.
    assert.equal(observation.status, "unknown", observation.serviceId);
    // Expects the private message not to appear.
    assert.ok(!JSON.stringify(observation).includes("PRIVATE"));
  }
});
// Checks that nothing is sent when there are no settings.
test("without configuration the summary loader sends nothing", async () => {
  // Checks the services that rely on the summary.
  const observations = await collect(summaryServices, {
    // Supplies no settings.
    env: {},
    // Fails the test at once if any request is made.
    fetchImpl: () => assert.fail("unexpected request"),
  });
  // Expects every service to be marked unknown.
  assert.ok(observations.every((o) => o.status === "unknown"));
});
// Checks that asking twice at the same time still sends one request, and that the time it took is recorded.
test("the loader memoizes one request and reports its duration", async () => {
  // Starts counting requests.
  let calls = 0;
  // Prepares the part that fetches the summary.
  const load = createStatusSummaryLoader({
    // Uses the made-up settings.
    env,
    // Answers each request.
    fetchImpl: async () => {
      // Counts it.
      calls++;
      // Waits a few thousandths of a second.
      await new Promise((r) => setTimeout(r, 5));
      // Gives a sample summary.
      return Response.json(summaryBody());
    },
  });
  // Asks for the summary twice at once.
  const [a, b] = await Promise.all([load(), load()]);
  // Expects only one request.
  assert.equal(calls, 1);
  // Expects both to receive the very same result.
  assert.equal(a, b);
  // Expects it to have worked and to include the time it took.
  assert.ok(a.ok && a.elapsedMs >= 0);
});
// Checks that each kind of failure gets the right name, and that private text in the reply is dropped.
test("the loader classifies failures without keeping response bodies", async () => {
  // Goes through pairs of a pretend answer and the name expected for it.
  for (const [response, reason] of [
    // Too many requests.
    [() => new Response("PRIVATE", { status: 429 }), "rate-limit"],
    // The service is unavailable.
    [() => new Response("PRIVATE", { status: 503 }), "server"],
    // A general failure inside the database.
    [() => Response.json({ code: "XX000", message: "PRIVATE" }, { status: 500 }), "server"],
    // The database ran out of time.
    [statementTimeout, "timeout"],
    // A failure with a very long reply.
    [() => new Response("x".repeat(64 * 1024), { status: 500 }), "server"],
    // The key was not accepted.
    [() => new Response("PRIVATE", { status: 401 }), "denied"],
    // The summary was not found, which counts as refused.
    [() => new Response("PRIVATE", { status: 404 }), "denied"],
    // A summary in a form that is not understood.
    [() => Response.json({ version: 2, sections: {}, tables: {} }), "invalid"],
    // A reply that is not proper data.
    [() => new Response("PRIVATE"), "failed"],
  // Ends the list, and does the steps below for each pair.
  ]) {
    // Asks for the summary.
    const outcome = await createStatusSummaryLoader({
      // Uses the made-up settings.
      env,
      // Gives the pretend answer.
      fetchImpl: async () => response(),
    })();
    // Expects it to be reported as failed.
    assert.equal(outcome.ok, false);
    // Expects the right name for the failure.
    assert.equal(outcome.reason, reason);
    // Expects the private text to be gone.
    assert.ok(!JSON.stringify(outcome).includes("PRIVATE"));
  }
  // With no settings at all, expects the reason to be missing settings.
  assert.equal((await createStatusSummaryLoader({ env: {} })()).reason, "config");
  // Compares the reason when only the key is missing.
  assert.equal(
    // Supplies the database address but no key.
    (await createStatusSummaryLoader({ env: { SUPABASE_URL: env.SUPABASE_URL } })())
      // Takes the reason that was given.
      .reason,
    // Expects it to be the missing key.
    "credentials",
  );
});
// Checks that an older kind of key is sent in both of the ways it needs.
test("legacy JWT keys are also sent as a bearer token", async () => {
  // Leaves space for the details that were sent.
  let headers;
  // Asks for the summary.
  await createStatusSummaryLoader({
    // Uses an older kind of key.
    env: { SUPABASE_URL: env.SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: "eyJlegacy" },
    // Answers the request.
    fetchImpl: async (_url, init) => {
      // Keeps the details that were sent.
      headers = init.headers;
      // Gives a sample summary.
      return Response.json(summaryBody());
    },
  })();
  // Expects the key to be sent in the database's own way.
  assert.equal(headers.apikey, "eyJlegacy");
  // Expects it also to be sent as an ordinary digital pass.
  assert.equal(headers.authorization, "Bearer eyJlegacy");
});
// Checks that only clean, sensible numbers from the summary are used.
test("section readers accept only ok sections with safe non-negative integer counts", () => {
  // Prepares sample figures for a line of jobs.
  const queue = { successes: 1, failures: 2, overdue: 3, stalled: 4 };
  // Reads a healthy section.
  assert.deepEqual(summaryQueue({ ok: true, ...queue }), {
    // Keeps the successes.
    successes: 1,
    // Keeps the failures.
    failures: 2,
    // Adds late and stuck jobs together as late, which makes 7.
    overdue: 7,
  });
  // Checks that a named part inside a section is read the same way.
  assert.deepEqual(summaryQueue({ ok: true, email: queue }, "email").overdue, 7);
  // Goes through sections that must be refused.
  for (const section of [
    // One that is missing.
    undefined,
    // One that says it failed.
    { ok: false, error: "busy" },
    // One whose "all is well" mark is a word, not a real yes.
    { ok: "true", ...queue },
    // One with a fraction as a count.
    { ok: true, ...queue, stalled: 1.5 },
    // One with a number too large to be exact.
    { ok: true, ...queue, failures: Number.MAX_SAFE_INTEGER + 1 },
  ])
    // Expects each to be refused as invalid.
    assert.throws(() => summaryQueue(section), /invalid/);
  // Expects a missing named part to be refused too.
  assert.throws(() => summaryQueue({ ok: true }, "email"), /invalid/);
  // Expects a chosen count to be read correctly.
  assert.deepEqual(summaryCounts({ ok: true, ready: 2 }, ["ready"]), [2]);
  // Expects a count below zero to be refused.
  assert.throws(() => summaryCounts({ ok: true, ready: -1 }, ["ready"]), /invalid/);
  // Expects a missing count to be refused.
  assert.throws(() => summaryCounts({ ok: true }, ["ready"]), /invalid/);
});
// Checks the list of tables that the summary is asked about.
test("every platform table is requested from the summary", () => {
  // Expects 20 tables.
  assert.equal(PLATFORM_TABLES.length, 20);
  // Expects no table to be listed twice.
  assert.equal(new Set(PLATFORM_TABLES).size, PLATFORM_TABLES.length);
  // The database function rejects more than 64 names or any unsafe name.
  // Expects no more than the 64 that the database accepts.
  assert.ok(PLATFORM_TABLES.length <= 64);
  // Goes through every table.
  for (const table of PLATFORM_TABLES)
    // Expects each name to use only small letters, digits and underscores, start with a letter or underscore, and have at most 63 characters.
    assert.match(table, /^[a-z_][a-z0-9_]{0,62}$/);
});
