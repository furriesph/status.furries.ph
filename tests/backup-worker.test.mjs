import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, verify } from "node:crypto";
import { readFile } from "node:fs/promises";
import worker, { startWhenDue } from "../backup-worker/index.mjs";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const env = {
  GITHUB_APP_ID: "123",
  GITHUB_APP_INSTALLATION_ID: "456",
  GITHUB_APP_PRIVATE_KEY: privateKey.export({ type: "pkcs8", format: "pem" }),
};
const NOW = Date.parse("2026-12-31T12:00:00Z");
const aged = (minutes) => () =>
  Response.json({ generatedAt: new Date(NOW - minutes * 60_000).toISOString() });
const refused = (status) => () => new Response(null, { status });

// Answers in place of GitHub and records what the Worker asks for.
function github(t, answers = {}) {
  const calls = [];
  t.mock.method(console, "log", () => {});
  t.mock.method(console, "warn", () => {});
  t.mock.method(globalThis, "fetch", async (address, init) => {
    const url = new URL(address);
    const name = url.pathname.endsWith("/access_tokens")
      ? "token"
      : url.pathname.endsWith("/dispatches")
        ? "start"
        : url.hostname === "raw.githubusercontent.com"
          ? "copy"
          : "published";
    calls.push({ name, url: url.href, init });
    return (
      answers[name] ??
      { token: () => Response.json({ token: "short-lived" }, { status: 201 }), start: refused(204) }[name]
    )();
  });
  return calls;
}
const names = (calls) => calls.map(({ name }) => name);

test("a current result starts nothing", async (t) => {
  const calls = github(t, { published: aged(11) });
  assert.equal(await startWhenDue(env, NOW), false);
  assert.deepEqual(names(calls), ["token", "published"]);
});

test("an old result starts the collector and never asks the platform API", async (t) => {
  const calls = github(t, { published: aged(15) });
  assert.equal(await startWhenDue(env, NOW), true);
  assert.deepEqual(names(calls), ["token", "published", "start"]);
  const { url, init } = calls.at(-1);
  assert.equal(url, "https://api.github.com/repos/furriesph/status.furries.ph/actions/workflows/monitor.yml/dispatches");
  assert.equal(init.method, "POST");
  assert.equal(init.headers.Authorization, "Bearer short-lived");
  assert.deepEqual(JSON.parse(init.body), { ref: "main" });
  for (const call of calls) assert.match(new URL(call.url).hostname, /^(?:api\.github\.com|raw\.githubusercontent\.com)$/);
});

test("the sign-in to GitHub is signed with the app key and expires soon", async (t) => {
  const calls = github(t, { published: aged(1) });
  await startWhenDue(env, NOW);
  assert.equal(calls[0].url, "https://api.github.com/app/installations/456/access_tokens");
  const [head, claims, signature] = calls[0].init.headers.Authorization.replace("Bearer ", "").split(".");
  assert.ok(verify("RSA-SHA256", Buffer.from(`${head}.${claims}`), publicKey, Buffer.from(signature, "base64url")));
  assert.deepEqual(JSON.parse(Buffer.from(claims, "base64url")), { iss: "123", iat: NOW / 1000 - 60, exp: NOW / 1000 + 300 });
});

test("the public copy decides when GitHub does not serve the file", async (t) => {
  const calls = github(t, { published: refused(403), copy: aged(3) });
  assert.equal(await startWhenDue(env, NOW), false);
  assert.deepEqual(names(calls), ["token", "published", "copy"]);
  assert.equal(calls[2].init.headers.Authorization, undefined);
});

test("an unreadable result starts the collector", async (t) => {
  const offline = () => Promise.reject(new TypeError("offline"));
  const calls = github(t, { published: offline, copy: refused(404) });
  assert.equal(await startWhenDue(env, NOW), true);
  assert.equal(names(calls).at(-1), "start");
});

test("a refused sign-in, a refused start and a wrong key fail the run", async (t) => {
  await t.test("sign-in", async (t) => {
    github(t, { token: refused(401) });
    await assert.rejects(worker.scheduled({}, env), /app sign-in: HTTP 401/);
  });
  await t.test("start", async (t) => {
    github(t, { published: refused(500), copy: refused(500), start: refused(403) });
    await assert.rejects(worker.scheduled({}, env), /did not start the collector: HTTP 403/);
  });
  await t.test("key", async (t) => {
    const calls = github(t);
    await assert.rejects(startWhenDue({ ...env, GITHUB_APP_PRIVATE_KEY: "" }, NOW), /PKCS#8/);
    assert.deepEqual(calls, []);
  });
});

test("the Worker looks every five minutes, has no public address and holds no value", async () => {
  const config = await readFile(new URL("../backup-worker/wrangler.jsonc", import.meta.url), "utf8");
  assert.match(config, /"crons": \["\*\/5 \* \* \* \*"\]/);
  assert.match(config, /"workers_dev": false/);
  assert.match(config, /"preview_urls": false/);
  assert.doesNotMatch(config, /"(?:routes?|vars|services)"/);
  assert.equal(worker.fetch, undefined);
});
