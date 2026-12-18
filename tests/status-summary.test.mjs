import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { collect, validateServices } from "../scripts/status-core.mjs";
import { PLATFORM_TABLES } from "../scripts/probes/platform-targets.mjs";
import {
  createStatusSummaryLoader,
  summaryCounts,
  summaryQueue,
} from "../scripts/probes/status-summary.mjs";
import { RPC_PATH, statementTimeout, summaryBody } from "./summary-fixture.mjs";
const env = {
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_SECRET_KEY: "sb_secret_PRIVATE",
};
const services = validateServices(
  JSON.parse(
    fs.readFileSync(new URL("../config/services.json", import.meta.url), "utf8"),
  ),
);
const summaryServices = services.filter((s) =>
  ["operations", "platform"].includes(s.check.kind),
);
function database(respond = () => Response.json(summaryBody())) {
  const requests = [];
  return {
    requests,
    fetchImpl: async (url, init = {}) => {
      const target = new URL(url);
      if (target.hostname === "example.supabase.co") {
        requests.push(`${init.method} ${target.pathname}`);
        if (target.pathname === RPC_PATH) return respond();
        if (target.pathname === "/rest/v1/partners") return Response.json([]);
        return new Response(null, { status: 404 });
      }
      return Response.json({ components: [], events: [], paths: [] });
    },
  };
}
test("the registry still routes 8 operations and 12 platform services through the summary", () => {
  assert.equal(services.filter((s) => s.check.kind === "operations").length, 8);
  assert.equal(services.filter((s) => s.check.kind === "platform").length, 12);
});
test("one collector run sends one summary request and no per-table database reads", async () => {
  const db = database();
  const observations = await collect(services, {
    env,
    now: () => new Date("2026-09-10T00:00:00Z"),
    fetchImpl: db.fetchImpl,
  });
  assert.equal(db.requests.filter((d) => d === `POST ${RPC_PATH}`).length, 1);
  assert.equal(db.requests.filter((d) => d.startsWith("HEAD")).length, 0);
  // Only the database probe still reads a table through the REST API.
  assert.deepEqual(
    db.requests.filter((d) => d.startsWith("GET /rest/v1/")),
    ["GET /rest/v1/partners"],
  );
  // Summary-backed services produce evidence (dependency escalation from the
  // mocked HTTP checks may still apply), never a monitoring gap.
  for (const id of ["jobs", "federation", "lan", "payments", "admin", "eps"])
    assert.notEqual(
      observations.find((o) => o.serviceId === id).evidence,
      "monitoring-gap",
      id,
    );
  assert.equal(observations.find((o) => o.serviceId === "lan").status, "operational");
});
test("a statement timeout on the shared summary never marks a summary-backed service as an outage", async () => {
  const db = database(statementTimeout);
  const observations = await collect(summaryServices, {
    env,
    fetchImpl: db.fetchImpl,
  });
  assert.equal(db.requests.length, 1);
  for (const observation of observations) {
    assert.equal(observation.status, "unknown", observation.serviceId);
    assert.equal(observation.evidence, "monitoring-gap", observation.serviceId);
  }
});
test("a missing summary function shows the 20 summary-backed services as Unknown", async () => {
  const db = database(() =>
    Response.json({ code: "PGRST202", message: "PRIVATE" }, { status: 404 }),
  );
  const observations = await collect(summaryServices, {
    env,
    fetchImpl: db.fetchImpl,
  });
  assert.equal(observations.length, 20);
  for (const observation of observations) {
    assert.equal(observation.status, "unknown", observation.serviceId);
    assert.ok(!JSON.stringify(observation).includes("PRIVATE"));
  }
});
test("without configuration the summary loader sends nothing", async () => {
  const observations = await collect(summaryServices, {
    env: {},
    fetchImpl: () => assert.fail("unexpected request"),
  });
  assert.ok(observations.every((o) => o.status === "unknown"));
});
test("the loader memoizes one request and reports its duration", async () => {
  let calls = 0;
  const load = createStatusSummaryLoader({
    env,
    fetchImpl: async () => {
      calls++;
      await new Promise((r) => setTimeout(r, 5));
      return Response.json(summaryBody());
    },
  });
  const [a, b] = await Promise.all([load(), load()]);
  assert.equal(calls, 1);
  assert.equal(a, b);
  assert.ok(a.ok && a.elapsedMs >= 0);
});
test("the loader classifies failures without keeping response bodies", async () => {
  for (const [response, reason] of [
    [() => new Response("PRIVATE", { status: 429 }), "rate-limit"],
    [() => new Response("PRIVATE", { status: 503 }), "server"],
    [() => Response.json({ code: "XX000", message: "PRIVATE" }, { status: 500 }), "server"],
    [statementTimeout, "timeout"],
    [() => new Response("x".repeat(64 * 1024), { status: 500 }), "server"],
    [() => new Response("PRIVATE", { status: 401 }), "denied"],
    [() => new Response("PRIVATE", { status: 404 }), "denied"],
    [() => Response.json({ version: 2, sections: {}, tables: {} }), "invalid"],
    [() => new Response("PRIVATE"), "failed"],
  ]) {
    const outcome = await createStatusSummaryLoader({
      env,
      fetchImpl: async () => response(),
    })();
    assert.equal(outcome.ok, false);
    assert.equal(outcome.reason, reason);
    assert.ok(!JSON.stringify(outcome).includes("PRIVATE"));
  }
  assert.equal((await createStatusSummaryLoader({ env: {} })()).reason, "config");
  assert.equal(
    (await createStatusSummaryLoader({ env: { SUPABASE_URL: env.SUPABASE_URL } })())
      .reason,
    "credentials",
  );
});
test("legacy JWT keys are also sent as a bearer token", async () => {
  let headers;
  await createStatusSummaryLoader({
    env: { SUPABASE_URL: env.SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: "eyJlegacy" },
    fetchImpl: async (_url, init) => {
      headers = init.headers;
      return Response.json(summaryBody());
    },
  })();
  assert.equal(headers.apikey, "eyJlegacy");
  assert.equal(headers.authorization, "Bearer eyJlegacy");
});
test("section readers accept only ok sections with safe non-negative integer counts", () => {
  const queue = { successes: 1, failures: 2, overdue: 3, stalled: 4 };
  assert.deepEqual(summaryQueue({ ok: true, ...queue }), {
    successes: 1,
    failures: 2,
    overdue: 7,
  });
  assert.deepEqual(summaryQueue({ ok: true, email: queue }, "email").overdue, 7);
  for (const section of [
    undefined,
    { ok: false, error: "busy" },
    { ok: "true", ...queue },
    { ok: true, ...queue, stalled: 1.5 },
    { ok: true, ...queue, failures: Number.MAX_SAFE_INTEGER + 1 },
  ])
    assert.throws(() => summaryQueue(section), /invalid/);
  assert.throws(() => summaryQueue({ ok: true }, "email"), /invalid/);
  assert.deepEqual(summaryCounts({ ok: true, ready: 2 }, ["ready"]), [2]);
  assert.throws(() => summaryCounts({ ok: true, ready: -1 }, ["ready"]), /invalid/);
  assert.throws(() => summaryCounts({ ok: true }, ["ready"]), /invalid/);
});
test("every platform table is requested from the summary", () => {
  assert.equal(PLATFORM_TABLES.length, 20);
  assert.equal(new Set(PLATFORM_TABLES).size, PLATFORM_TABLES.length);
  // The database function rejects more than 64 names or any unsafe name.
  assert.ok(PLATFORM_TABLES.length <= 64);
  for (const table of PLATFORM_TABLES)
    assert.match(table, /^[a-z_][a-z0-9_]{0,62}$/);
});
