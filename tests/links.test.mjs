// Checks that status.furries.ph reports the health of links.furries.ph, the short link service, correctly.
// Developers run it with made-up replies, so the real service is not contacted. It is not part of the live site.

// Brings in the tool for writing tests.
import test from "node:test";
// Brings in the tool that stops a test when a result is wrong.
import assert from "node:assert/strict";
// Brings in the address that the short link check visits.
import { LINKS_CHECK_URL } from "../scripts/probes/links.mjs";
// Brings in the general health checker and the checker for the list of services.
import { probe, validateServices } from "../scripts/status-core.mjs";
// Describes the short link service as it appears in the list of services.
const service = {
  // Its short ID.
  id: "links",
  // The name visitors see.
  name: "Short links",
  // The group it is shown under.
  group: "Public services",
  // Its description.
  description: "Short links",
  // Its web address.
  url: "https://links.furries.ph/",
  // Says which kind of health check to use for it.
  check: { kind: "links" },
};
// The page a visitor should get when a short link does not exist.
const page = "<h1>This short link does not work</h1>";
// A helper that runs the health check with made-up replies.
const run = (fetchImpl) => probe(service, { fetchImpl });
// First test: the service is healthy only when a missing link gives the expected "does not work" page.
test("short links are operational only when a missing link gives the expected page", async () => {
  // Runs the check with a stand-in for the internet.
  const result = await run(async (url, init) => {
    // Checks that it visits the right address.
    assert.equal(url, LINKS_CHECK_URL);
    // Checks that it does not follow a forwarding reply on its own.
    assert.equal(init.redirect, "manual");
    // Checks that a way to stop the request is included, so it cannot run on forever.
    assert.ok(init.signal);
    // Replies with the expected page and the "not found" code.
    return new Response(page, { status: 404 });
  });
  // The verdict should be "operational", meaning that it works.
  assert.equal(result.status, "operational");
  // Checks that the verdict is marked as seen directly, not guessed.
  assert.equal(result.evidence, "direct");
});
// Second test: failures and strange replies must never count as healthy.
test("short link failures and unexpected answers are never healthy", async () => {
  // Goes through each bad reply with the verdict and the kind of proof expected.
  for (const [response, status, evidence] of [
    // "Not found" with the wrong page counts as degraded, meaning partly working.
    [new Response("Not found", { status: 404 }), "degraded", "direct"],
    // "Not found" with no page also counts as degraded.
    [new Response(null, { status: 404 }), "degraded", "direct"],
    // The right page with a "success" code counts as degraded, because a missing link should say "not found".
    [new Response(page, { status: 200 }), "degraded", "direct"],
    // A "service unavailable" reply counts as an outage.
    [new Response("private", { status: 503 }), "outage", "direct"],
    // A "too many requests" reply counts as degraded.
    [new Response(page, { status: 429 }), "degraded", "direct"],
    [
      // The next bad reply has no content.
      new Response(null, {
        // It forwards to another address.
        status: 302,
        // That address is unrelated to Furries PH.
        headers: { location: "https://example.com/private" },
      }),
      // The verdict should be "unknown", because this reply proves nothing.
      "unknown",
      // It should be marked as a gap in the monitoring.
      "monitoring-gap",
    ],
    [
      // The last bad reply is just over 1 megabyte, larger than the check accepts.
      new Response("x".repeat(1048577), { status: 404 }),
      // The verdict should be "unknown" here too.
      "unknown",
      // It should also be marked as a gap in the monitoring.
      "monitoring-gap",
    ],
  // Ends the list of bad replies. The steps below run once for each one.
  ]) {
    // Starts counting the requests.
    let calls = 0;
    // Runs the check with the bad reply.
    const result = await run(async () => (calls++, response));
    // Checks the verdict.
    assert.equal(result.status, status);
    // Checks the kind of proof.
    assert.equal(result.evidence, evidence);
    // Checks that nothing from the reply's private text appears in the public message.
    assert.ok(!result.message.includes("private"));
    // Checks that only one request was made.
    assert.equal(calls, 1);
  }
  // Runs the check again, this time with a broken connection.
  const failed = await run(async () => {
    // Pretends that the connection failed with a private error message.
    throw new Error("private network detail");
  });
  // A broken connection should count as an outage.
  assert.equal(failed.status, "outage");
  // Checks that the private error text is not shown to the public.
  assert.ok(!failed.message.includes("private"));
});
// Third test: the settings of this check cannot be extended.
test("short link check accepts no extra settings", () => {
  // The normal service description must be accepted.
  assert.doesNotThrow(() => validateServices([service]));
  // The next one must be refused.
  assert.throws(() =>
    // Tries a list with one changed service.
    validateServices([
      // Adds its own address to the check, which is not allowed.
      { ...service, check: { kind: "links", url: "https://links.furries.ph/" } },
    ]),
  );
});
