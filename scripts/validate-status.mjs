// Checks that the status site's own files are correct: its list of services, its incident reports and its latest results.
// It is a check that runs for status.furries.ph, the page that shows whether Furries PH services are up. It stops with an error if something is wrong.

// Brings in the tool that reads files.
import { readFile } from "node:fs/promises";
// Brings in the three checks shared with the rest of the status tools.
import {
  // Checks the list of services.
  validateServices,
  // Checks the incident reports.
  validateIncidents,
  // Checks the saved results.
  validateSnapshot,
} from "./status-core.mjs";
// Brings in the tool that reads incident reports written as text files.
import { loadIncidentMarkdown } from "./incident-markdown.mjs";
// GitHub's contents API returns no content for a file above 1 MB.
// Sets the size at which to warn: 900,000 bytes, a little under the 1 MB limit described above.
const SNAPSHOT_WARNING_BYTES = 900_000;
// A helper that reads one of the project's files as text.
const readText = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
// A helper that reads a file and turns it into organised data.
const read = async (path) => JSON.parse(await readText(path));
// Reads the list of services and checks it.
const services = validateServices(await read("config/services.json"));
// Checks every incident report.
validateIncidents(
  // Loads the reports from the incidents folder.
  await loadIncidentMarkdown(new URL("../content/incidents/", import.meta.url)),
  // Compares them with the list of services.
  services,
);
// Reads the latest saved results, which the status page shows.
const snapshotText = await readText("public/status.json");
// Checks those results against the list of services.
validateSnapshot(JSON.parse(snapshotText), services);
// Measures how big the results file is.
const snapshotBytes = Buffer.byteLength(snapshotText);
// Checks whether it is above the warning size.
if (snapshotBytes > SNAPSHOT_WARNING_BYTES)
  // If so, prints a warning in the form GitHub shows on its results page. It does not make the check fail.
  console.log(
    // Says how big the file is and suggests shortening its history.
    `::warning::The status snapshot is ${snapshotBytes} bytes. Shorten its history before it reaches 1 MB.`,
  );
// Reports success.
console.log(
  // Says how many services were checked.
  `Validated ${services.length} services, incident configuration and status snapshot.`,
);
