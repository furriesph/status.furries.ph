import { readFileSync } from "node:fs";
import { collectionDue } from "./collection-age.mjs";

let published = "";
try {
  published = readFileSync(process.argv[2], "utf8");
} catch {
  // No published result yet.
}
console.log(`due=${collectionDue(published)}`);
