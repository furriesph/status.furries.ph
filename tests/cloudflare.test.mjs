import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { probeCloudflare } from "../scripts/probes/cloudflare.mjs";
import { resolveCloudflareLocalAuth } from "../scripts/cloudflare-local-auth.mjs";
import { readUsageLevel, readZoneShares } from "../app/lib/usage-level.ts";
const env = {
  CLOUDFLARE_API_TOKEN: "private-token",
  CLOUDFLARE_ACCOUNT_ID: "private-account",
  CLOUDFLARE_WORKER_NAME: "private-worker",
};
const now = () => new Date("2026-09-10T12:00:00Z");
const service = {
  id: "worker",
  check: { kind: "cloudflare", target: "workers" },
};
const row = (status = "success", requests = 100, errors = 0, cpuTimeUs = 50_000) => ({
  dimensions: { status },
  sum: { requests, errors, subrequests: 200, cpuTimeUs },
});
const response = (rows) =>
  Response.json({
    data: { viewer: { accounts: [{ workersInvocationsAdaptive: rows }] } },
    errors: null,
  });
const inventoryResponse = (url) => {
  const counts = new Map([
    ["workers/scripts", 6],
    ["pages/projects", 10],
    ["storage/kv/namespaces", 1],
    ["r2/buckets", 1],
    ["workers/durable_objects/namespaces", 4],
    ["d1/database", 0],
    ["queues", 0],
  ]);
  const entry = [...counts].find(([path]) => String(url).includes(path));
  assert.ok(entry, `unexpected account endpoint ${url}`);
  const body = {
    success: true,
    result: Array(entry[1]).fill({}),
    result_info: { total_count: entry[1] },
  };
  if (String(url).includes("r2/buckets"))
    body.result = { buckets: Array(entry[1]).fill({}) };
  return Response.json(body);
};
test("Cloudflare missing credentials fails visibly without network or private details", async () => {
  const result = await probeCloudflare(service, {
    env: {},
    now,
    fetchImpl: () => assert.fail(),
  });
  assert.equal(result.status, "unknown");
  assert.equal(result.evidence, "monitoring-gap");
});
test("Worker runtime success, exceptions and resource limits are distinguished", async () => {
  for (const [rows, status, pattern] of [
    [[row()], "operational", /no execution/],
    [
      [row(), row("scriptThrewException", 2, 2)],
      "degraded",
      /execution failures/,
    ],
    [[row("exceededResources", 2, 2)], "outage", /resource-limit/],
  ]) {
    const result = await probeCloudflare(service, {
      env,
      now,
      fetchImpl: async () => response(rows),
    });
    assert.equal(result.status, status);
    assert.match(result.message, pattern);
    assert.doesNotMatch(JSON.stringify(result), /private-/);
    if (status === "operational") assert.doesNotMatch(result.message, /\d/);
  }
});
test("Worker failures are published as a share, never with the number of calls", async () => {
  for (const [rows, published] of [
    [[row("success", 3998), row("exceededResources", 3, 3)], "Worker resource-limit failures: less than 1 percent; execution failures: less than 1 percent of the calls"],
    [[row("success", 3000), row("exceededMemory", 40, 40), row("scriptThrewException", 960, 960)], "Worker resource-limit failures: 1 percent; execution failures: 25 percent of the calls"],
    [[row("success", 1), row("scriptThrewException", 3999, 3999)], "Worker execution failures: 99 percent of the calls"],
    [[row("scriptThrewException", 4001, 4001)], "Worker execution failures: 100 percent of the calls"],
  ]) {
    const { message } = await probeCloudflare(service, {
      env,
      now,
      fetchImpl: async () => response(rows),
    });
    assert.equal(message, `${published} in the last 15 minutes (analytics estimates).`);
  }
});
test("Empty, partial, malformed, denied and rate-limited analytics cannot be healthy", async () => {
  for (const make of [
    () => response([]),
    () => response([row("success", 0)]),
    () => response([{ sum: { requests: 10 } }]),
    () =>
      Response.json({
        errors: [{ message: "private-token" }],
        data: { viewer: {} },
      }),
    () => new Response("", { status: 403 }),
    () => new Response("", { status: 429 }),
    () => response(Array(100).fill(row())),
  ]) {
    const result = await probeCloudflare(service, {
      env,
      now,
      fetchImpl: async () => make(),
    });
    assert.equal(result.status, "unknown");
    assert.equal(result.evidence, "monitoring-gap");
    assert.doesNotMatch(JSON.stringify(result), /private-token/);
  }
});
test("Request budget scope is account-wide and zone 429 detects throttling", async () => {
  const calls = [];
  const result = await probeCloudflare(
    { id: "limits", check: { kind: "cloudflare", target: "requests" } },
    {
      env: {
        ...env,
        CLOUDFLARE_DAILY_REQUEST_LIMIT: "100",
        CLOUDFLARE_ZONE_ID: "zone",
      },
      now,
      fetchImpl: async (_, options) => {
        if (options.method === "GET") return inventoryResponse(_);
        const body = JSON.parse(options.body);
        calls.push(body);
        return body.query.includes("MonitorZone")
          ? Response.json({
              data: {
                viewer: {
                  zones: [
                    {
                      httpRequestsAdaptiveGroups: [
                        { count: 2, dimensions: { edgeResponseStatus: 429 } },
                        { count: 6, dimensions: { edgeResponseStatus: 200 } },
                      ],
                    },
                  ],
                },
              },
            })
          : response([row("success", 90)]);
      },
    },
  );
  assert.equal(result.status, "degraded");
  assert.match(result.message, /approaching/);
  assert.match(result.message, /429/);
  assert.match(result.message, /Worker requests today: very high \(/);
  assert.doesNotMatch(result.message, /\b90\b|\b100\b/);
  assert.match(result.message, /25 percent HTTP 429, 0 percent HTTP 5xx/);
  assert.doesNotMatch(result.message, /CPU/);
  assert.equal(calls[0].variables.script, undefined);
  assert.doesNotMatch(calls[0].query, /scriptName/);
});

test("Local auth asks Wrangler without an interactive login or an inherited token", async () => {
  const resolved = await resolveCloudflareLocalAuth({
    env: { CLOUDFLARE_API_TOKEN: "expired", CLOUDFLARE_ACCOUNT_ID: "scope" },
    execFileImpl: async (_, args, options) => {
      assert.deepEqual(args.slice(1), ["auth", "token", "--json"]);
      assert.equal(options.env.CI, "true");
      assert.equal(options.env.CLOUDFLARE_API_TOKEN, "");
      assert.equal(options.windowsHide, true);
      return {
        stdout: JSON.stringify({ type: "oauth", token: "fresh-private" }),
      };
    },
  });
  assert.equal(resolved.CLOUDFLARE_API_TOKEN, "fresh-private");
  assert.equal(resolved.CLOUDFLARE_ACCOUNT_ID, "scope");
});

test("Local auth rejects CI and sanitizes subprocess failures", async () => {
  await assert.rejects(
    resolveCloudflareLocalAuth({
      env: { CI: "true" },
      execFileImpl: () => assert.fail(),
    }),
    /disabled in CI/,
  );
  await assert.rejects(
    resolveCloudflareLocalAuth({
      env: {},
      execFileImpl: () => {
        throw Error("private-token");
      },
    }),
    (error) =>
      !error.message.includes("private-token") &&
      error.message.includes("could not be read"),
  );
});
test("Daily usage remains known when the optional zone sample is not configured", async () => {
  const windows = [];
  const result = await probeCloudflare(
    { id: "limits", check: { kind: "cloudflare", target: "requests" } },
    {
      env: { ...env, CLOUDFLARE_DAILY_REQUEST_LIMIT: "10000" },
      now,
      fetchImpl: async (_, options) => {
        if (options.method === "GET") return inventoryResponse(_);
        const { variables } = JSON.parse(options.body);
        windows.push(variables);
        return response([row()]);
      },
    },
  );
  assert.equal(windows.length, 1);
  assert.equal(result.status, "operational");
  assert.equal(result.evidence, "direct");
  assert.match(result.message, /Zone response-code monitoring is not configured/);
  assert.match(result.message, /Cloudflare dashboard Worker requests today: normal \(/);
});
test("The use of a daily allowance is published as a level, never as a count", async () => {
  const probe = (requests, events) =>
    probeCloudflare(
      { id: "limits", check: { kind: "cloudflare", target: "requests" } },
      {
        env: {
          ...env,
          CLOUDFLARE_DAILY_REQUEST_LIMIT: "100000",
          CLOUDFLARE_DAILY_OBSERVABILITY_LIMIT: "200000",
        },
        now,
        fetchImpl: async (url, options) => {
          if (options.method === "GET") return inventoryResponse(url);
          if (String(url).includes("observability/telemetry/query"))
            return Response.json({
              success: true,
              result: { calculations: [{ aggregates: [{ value: events }] }] },
            });
          return response([row("success", requests, 0, 7_654_321)]);
        },
      },
    );
  for (const [requests, level, status] of [
    [1, "normal", "operational"],
    [59_999, "normal", "operational"],
    [60_000, "high", "operational"],
    [84_999, "high", "operational"],
    [85_000, "very high", "degraded"],
    [99_999, "very high", "degraded"],
    [100_000, "limit reached", "degraded"],
    [123_456, "limit reached", "degraded"],
  ]) {
    const { message, status: published } = await probe(requests, 11_662);
    assert.equal(published, status, `${requests}`);
    // The status page and the platform API read this sentence. Change all of them together.
    assert.match(message, new RegExp(`Cloudflare dashboard Worker requests today: ${level} \\(`));
    assert.equal(readUsageLevel(message, "Worker requests"), level);
    assert.equal(readUsageLevel(message, "Observability events"), "normal");
    if (requests > 1) assert.ok(!message.includes(String(requests)), message);
    assert.doesNotMatch(message, /11662|100000|200000|7654|CPU|\d ?%/);
  }
  const events = await probe(1, 170_000);
  assert.equal(events.status, "degraded");
  assert.equal(readUsageLevel(events.message, "Observability events"), "very high");
  assert.equal(readUsageLevel("Cloudflare dashboard Worker requests today: 61000 / 100000 (", "Worker requests"), null);
});
test("Zone responses are published as shares, never as a number of responses", async () => {
  const probe = async (counts) => {
    const { message } = await probeCloudflare(
      { id: "limits", check: { kind: "cloudflare", target: "requests" } },
      {
        env: { ...env, CLOUDFLARE_DAILY_REQUEST_LIMIT: "100000", CLOUDFLARE_ZONE_ID: "zone" },
        now,
        fetchImpl: async (url, options) => {
          if (options.method === "GET") return inventoryResponse(url);
          return JSON.parse(options.body).query.includes("MonitorZone")
            ? Response.json({
                data: {
                  viewer: {
                    zones: [
                      {
                        httpRequestsAdaptiveGroups: Object.entries(counts).map(
                          ([status, count]) => ({
                            count,
                            dimensions: { edgeResponseStatus: Number(status) },
                          }),
                        ),
                      },
                    ],
                  },
                },
              })
            : response([row()]);
        },
      },
    );
    return message;
  };
  const some = await probe({ 200: 4321, 429: 7, 503: 135 });
  assert.match(some, /Last 15 minutes across the zone: less than 1 percent HTTP 429, 3 percent HTTP 5xx \(/);
  assert.doesNotMatch(some, /4321|4463|\b7\b|135|\d responses/);
  // The status page reads this sentence. Change both together.
  assert.deepEqual(readZoneShares(some), {
    throttled: { percent: 1, label: "Less than 1%" },
    failed: { percent: 3, label: "3%" },
  });
  const none = await probe({ 200: 4321 });
  assert.doesNotMatch(none, /4321/);
  assert.deepEqual(readZoneShares(none), {
    throttled: { percent: 0, label: "0%" },
    failed: { percent: 0, label: "0%" },
  });
  assert.equal(readZoneShares("Last 15 minutes across the zone: 4463 responses, 7 HTTP 429, 135 HTTP 5xx (analytics estimates)."), null);
});
test("The snapshot in the repository shows levels, not counts", () => {
  const snapshot = fs.readFileSync(new URL("../public/status.json", import.meta.url), "utf8");
  assert.doesNotMatch(snapshot, /(?:requests|events) today: \d|CPU time today|\d+ recent Worker invocations|\d+ responses|observed requests/);
  assert.doesNotMatch(snapshot, /access was denied|credential parity/);
});
test("Observability event usage uses a bounded account telemetry query", async () => {
  const result = await probeCloudflare(
    { id: "limits", check: { kind: "cloudflare", target: "requests" } },
    {
      env: {
        ...env,
        CLOUDFLARE_DAILY_REQUEST_LIMIT: "10000",
        CLOUDFLARE_DAILY_OBSERVABILITY_LIMIT: "200000",
        CLOUDFLARE_ZONE_ID: "zone",
      },
      now,
      fetchImpl: async (url, options) => {
        if (options.method === "GET") return inventoryResponse(url);
        if (String(url).includes("observability/telemetry/query"))
          return Response.json({
            success: true,
            result: { calculations: [{ aggregates: [{ value: 11662 }] }] },
          });
        return JSON.parse(options.body).query.includes("MonitorZone")
          ? Response.json({
              data: {
                viewer: {
                  zones: [
                    {
                      httpRequestsAdaptiveGroups: [
                        { count: 20, dimensions: { edgeResponseStatus: 200 } },
                      ],
                    },
                  ],
                },
              },
            })
          : response([row("success", 100)]);
      },
    },
  );
  assert.equal(result.status, "operational");
  assert.match(result.message, /Observability events today: normal \(/);
  assert.match(result.message, /live telemetry query/);
});

test("Healthy quotas need configured budgets and recent valid zone data", async () => {
  const result = await probeCloudflare(
    { id: "limits", check: { kind: "cloudflare", target: "requests" } },
    {
      env: {
        ...env,
        CLOUDFLARE_DAILY_REQUEST_LIMIT: "10000",
        CLOUDFLARE_ZONE_ID: "zone",
      },
      now,
      fetchImpl: async (_, options) =>
        options.method === "GET"
          ? inventoryResponse(_)
          : JSON.parse(options.body).query.includes("MonitorZone")
          ? Response.json({
              data: {
                viewer: {
                  zones: [
                    {
                      httpRequestsAdaptiveGroups: [
                        { count: 20, dimensions: { edgeResponseStatus: 200 } },
                      ],
                    },
                  ],
                },
              },
            })
          : response([row()]),
    },
  );
  assert.equal(result.status, "operational");
});
test("Unconfigured quotas remain explicitly unavailable instead of inferred", async () => {
  const result = await probeCloudflare(
    { id: "limits", check: { kind: "cloudflare", target: "requests" } },
    {
      env: { ...env, CLOUDFLARE_ZONE_ID: "zone" },
      now,
      fetchImpl: async (url, options) => {
        if (options.method === "GET") return inventoryResponse(url);
        return JSON.parse(options.body).query.includes("MonitorZone")
          ? Response.json({
              data: {
                viewer: {
                  zones: [
                    {
                      httpRequestsAdaptiveGroups: [
                        { count: 20, dimensions: { edgeResponseStatus: 200 } },
                      ],
                    },
                  ],
                },
              },
            })
          : response([row("success", 100)]);
      },
    },
  );
  assert.equal(result.status, "operational");
  assert.match(result.message, /account quota is not configured/);
  assert.match(result.message, /Cloudflare Worker requests today: no level;/);
});

test("Live account inventory is published without inventing product billing limits", async () => {
  const result = await probeCloudflare(
    { id: "limits", check: { kind: "cloudflare", target: "requests" } },
    {
      env: { ...env, CLOUDFLARE_ZONE_ID: "zone" },
      now,
      fetchImpl: async (url, options) => {
        if (options.method === "GET") return inventoryResponse(url);
        return JSON.parse(options.body).query.includes("MonitorZone")
          ? Response.json({
              data: {
                viewer: {
                  zones: [
                    {
                      httpRequestsAdaptiveGroups: [
                        { count: 20, dimensions: { edgeResponseStatus: 200 } },
                      ],
                    },
                  ],
                },
              },
            })
          : response([row("success", 100)]);
      },
    },
  );
  assert.equal(result.status, "operational");
  assert.match(result.message, /6 Worker scripts, 10 Pages projects, 1 KV namespaces, 1 R2 buckets and 4 Durable Object namespaces; 0 D1 databases and 0 Queues/);
  assert.match(result.message, /static Pages assets are free and unlimited/);
  assert.doesNotMatch(JSON.stringify(result), /private-/);
});
