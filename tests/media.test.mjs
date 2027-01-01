// Checks that status.furries.ph reports the health of the image service, which delivers pictures to the sites, correctly.
// Developers run it with made-up replies, so the real service is not contacted. It is not part of the live site.

// Brings in the tool for writing tests.
import test from "node:test";
// Brings in the tool that stops a test when a result is wrong.
import assert from "node:assert/strict";
// Brings in the real image health check that is being tested.
import { probeMedia } from "../scripts/probes/media.mjs";
// Describes the image service for the tests.
const s = {
  // Its short ID.
  id: "media",
  // The picture the check should ask for, at the shared backend's image address.
  check: { url: "https://api.furries.ph/api/img/test.webp" },
};
// The test: a real picture counts as healthy, failures do not, and private reply text is never shown.
test("media checks image payload and HTTP failures without exposing body", async () => {
  // A helper that makes a good reply.
  const valid = () =>
    // Fills it with the start of a WebP file, a common picture format.
    new Response(Buffer.from("RIFF0000WEBPpayload"), {
      // Labels it as a WebP picture.
      headers: { "content-type": "image/webp" },
    });
  // Compares the result with what is expected.
  assert.equal(
    // Runs the check with the good picture.
    (await probeMedia(s, { fetchImpl: async () => valid() })).status,
    // The verdict should be "operational", meaning that it works.
    "operational",
  );
  // Tries two error codes: "too many requests" and "service unavailable".
  for (const code of [429, 503]) {
    // Runs the check for each one.
    const r = await probeMedia(s, {
      // Gives a reply with that error code and some private text.
      fetchImpl: async () => new Response("private", { status: code }),
    });
    // "Too many requests" should count as degraded, and "service unavailable" as an outage.
    assert.equal(r.status, code === 429 ? "degraded" : "outage");
    // Checks that the private text is not shown to the public.
    assert.ok(!r.message.includes("private"));
  }
  // Compares the next result with what is expected.
  assert.equal(
    (
      // Runs the check on a false picture.
      await probeMedia(s, {
        // Replaces the internet with a stand-in.
        fetchImpl: async () =>
          // The reply holds plain words, not a picture.
          new Response("not image", {
            // It is still labelled as a picture.
            headers: { "content-type": "image/webp" },
          }),
      })
    // Takes only the verdict from the result.
    ).status,
    // The verdict should be "degraded", because the content is not a real picture.
    "degraded",
  );
  // Compares the last result with what is expected.
  assert.equal(
    (
      // Runs the check with a changed setting.
      await probeMedia(
        // Points the check at an address outside Furries PH.
        { ...s, check: { url: "https://example.com/a" } },
        {
          // Replaces the internet with a stand-in.
          fetchImpl: async () => {
            // Fails if the check tries to contact that address at all.
            throw Error("must not fetch");
          },
        },
      )
    // Takes only the verdict from the result.
    ).status,
    // The verdict should be "unknown", because the outside address is not visited.
    "unknown",
  );
});
