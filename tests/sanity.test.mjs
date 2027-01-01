// Checks how the status page measures Sanity, the service that stores the platform's content, images and files.
// A developer check for status.furries.ph; it uses made-up replies and never contacts Sanity.

// Brings in the tool for writing checks.
import test from "node:test";
// Brings in the tool that compares results with what is expected.
import assert from "node:assert/strict";
// Brings in the piece being checked, which asks Sanity how much is stored.
import { probeSanity } from "../scripts/probes/sanity.mjs";

// A sample entry in the list of watched services, for stored images and files.
const service = { id: "sanity-media-pools", check: { kind: "sanity", target: "media-pools" } };
// Made-up settings: project, collection of content and version of Sanity's service.
const env = { SANITY_PROJECT_ID: "publicproj", SANITY_DATASET: "production", SANITY_API_VERSION: "2026-05-19" };
// A fixed time treated as now.
const now = () => new Date("2026-09-13T00:00:00Z");

// Checks that the page shows the totals of stored items and how much of the set limits is used.
test("Sanity media pools publish aggregate live counts and configured pool counters", async () => {
  // A place to remember which address was asked.
  let url;
  // Asks about Sanity.
  const result = await probeSanity(service, {
    // Adds limits: 100 GiB of files and 10,000 documents.
    env: { ...env, SANITY_ASSET_POOL_LIMIT_BYTES: "107374182400", SANITY_DOCUMENT_POOL_LIMIT: "10000" },
    // Uses the fixed time.
    now,
    // Stands in for the real internet request.
    fetchImpl: async (request) => {
      // Remembers the address that was asked.
      url = new URL(request);
      // Replies with made-up totals for images, files and documents.
      return new Response(JSON.stringify({ result: { images: 113, files: 1, documents: 114, imageBytes: 37813544, fileBytes: 8044 } }), {
        // Also says that 497 of 500 allowed requests are left.
        headers: { "content-type": "application/json", "ratelimit-limit": "500", "ratelimit-remaining": "497" },
      });
    },
  });
  // The status must be operational.
  assert.equal(result.status, "operational");
  // The message must show the counts and sizes in readable form.
  assert.match(result.message, /113 image assets \/ 36\.06 MiB; 1 file assets \/ 7\.9 KiB; 114 documents/);
  // The message must show how much of each limit is used.
  assert.match(result.message, /shared assets 37821588 B \/ 107374182400 B \(0%\); documents 114 \/ 10000 \(1%\)/);
  // The message must show that 3 of 500 requests were used.
  assert.match(result.message, /Direct Content Lake API rate window: 3 \/ 500 used \(1%\); 497 remaining/);
  // The request must have gone to the project's own Sanity address.
  assert.equal(url.hostname, "publicproj.api.sanity.io");
  // It must have used the right version and collection.
  assert.equal(url.pathname, "/v2026-05-19/data/query/production");
  // It must have asked about images.
  assert.match(url.searchParams.get("query"), /sanity\.imageAsset/);
});

// Checks that the page makes up no limits when none are known.
test("Sanity does not invent plan allowances or a rate window", async () => {
  // Asks about Sanity.
  const result = await probeSanity(service, {
    // Uses the settings without any limits.
    env,
    // Uses the fixed time.
    now,
    // Replies with small made-up totals and no information about allowed requests.
    fetchImpl: async () => Response.json({ result: { images: 1, files: 2, documents: 3, imageBytes: 4, fileBytes: 5 } }),
  });
  // The message must say that the limits are unavailable.
  assert.match(result.message, /shared assets 9 B \/ unavailable; documents 3 \/ unavailable/);
  // The message must say that the request allowance is not known.
  assert.match(result.message, /rate window is not exposed/);
});

// Checks that missing settings and bad replies show as unknown.
test("Sanity missing settings and denied, oversized or malformed responses stay unknown", async () => {
  // Lists the bad cases.
  const cases = [
    // No settings at all; nothing may be requested in that case.
    { env: {}, fetchImpl: () => assert.fail() },
    // Sanity refuses access.
    { env, fetchImpl: async () => new Response("", { status: 403 }) },
    // The reply holds an impossible negative count.
    { env, fetchImpl: async () => Response.json({ result: { images: -1 } }) },
    // The reply is one letter larger than 128 KiB, which is too large.
    { env, fetchImpl: async () => new Response("x".repeat(128 * 1024 + 1), { status: 200 }) },
  ];
  // Goes through each case.
  for (const options of cases) {
    // Asks about Sanity.
    const result = await probeSanity(service, { ...options, now });
    // The status must be unknown.
    assert.equal(result.status, "unknown");
    // It must be marked as a gap in our monitoring.
    assert.equal(result.evidence, "monitoring-gap");
  }
});

// Checks that being asked to slow down and being down are shown differently.
test("Sanity rate limits and upstream errors have meaningful states", async () => {
  // Sanity says that we asked too often.
  const rateLimited = await probeSanity(service, { env, now, fetchImpl: async () => new Response("", { status: 429 }) });
  // Sanity says that it cannot answer now.
  const unavailable = await probeSanity(service, { env, now, fetchImpl: async () => new Response("", { status: 503 }) });
  // The first must show as degraded.
  assert.equal(rateLimited.status, "degraded");
  // The second must show as an outage.
  assert.equal(unavailable.status, "outage");
});
