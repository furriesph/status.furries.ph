// Checks the automatic jobs on GitHub that collect the health results shown on status.furries.ph: the main collector, and a backup that starts it when results get old.
// Developers run this test. It reads the job descriptions as text and tries the small helper programs; it is not part of the live site.

// Brings in the tool for writing tests.
import test from "node:test";
// Brings in the tool that stops a test when a result is wrong.
import assert from "node:assert/strict";
// Brings in the tool for running another program.
import { execFileSync } from "node:child_process";
// Brings in tools for making a temporary folder and for reading, deleting and writing files.
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
// Brings in the location of the computer's temporary folder.
import { tmpdir } from "node:os";
// Brings in the tool for joining file locations.
import { join } from "node:path";
// Brings in the tool that turns a file address into a normal file location.
import { fileURLToPath } from "node:url";
// Brings in the age limit, and the rule that decides whether new results are due.
import { DUE_AFTER_MINUTES, collectionDue } from "../scripts/collection-age.mjs";

// Reads the description of the main collector job.
const workflow = await readFile(
  // Says where that file is.
  new URL("../.github/workflows/monitor.yml", import.meta.url),
  // Reads it as text.
  "utf8",
);

// Reads the description of the backup job.
const backup = await readFile(
  // Says where that file is.
  new URL("../.github/workflows/monitor-backup.yml", import.meta.url),
  // Reads it as text.
  "utf8",
);

