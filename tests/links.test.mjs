import test from "node:test";
import assert from "node:assert/strict";
import { LINKS_CHECK_URL } from "../scripts/probes/links.mjs";
import { probe, validateServices } from "../scripts/status-core.mjs";
const service = {
  id: "links",
  name: "Short links",
  group: "Public services",
  description: "Short links",
  url: "https://links.furries.ph/",
  check: { kind: "links" },
};
const page = "<h1>This short link does not work</h1>";
const run = (fetchImpl) => probe(service, { fetchImpl });
test("short links are operational only when a missing link gives the expected page", async () => {
  const result = await run(async (url, init) => {
    assert.equal(url, LINKS_CHECK_URL);
    assert.equal(init.redirect, "manual");
    assert.ok(init.signal);
    return new Response(page, { status: 404 });
  });
  assert.equal(result.status, "operational");
  assert.equal(result.evidence, "direct");
});
test("short link failures and unexpected answers are never healthy", async () => {
  for (const [response, status, evidence] of [
    [new Response("Not found", { status: 404 }), "degraded", "direct"],
    [new Response(null, { status: 404 }), "degraded", "direct"],
    [new Response(page, { status: 200 }), "degraded", "direct"],
    [new Response("private", { status: 503 }), "outage", "direct"],
    [new Response(page, { status: 429 }), "degraded", "direct"],
    [
      new Response(null, {
        status: 302,
        headers: { location: "https://example.com/private" },
      }),
      "unknown",
      "monitoring-gap",
    ],
    [
      new Response("x".repeat(1048577), { status: 404 }),
      "unknown",
      "monitoring-gap",
    ],
  ]) {
    let calls = 0;
    const result = await run(async () => (calls++, response));
    assert.equal(result.status, status);
    assert.equal(result.evidence, evidence);
    assert.ok(!result.message.includes("private"));
    assert.equal(calls, 1);
  }
  const failed = await run(async () => {
    throw new Error("private network detail");
  });
  assert.equal(failed.status, "outage");
  assert.ok(!failed.message.includes("private"));
});
test("short link check accepts no extra settings", () => {
  assert.doesNotThrow(() => validateServices([service]));
  assert.throws(() =>
    validateServices([
      { ...service, check: { kind: "links", url: "https://links.furries.ph/" } },
    ]),
  );
});
