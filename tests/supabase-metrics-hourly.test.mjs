// Hourly metrics scrape: capacity and product limits scrape the privileged
// metrics endpoint on the :07 run and republish the previous observations on
// the other runs of the hour.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  collect,
  validateServices,
  METRICS_REUSE_MAX_AGE_MS,
} from "../scripts/status-core.mjs";
import { RPC_PATH, summaryBody } from "./summary-fixture.mjs";
const env = {
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_SECRET_KEY: "sb_secret_PRIVATE",
};
const METRICS_PATH = "/customer/v1/privileged/metrics";
const IDS = ["database-capacity", "supabase-product-limits"];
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
const services = validateServices(
  JSON.parse(
    fs.readFileSync(new URL("../config/services.json", import.meta.url), "utf8"),
  ),
);
const previousObservations = [
  {
    serviceId: "database-capacity",
    status: "degraded",
    checkedAt: "2026-09-10T00:07:03.120Z",
    latencyMs: 412,
    message: "Database connections are at 81% of the configured limit.",
    evidence: "direct",
  },
  {
    serviceId: "supabase-product-limits",
    status: "operational",
    checkedAt: "2026-09-10T00:07:03.450Z",
    latencyMs: 415,
    message: "Database disk 30% used; busiest pool 20 of 100.",
    evidence: "direct",
  },
];
async function run(at, { previous = previousObservations, extraEnv = {} } = {}) {
  let scrapes = 0;
  const observations = await collect(services, {
    env: { ...env, ...extraEnv },
    now: () => new Date(at),
    previousObservations: previous,
    fetchImpl: async (url) => {
      const target = new URL(url);
      if (target.hostname === "example.supabase.co") {
        if (target.pathname === METRICS_PATH) {
          scrapes++;
          return new Response(metrics);
        }
        if (target.pathname === RPC_PATH) return Response.json(summaryBody());
        if (target.pathname === "/rest/v1/partners") return Response.json([]);
        if (target.pathname === "/auth/v1/health")
          return Response.json({ name: "GoTrue", version: "v2" });
        return new Response(null, { status: 404 });
      }
      return Response.json({ components: [], events: [], paths: [] });
    },
  });
  const pick = (id) => observations.find((o) => o.serviceId === id);
  return { scrapes, pick };
}
const assertFresh = (pick, at) => {
  for (const id of IDS) assert.equal(pick(id).checkedAt, new Date(at).toISOString(), id);
};
test("the :07 run scrapes metrics once for both components", async () => {
  const at = "2026-09-10T01:07:00.000Z";
  const { scrapes, pick } = await run(at);
  assert.equal(scrapes, 1);
  assertFresh(pick, at);
});
test("the :17 run does not scrape and republishes the previous observations byte for byte", async () => {
  const { scrapes, pick } = await run("2026-09-10T00:17:00.000Z");
  assert.equal(scrapes, 0);
  for (const previous of previousObservations)
    assert.equal(
      JSON.stringify(pick(previous.serviceId)),
      JSON.stringify(previous),
    );
});
test("a missing, too old or gap previous observation forces a scrape", async () => {
  const at = "2026-09-10T00:17:00.000Z";
  const variants = {
    none: [],
    missingOne: previousObservations.slice(0, 1),
    tooOld: previousObservations.map((o) => ({
      ...o,
      checkedAt: new Date(Date.parse(at) - METRICS_REUSE_MAX_AGE_MS - 1000).toISOString(),
    })),
    gap: previousObservations.map((o) => ({
      ...o,
      status: "unknown",
      evidence: "monitoring-gap",
    })),
  };
  for (const [name, previous] of Object.entries(variants)) {
    const { scrapes, pick } = await run(at, { previous });
    assert.equal(scrapes, 1, name);
    assertFresh(pick, at);
  }
  // Exactly at the age limit the previous observation is still reused.
  const edge = previousObservations.map((o) => ({
    ...o,
    checkedAt: new Date(Date.parse(at) - METRICS_REUSE_MAX_AGE_MS).toISOString(),
  }));
  assert.equal((await run(at, { previous: edge })).scrapes, 0);
});
test("STATUS_METRICS_EVERY_RUN=1 scrapes on every run", async () => {
  const at = "2026-09-10T00:17:00.000Z";
  const { scrapes, pick } = await run(at, {
    extraEnv: { STATUS_METRICS_EVERY_RUN: "1" },
  });
  assert.equal(scrapes, 1);
  assertFresh(pick, at);
  for (const value of ["0", "true", ""])
    assert.equal(
      (await run(at, { extraEnv: { STATUS_METRICS_EVERY_RUN: value } })).scrapes,
      0,
      value,
    );
});
