import test from "node:test";
import assert from "node:assert/strict";
import {
  probeOperations,
  operationTargets,
} from "../scripts/probes/operations.mjs";
import { PLATFORM_TABLES } from "../scripts/probes/platform-targets.mjs";
import {
  RPC_PATH,
  isSummaryRequest,
  statementTimeout,
  summaryBody,
} from "./summary-fixture.mjs";
const now = () => new Date("2026-09-10T00:00:00Z");
const env = {
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_SECRET_KEY: "sb_secret_test",
};
// One aggregate POST per probe run; never HEAD counts, row reads or bodies.
function fixture(patch) {
  const calls = [];
  return {
    calls,
    fetchImpl: async (url, options) => {
      assert.equal(options.method, "POST");
      assert.equal(options.redirect, "error");
      assert.equal(new URL(url).pathname, RPC_PATH);
      assert.equal(options.headers.apikey, env.SUPABASE_SECRET_KEY);
      assert.equal(options.headers.authorization, undefined);
      assert.equal(options.headers["content-type"], "application/json");
      calls.push({ url: new URL(url), body: JSON.parse(options.body) });
      return Response.json(summaryBody(patch));
    },
  };
}
const run = (target, options = {}) =>
  probeOperations(
    { id: target, check: { kind: "operations", target } },
    { now, env, ...options },
  );
