import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DUE_AFTER_MINUTES, collectionDue } from "../scripts/collection-age.mjs";

const workflow = await readFile(
  new URL("../.github/workflows/monitor.yml", import.meta.url),
  "utf8",
);

const backup = await readFile(
  new URL("../.github/workflows/monitor-backup.yml", import.meta.url),
  "utf8",
);

// The collector workflow installs no packages, so everything it runs must work
// with Node alone.
async function packagesUsedBy(entry, seen = new Set()) {
  if (seen.has(entry.href)) return [];
  seen.add(entry.href);
  const source = await readFile(entry, "utf8");
  const names = [...source.matchAll(/(?:\bfrom|\bimport\(?)\s*["']([^"']+)["']/g)].map(([, name]) => name);
  const nested = await Promise.all(
    names.map((name) =>
      name.startsWith(".")
        ? packagesUsedBy(new URL(name, entry), seen)
        : name.startsWith("node:")
          ? []
          : [`${name} in ${entry.pathname}`],
    ),
  );
  return nested.flat();
}

test("every step of the collector runs without installed packages", async () => {
  assert.doesNotMatch(workflow, /\b(?:pnpm|npm|npx|yarn) /);
  const commands = [...workflow.matchAll(/run: node (.+)$/gm)].map(([, command]) => command);
  assert.deepEqual(commands, ["scripts/collect-status.mjs", "scripts/validate-status.mjs"]);
  for (const script of commands)
    assert.deepEqual(await packagesUsedBy(new URL(`../${script}`, import.meta.url)), []);
});

test("the collector holds only the credentials it uses", () => {
  const secrets = [...workflow.matchAll(/secrets\.(\w+)/g)].map(([, name]) => name);
  assert.deepEqual(secrets, [
    "STATUS_SUPABASE_URL",
    "STATUS_SUPABASE_SECRET_KEY",
    "STATUS_CLOUDFLARE_API_TOKEN",
    "STATUS_CLOUDFLARE_ACCOUNT_ID",
    "STATUS_CLOUDFLARE_ZONE_ID",
    "STATUS_DISCORD_BOT_TOKEN",
    "STATUS_TELEGRAM_BOT_TOKEN",
  ]);
  assert.match(workflow, /^ {4}environment:\n {6}name: status-monitor\n {6}deployment: false$/m);
});

test("the backup start runs only when the last result is old, missing or unreadable", () => {
  const now = Date.parse("2026-12-25T12:00:00Z");
  const published = (minutes) => JSON.stringify({ generatedAt: new Date(now - minutes * 60_000).toISOString() });
  // Normal operation: every 10 minutes, with some waiting time at GitHub.
  for (const minutes of [0, 5, 10, 12, 13.9, -1]) assert.equal(collectionDue(published(minutes), now), false, `${minutes} minutes`);
  // The backup Worker looks every 5 minutes, so missed looks still leave the page below its 30 minutes.
  for (const minutes of [14, 15, 30, 5000, -60]) assert.equal(collectionDue(published(minutes), now), true, `${minutes} minutes`);
  for (const text of ["", "{", "null", "[]", "{}", '{"generatedAt":null}', '{"generatedAt":"soon"}']) assert.equal(collectionDue(text, now), true, text);
  assert.ok(DUE_AFTER_MINUTES < 15);
});

test("the backup start works from the command line without installed packages", async () => {
  const script = new URL("../scripts/collection-due.mjs", import.meta.url);
  assert.deepEqual(await packagesUsedBy(script), []);
  const folder = await mkdtemp(join(tmpdir(), "status-due-"));
  const run = (name) => execFileSync(process.execPath, [fileURLToPath(script), join(folder, name)], { encoding: "utf8" }).trim();
  try {
    await writeFile(join(folder, "new.json"), JSON.stringify({ generatedAt: new Date().toISOString() }));
    await writeFile(join(folder, "old.json"), JSON.stringify({ generatedAt: "2026-01-01T00:00:00Z" }));
    assert.deepEqual([run("new.json"), run("old.json"), run("none.json")], ["due=false", "due=true", "due=true"]);
  } finally {
    await rm(folder, { recursive: true });
  }
});

test("the backup start does not need the platform API and holds no credential", () => {
  assert.match(backup, /^ {2}schedule:\n {4}- cron: "4,19,34,49 \* \* \* \*"$/m);
  assert.match(backup, /gh workflow run monitor\.yml --repo "\$GITHUB_REPOSITORY" --ref main/);
  assert.match(backup, /if: steps\.last\.outputs\.due == 'true'/);
  assert.match(backup, /^permissions:\n {2}contents: read\n {2}actions: write$/m);
  assert.doesNotMatch(backup, /secrets\.|environment:|furries\.ph|\b(?:pnpm|npm|npx|yarn) /);
  // GitHub switches off workflows with a schedule in a quiet repository. The collector must not be one of them.
  assert.doesNotMatch(workflow, /^ {2}schedule:/m);
  assert.match(workflow, /^ {2}workflow_dispatch:/m);
});

test("data commits do not start a website build", () => {
  assert.match(workflow, /commit -m '\[CF-Pages-Skip\] /);
});
