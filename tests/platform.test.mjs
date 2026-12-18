import test from "node:test";
import assert from "node:assert/strict";
import {
  PLATFORM_TARGETS,
  probePlatform,
} from "../scripts/probes/platform.mjs";
import { PLATFORM_TABLES } from "../scripts/probes/platform-targets.mjs";
import { RPC_PATH, statementTimeout, summaryBody } from "./summary-fixture.mjs";
const env = {
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_SECRET_KEY: "sb_secret_PRIVATE",
};
const service = (target) => ({
  id: target,
  check: { kind: "platform", target },
});
const UNVERIFIED =
  /could not be verified; request failed, timed out, or returned invalid data/;
test("all platform domains perform reviewed bounded data reads with explicit scope", async () => {
  for (const [target, config] of Object.entries(PLATFORM_TARGETS)) {
    let count = 0;
    const result = await probePlatform(service(target), {
      env,
      fetchImpl: async (url, init) => {
        count++;
        assert.equal(init.redirect, "error");
        if (url.hostname === "example.supabase.co") {
          assert.equal(init.method, "POST");
          assert.equal(url.pathname, RPC_PATH);
          assert.equal(url.search, "");
          assert.equal(init.headers.apikey, env.SUPABASE_SECRET_KEY);
          const body = JSON.parse(init.body);
          assert.deepEqual(body.p_tables, [...PLATFORM_TABLES]);
          for (const table of config.tables)
            assert.ok(body.p_tables.includes(table), table);
          return Response.json(
            summaryBody((s) => void (s.private = "PRIVATE-ROW")),
          );
        }
        assert.equal(init.method, "GET");
        assert.equal(url.hostname, "api.furries.ph");
        assert.equal(init.headers.apikey, undefined);
        assert.equal(init.headers.authorization, undefined);
        return Response.json(config.listKey ? { [config.listKey]: [] } : []);
      },
    });
    assert.equal(count, 1 + Number(Boolean(config.publicPath)));
    assert.equal(result.status, "operational");
    assert.match(result.message, /not exercised/);
    assert.ok(!JSON.stringify(result).includes("PRIVATE"));
  }
});
test("no evidence stays unknown; remote failures and throttling stay explicit", async () => {
  for (const [status, expected] of [
    [401, "unknown"],
    [404, "unknown"],
    [302, "unknown"],
    [429, "degraded"],
    [503, "outage"],
  ]) {
    const result = await probePlatform(service("assets"), {
      env,
      fetchImpl: async () => new Response("PRIVATE", { status }),
    });
    assert.equal(result.status, expected);
    assert.ok(!JSON.stringify(result).includes("PRIVATE"));
  }
  assert.equal(
    (await probePlatform(service("assets"), { env: {} })).status,
    "unknown",
  );
  assert.equal(
    (await probePlatform(service("__proto__"), { env })).status,
    "unknown",
  );
});
test("a summary cancelled by the database statement timeout is a monitoring gap, not an outage", async () => {
  const result = await probePlatform(service("admin"), {
    env,
    fetchImpl: async () => statementTimeout(),
  });
  assert.equal(result.status, "unknown");
  assert.equal(result.evidence, "monitoring-gap");
  assert.match(result.message, UNVERIFIED);
  assert.doesNotMatch(JSON.stringify(result), /57014|statement timeout/);
});
test("a failed table read maps to the same result as the former table read", async () => {
  for (const [read, expected, message] of [
    [{ ok: false, error: "schema" }, "unknown", /monitoring configuration or schema needs review/],
    [{ ok: false, error: "server" }, "outage", /returned a server error/],
    [{ ok: false, error: "busy" }, "unknown", UNVERIFIED],
    [{ ok: false, error: "budget" }, "unknown", UNVERIFIED],
    [{ ok: false, error: "something-new" }, "unknown", /unexpected response/],
  ]) {
    const result = await probePlatform(service("hr"), {
      env,
      fetchImpl: async () =>
        Response.json(
          summaryBody((s) => void (s.tables.event_hr_roster_entries = read)),
        ),
    });
    assert.equal(result.status, expected, read.error);
    assert.match(result.message, message, read.error);
    if (expected === "unknown") assert.equal(result.evidence, "monitoring-gap");
  }
});
test("table reads stop at the first failure in the former order", async () => {
  const result = await probePlatform(service("hr"), {
    env,
    fetchImpl: async () =>
      Response.json(
        summaryBody((s) => {
          s.tables.event_hr_departments = { ok: false, error: "schema" };
          s.tables.event_hr_roster_entries = { ok: false, error: "server" };
        }),
      ),
  });
  assert.equal(result.status, "unknown");
  assert.match(result.message, /schema needs review/);
});
test("a failure on another service's table does not affect this service", async () => {
  const result = await probePlatform(service("admin"), {
    env,
    fetchImpl: async () =>
      Response.json(
        summaryBody((s) => {
          s.tables.event_hr_roster_entries = { ok: false, error: "server" };
          s.sections.planning_outbox = { ok: false, error: "budget" };
        }),
      ),
  });
  assert.equal(result.status, "operational");
});
test("public discovery is still checked after the table reads", async () => {
  for (const [status, expected] of [
    [503, "outage"],
    [429, "degraded"],
    [404, "unknown"],
  ]) {
    const result = await probePlatform(service("surveys"), {
      env,
      fetchImpl: async (url) =>
        url.hostname === "api.furries.ph"
          ? new Response("PRIVATE", { status })
          : Response.json(summaryBody()),
    });
    assert.equal(result.status, expected);
    assert.ok(!JSON.stringify(result).includes("PRIVATE"));
  }
  const skipped = [];
  const failedTable = await probePlatform(service("surveys"), {
    env,
    fetchImpl: async (url) => {
      skipped.push(url.hostname);
      return Response.json(
        summaryBody((s) => void (s.tables.surveys = { ok: false, error: "schema" })),
      );
    },
  });
  assert.equal(failedTable.status, "unknown");
  assert.deepEqual(skipped, ["example.supabase.co"]);
});
test("malformed, excessive and unbounded data never passes", async () => {
  for (const body of [
    "{}",
    "[{}]",
    JSON.stringify({ version: 1, sections: {}, tables: {} }),
    JSON.stringify({ version: 1, sections: {}, tables: [] }),
    JSON.stringify(summaryBody((s) => void (s.version = 2))),
    JSON.stringify(summaryBody((s) => void (s.tables.workspace_assets = {}))),
    JSON.stringify(summaryBody((s) => void (s.tables.workspace_assets = null))),
    JSON.stringify(
      summaryBody(
        (s) => void (s.tables.workspace_assets = { ok: true, id_is_text: false }),
      ),
    ),
    "<html>PRIVATE</html>",
    "x".repeat(256 * 1024 + 1),
  ]) {
    const result = await probePlatform(service("assets"), {
      env,
      fetchImpl: async () => new Response(body),
    });
    assert.equal(result.status, "unknown");
    assert.ok(!JSON.stringify(result).includes("PRIVATE"));
  }
});
test("network errors and deadlines are sanitized", async () => {
  const result = await probePlatform(service("assets"), {
    env,
    fetchImpl: async () => {
      throw Error("PRIVATE");
    },
  });
  assert.equal(result.status, "unknown");
  assert.ok(!JSON.stringify(result).includes("PRIVATE"));
  const timed = await probePlatform(service("assets"), {
    env,
    timeoutMs: 5,
    fetchImpl: async (_, init) =>
      new Promise((_, reject) =>
        init.signal.addEventListener("abort", () => reject(Error("PRIVATE"))),
      ),
  });
  assert.equal(timed.status, "unknown");
});
test("shared summary duration counts toward latency without double-counting the wait", async () => {
  const quick = await probePlatform(service("admin"), {
    env,
    summary: async () => ({ ok: true, data: summaryBody(), elapsedMs: 300 }),
  });
  assert.equal(quick.status, "operational");
  assert.ok(quick.latencyMs >= 300 && quick.latencyMs < 1000, String(quick.latencyMs));
  const waited = await probePlatform(service("admin"), {
    env,
    summary: async () => {
      await new Promise((r) => setTimeout(r, 60));
      return { ok: true, data: summaryBody(), elapsedMs: 5 };
    },
  });
  assert.ok(waited.latencyMs < 50, String(waited.latencyMs));
});
