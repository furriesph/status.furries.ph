// This tiny program tells an automatic job whether the service status needs checking again.
// The GitHub backup job can run it on the last published result and read the "due" answer it prints.

// Brings in the tool for reading a file.
import { readFileSync } from "node:fs";
// Brings in the shared rule about how old is too old.
import { collectionDue } from "./collection-age.mjs";

// Starts with no published result.
let published = "";
// Tries to read one.
try {
  // Reads the file named when the program was started.
  published = readFileSync(process.argv[2], "utf8");
// If there is no such file, carries on with nothing, which counts as needing a check.
} catch {
  // No published result yet.
}
// Prints "due=true" or "due=false".
console.log(`due=${collectionDue(published)}`);
