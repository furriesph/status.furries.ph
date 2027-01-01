// This is the program that checks every Furries PH service and writes the results shown on status.furries.ph.
// It combines the automatic checks with incident notes written by staff and incidents reported by outside providers, then saves a data file and a news feed.

// Brings in the tools for reading, writing, renaming, opening and deleting files and for making folders.
import { readFile, writeFile, rename, open, unlink, mkdir } from "node:fs/promises";
// Brings in the tool that turns a file address into a normal path.
import { fileURLToPath } from "node:url";
// Brings in the main status tools:
import {
  // one that checks the list of services is valid,
  validateServices,
  // one that checks incidents are valid,
  validateIncidents,
  // one that checks the final result is valid,
  validateSnapshot,
  // one that fits older results to the current list of services,
  reconcilePrevious,
  // one that runs all the checks,
  collect,
  // one that decides how much history to keep,
  retainHistory,
  // and one that writes the news feed.
  renderFeed,
} from "./status-core.mjs";
// Brings in the tool that reads incident notes written by staff.
import { loadIncidentMarkdown } from "./incident-markdown.mjs";
// Brings in the tool that updates incidents reported by outside providers.
import { reconcileProviderIncidents } from "./probes/provider.mjs";
// Finds the project's main folder.
const root = new URL("../", import.meta.url);
// A helper that reads a data file from the project.
const read = async (path) =>
  // Opens the file and turns its text into usable data.
  JSON.parse(await readFile(new URL(path, root), "utf8"));
