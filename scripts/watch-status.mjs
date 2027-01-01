// Keeps checking the Furries PH services over and over on a developer's computer, so that a local copy of the status page stays fresh.
// The live status.furries.ph does not use this; its results are collected by a separate scheduled job.

// Local live monitoring. Production collection remains the independent CI workflow.
// Brings in the tool that starts another program.
import { spawn } from "node:child_process";
// Brings in tools that copy, look for and rename files.
import { copyFile, access, rename } from "node:fs/promises";
// Brings in a tool that turns a file address into an ordinary path.
import { fileURLToPath } from "node:url";
// Finds the project's main folder.
const root = fileURLToPath(new URL("../", import.meta.url));
// Reads how long to wait between checks.
const configuredInterval = Number.parseInt(
  // Uses the developer's own setting in seconds, or 600 seconds (ten minutes) if there is none.
  process.env.STATUS_MONITOR_INTERVAL_SECONDS ?? "600",
  // Reads it as an ordinary whole number.
  10,
);
// Checks that the setting really was a number.
const intervalSeconds = Number.isFinite(configuredInterval)
  // Keeps the wait between five minutes and one hour.
  ? Math.min(3600, Math.max(300, configuredInterval))
  // Falls back to ten minutes if the setting made no sense.
  : 600;
// Remembers whether the developer has asked it to stop.
let stopped = false,
  // Remembers the check that is running now.
  child;
// Listens for the two usual ways of asking a program to stop, such as pressing Ctrl and C.
for (const name of ["SIGINT", "SIGTERM"])
  // Runs when one of them arrives.
  process.on(name, () => {
    // Notes that it should stop.
    stopped = true;
    // Also stops the check that is running, if there is one.
    child?.kill();
  });
// Repeats until asked to stop.
while (!stopped) {
  // Runs one check and waits for its result.
  const exit = await new Promise((resolve) => {
    // Starts the collecting program as a separate program.
    child = spawn(
      // Uses the same Node program that is running this file.
      process.execPath,
      // Lists what to pass to it.
      [
        // Loads private monitoring settings from a local file, if it exists.
        "--env-file-if-exists=.env.monitor.local",
        // Loads private Cloudflare settings from a local file, if it exists.
        "--env-file-if-exists=.env.cloudflare.local",
        // Names the script that collects the results.
        "scripts/collect-status.mjs",
      ],
      // Runs it in the project folder, shows its messages here, and opens no extra window on Windows.
      { cwd: root, stdio: "inherit", windowsHide: true },
    );
    // If it cannot start at all, counts that as a failure.
    child.once("error", () => resolve(1));
    // When it ends, passes on its result number.
    child.once("exit", resolve);
  });
  // Zero means that the check worked.
  if (exit === 0) {
    // Tries to update the preview copy of the site as well.
    try {
      // Checks that a preview copy has been built.
      await access(new URL("../build/client/index.html", import.meta.url));
      // Updates both the results file and the news feed.
      for (const name of ["status.json", "feed.xml"]) {
        // Works out where the file goes in the preview copy.
        const target = new URL(`../build/client/${name}`, import.meta.url);
        // Copies the new file there under a temporary name.
        await copyFile(
          // Copies from the public folder.
          new URL(`../public/${name}`, import.meta.url),
          // Copies to the temporary name.
          new URL(`${target.href}.tmp`),
        );
        // Swaps the new file into place in one go, so that nobody reads a half-written file.
        await rename(new URL(`${target.href}.tmp`), target);
      }
    // Carries on quietly if there is no preview copy.
    } catch {
      /* Development reads public directly; a preview build is optional. */
    }
  // If the check did not work, reports it.
  } else
    // Prints an error message.
    console.error(
      // Says that the last good results are kept and will be shown as out of date in time.
      "Collection failed; last observation retained and freshness will expire.",
    );
  // Waits for the chosen time, but stops waiting at once if asked to stop.
  for (let seconds = 0; seconds < intervalSeconds && !stopped; seconds++)
    // Waits one second at a time.
    await new Promise((resolve) => setTimeout(resolve, 1000));
}
