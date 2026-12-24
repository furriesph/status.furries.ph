import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

// The normal start comes every 10 minutes, so an older result means that one was missed.
export const DUE_AFTER_MINUTES = 14;

/** True when the last published result is old, missing or unreadable. */
export function collectionDue(published, now = Date.now()) {
  let checkedAt = NaN;
  try {
    checkedAt = Date.parse(JSON.parse(published).generatedAt);
  } catch {
    // An unreadable file needs a new check.
  }
  const minutes = (now - checkedAt) / 60_000;
  return !(minutes > -5 && minutes < DUE_AFTER_MINUTES);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let published = "";
  try {
    published = readFileSync(process.argv[2], "utf8");
  } catch {
    // No published result yet.
  }
  console.log(`due=${collectionDue(published)}`);
}