// Loads the list of services to check, and makes sure it is valid.
const services = validateServices(await read("config/services.json"));
// Loads the incident notes written by staff,
const operatorIncidents = await loadIncidentMarkdown(
  // from the folder where they are kept.
  new URL("content/incidents/", root),
);
// Loads the last published result.
const previous = await read("public/status.json");
// Fits its history to the current list of services.
const previousHistory = reconcilePrevious(previous, services);
// Starts with no extra health signals.
let signals = [];
// Checks whether a file of extra health signals was given.
if (process.env.STATUS_HEALTH_SIGNALS_FILE) {
  // Tries to use it.
  try {
    // Reads the file,
    const content = await readFile(
      // from the place given in the settings,
      process.env.STATUS_HEALTH_SIGNALS_FILE,
      // as ordinary text.
      "utf8",
    );
    // Refuses a file of more than a million characters.
    if (content.length > 1_000_000) throw new Error("Oversized signals");
    // Turns the text into usable data.
    const parsed = JSON.parse(content);
    // Refuses it if it is not a list.
    if (!Array.isArray(parsed)) throw new Error("Invalid signals");
    // Keeps the signals.
    signals = parsed;
  // If the file could not be used, carries on without it.
  } catch {
    // Warns whoever is running it,
    console.warn(
      // saying that some monitoring will be less complete.
      "Service health signals could not be loaded; affected monitoring will be degraded.",
    );
  }
}
// Uses this computer's settings for the checks.
let collectorEnv = process.env;
// Checks whether a developer asked to use their own Cloudflare sign-in.
if (process.env.LOCAL_CLOUDFLARE_AUTH === "wrangler") {
  // Tries to use it.
  try {
    // Loads the helper only when it is needed,
    const { resolveCloudflareLocalAuth } = await import(
      // from the file beside this one.
      "./cloudflare-local-auth.mjs"
    );
    // Gets the settings with the developer's token added.
    collectorEnv = await resolveCloudflareLocalAuth();
  // If that failed, the steps below run.
  } catch {
    // Carries on without any Cloudflare token.
    collectorEnv = { ...process.env, CLOUDFLARE_API_TOKEN: "" };
    // Warns whoever is running it,
    console.warn(
      // saying that the other checks still go ahead.
      "Local Cloudflare authentication unavailable; other checks continue.",
    );
  }
}
// Fixes one moment as the time of this whole check.
const now = new Date();
// Will collect incident updates from outside providers.
const providerIncidentSyncs = [];
// Runs the checks on all the services.
const observations = await collect(services, {
  // Passes in the extra health signals.
  signals,
  // Passes in the settings.
  env: collectorEnv,
  // Uses the same time for every check.
  now: () => now,
  // Passes in the last results.
  previousObservations: previous.observations,
  // Keeps any provider incidents found along the way.
  onProviderIncidents: (sync) => providerIncidentSyncs.push(sync),
});
// Lists the IDs of incidents that staff wrote themselves.
const manualIds = new Set(operatorIncidents.map((incident) => incident.id));
// Works out the current provider incidents,
const providerIncidents = reconcileProviderIncidents(
  // starting from those already published,
  previous.incidents ?? [],
  // and applying the updates just collected,
  providerIncidentSyncs,
  // as of now.
  now.toISOString(),
);
// Puts all the incidents together and checks that they are valid.
const incidents = validateIncidents(
  [
    // Includes the incidents written by staff.
    ...operatorIncidents,
    // Adds provider incidents, unless staff already wrote one with the same ID. The staff version wins.
    ...providerIncidents.filter((incident) => !manualIds.has(incident.id)),
  ],
  // Checks them against the list of services.
  services,
  // Checks them against the current time.
  now.valueOf(),
);
// Builds the final result and checks that it is valid.
const snapshot = validateSnapshot(
  {
    // Marks which version of the data format this is.
    schemaVersion: 2,
    // Records when it was made.
    generatedAt: now.toISOString(),
    // Includes the results of the checks.
    observations,
    // Includes the history,
    history: retainHistory(
      // starting from what was already there,
      previousHistory,
      // adding the new results,
      observations,
      // as of now,
      now.valueOf(),
      // and comparing with the last results.
      previous.observations,
    ),
    // Includes the incidents.
    incidents,
  },
  // Checks it against the list of services.
  services,
);
// Serialize publication across an interactive collector and the local watcher.
// The lock prevents two processes from reusing the same atomic replacement path.
// The place of a lock file, a marker that shows someone is already publishing.
const lockPath = fileURLToPath(new URL("output/collector.publish.lock", root));
// Makes sure its folder exists.
await mkdir(new URL("output/", root), { recursive: true });
// Will hold the lock.
let lock;
// Tries to take the lock.
try {
  // Creates the marker, which fails if it is already there.
  lock = await open(lockPath, "wx");
// If that failed, the steps below run.
} catch (error) {
  // Checks whether it failed because another collector is publishing.
  if (error?.code === "EEXIST") {
    // Says that this run is skipped.
    console.log("Another collector is publishing; this collection was skipped.");
    // Stops without counting as a failure.
    process.exit(0);
  }
  // Reports any other problem.
  throw error;
}
// Publishes the files, making sure that the lock is removed afterwards.
try {
  // Atomic replacement avoids publishing partially written JSON.
  // Goes through the two files to write.
  for (const [path, content] of [
    // The status data read by the website.
    ["public/status.json", JSON.stringify(snapshot) + "\n"],
    // The news feed of incidents.
    ["public/feed.xml", renderFeed(incidents)],
  // Writes each file in the same safe way.
  ]) {
    // Works out where the file goes.
    const destination = fileURLToPath(new URL(path, root));
    // Writes it under a temporary name first.
    await writeFile(`${destination}.tmp`, content);
    // Then swaps it into place in one step, so that readers never see half a file.
    await rename(`${destination}.tmp`, destination);
  }
// Whether or not it worked, the steps below run.
} finally {
  // Lets go of the lock.
  await lock.close();
  // Deletes the marker, ignoring any problem doing so.
  await unlink(lockPath).catch(() => {});
}
// Tells whoever is running it that the work is finished,
console.log(
  // with the number of results and the time.
  `Collected ${observations.length} observations at ${snapshot.generatedAt}.`,
);
