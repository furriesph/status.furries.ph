// Shared metrics scrape: capacity and product limits read one privileged
// metrics scrape per collector run instead of one each.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { collect, validateServices } from "../scripts/status-core.mjs";
import {
  createSupabaseMetricsLoader,
  probeSupabase,
} from "../scripts/probes/supabase.mjs";
import { RPC_PATH, summaryBody } from "./summary-fixture.mjs";
const env = {
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_SECRET_KEY: "sb_secret_PRIVATE",
};
const METRICS_PATH = "/customer/v1/privileged/metrics";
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
const service = (target) => ({
  id: `supabase-${target}`,
  check: { kind: "supabase", target },
});
test("one collector run makes exactly four Supabase project requests", async () => {
  const database = [];
  const observations = await collect(services, {
    env,
    now: () => new Date("2026-09-10T00:00:00Z"),
    fetchImpl: async (url, init = {}) => {
      const target = new URL(url);
      if (target.hostname === "example.supabase.co") {
        database.push(`${init.method} ${target.pathname}`);
        if (target.pathname === RPC_PATH) return Response.json(summaryBody());
        if (target.pathname === "/rest/v1/partners") return Response.json([]);
        if (target.pathname === "/auth/v1/health")
          return Response.json({ name: "GoTrue", version: "v2" });
        if (target.pathname === METRICS_PATH) return new Response(metrics);
        return new Response(null, { status: 404 });
      }
      return Response.json({ components: [], events: [], paths: [] });
    },
  });
  assert.deepEqual(database.toSorted(), [
    "GET /auth/v1/health",
    `GET ${METRICS_PATH}`,
    "GET /rest/v1/partners",
    `POST ${RPC_PATH}`,
  ]);
  for (const id of ["database-capacity", "supabase-product-limits"]) {
    const observation = observations.find((o) => o.serviceId === id);
    assert.equal(observation.evidence, "direct", id);
    assert.notEqual(observation.status, "unknown", id);
  }
});
test("capacity and limits produce the same results from one shared scrape", async () => {
  let scrapes = 0;
  const fetchImpl = async (url, init) => {
    assert.equal(new URL(url).pathname, METRICS_PATH);
    assert.equal(
      init.headers.authorization,
      `Basic ${Buffer.from("service_role:sb_secret_PRIVATE").toString("base64")}`,
    );
    assert.equal(init.redirect, "error");
    scrapes++;
    return new Response(metrics);
  };
  const separate = await Promise.all(
    ["capacity", "limits"].map((target) =>
      probeSupabase(service(target), { env, fetchImpl }),
    ),
  );
  assert.equal(scrapes, 2);
  scrapes = 0;
  const supabaseMetrics = createSupabaseMetricsLoader({ env, fetchImpl });
  const shared = await Promise.all(
    ["capacity", "limits"].map((target) =>
      probeSupabase(service(target), { env, fetchImpl, supabaseMetrics }),
    ),
  );
  assert.equal(scrapes, 1);
  for (const [index, result] of shared.entries()) {
    assert.equal(result.status, separate[index].status);
    assert.equal(result.message, separate[index].message);
    assert.equal(result.evidence, separate[index].evidence);
  }
});
test("a shared scrape failure keeps each component's former result", async () => {
  for (const [status, expected] of [
    [429, "degraded"],
    [503, "outage"],
    [401, "unknown"],
  ]) {
    const supabaseMetrics = createSupabaseMetricsLoader({
      env,
      fetchImpl: async () => new Response("PRIVATE", { status }),
    });
    for (const target of ["capacity", "limits"]) {
      const result = await probeSupabase(service(target), {
        env,
        supabaseMetrics,
        fetchImpl: async () => new Response(null, { status: 403 }),
      });
      assert.equal(result.status, expected, `${target} ${status}`);
      assert.ok(!JSON.stringify(result).includes("PRIVATE"));
    }
  }
  const failed = createSupabaseMetricsLoader({
    env,
    fetchImpl: async () => {
      throw new Error("PRIVATE");
    },
  });
  const result = await probeSupabase(service("capacity"), {
    env,
    supabaseMetrics: failed,
  });
  assert.equal(result.status, "unknown");
  assert.equal(result.evidence, "monitoring-gap");
  assert.ok(!JSON.stringify(result).includes("PRIVATE"));
});
test("shared scrape duration counts toward latency without double-counting the wait", async () => {
  const quick = await probeSupabase(service("capacity"), {
    env,
    supabaseMetrics: async () => ({ status: 200, body: metrics, elapsedMs: 400 }),
  });
  assert.equal(quick.status, "operational");
  assert.ok(quick.latencyMs >= 400 && quick.latencyMs < 1000, String(quick.latencyMs));
  const waited = await probeSupabase(service("capacity"), {
    env,
    supabaseMetrics: async () => {
      await new Promise((r) => setTimeout(r, 60));
      return { status: 200, body: metrics, elapsedMs: 5 };
    },
  });
  assert.ok(waited.latencyMs < 50, String(waited.latencyMs));
});
