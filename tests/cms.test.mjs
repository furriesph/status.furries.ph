// Checks that status.furries.ph reports the health of cms.furries.ph, the content editing site, correctly.
// Developers run it with made-up replies, so no real site is contacted. It is not part of the live site.

// Brings in the tool for writing tests.
import test from "node:test";
// Brings in the tool that stops a test when a result is wrong.
import assert from "node:assert/strict";
// Brings in the real CMS health check that is being tested.
import { probeCms } from "../scripts/probes/cms.mjs";
// First test: a signed-out visitor should be sent to Partners, and the editing site's own page should also load.
test("CMS expects its signed-out redirect and independently verifies the shell", async () => {
  // Counts how many requests the check makes.
  let calls = 0;
  // Makes a stand-in for the internet that gives made-up replies.
  const fetchImpl = async (url, init) => {
    // Checks that the request goes to the CMS address.
    assert.equal(url, "https://cms.furries.ph/");
    // Checks that the health check does not follow a forwarding reply on its own.
    assert.equal(init.redirect, "manual");
    // Adds one to the request count.
    calls++;
    // Picks the reply by what was asked for: a web page request gets the first one, anything else the second.
    return init.headers.Accept === "text/html"
      // The first reply has no content.
      ? new Response(null, {
          // It says "go to another address".
          status: 302,
          // Starts the extra details of that reply.
          headers: {
            // The address to go to is the Partners dashboard.
            location: "https://partners.furries.ph",
            // Tells browsers not to keep a copy of this reply.
            "cache-control": "no-store",
          },
        })
      // The second reply is a small page that mentions Sanity, the editing tool the CMS is built on.
      : new Response("<html>Sanity</html>");
  };
  // Compares the result with what is expected.
  assert.equal(
    // Runs the check with the made-up replies and takes its verdict.
    (await probeCms({ id: "cms" }, { fetchImpl })).status,
    // The verdict should be "operational", meaning that it works.
    "operational",
  );
  // Checks that exactly two requests were made, one for each part.
  assert.equal(calls, 2);
});
// Second test: a forward to a strange address, or an error, must never count as healthy.
test("CMS does not follow unexpected redirects or accept gate errors as healthy", async () => {
  // Goes through each bad reply and the verdict it should lead to.
  for (const [status, expected] of [
    // A forward to the wrong address counts as degraded, meaning partly working.
    [302, "degraded"],
    // A "service unavailable" reply counts as an outage.
    [503, "outage"],
    // A "too many requests" reply counts as degraded.
    [429, "degraded"],
  // Ends the list of bad replies. The steps below run once for each one.
  ]) {
    // Starts a new request count.
    let calls = 0;
    // Runs the check on the bad reply.
    const r = await probeCms(
      // Says which service is being checked.
      { id: "cms" },
      {
        // Replaces the internet with a stand-in.
        fetchImpl: async () => {
          // Adds one to the request count.
          calls++;
          // Gives a reply without content.
          return new Response(null, {
            // Uses the reply code being tested.
            status,
            // Points to an unrelated address.
            headers: { location: "https://example.com" },
          });
        },
      },
    );
    // Checks that the verdict matches what was expected.
    assert.equal(r.status, expected);
    // Checks that the check stopped after one request and did not go to the strange address.
    assert.equal(calls, 1);
  }
});
