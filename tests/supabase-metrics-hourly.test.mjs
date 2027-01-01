// Automatic tests that the status checker asks the database host for its detailed figures only when needed, about once an hour.
// Those figures, such as how full the disk is, feed two entries on status.furries.ph. The tests use a stand-in for the database host, so nothing real is contacted.

// Hourly metrics scrape: capacity and product limits scrape the privileged
// metrics endpoint on the :07 run and republish the previous observations on
// the other runs of the hour.
// Brings in Node's built-in test runner.
import test from "node:test";
// Brings in the tool that fails a test when a result is wrong.
import assert from "node:assert/strict";
// Brings in the tool that reads files.
import fs from "node:fs";
// Brings in the parts of the status checker being tested.
import {
  // The step that runs every check.
  collect,
  // The step that checks the list of services.
  validateServices,
  // The oldest that earlier results may be and still be used again.
  METRICS_REUSE_MAX_AGE_MS,
} from "../scripts/status-core.mjs";
// Brings in a made-up database summary and the address it is asked for at.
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
// The two status entries that use those figures: database capacity and product limits.
const IDS = ["database-capacity", "supabase-product-limits"];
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
// Two made-up results from an earlier run.
const previousObservations = [
  // The first earlier result.
  {
    // It is about database capacity.
    serviceId: "database-capacity",
    // It said that the service was slowed down.
    status: "degraded",
    // It was checked seven minutes past the hour.
    checkedAt: "2026-09-10T00:07:03.120Z",
    // The check took 412 thousandths of a second.
    latencyMs: 412,
    // It said that 81% of the allowed connections were in use.
    message: "Database connections are at 81% of the configured limit.",
    // It came from a real check, not a guess.
    evidence: "direct",
  },
  // The second earlier result.
  {
    // It is about product limits.
    serviceId: "supabase-product-limits",
    // It said that all was well.
    status: "operational",
    // It was checked at almost the same moment.
    checkedAt: "2026-09-10T00:07:03.450Z",
    // The check took 415 thousandths of a second.
    latencyMs: 415,
    // It reported disk use and the busiest group of connections.
    message: "Database disk 30% used; busiest pool 20 of 100.",
    // It also came from a real check.
    evidence: "direct",
  },
];
// Runs the whole checker at a chosen time and counts how often it asks for the detailed figures.
async function run(at, { previous = previousObservations, extraEnv = {} } = {}) {
  // Starts the count at zero.
  let scrapes = 0;
  // Runs every check in the list of services.
  const observations = await collect(services, {
    // Uses the made-up settings, plus any extra ones the test gives.
    env: { ...env, ...extraEnv },
    // Makes the checker believe it is the chosen time.
    now: () => new Date(at),
    // Gives it the earlier results.
    previousObservations: previous,
    // Answers every request in place of the internet.
    fetchImpl: async (url) => {
      // Reads the address that was asked for.
      const target = new URL(url);
      // Checks whether the request is for the made-up database.
      if (target.hostname === "example.supabase.co") {
        // Checks whether it asks for the detailed figures.
        if (target.pathname === METRICS_PATH) {
          // Counts it.
          scrapes++;
          // Gives the made-up figures.
          return new Response(metrics);
        }
        // Gives the made-up database summary when that is asked for.
        if (target.pathname === RPC_PATH) return Response.json(summaryBody());
        // Answers a simple read of the partners table with an empty list.
        if (target.pathname === "/rest/v1/partners") return Response.json([]);
        // Checks whether it asks if the sign-in service is healthy.
        if (target.pathname === "/auth/v1/health")
          // Says that the sign-in service is running.
          return Response.json({ name: "GoTrue", version: "v2" });
        // Answers "not found" to anything else.
        return new Response(null, { status: 404 });
      }
      // Gives an empty answer for all other services.
      return Response.json({ components: [], events: [], paths: [] });
    },
  });
  // A helper that finds the result for one status entry.
  const pick = (id) => observations.find((o) => o.serviceId === id);
  // Returns the count and that helper to the test.
  return { scrapes, pick };
}
// A helper that checks both entries were freshly checked at a given time.
const assertFresh = (pick, at) => {
  // Compares the time on each entry with the expected time.
  for (const id of IDS) assert.equal(pick(id).checkedAt, new Date(at).toISOString(), id);
};
// Checks the run at seven minutes past the hour.
test("the :07 run scrapes metrics once for both components", async () => {
  // The pretend time.
  const at = "2026-09-10T01:07:00.000Z";
  // Runs the checker.
  const { scrapes, pick } = await run(at);
  // It should ask for the detailed figures once, not once for each entry.
  assert.equal(scrapes, 1);
  // Both entries should be fresh.
  assertFresh(pick, at);
});
// Checks a run at 17 minutes past, which should use the earlier results again.
test("the :17 run does not scrape and republishes the previous observations byte for byte", async () => {
  // Runs the checker ten minutes after the earlier results.
  const { scrapes, pick } = await run("2026-09-10T00:17:00.000Z");
  // It should not ask for the detailed figures.
  assert.equal(scrapes, 0);
  // Goes through the two earlier results.
  for (const previous of previousObservations)
    // Compares old and new.
    assert.equal(
      // The new result, written out as text.
      JSON.stringify(pick(previous.serviceId)),
      // The old result should be exactly the same text, including its original time.
      JSON.stringify(previous),
    );
});
// Checks when the earlier results are not good enough, so that new figures must be fetched.
test("a missing, too old or gap previous observation forces a scrape", async () => {
  // The pretend time, 17 minutes past the hour.
  const at = "2026-09-10T00:17:00.000Z";
  // Lists four kinds of poor earlier results.
  const variants = {
    // There are none at all.
    none: [],
    // One of the two is missing.
    missingOne: previousObservations.slice(0, 1),
    // Both are too old.
    tooOld: previousObservations.map((o) => ({
      // Keeps their other details.
      ...o,
      // Sets their time one second past the oldest age allowed.
      checkedAt: new Date(Date.parse(at) - METRICS_REUSE_MAX_AGE_MS - 1000).toISOString(),
    })),
    // Both were made when the checker itself could not see the service.
    gap: previousObservations.map((o) => ({
      // Keeps their other details.
      ...o,
      // Marks the state as unknown.
      status: "unknown",
      // Marks them as a gap in monitoring.
      evidence: "monitoring-gap",
    })),
  };
  // Tries each kind in turn.
  for (const [name, previous] of Object.entries(variants)) {
    // Runs the checker with it.
    const { scrapes, pick } = await run(at, { previous });
    // It should ask for new figures once.
    assert.equal(scrapes, 1, name);
    // Both entries should be fresh.
    assertFresh(pick, at);
  }
  // Exactly at the age limit the previous observation is still reused.
  // Builds earlier results that are exactly as old as allowed.
  const edge = previousObservations.map((o) => ({
    // Keeps their other details.
    ...o,
    // Sets their time right at the limit.
    checkedAt: new Date(Date.parse(at) - METRICS_REUSE_MAX_AGE_MS).toISOString(),
  }));
  // These should still be used again, with no new request.
  assert.equal((await run(at, { previous: edge })).scrapes, 0);
});
// Checks the setting that forces new figures on every run.
test("STATUS_METRICS_EVERY_RUN=1 scrapes on every run", async () => {
  // The pretend time, when old results would normally be used again.
  const at = "2026-09-10T00:17:00.000Z";
  // Runs the checker with the extra setting.
  const { scrapes, pick } = await run(at, {
    // Turns the setting on.
    extraEnv: { STATUS_METRICS_EVERY_RUN: "1" },
  });
  // It should ask for new figures.
  assert.equal(scrapes, 1);
  // Both entries should be fresh.
  assertFresh(pick, at);
  // Tries values that should not count as "on".
  for (const value of ["0", "true", ""])
    // Checks the count for each value.
    assert.equal(
      // Runs the checker with that value.
      (await run(at, { extraEnv: { STATUS_METRICS_EVERY_RUN: value } })).scrapes,
      // It should not ask for new figures.
      0,
      // Shows the value in the message if the test fails.
      value,
    );
});