test("quiet telemetry remains unknown unless the read establishes an idle queue state", async () => {
  for (const target of operationTargets.filter(
    (t) => !["email", "sms", "payments", "jobs", "federation", "lan"].includes(t),
  )) {
    const f = fixture();
    const result = await run(target, f);
    assert.equal(result.status, "unknown", target);
    assert.equal(result.evidence, "monitoring-gap");
    assert.equal(f.calls.length, 1);
  }
});
test("idle queues and inactive LAN sessions are known operational states", async () => {
  for (const target of ["email", "jobs", "federation", "lan"]) {
    const result = await run(target, fixture());
    assert.equal(result.status, "operational", target);
    assert.equal(result.evidence, "direct", target);
    assert.match(result.message, /idle|currently active/i, target);
  }
});
test("email reports what the platform's own mail sender recorded", async () => {
  const requests = [];
  const f = fixture((s) => {
    s.sections.auth_email_outbox.successes = 4;
    s.sections.bnpl_email_outbox.successes = 1;
    s.sections.email_blast_messages.successes = 1;
    s.sections.planning_outbox.email.successes = 1;
  });
  const result = await run("email", {
    env: { ...env, GAS_EMAIL_WEBHOOK_URL: "https://script.google.com/macros/s/retired/exec" },
    fetchImpl: async (url, options) => {
      requests.push(new URL(url).hostname);
      return f.fetchImpl(url, options);
    },
  });
  assert.equal(result.status, "operational");
  assert.match(result.message, /Last 15 min: 7 successful, 0 failed; 0 overdue\/stalled\./);
  assert.match(result.message, /not inbox delivery/);
  assert.deepEqual(requests, [new URL(env.SUPABASE_URL).hostname]);
});
test("refused or stuck mail in any queue degrades email", async () => {
  for (const patch of [
    (s) => void (s.sections.auth_email_outbox.failures = 1),
    (s) => void (s.sections.auth_email_outbox.overdue = 1),
    (s) => void (s.sections.bnpl_email_outbox.failures = 1),
    (s) => void (s.sections.bnpl_email_outbox.stalled = 1),
    (s) => void (s.sections.email_blast_messages.failures = 1),
    (s) => void (s.sections.planning_outbox.email.overdue = 1),
  ])
    assert.equal((await run("email", fixture(patch))).status, "degraded");
});
test("quiet mail queues are reported as idle, and a missing queue as a gap", async () => {
  const idle = await run("email", fixture());
  assert.equal(idle.status, "operational");
  assert.match(idle.message, /currently idle and readable/);
  const recent = await run(
    "email",
    fixture((s) => void (s.sections.auth_email_outbox.successes = 1)),
  );
  assert.equal(recent.status, "operational");
  assert.doesNotMatch(recent.message, /idle/);
  const missing = await run(
    "email",
    fixture((s) => void delete s.sections.auth_email_outbox),
  );
  assert.equal(missing.status, "unknown");
  assert.equal(missing.evidence, "monitoring-gap");
});
test("failure and overdue work overrides recent queue successes", async () => {
  for (const patch of [
    (s) => void (s.sections.planning_outbox.discord.failures = 1),
    (s) => void (s.sections.planning_outbox.telegram.overdue = 1),
    (s) => void (s.sections.planning_outbox.discord.stalled = 1),
  ])
    assert.equal((await run("linked-messaging", fixture(patch))).status, "degraded");
});
test("each provider reads its own outbox queue", async () => {
  const result = await run(
    "discord",
    fixture((s) => {
      s.sections.planning_outbox.telegram.failures = 5;
      s.sections.planning_outbox.all.failures = 5;
    }),
  );
  assert.notEqual(result.status, "degraded");
  assert.match(result.message, /0 failed/);
});
test("the summary window is the same 15 minutes the counts used", async () => {
  const f = fixture();
  await run("email", f);
  assert.deepEqual(f.calls[0].body, {
    p_since: "2026-09-09T23:45:00.000Z",
    p_now: "2026-09-10T00:00:00.000Z",
    p_tables: [...PLATFORM_TABLES],
  });
});
test("overdue and stalled work are reported together as before", async () => {
  const result = await run(
    "jobs",
    fixture((s) => {
      s.sections.planning_outbox.all.overdue = 2;
      s.sections.workspace_asset_webhook_deliveries.stalled = 1;
    }),
  );
  assert.equal(result.status, "degraded");
  assert.match(result.message, /0 successful, 0 failed; 3 overdue\/stalled\./);
});
test("SMS missing live readiness is a measured degradation, not an unknown queue", async () => {
  const result = await run("sms", fixture());
  assert.equal(result.status, "degraded");
  assert.match(result.message, /0 fresh permitted online/);
});
test("SMS with a ready device and SIM reports its delivery receipts", async () => {
  const result = await run(
    "sms",
    fixture((s) => {
      s.sections.sms_devices.ready = 1;
      s.sections.sms_device_sims.ready = 2;
      s.sections.sms_messages.successes = 3;
    }),
  );
  assert.equal(result.status, "operational");
  assert.match(result.message, /SMS delivery\. Last 15 min: 3 successful/);
});
test("LAN missing heartbeat on an active unexpired session is degraded", async () => {
  const f = fixture((s) => void (s.sections.lan_sessions.active = 1));
  assert.equal((await run("lan", f)).status, "degraded");
});
test("LAN conflicts are degraded and a seen, projecting session is operational", async () => {
  assert.equal(
    (await run("lan", fixture((s) => void (s.sections.lan_operations.failed = 1))))
      .status,
    "degraded",
  );
  const healthy = await run(
    "lan",
    fixture((s) => {
      s.sections.lan_sessions = { ok: true, active: 1, seen: 1 };
      s.sections.lan_operations.projected = 2;
    }),
  );
  assert.equal(healthy.status, "operational");
  assert.match(healthy.message, /heartbeats and successfully projected/);
});
test("manual payment reconciliation remains operational without an external checkout provider", async () => {
  const result = await run(
    "payments",
    fixture((s) => {
      s.sections.rego_payments.confirmed = 1;
      s.sections.shop_payments.confirmed = 1;
    }),
  );
  assert.equal(result.status, "operational");
  assert.doesNotMatch(result.message, /\d+ (?:registrations|shop payments)/);
  assert.match(result.message, /No hosted external checkout provider is configured/);
});
test("missing credentials, denied, malformed and failed sections remain unknown and sanitized", async () => {
  assert.equal((await run("email", { env: {} })).status, "unknown");
  for (const response of [
    () => new Response(null, { status: 403 }),
    () => new Response(null, { status: 404 }),
    () => new Response("not json"),
    () => Response.json([]),
    () => Response.json(summaryBody((s) => void (s.version = 2))),
    () =>
      Response.json(
        summaryBody((s) => void (s.sections.email_blast_messages.successes = "1")),
      ),
    () =>
      Response.json(
        summaryBody((s) => void (s.sections.email_blast_messages.failures = -1)),
      ),
    () =>
      Response.json(
        summaryBody((s) => {
          s.sections.planning_outbox = { ok: false, error: "schema" };
        }),
      ),
    () =>
      Response.json(
        summaryBody((s) => {
          delete s.sections.email_blast_messages;
        }),
      ),
  ]) {
    const result = await run("email", { fetchImpl: async () => response() });
    assert.equal(result.status, "unknown");
    assert.equal(result.evidence, "monitoring-gap");
    assert.match(result.message, /unavailable, denied, timed out or invalid/);
    assert.doesNotMatch(
      JSON.stringify(result),
      /sb_secret_test|example.supabase/,
    );
  }
});
test("lock waits, the database time budget and server errors are gaps, never failures", async () => {
  for (const response of [
    () =>
      Response.json(
        summaryBody((s) => {
          s.sections.planning_outbox = { ok: false, error: "busy" };
        }),
      ),
    () =>
      Response.json(
        summaryBody((s) => {
          s.sections.workspace_asset_webhook_deliveries = {
            ok: false,
            error: "budget",
          };
        }),
      ),
    () =>
      Response.json(
        summaryBody((s) => {
          s.sections.planning_outbox = { ok: false, error: "server" };
        }),
      ),
    statementTimeout,
    () => new Response("PRIVATE", { status: 503 }),
  ]) {
    const result = await run("jobs", { fetchImpl: async () => response() });
    assert.equal(result.status, "unknown");
    assert.equal(result.evidence, "monitoring-gap");
    assert.match(result.message, /unavailable, denied, timed out or invalid/);
    assert.doesNotMatch(JSON.stringify(result), /PRIVATE|57014/);
  }
});
test("a rate-limited summary is reported as database API rate limiting", async () => {
  const result = await run("jobs", {
    fetchImpl: async () => new Response(null, { status: 429 }),
  });
  assert.equal(result.status, "unknown");
  assert.match(result.message, /rate limited by the database API/);
});
test("a shared summary is used without another request and its duration counts toward latency", async () => {
  let calls = 0;
  const shared = async () => {
    calls++;
    return { ok: true, data: summaryBody(), elapsedMs: 250 };
  };
  const result = await run("jobs", {
    summary: shared,
    fetchImpl: async () => assert.fail("unexpected request"),
  });
  assert.equal(calls, 1);
  assert.equal(result.status, "operational");
  assert.ok(result.latencyMs >= 250 && result.latencyMs < 1000, String(result.latencyMs));
});
test("time spent waiting on another probe's shared request is not counted twice", async () => {
  const result = await run("federation", {
    summary: async () => {
      await new Promise((r) => setTimeout(r, 60));
      return { ok: true, data: summaryBody(), elapsedMs: 5 };
    },
  });
  assert.ok(result.latencyMs < 50, String(result.latencyMs));
});

