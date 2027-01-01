// This reads the incident notes that staff write as simple text files and turns them into data for status.furries.ph.
// Each file begins with a block of details, such as the title and affected services, followed by dated updates. Mistakes are reported clearly so that a badly written notice is not published.

// Brings in the tools for listing a folder and reading files.
import { readdir, readFile } from "node:fs/promises";
// Brings in the tool that turns a file address into a normal path.
import { fileURLToPath } from "node:url";

// The file endings that count as written notes. All are forms of Markdown, a simple way of formatting text.
export const MARKDOWN_EXTENSIONS = new Set([
  // The most common ending.
  ".md",
  // The long form of the ending.
  ".markdown",
  // A less common ending.
  ".mdown",
  // A less common ending.
  ".mkd",
  // A less common ending.
  ".mkdn",
  // A less common ending.
  ".mdwn",
  // A less common ending.
  ".mdtxt",
  // A less common ending.
  ".mdtext",
  // A plain text ending.
  ".text",
  // Markdown that may contain page components.
  ".mdx",
  // Markdown used with the R data tool.
  ".rmd",
]);

// A helper that stops the work with a clear message.
const fail = (message) => {
  // Every message begins by saying that the incident note is not valid.
  throw new Error(`Invalid incident Markdown: ${message}`);
};

// Reads the block of details at the top of a note. It returns the details and the text that follows.
function parseFrontMatter(source) {
  // Removes a hidden mark that some editors add at the start, and makes line endings the same on every computer.
  const normalized = source.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  // The note must begin with a line of three dashes.
  if (!normalized.startsWith("---\n")) fail("front matter is required");
  // Finds the line of three dashes that ends the block.
  const end = normalized.indexOf("\n---\n", 4);
  // Stops if there is no such line.
  if (end < 0) fail("front matter must end with ---");
  // Starts with no details.
  const fields = {};
  // Goes through the lines of the block.
  for (const line of normalized.slice(4, end).split("\n")) {
    // Skips empty lines.
    if (!line.trim()) continue;
    // Finds the colon between a detail's name and its value.
    const separator = line.indexOf(":");
    // Stops if there is no colon or no name before it.
    if (separator < 1) fail("front matter fields must use key: value");
    // Takes the name.
    const key = line.slice(0, separator).trim();
    // Takes the value.
    const value = line.slice(separator + 1).trim();
    // Checks for a badly formed name, an empty value or a name used twice.
    if (!/^[a-zA-Z][a-zA-Z0-9]*$/.test(key) || !value || fields[key])
      // Stops if any of those is found.
      fail("front matter contains an invalid or duplicate field");
    // Keeps the detail.
    fields[key] = value;
  }
  // Returns the details and the rest of the text.
  return { fields, body: normalized.slice(end + 5).trim() };
}

// Reads the list of dated updates from the text of a note.
function parseUpdates(body) {
  // Looks for a heading called "Updates".
  const heading = /^##\s+updates\s*$/im.exec(body);
  // Stops if there is none.
  if (!heading) fail("an Updates heading is required");
  // Takes everything after that heading.
  const section = body.slice(heading.index + heading[0].length).trim();
  // Finds each smaller heading that is an exact date and time in universal time.
  const matches = [...section.matchAll(/^###\s+(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z)\s*$/gm)];
  // Stops if there are no updates.
  if (!matches.length) fail("each update needs a level-three UTC timestamp heading");
  // Goes through each update.
  const updates = matches.map((match, index) => {
    // Takes its date and time.
    const at = match[1];
    // Finds where the next update starts, or the end of the text.
    const next = matches[index + 1]?.index ?? section.length;
    // Takes the words in between,
    const message = section
      // from just after the heading to the next one,
      .slice(match.index + match[0].length, next)
      // removes hidden remarks,
      .replace(/<!--[\s\S]*?-->/g, "")
      // and trims empty space.
      .trim();
    // Stops if an update has no words.
    if (!message) fail("each update needs Markdown content");
    // Keeps the time and the message.
    return { at, message };
  });
  // Returns all the updates.
  return updates;
}

// Turns the text of one incident note into data. It is given the file's text and returns the finished incident.
export function parseIncidentMarkdown(source) {
  // Splits the note into its details and its main text.
  const { fields, body } = parseFrontMatter(source);
  // Lists the only details that a note may have.
  const allowed = new Set([
    // The incident's ID.
    "id",
    // Its title.
    "title",
    // Its current status.
    "status",
    // How serious it is.
    "impact",
    // The services it affects.
    "serviceIds",
    // When it started.
    "startedAt",
    // When it was fixed.
    "resolvedAt",
    // When it is due to end.
    "endsAt",
  ]);
  // Checks for any detail not on that list.
  if (Object.keys(fields).some((key) => !allowed.has(key)))
    // Stops if there is one, which catches spelling mistakes.
    fail("front matter contains an unsupported field");
  // Goes through the details that must always be there.
  for (const key of ["id", "title", "status", "impact", "serviceIds", "startedAt"])
    // Stops if one is missing.
    if (!fields[key]) fail(`${key} is required`);
  // Takes the affected services,
  const serviceIds = fields.serviceIds
    // splits them at each comma,
    .split(",")
    // trims the spaces,
    .map((id) => id.trim())
    // and drops empty ones.
    .filter(Boolean);
  // Stops if no service is left.
  if (!serviceIds.length) fail("serviceIds must list at least one ID");
  // Returns the incident.
  return {
    // Its ID.
    id: fields.id,
    // Its title.
    title: fields.title,
    // Its status.
    status: fields.status,
    // How serious it is.
    impact: fields.impact,
    // The services it affects.
    serviceIds,
    // When it started.
    startedAt: fields.startedAt,
    // When it was fixed, only if that was given.
    ...(fields.resolvedAt ? { resolvedAt: fields.resolvedAt } : {}),
    // When it is due to end, only if that was given.
    ...(fields.endsAt ? { endsAt: fields.endsAt } : {}),
    // Its dated updates.
    updates: parseUpdates(body),
  };
}

// Loads every incident note in a folder. The status collector uses this.
export async function loadIncidentMarkdown(directoryUrl) {
  // Will hold the folder's contents.
  let entries;
  // Tries to list the folder.
  try {
    // Gets the names, and whether each one is a file.
    entries = await readdir(fileURLToPath(directoryUrl), { withFileTypes: true });
  // If that failed, the steps below run.
  } catch (error) {
    // If the folder does not exist, there are simply no incidents.
    if (error?.code === "ENOENT") return [];
    // Reports any other problem.
    throw error;
  }
  // Picks out the files to read:
  const files = entries
    // only real files with one of the endings listed above,
    .filter((entry) => entry.isFile() && MARKDOWN_EXTENSIONS.has(extension(entry.name)))
    // taking just their names,
    .map((entry) => entry.name)
    // in alphabetical order.
    .sort((a, b) => a.localeCompare(b));
  // Reads them all at the same time.
  return Promise.all(
    // For each file,
    files.map(async (name) => {
      // tries to read it.
      try {
        // Opens the file and turns it into an incident.
        return parseIncidentMarkdown(await readFile(new URL(name, directoryUrl), "utf8"));
      // If the note is not valid, the next line runs.
      } catch (error) {
        // Stops and names the file, so that staff know which one to fix.
        throw new Error(`Incident file ${name}: ${error.message}`);
      }
    }),
  );
}

// A helper that finds a file name's ending.
function extension(name) {
  // Takes the last dot and what follows, ignoring capital letters.
  const match = /\.[^.]+$/.exec(name.toLowerCase());
  // Returns the ending, or nothing if there is none.
  return match?.[0] ?? "";
}
