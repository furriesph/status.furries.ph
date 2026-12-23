import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { loadSnapshot } from "../app/lib/status-feed.ts";

const API = "https://api.github.com/repos/o/r/contents/status.json?ref=status-data";
const RAW = "https://raw.githubusercontent.com/o/r/status-data/status.json";
const snapshot = { schemaVersion: 2, note: "Café" };
const parse = (value) => {
  if (value?.schemaVersion !== 2) throw new Error("invalid");
  return value;
};
const contents = (value) =>
  Response.json({
    encoding: "base64",
    content: Buffer.from(JSON.stringify(value)).toString("base64").replace(/(.{8})/g, "$1\n"),
  });
const load = (answers, signal = new AbortController().signal) => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, accept: init.headers.Accept });
    const host = new URL(url).hostname;
    return answers[host](init);
  };
  return { calls, result: loadSnapshot([API, RAW], parse, signal, fetchImpl, 120_000) };
};

test("the current GitHub response is used alone when it works", async () => {
  const { calls, result } = load({ "api.github.com": () => contents(snapshot) });
  assert.deepEqual(await result, snapshot);
  assert.deepEqual(calls, [{ url: `${API}&v=2`, accept: "application/vnd.github+json" }]);
});

test("the raw copy is read when GitHub limits, fails or cannot return the file", async () => {
  for (const answer of [
    () => new Response("rate limit", { status: 403 }),
    () => new Response("down", { status: 502 }),
    () => Response.json({ encoding: "none", content: "" }),
    () => contents({ schemaVersion: 1 }),
    () => {
      throw new TypeError("network");
    },
  ]) {
    const { calls, result } = load({
      "api.github.com": answer,
      "raw.githubusercontent.com": () => Response.json(snapshot),
    });
    assert.deepEqual(await result, snapshot);
    assert.equal(calls[1].url, `${RAW}?v=2`);
  }
});

test("it fails when both sources fail, and stops when the page moves on", async () => {
  const failed = load({
    "api.github.com": () => new Response("", { status: 403 }),
    "raw.githubusercontent.com": () => new Response("", { status: 404 }),
  });
  await assert.rejects(failed.result, /unavailable/);
  const page = new AbortController();
  const left = load(
    {
      "api.github.com": () => {
        page.abort();
        throw new Error("aborted");
      },
    },
    page.signal,
  );
  await assert.rejects(left.result, /aborted/);
  assert.equal(left.calls.length, 1);
});

test("the feed address of the site follows the published feed", async () => {
  const redirects = await readFile(new URL("../public/_redirects", import.meta.url), "utf8");
  for (const name of ["status.json", "feed.xml"])
    assert.match(
      redirects,
      new RegExp(`^/${name} https://raw\\.githubusercontent\\.com/furriesph/status\\.furries\\.ph/status-data/${name} 302$`, "m"),
    );
});