// The collector workflow installs no packages, so everything it runs must work
// with Node alone.
// A helper that lists every outside package a program needs, including through the files it uses.
async function packagesUsedBy(entry, seen = new Set()) {
  // Skips a file that has already been looked at.
  if (seen.has(entry.href)) return [];
  // Remembers that this file has now been looked at.
  seen.add(entry.href);
  // Reads the file.
  const source = await readFile(entry, "utf8");
  // Finds the name of everything the file brings in.
  const names = [...source.matchAll(/(?:\bfrom|\bimport\(?)\s*["']([^"']+)["']/g)].map(([, name]) => name);
  // Checks all of those names together.
  const nested = await Promise.all(
    // Looks at each name in turn.
    names.map((name) =>
      // Tests whether it is another file of this project.
      name.startsWith(".")
        // If so, looks inside that file as well.
        ? packagesUsedBy(new URL(name, entry), seen)
        // Otherwise, tests whether it is a tool built into Node, the program that runs these scripts.
        : name.startsWith("node:")
          // Built-in tools do not count.
          ? []
          // Anything else is an outside package, so it is listed with the file that uses it.
          : [`${name} in ${entry.pathname}`],
    ),
  );
  // Joins all the findings into one list.
  return nested.flat();
}

// First test: the collector must work without installing anything.
test("every step of the collector runs without installed packages", async () => {
  // Checks that the job never uses a package installer.
  assert.doesNotMatch(workflow, /\b(?:pnpm|npm|npx|yarn) /);
  // Finds the programs the job runs.
  const commands = [...workflow.matchAll(/run: node (.+)$/gm)].map(([, command]) => command);
  // Checks that these are the collector and then the results checker, and nothing else.
  assert.deepEqual(commands, ["scripts/collect-status.mjs", "scripts/validate-status.mjs"]);
  // Goes through both programs.
  for (const script of commands)
    // Checks that neither one needs an outside package.
    assert.deepEqual(await packagesUsedBy(new URL(`../${script}`, import.meta.url)), []);
});

// Second test: the job may use only the secret keys it needs.
test("the collector holds only the credentials it uses", () => {
  // Lists the names of the secrets the job asks for.
  const secrets = [...workflow.matchAll(/secrets\.(\w+)/g)].map(([, name]) => name);
  // Checks that they are exactly the ones below, in this order.
  assert.deepEqual(secrets, [
    // The address of the database.
    "STATUS_SUPABASE_URL",
    // The key for reading the database's health.
    "STATUS_SUPABASE_SECRET_KEY",
    // The key for Cloudflare, which hosts the sites and the backend.
    "STATUS_CLOUDFLARE_API_TOKEN",
    // The Cloudflare account to look at.
    "STATUS_CLOUDFLARE_ACCOUNT_ID",
    // The Cloudflare web domain to look at.
    "STATUS_CLOUDFLARE_ZONE_ID",
    // The key of the Discord bot.
    "STATUS_DISCORD_BOT_TOKEN",
    // The key of the Telegram bot.
    "STATUS_TELEGRAM_BOT_TOKEN",
  ]);
  // Checks that the job uses the protected "status-monitor" settings and is not recorded as a website release.
  assert.match(workflow, /^ {4}environment:\n {6}name: status-monitor\n {6}deployment: false$/m);
});

// Third test: the backup starts the collector only when the last results are old, missing or unreadable.
test("the backup start runs only when the last result is old, missing or unreadable", () => {
  // Fixes the "current time", so the test gives the same result every day.
  const now = Date.parse("2026-12-25T12:00:00Z");
  // A helper that makes a results file from a given number of minutes ago.
  const published = (minutes) => JSON.stringify({ generatedAt: new Date(now - minutes * 60_000).toISOString() });
  // Normal operation: every 10 minutes, with some waiting time at GitHub.
  // Results up to 13.9 minutes old, or one minute ahead of the clock, are fresh enough, so nothing starts.
  for (const minutes of [0, 5, 10, 12, 13.9, -1]) assert.equal(collectionDue(published(minutes), now), false, `${minutes} minutes`);
  // The backup Worker looks every 5 minutes, so missed looks still leave the page below its 30 minutes.
  // Results from 14 minutes old, or an hour in the future, mean that a new collection is due.
  for (const minutes of [14, 15, 30, 5000, -60]) assert.equal(collectionDue(published(minutes), now), true, `${minutes} minutes`);
  // Empty, broken or incomplete results also mean that a new collection is due.
  for (const text of ["", "{", "null", "[]", "{}", '{"generatedAt":null}', '{"generatedAt":"soon"}']) assert.equal(collectionDue(text, now), true, text);
  // Checks that the age limit is below 15 minutes.
  assert.ok(DUE_AFTER_MINUTES < 15);
});

// Fourth test: the backup's helper program works when run by itself.
test("the backup start works from the command line without installed packages", async () => {
  // Finds that program.
  const script = new URL("../scripts/collection-due.mjs", import.meta.url);
  // Checks that it needs no outside packages.
  assert.deepEqual(await packagesUsedBy(script), []);
  // Makes a temporary folder.
  const folder = await mkdtemp(join(tmpdir(), "status-due-"));
  // A helper that runs the program on a file in that folder and reads its answer.
  const run = (name) => execFileSync(process.execPath, [fileURLToPath(script), join(folder, name)], { encoding: "utf8" }).trim();
  // Begins the trial, making sure the folder is removed afterwards.
  try {
    // Writes a results file made just now.
    await writeFile(join(folder, "new.json"), JSON.stringify({ generatedAt: new Date().toISOString() }));
    // Writes a results file from long ago.
    await writeFile(join(folder, "old.json"), JSON.stringify({ generatedAt: "2026-01-01T00:00:00Z" }));
    // Checks the answers: not due for new results, due for old ones, and due when there is no file.
    assert.deepEqual([run("new.json"), run("old.json"), run("none.json")], ["due=false", "due=true", "due=true"]);
  // Runs whether the trial worked or not.
  } finally {
    // Deletes the temporary folder.
    await rm(folder, { recursive: true });
  }
});

// Fifth test: the backup must keep working even if Furries PH's own backend is down, and it must hold no secret keys.
test("the backup start does not need the platform API and holds no credential", () => {
  // Checks that the backup runs four times an hour, at 4, 19, 34 and 49 minutes past.
  assert.match(backup, /^ {2}schedule:\n {4}- cron: "4,19,34,49 \* \* \* \*"$/m);
  // Checks that it starts the main collector job.
  assert.match(backup, /gh workflow run monitor\.yml --repo "\$GITHUB_REPOSITORY" --ref main/);
  // Checks that it does so only when results are due.
  assert.match(backup, /if: steps\.last\.outputs\.due == 'true'/);
  // Checks that it may only read the files and start jobs, nothing more.
  assert.match(backup, /^permissions:\n {2}contents: read\n {2}actions: write$/m);
  // Checks that it uses no secrets, no furries.ph address and no package installer.
  assert.doesNotMatch(backup, /secrets\.|environment:|furries\.ph|\b(?:pnpm|npm|npx|yarn) /);
  // GitHub switches off workflows with a schedule in a quiet repository. The collector must not be one of them.
  // Checks that the main collector has no timetable of its own.
  assert.doesNotMatch(workflow, /^ {2}schedule:/m);
  // Checks that the main collector can be started by hand or by another job.
  assert.match(workflow, /^ {2}workflow_dispatch:/m);
});

// Sixth test: saving new results must not rebuild the website.
test("data commits do not start a website build", () => {
  // Checks that the saved change carries the mark that tells Cloudflare to skip a build.
  assert.match(workflow, /commit -m '\[CF-Pages-Skip\] /);
});
