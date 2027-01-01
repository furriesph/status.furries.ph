// Automatic tests for the backup timer that restarts status checks when the latest results are too old.
// The backup is a small program on Cloudflare that asks GitHub to run the collecting job for status.furries.ph. These tests use a stand-in for GitHub, so nothing real is started.

// Brings in Node's built-in test runner.
import test from "node:test";
// Brings in the tool that fails a test when a result is wrong.
import assert from "node:assert/strict";
// Brings in tools that make a pair of digital keys and check a digital signature.
import { generateKeyPairSync, verify } from "node:crypto";
// Brings in the tool that reads files.
import { readFile } from "node:fs/promises";
// Brings in the backup program and its main step, which are being tested.
import worker, { startWhenDue } from "../backup-worker/index.mjs";

// Makes a throwaway pair of keys for these tests: one signs, the other checks the signature.
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
// Made-up settings for the backup program.
const env = {
  // A made-up number for the GitHub app it signs in as.
  GITHUB_APP_ID: "123",
  // A made-up number for that app's installation.
  GITHUB_APP_INSTALLATION_ID: "456",
  // The throwaway signing key, written in the usual text form.
  GITHUB_APP_PRIVATE_KEY: privateKey.export({ type: "pkcs8", format: "pem" }),
};
// A fixed "now" for the tests, so that results never depend on the real clock.
const NOW = Date.parse("2026-12-31T12:00:00Z");
// Makes a pretend answer whose results are a chosen number of minutes old.
const aged = (minutes) => () =>
  // Fills in the time those results were made.
  Response.json({ generatedAt: new Date(NOW - minutes * 60_000).toISOString() });
// Makes a pretend empty answer with a chosen result number.
const refused = (status) => () => new Response(null, { status });

// Answers in place of GitHub and records what the Worker asks for.
// Stands in for GitHub during a test and keeps a list of every request.
function github(t, answers = {}) {
  // Starts with an empty list.
  const calls = [];
  // Silences ordinary messages during the test.
  t.mock.method(console, "log", () => {});
  // Silences warnings during the test.
  t.mock.method(console, "warn", () => {});
  // Catches every request that would have gone to the internet.
  t.mock.method(globalThis, "fetch", async (address, init) => {
    // Reads the address that was asked for.
    const url = new URL(address);
    // Gives the request a simple name based on its address.
    const name = url.pathname.endsWith("/access_tokens")
      // A request for a short-lived pass is called "token".
      ? "token"
      // Checks for the address that starts a job.
      : url.pathname.endsWith("/dispatches")
        // A request to start the collecting job is called "start".
        ? "start"
        // Checks for GitHub's public file address.
        : url.hostname === "raw.githubusercontent.com"
          // A request for the public copy of the results is called "copy".
          ? "copy"
          // Anything else is the request for the published results.
          : "published";
    // Adds the request to the list.
    calls.push({ name, url: url.href, init });
    // Chooses the pretend answer to give.
    return (
      // Uses the answer set by the test, if there is one.
      answers[name] ??
      // Otherwise signing in works and starting the job works.
      { token: () => Response.json({ token: "short-lived" }, { status: 201 }), start: refused(204) }[name]
    // Gives that answer.
    )();
  });
  // Hands the list to the test.
  return calls;
}
// A helper that lists only the names of the requests, in order.
const names = (calls) => calls.map(({ name }) => name);

// Checks that nothing is started while results are recent.
test("a current result starts nothing", async (t) => {
  // Pretends that the results are 11 minutes old.
  const calls = github(t, { published: aged(11) });
  // The program should report that it started nothing.
  assert.equal(await startWhenDue(env, NOW), false);
  // It should only have signed in and read the results.
  assert.deepEqual(names(calls), ["token", "published"]);
});

// Checks that old results do start the job, and that only GitHub is contacted.
test("an old result starts the collector and never asks the platform API", async (t) => {
  // Pretends that the results are 15 minutes old.
  const calls = github(t, { published: aged(15) });
  // The program should report that it started the job.
  assert.equal(await startWhenDue(env, NOW), true);
  // It should have signed in, read the results and started the job, in that order.
  assert.deepEqual(names(calls), ["token", "published", "start"]);
  // Takes the last request, the one that starts the job.
  const { url, init } = calls.at(-1);
  // It should go to the status site's monitoring job on GitHub.
  assert.equal(url, "https://api.github.com/repos/furriesph/status.furries.ph/actions/workflows/monitor.yml/dispatches");
  // It should be sent as an instruction, not as a simple read.
  assert.equal(init.method, "POST");
  // It should carry the short-lived pass.
  assert.equal(init.headers.Authorization, "Bearer short-lived");
  // It should ask for the main version of the code.
  assert.deepEqual(JSON.parse(init.body), { ref: "main" });
  // Every request should have gone to GitHub's own addresses.
  for (const call of calls) assert.match(new URL(call.url).hostname, /^(?:api\.github\.com|raw\.githubusercontent\.com)$/);
});

