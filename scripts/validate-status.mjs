import { readFile } from "node:fs/promises";
import {
  validateServices,
  validateIncidents,
  validateSnapshot,
} from "./status-core.mjs";
import { loadIncidentMarkdown } from "./incident-markdown.mjs";
// GitHub's contents API returns no content for a file above 1 MB.
const SNAPSHOT_WARNING_BYTES = 900_000;
const readText = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const read = async (path) => JSON.parse(await readText(path));
const services = validateServices(await read("config/services.json"));
validateIncidents(
  await loadIncidentMarkdown(new URL("../content/incidents/", import.meta.url)),
  services,
);
const snapshotText = await readText("public/status.json");
validateSnapshot(JSON.parse(snapshotText), services);
const snapshotBytes = Buffer.byteLength(snapshotText);
if (snapshotBytes > SNAPSHOT_WARNING_BYTES)
  console.log(
    `::warning::The status snapshot is ${snapshotBytes} bytes. Shorten its history before it reaches 1 MB.`,
  );
console.log(
  `Validated ${services.length} services, incident configuration and status snapshot.`,
);
