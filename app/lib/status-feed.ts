// Downloads the published status report that the status page shows.
// It tries several places in turn, so the page still works when one of them is slow, busy or broken.

// Reads the published snapshot. No build-time environment access, so the node
// test runner can import it directly.
// Gives each place at most 8 seconds to answer.
const SOURCE_TIMEOUT_MS = 8_000;
// Refuses reports longer than 30 million characters.
const MAX_LENGTH = 30_000_000;

// Unpacks the report from the special wrapping that GitHub, the site that stores it, puts around files.
function decodeGitHubContents(value: unknown): string {
  // Checks that the answer has the expected form.
  if (
    // Refuses an empty answer.
    !value ||
    // Refuses an answer that is not a set of named values.
    typeof value !== "object" ||
    // Refuses it if it does not say how the file was packed.
    !("encoding" in value) ||
    // Refuses it if there is no file content.
    !("content" in value) ||
    // Refuses any packing other than base64, a way of writing files as plain letters.
    value.encoding !== "base64" ||
    // Refuses content that is not text.
    typeof value.content !== "string"
  )
    // Stops with an error when any of these checks fails.
    throw new Error("Status feed has an unexpected GitHub response.");
  // Removes spaces and line breaks, then unpacks the content.
  const binary = atob(value.content.replace(/\s/g, ""));
  // Turns it into the raw bytes of the file.
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  // Turns the bytes into readable text, including special letters.
  return new TextDecoder().decode(bytes);
}

// Tries to read the report from one place.
async function readSource<T>(
  // Takes the web address of that place.
  source: string,
  // Takes the check that confirms that the report is valid.
  parse: (value: unknown) => T,
  // Takes a stop signal from the page, for example when it no longer needs the answer.
  signal: AbortSignal,
  // Takes the tool that downloads things, so that tests can use a pretend one.
  fetchImpl: typeof fetch,
  // Takes the current time.
  now: number,
// Gives back the checked report.
): Promise<T> {
  // Each source has its own time limit, so a hanging one leaves time for the next.
  // Makes a separate stop button for this one download.
  const controller = new AbortController();
  // Prepares the action that presses it.
  const abort = () => controller.abort();
  // Stops this download if the page asks to stop.
  signal.addEventListener("abort", abort);
  // Stops at once if the page had already asked.
  if (signal.aborted) abort();
  // Also stops the download when the 8 seconds are over.
  const timeout = setTimeout(abort, SOURCE_TIMEOUT_MS);
  // Starts the download, and tidies up afterwards whatever happens.
  try {
    // The public GitHub raw mirror can retain an older response despite no-store.
    // Keep one cache key per minute so a manual refresh reaches the latest published snapshot
    // without increasing collector or Cloudflare-account API traffic.
    // Works out how to add an extra part to the web address.
    const separator = source.includes("?") ? "&" : "?";
    // Notes whether this address is GitHub's own data service, which wraps the file.
    const usesGitHubContents = source.startsWith("https://api.github.com/");
    // Downloads the report.
    const response = await fetchImpl(
      // Adds the current minute to the address, so that at most one minute's old copy is reused.
      `${source}${separator}v=${Math.floor(now / 60_000)}`,
      {
        // Lets the stop button end this download.
        signal: controller.signal,
        // Asks the browser not to keep a copy.
        cache: "no-store",
        // Sends no sign-in details, since the report is public.
        credentials: "omit",
        // Says which form of answer is wanted.
        headers: {
          // Chooses the form that suits the address.
          Accept: usesGitHubContents
            // Asks GitHub's data service for the wrapped form.
            ? "application/vnd.github+json"
            // Asks other addresses for the plain file.
            : "application/vnd.github.raw",
        },
      },
    );
    // Stops with an error if the place did not answer properly.
    if (!response.ok) throw new Error("Status feed unavailable");
    // Reads the answer as text.
    const body = await response.text();
    // Gets the report's text out of the answer.
    const text = usesGitHubContents
      // Unwraps it if it came from GitHub's data service.
      ? decodeGitHubContents(JSON.parse(body))
      // Uses it as it is if it came from elsewhere.
      : body;
    // Stops if the report is too long.
    if (text.length > MAX_LENGTH) throw new Error("Status feed too large");
    // Reads the report, checks it and gives it back.
    return parse(JSON.parse(text));
  // Tidies up after success or failure.
  } finally {
    // Cancels the 8-second timer.
    clearTimeout(timeout);
    // Stops listening for the page's stop signal.
    signal.removeEventListener("abort", abort);
  }
// The text after this explains the order used below: GitHub's data service is tried first because it is up to date, and the plain copy second because it can be some minutes old.
}

/**
 * The first source that gives a valid snapshot. GitHub's contents API is
 * current but allows few requests per network address, and it returns nothing
 * for a file above 1 MB. The raw copy can lag by some minutes, so it comes
 * second; the page's freshness check covers an old copy.
 */
// Gets the report from the first place that gives a valid one.
export async function loadSnapshot<T>(
  // Takes the web addresses to try, in order.
  sources: string[],
  // Takes the check that confirms that a report is valid.
  parse: (value: unknown) => T,
  // Takes the page's stop signal.
  signal: AbortSignal,
  // Uses the browser's normal download tool unless given another.
  fetchImpl: typeof fetch = fetch,
  // Uses the current time unless given another.
  now: number = Date.now(),
// Gives back the checked report.
): Promise<T> {
  // Remembers the last thing that went wrong.
  let failure: unknown;
  // Goes through the addresses one by one, skipping repeats.
  for (const source of new Set(sources)) {
    // Tries this address.
    try {
      // If it works, gives back the report and stops looking.
      return await readSource(source, parse, signal, fetchImpl, now);
    // If it fails, decides what to do next.
    } catch (error) {
      // Gives up straight away if the page asked to stop.
      if (signal.aborted) throw error;
      // Otherwise remembers the error and tries the next address.
      failure = error;
    }
  }
  // If no address worked, reports the last error.
  throw failure;
}