// Checks that the program proves who it is properly and only for a short time.
test("the sign-in to GitHub is signed with the app key and expires soon", async (t) => {
  // Pretends that the results are one minute old.
  const calls = github(t, { published: aged(1) });
  // Runs the program.
  await startWhenDue(env, NOW);
  // The first request should ask GitHub for a pass for the right installation.
  assert.equal(calls[0].url, "https://api.github.com/app/installations/456/access_tokens");
  // Splits the signed note it sent into its three parts.
  const [head, claims, signature] = calls[0].init.headers.Authorization.replace("Bearer ", "").split(".");
  // The signature should match the key.
  assert.ok(verify("RSA-SHA256", Buffer.from(`${head}.${claims}`), publicKey, Buffer.from(signature, "base64url")));
  // The note should name the app, start one minute in the past, and run out five minutes from now.
  assert.deepEqual(JSON.parse(Buffer.from(claims, "base64url")), { iss: "123", iat: NOW / 1000 - 60, exp: NOW / 1000 + 300 });
});

// Checks the fallback when GitHub refuses to hand over the results.
test("the public copy decides when GitHub does not serve the file", async (t) => {
  // Pretends that the main request is refused and that the public copy is three minutes old.
  const calls = github(t, { published: refused(403), copy: aged(3) });
  // Nothing should be started, because the copy is recent.
  assert.equal(await startWhenDue(env, NOW), false);
  // It should have tried the main file first and then the copy.
  assert.deepEqual(names(calls), ["token", "published", "copy"]);
  // The public copy should be asked for without sending the pass.
  assert.equal(calls[2].init.headers.Authorization, undefined);
});

// Checks that the job is started when the results cannot be read at all.
test("an unreadable result starts the collector", async (t) => {
  // A pretend answer that acts as if there were no connection.
  const offline = () => Promise.reject(new TypeError("offline"));
  // Pretends that the main request fails and that the copy is missing.
  const calls = github(t, { published: offline, copy: refused(404) });
  // The program should start the job.
  assert.equal(await startWhenDue(env, NOW), true);
  // The last request should be the one that starts it.
  assert.equal(names(calls).at(-1), "start");
});

// Checks that real problems make the run fail loudly, so that they are noticed.
test("a refused sign-in, a refused start and a wrong key fail the run", async (t) => {
  // First case: GitHub refuses the sign-in.
  await t.test("sign-in", async (t) => {
    // Pretends that the sign-in is refused.
    github(t, { token: refused(401) });
    // The timed run should fail and say why.
    await assert.rejects(worker.scheduled({}, env), /app sign-in: HTTP 401/);
  });
  // Second case: GitHub refuses to start the job.
  await t.test("start", async (t) => {
    // Pretends that the results cannot be read and that starting is refused.
    github(t, { published: refused(500), copy: refused(500), start: refused(403) });
    // The timed run should fail and say why.
    await assert.rejects(worker.scheduled({}, env), /did not start the collector: HTTP 403/);
  });
  // Third case: the signing key is missing.
  await t.test("key", async (t) => {
    // Uses the normal pretend answers.
    const calls = github(t);
    // The program should fail and name the kind of key it needs.
    await assert.rejects(startWhenDue({ ...env, GITHUB_APP_PRIVATE_KEY: "" }, NOW), /PKCS#8/);
    // It should not have contacted GitHub at all.
    assert.deepEqual(calls, []);
  });
});

// Checks the program's settings file.
test("the Worker looks every five minutes, has no public address and holds no value", async () => {
  // Reads that file.
  const config = await readFile(new URL("../backup-worker/wrangler.jsonc", import.meta.url), "utf8");
  // It should run every five minutes.
  assert.match(config, /"crons": \["\*\/5 \* \* \* \*"\]/);
  // It should have no public address of Cloudflare's own.
  assert.match(config, /"workers_dev": false/);
  // It should have no public preview addresses either.
  assert.match(config, /"preview_urls": false/);
  // The file should not list any web addresses, stored values or links to other services.
  assert.doesNotMatch(config, /"(?:routes?|vars|services)"/);
  // The program should not answer visitors; it only runs on its timer.
  assert.equal(worker.fetch, undefined);
});
