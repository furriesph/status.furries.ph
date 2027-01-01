// Automatic tests that two entries on the status page share one request for the database's detailed figures instead of asking twice.
// They test the checker behind status.furries.ph with a stand-in for the database host, so nothing real is contacted.

// Shared metrics scrape: capacity and product limits read one privileged
// metrics scrape per collector run instead of one each.
// Brings in Node's built-in test runner.
import test from "node:test";
// Brings in the tool that fails a test when a result is wrong.
import assert from "node:assert/strict";
// Brings in the tool that reads files.
import fs from "node:fs";
// Brings in the step that runs every check and the one that checks the list of services.
import { collect, validateServices } from "../scripts/status-core.mjs";
// Brings in the parts that check the database host.
import {
  // The step that fetches the detailed figures once and shares them.
  createSupabaseMetricsLoader,
  // The step that checks one part of the database host.
  probeSupabase,
} from "../scripts/probes/supabase.mjs";
// Brings in a made-up database summary and its address.
import { RPC_PATH, summaryBody } from "./summary-fixture.mjs";
// Made-up settings for the database host.
const env = {
  // A made-up database address.
  SUPABASE_URL: "https://example.supabase.co",
  // A made-up secret key, used only in these tests.
  SUPABASE_SECRET_KEY: "sb_secret_PRIVATE",
};
// The address of the detailed figures.
const METRICS_PATH = "/customer/v1/privileged/metrics";
// Made-up figures in the form the database host sends them.
// They describe a healthy database: 20 of 100 connections in use, a disk that is 30% full, 42 accounts, 3 live-update subscriptions, and 7 of 200 connections used in the shared pool.
const metrics = `max_connections_connection_count{server="db"} 100
connection_stats_connection_count{server="db"} 20
direct_connection_stats_connection_count{server="db"} 0
node_filesystem_size_bytes{mountpoint="/data"} 102400
node_filesystem_avail_bytes{mountpoint="/data"} 71680
auth_users_user_count 42
realtime_postgres_changes_total_subscriptions 3
pgbouncer_config_max_client_connections 200
pgbouncer_pools_client_active_connections 7
`;
// Loads the real list of services and checks it.
const services = validateServices(
  // Turns the file's text into organised data.
  JSON.parse(
    // Reads the services file.
    fs.readFileSync(new URL("../config/services.json", import.meta.url), "utf8"),
  ),
);
// A helper that describes one database check in the form the checker expects.
const service = (target) => ({
  // Gives it a name.
  id: `supabase-${target}`,
  // Says that it is a database check and which part it looks at.
  check: { kind: "supabase", target },
});
// Checks that a full run contacts the database host only four times.
test("one collector run makes exactly four Supabase project requests", async () => {
  // Will hold every request made to the database host.
  const database = [];
  // Runs every check in the list of services.
  const observations = await collect(services, {
    // Uses the made-up settings.
    env,
    // Makes the checker believe it is this fixed time.
    now: () => new Date("2026-09-10T00:00:00Z"),
    // Answers every request in place of the internet.
    fetchImpl: async (url, init = {}) => {
      // Reads the address that was asked for.
      const target = new URL(url);
      // Checks whether the request is for the made-up database.
      if (target.hostname === "example.supabase.co") {
        // Writes the request in the list.
        database.push(`${init.method} ${target.pathname}`);
        // Gives the made-up database summary.
        if (target.pathname === RPC_PATH) return Response.json(summaryBody());
        // Answers a simple read of the partners table with an empty list.
        if (target.pathname === "/rest/v1/partners") return Response.json([]);
        // Checks whether it asks if the sign-in service is healthy.
        if (target.pathname === "/auth/v1/health")
          // Says that it is running.
          return Response.json({ name: "GoTrue", version: "v2" });
        // Gives the made-up detailed figures.
        if (target.pathname === METRICS_PATH) return new Response(metrics);
        // Answers "not found" to anything else.
        return new Response(null, { status: 404 });
      }
      // Gives an empty answer for all other services.
      return Response.json({ components: [], events: [], paths: [] });
    },
  });
  // Exactly these four requests should have been made.
  assert.deepEqual(database.toSorted(), [
    // One to see if sign-in is healthy.
    "GET /auth/v1/health",
    // One for the detailed figures.
    `GET ${METRICS_PATH}`,
    // One simple read from the database.
    "GET /rest/v1/partners",
    // One for the database summary.
    `POST ${RPC_PATH}`,
  ]);
  // Looks at the two entries that share the figures.
  for (const id of ["database-capacity", "supabase-product-limits"]) {
    // Finds the entry's result.
    const observation = observations.find((o) => o.serviceId === id);
    // It should come from a real check.
    assert.equal(observation.evidence, "direct", id);
    // It should have a clear state, not "unknown".
    assert.notEqual(observation.status, "unknown", id);
  }
});
// Checks that sharing the figures gives the same answers as fetching them separately.
test("capacity and limits produce the same results from one shared scrape", async () => {
  // Counts requests for the figures.
  let scrapes = 0;
  // Stands in for the database host.
  const fetchImpl = async (url, init) => {
    // Only the detailed figures should be asked for.
    assert.equal(new URL(url).pathname, METRICS_PATH);
    // Checks that the request proves who it is.
    assert.equal(
      // Looks at the sign-in details that were sent.
      init.headers.authorization,
      // They should be the made-up key in the form the host expects.
      `Basic ${Buffer.from("service_role:sb_secret_PRIVATE").toString("base64")}`,
    );
    // The request should refuse to be sent on to a different address.
    assert.equal(init.redirect, "error");
    // Counts it.
    scrapes++;
    // Gives the made-up figures.
    return new Response(metrics);
  };
  // First runs the two checks separately.
  const separate = await Promise.all(
    // One for capacity and one for limits.
    ["capacity", "limits"].map((target) =>
      // Each fetches its own figures.
      probeSupabase(service(target), { env, fetchImpl }),
    ),
  );
  // That should take two requests.
  assert.equal(scrapes, 2);
  // Sets the count back to zero.
  scrapes = 0;
  // Prepares one shared fetch.
  const supabaseMetrics = createSupabaseMetricsLoader({ env, fetchImpl });
  // Runs both checks again.
  const shared = await Promise.all(
    // Again capacity and limits.
    ["capacity", "limits"].map((target) =>
      // This time both use the shared fetch.
      probeSupabase(service(target), { env, fetchImpl, supabaseMetrics }),
    ),
  );
  // That should take only one request.
  assert.equal(scrapes, 1);
  // Compares each shared result with its separate one.
  for (const [index, result] of shared.entries()) {
    // The state should be the same.
    assert.equal(result.status, separate[index].status);
    // The message should be the same.
    assert.equal(result.message, separate[index].message);
    // The kind of evidence should be the same.
    assert.equal(result.evidence, separate[index].evidence);
  }
});
// Checks what each entry says when the shared fetch fails.
test("a shared scrape failure keeps each component's former result", async () => {
  // Tries three kinds of refusal and the state each should lead to.
  for (const [status, expected] of [
    // "Too many requests" should count as slowed down.
    [429, "degraded"],
    // "Service unavailable" should count as an outage.
    [503, "outage"],
    // "Not allowed" should count as unknown, as it says nothing about the service's health.
    [401, "unknown"],
  // Runs the steps below once for each of those three refusals.
  ]) {
    // Prepares a shared fetch that will be refused.
    const supabaseMetrics = createSupabaseMetricsLoader({
      // Uses the made-up settings.
      env,
      // Always answers with that refusal and some text that must stay private.
      fetchImpl: async () => new Response("PRIVATE", { status }),
    });
    // Tries both entries.
    for (const target of ["capacity", "limits"]) {
      // Runs the check for the entry.
      const result = await probeSupabase(service(target), {
        // Uses the made-up settings.
        env,
        // Uses the shared fetch.
        supabaseMetrics,
        // Would refuse any other request.
        fetchImpl: async () => new Response(null, { status: 403 }),
      });
      // The entry should have the expected state.
      assert.equal(result.status, expected, `${target} ${status}`);
      // The private text should not appear in the result.
      assert.ok(!JSON.stringify(result).includes("PRIVATE"));
    }
  }
  // Prepares a shared fetch that breaks down completely.
  const failed = createSupabaseMetricsLoader({
    // Uses the made-up settings.
    env,
    // Stands in for the internet.
    fetchImpl: async () => {
      // Fails with an error that contains private text.
      throw new Error("PRIVATE");
    },
  });
  // Runs the capacity check with it.
  const result = await probeSupabase(service("capacity"), {
    // Uses the made-up settings.
    env,
    // Uses the broken fetch.
    supabaseMetrics: failed,
  });
  // The state should be unknown.
  assert.equal(result.status, "unknown");
  // The result should be marked as a gap in monitoring, not as a fault of the service.
  assert.equal(result.evidence, "monitoring-gap");
  // The private text should not appear in the result.
  assert.ok(!JSON.stringify(result).includes("PRIVATE"));
});
// Checks that the time shown for a check is fair when the figures are shared.
test("shared scrape duration counts toward latency without double-counting the wait", async () => {
  // Runs a check whose shared fetch reports that it took 400 thousandths of a second.
  const quick = await probeSupabase(service("capacity"), {
    // Uses the made-up settings.
    env,
    // Gives the figures at once, along with that reported time.
    supabaseMetrics: async () => ({ status: 200, body: metrics, elapsedMs: 400 }),
  });
  // The service should be shown as working.
  assert.equal(quick.status, "operational");
  // The time shown should include the 400, and not much more.
  assert.ok(quick.latencyMs >= 400 && quick.latencyMs < 1000, String(quick.latencyMs));
  // Runs a check that has to wait for the shared fetch.
  const waited = await probeSupabase(service("capacity"), {
    // Uses the made-up settings.
    env,
    // Stands in for the shared fetch.
    supabaseMetrics: async () => {
      // Makes it wait 60 thousandths of a second.
      await new Promise((r) => setTimeout(r, 60));
      // Reports that the fetch itself took only 5.
      return { status: 200, body: metrics, elapsedMs: 5 };
    },
  });
  // The time shown should leave out the waiting, so it should be under 50.
  assert.ok(waited.latencyMs < 50, String(waited.latencyMs));
});
