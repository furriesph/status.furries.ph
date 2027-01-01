// Checks how the status page fetches its published report from GitHub, including the backup copy.
// A developer check for status.furries.ph; it uses made-up replies and never contacts GitHub.

// Brings in the tool for writing checks.
import test from "node:test";
// Brings in the tool that compares results with what is expected.
import assert from "node:assert/strict";
// Brings in the ability to read a file.
import { readFile } from "node:fs/promises";
// Brings in the piece being checked, which loads the report.
import { loadSnapshot } from "../app/lib/status-feed.ts";

// A sample address of the main source, GitHub's own service.
const API = "https://api.github.com/repos/o/r/contents/status.json?ref=status-data";
// A sample address of the backup source, a plain copy of the file.
const RAW = "https://raw.githubusercontent.com/o/r/status-data/status.json";
// A tiny sample report, with an accented letter to check that text arrives intact.
const snapshot = { schemaVersion: 2, note: "Café" };
// A simple stand-in for the check that a report is in the right layout.
const parse = (value) => {
  // Rejects a report in any layout other than number 2.
  if (value?.schemaVersion !== 2) throw new Error("invalid");
  // Accepts the report otherwise.
  return value;
};
// Shortcut that wraps a report the way GitHub sends files.
const contents = (value) =>
  // Builds the reply.
  Response.json({
    // Says that the content is packed as base64, a way to send data as plain letters.
    encoding: "base64",
    // Packs the report, with line breaks in between as GitHub adds them.
    content: Buffer.from(JSON.stringify(value)).toString("base64").replace(/(.{8})/g, "$1\n"),
  });
// Shortcut that loads the report using made-up replies and notes which addresses were asked.
const load = (answers, signal = new AbortController().signal) => {
  // Starts with an empty list of requests.
  const calls = [];
  // Stands in for the real internet request.
  const fetchImpl = async (url, init) => {
    // Notes the address and the type of reply that was asked for.
    calls.push({ url, accept: init.headers.Accept });
    // Works out which of the two sources was asked.
    const host = new URL(url).hostname;
    // Gives the made-up reply for that source.
    return answers[host](init);
  };
  // Starts loading with both addresses, at a time fixed to two minutes after the start of the computer's clock.
  return { calls, result: loadSnapshot([API, RAW], parse, signal, fetchImpl, 120_000) };
};

// Checks that the backup is not used while the main source works.
test("the current GitHub response is used alone when it works", async () => {
  // Loads with a working main source.
  const { calls, result } = load({ "api.github.com": () => contents(snapshot) });
  // The report must arrive unchanged.
  assert.deepEqual(await result, snapshot);
  // Only one request may have been made, marked with the minute so that an old copy is not returned.
  assert.deepEqual(calls, [{ url: `${API}&v=2`, accept: "application/vnd.github+json" }]);
});

// Checks that the backup is used whenever the main source cannot give a good report.
test("the raw copy is read when GitHub limits, fails or cannot return the file", async () => {
  // Goes through five kinds of trouble.
  for (const answer of [
    // GitHub says that we asked too often.
    () => new Response("rate limit", { status: 403 }),
    // GitHub is down.
    () => new Response("down", { status: 502 }),
    // GitHub answers without the file's content.
    () => Response.json({ encoding: "none", content: "" }),
    // The report is in an old layout.
    () => contents({ schemaVersion: 1 }),
    // The request itself fails.
    () => {
      // Acts as if the network were down.
      throw new TypeError("network");
    },
  // Runs the steps below once for each kind of trouble.
  ]) {
    // Loads the report.
    const { calls, result } = load({
      // Gives the main source the trouble being tried.
      "api.github.com": answer,
      // Lets the backup work.
      "raw.githubusercontent.com": () => Response.json(snapshot),
    });
    // The report must arrive from the backup.
    assert.deepEqual(await result, snapshot);
    // The second request must have gone to the backup address, marked with the minute.
    assert.equal(calls[1].url, `${RAW}?v=2`);
  }
});

// Checks that loading fails when both sources fail, and that it stops when the visitor leaves the page.
test("it fails when both sources fail, and stops when the page moves on", async () => {
  // Loads with both sources failing.
  const failed = load({
    // The main source refuses.
    "api.github.com": () => new Response("", { status: 403 }),
    // The backup does not have the file.
    "raw.githubusercontent.com": () => new Response("", { status: 404 }),
  });
  // Loading must fail and say that the report is unavailable.
  await assert.rejects(failed.result, /unavailable/);
  // Makes a switch that stands for the visitor leaving the page.
  const page = new AbortController();
  // Starts loading again.
  const left = load(
    // Lists the replies for this case.
    {
      // The main source is asked.
      "api.github.com": () => {
        // The visitor leaves the page at that moment.
        page.abort();
        // The request fails because it was stopped.
        throw new Error("aborted");
      },
    },
    // Ties the loading to that switch.
    page.signal,
  );
  // Loading must fail because it was stopped.
  await assert.rejects(left.result, /aborted/);
  // The backup must not have been asked.
  assert.equal(left.calls.length, 1);
});

// Checks that the feed addresses on the site lead to the published files.
test("the feed address of the site follows the published feed", async () => {
  // Reads the site's list of forwarded addresses.
  const redirects = await readFile(new URL("../public/_redirects", import.meta.url), "utf8");
  // Goes through the status report and the news feed.
  for (const name of ["status.json", "feed.xml"])
    // Each must be in the list.
    assert.match(
      // Looks through the text of that list.
      redirects,
      // The address must forward visitors, for now rather than permanently, to the same file in the published copy on GitHub.
      new RegExp(`^/${name} https://raw\\.githubusercontent\\.com/furriesph/status\\.furries\\.ph/status-data/${name} 302$`, "m"),
    );
});