test("idle queues can use read-only bot identity readiness without sending", async () => {
  const calls = [];
  const result = await run("linked-messaging", {
    env: {
      ...env,
      TELEGRAM_BOT_TOKEN: "secret-telegram",
      DISCORD_BOT_TOKEN: "secret-discord",
    },
    fetchImpl: async (url, options) => {
      calls.push(options.method);
      if (isSummaryRequest(url, options)) return Response.json(summaryBody());
      assert.equal(options.method, "GET");
      const body = String(url).includes("telegram.org")
        ? { ok: true, result: { is_bot: true, id: 123 } }
        : { id: "private-bot-id", bot: true };
      return Response.json(body);
    },
  });
  assert.equal(result.status, "operational");
  assert.equal(calls.filter((method) => method === "GET").length, 2);
  assert.doesNotMatch(
    JSON.stringify(result),
    /secret-telegram|secret-discord|private-bot-id/,
  );
  assert.match(result.message, /not tested/);
});
test("Discord and Telegram readiness are reported independently", async () => {
  for (const [target, body, expected] of [
    ["discord", { id: "private-bot-id", bot: true }, "operational"],
    ["telegram", null, "unknown"],
  ]) {
    const result = await run(target, {
      env: {
        ...env,
        DISCORD_BOT_TOKEN: "secret-discord",
        TELEGRAM_BOT_TOKEN: "secret-telegram",
      },
      fetchImpl: async (url, options) => {
        if (isSummaryRequest(url, options)) return Response.json(summaryBody());
        return body ? Response.json(body) : new Response(null, { status: 401 });
      },
    });
    assert.equal(result.status, expected);
    assert.doesNotMatch(JSON.stringify(result), /secret|private-bot-id/);
  }
});
test("provider readiness rate limit remains degraded even when queues are idle", async () => {
  const result = await run("linked-messaging", {
    env: { ...env, TELEGRAM_BOT_TOKEN: "secret", DISCORD_BOT_TOKEN: "secret" },
    fetchImpl: async (url, options) =>
      isSummaryRequest(url, options)
        ? Response.json(summaryBody())
        : new Response(null, { status: 429 }),
  });
  assert.equal(result.status, "degraded");
});
test("readiness is only checked after the queue counts succeed", async () => {
  const calls = [];
  const result = await run("telegram", {
    env: { ...env, TELEGRAM_BOT_TOKEN: "secret" },
    fetchImpl: async (url, options) => {
      calls.push(options.method);
      return new Response(null, { status: 403 });
    },
  });
  assert.equal(result.status, "unknown");
  assert.deepEqual(calls, ["POST"]);
});

test("denied collector credentials remain unknown despite successful receipt history", async () => {
  for (const status of [401, 403]) {
    const result = await run("linked-messaging", {
      env: {
        ...env,
        TELEGRAM_BOT_TOKEN: "secret",
        DISCORD_BOT_TOKEN: "secret",
      },
      fetchImpl: async (url, options) => {
        if (options.method === "GET") return new Response(null, { status });
        return Response.json(
          summaryBody((s) => {
            s.sections.planning_outbox.discord.successes = 2;
            s.sections.planning_outbox.telegram.successes = 2;
          }),
        );
      },
    });
    assert.equal(result.status, "unknown");
    assert.equal(result.evidence, "monitoring-gap");
    assert.match(result.message, /discord readiness could not be verified\. telegram readiness could not be verified\./);
    // The public page never says why the collector could not look.
    assert.doesNotMatch(result.message, /denied|credential|HTTP \d/);
    assert.match(result.message, /4 successful/);
  }
});
