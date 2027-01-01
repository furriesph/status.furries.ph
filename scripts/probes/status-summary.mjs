// Gets one summary of how the platform is running from the shared Furries PH database, for status.furries.ph.
// Several checks share the same summary, so the database is asked only once each time. The summary has only counts and yes or no answers, never people's data.

// Server-only. One aggregate database read per collector run replaces the
// per-table count and data-availability requests. The database function
// public.status_operations_summary (partners.furries.ph migration
// 20261217040000) returns a version, counts and booleans only: never rows,
// identifiers, timestamps, payloads, destinations or error text. Probes share
// one memoized result per run.
// Brings in the list of database tables to ask about.
import { PLATFORM_TABLES } from "./platform-targets.mjs";

// The name of the database function, a ready-made question stored in the database, that produces the summary.
export const SUMMARY_FUNCTION = "status_operations_summary";
// The version of the summary this code understands.
export const SUMMARY_VERSION = 1;
// How far back to look: 15 minutes.
export const SUMMARY_WINDOW_MS = 15 * 60_000;
// The largest summary it will read: 256 KB.
const MAX_SUMMARY_BYTES = 256 * 1024;
// The largest error message it will read: 16 KB.
const MAX_ERROR_BYTES = 16 * 1024;
// PostgREST reports a cancelled statement (statement_timeout) with this
// SQLSTATE. That is the monitoring query running out of time, not evidence of
// a failed platform read, so it is a gap like any other timeout.
// The database's code for "this question took too long and was cancelled".
const STATEMENT_TIMEOUT = "57014";

// A small check that something is a set of named values.
const isObject = (value) =>
  // It must not be empty, a list or plain text.
  Boolean(value) && typeof value === "object" && !Array.isArray(value);
// Checks that a value is a whole number of zero or more.
const isCount = (value) => Number.isSafeInteger(value) && value >= 0;

// Same shape the old per-table HEAD counts produced. Missing, failed
// ({ ok: false, error }) or malformed sections throw, and the caller reports a
// monitoring gap, never health.
// Takes the counts for one queue, a line of jobs waiting to be done, out of the summary.
export function summaryQueue(section, key) {
  // Uses the named queue inside the section, or the whole section if no name is given.
  const queue = key ? section?.[key] : section;
  // Fails if the database marked the section as not working or the queue is missing.
  if (section?.ok !== true || !isObject(queue)) throw new Error("invalid");
  // Picks out how many jobs worked, failed, are late or are stuck.
  const { successes, failures, overdue, stalled } = queue;
  // Checks that all four are proper counts.
  if (![successes, failures, overdue, stalled].every(isCount))
    // Fails if any of them is not.
    throw new Error("invalid");
  // Gives back the counts, adding the stuck jobs to the late ones.
  return { successes, failures, overdue: overdue + stalled };
}

// Takes a chosen set of counts out of one section.
export function summaryCounts(section, fields) {
  // Fails if the database marked that section as not working.
  if (section?.ok !== true) throw new Error("invalid");
  // Collects each count that was asked for.
  const values = fields.map((field) => section[field]);
  // Fails if any of them is not a proper count.
  if (!values.every(isCount)) throw new Error("invalid");
  // Gives them back in the same order.
  return values;
}

// Reads an answer as text, but refuses one over the given size.
async function boundedText(response, limit) {
  // Gets ready to read the answer piece by piece.
  const reader = response.body?.getReader();
  // Fails if there is nothing to read.
  if (!reader) throw new Error("No response");
  // Starts counting the size at zero.
  let size = 0;
  // Starts an empty pile for the pieces.
  const chunks = [];
  // Reads with care, so the connection is always closed afterwards.
  try {
    // Keeps going until told to stop.
    for (;;) {
      // Waits for the next piece.
      const { done, value } = await reader.read();
      // Stops when there is no more.
      if (done) break;
      // Adds the piece to the running size.
      size += value.byteLength;
      // Fails if the answer passes the limit.
      if (size > limit) throw new Error("Response too large");
      // Keeps the piece.
      chunks.push(value);
    }
  // Always does the next step, even after a failure.
  } finally {
    // Closes the connection and ignores any problem in doing so.
    await reader.cancel().catch(() => {});
  }
  // Joins the pieces into one text.
  return Buffer.concat(chunks).toString("utf8");
}

// Reads only the error code of a failed response; the body is never kept.
// Finds the short error code in a failed answer and drops the rest.
async function errorCode(response) {
  // Tries to read it.
  try {
    // Reads the answer within the size limit and takes only the code.
    const code = JSON.parse(await boundedText(response, MAX_ERROR_BYTES))?.code;
    // Gives the code if it is text, or nothing if not.
    return typeof code === "string" ? code : null;
  // If the answer cannot be read, does the next step.
  } catch {
    // Gives nothing.
    return null;
  }
}

// Returns a function that performs at most one request per loader instance.
// Outcome: { ok: true, data, elapsedMs } or
// { ok: false, reason: "config" | "credentials" | "rate-limit" | "server" |
//   "timeout" | "denied" | "invalid" | "failed", elapsedMs }.
// Prepares a function that fetches the summary. However many checks call it, it asks the database only once.
export function createStatusSummaryLoader({
  // Uses the normal network unless a test supplies another.
  fetchImpl = fetch,
  // Reads the settings from the computer it runs on.
  env = process.env,
  // Uses the real clock unless a test supplies another.
  now = () => new Date(),
  // Gives up after 10 seconds.
  timeoutMs = 10000,
  // Asks about the standard list of tables unless given another.
  tables = PLATFORM_TABLES,
// If no choices are passed in at all, every one of the usual values above is used.
} = {}) {
  // Holds the request once it has been started.
  let pending;
  // Starts the request the first time and gives the same result every time after that.
  return () => (pending ??= load());
  // Does the actual fetching.
  async function load() {
    // Notes the start time.
    const started = performance.now();
    // Prepares the way every result is given back.
    const finish = (outcome) => ({
      // Includes whether it worked, and the summary or the reason for failure.
      ...outcome,
      // Adds how long it took.
      elapsedMs: performance.now() - started,
    });
    // Reads the secret key that lets this check into the database, under its newer or older setting name.
    const key = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
    // Makes room for the database's address.
    let origin;
    // Tries to read that address.
    try {
      // Reads it from the settings.
      origin = new URL(env.SUPABASE_URL);
      // Checks that it is a plain, safe web address.
      if (
        // It must use a protected connection.
        origin.protocol !== "https:" ||
        // It must not contain a user name.
        origin.username ||
        // It must not contain a password.
        origin.password ||
        // It must have no question part.
        origin.search ||
        // It must have no part after a hash sign.
        origin.hash ||
        // It must have no page after the site's name.
        origin.pathname !== "/"
      )
        // Rejects the address if any of these is wrong.
        throw new Error();
    // If the address is missing or wrong, does the next step.
    } catch {
      // Reports a problem with the settings.
      return finish({ ok: false, reason: "config" });
    }
    // Reports that the key is missing, if it is.
    if (!key) return finish({ ok: false, reason: "credentials" });
    // Notes the time of this check.
    const date = now();
    // Prepares a way to cancel the request.
    const controller = new AbortController();
    // Cancels it if it takes too long.
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    // Tries the request.
    try {
      // Sends it and waits for the answer.
      const response = await fetchImpl(
        // Uses the address of the summary function in the database.
        new URL(`/rest/v1/rpc/${SUMMARY_FUNCTION}`, origin),
        {
          // Sends it as a request with contents.
          method: "POST",
          // Starts the headings, the labels sent along with the request.
          headers: {
            // Shows the key to the database.
            apikey: key,
            // Checks whether the key is of the newer kind.
            ...(key.startsWith("sb_secret_")
              // The newer kind needs nothing more.
              ? {}
              // The older kind must also be sent in a second heading.
              : { authorization: `Bearer ${key}` }),
            // Asks for structured data in return.
            accept: "application/json",
            // Says that structured data is being sent.
            "content-type": "application/json",
          },
          // The same instants the old count filters used: run time minus 15
          // minutes, and run time.
          // Builds the contents of the request.
          body: JSON.stringify({
            // Says to look from 15 minutes ago.
            p_since: new Date(date.valueOf() - SUMMARY_WINDOW_MS).toISOString(),
            // Says to look up to now.
            p_now: date.toISOString(),
            // Lists the tables to ask about.
            p_tables: [...tables],
          }),
          // Fails if the database points to a different address.
          redirect: "error",
          // Allows the time limit to cancel it.
          signal: controller.signal,
        },
      );
      // Handles an answer that says the request failed.
      if (!response.ok) {
        // Checks whether there were too many requests.
        if (response.status === 429) {
          // Closes the unread answer.
          await response.body?.cancel();
          // Reports that the database is limiting requests.
          return finish({ ok: false, reason: "rate-limit" });
        }
        // Handles a fault on the database's side.
        if (response.status >= 500)
          // Reports it.
          return finish({
            // Says that it did not work.
            ok: false,
            // Works out the reason.
            reason:
              // Checks whether the error code says the question took too long.
              (await errorCode(response)) === STATEMENT_TIMEOUT
                // If so, calls it a timeout, which does not prove that the platform is down.
                ? "timeout"
                // Otherwise calls it a server fault.
                : "server",
          });
        // For any other refusal, closes the unread answer.
        await response.body?.cancel();
        // Reports that access was denied.
        return finish({ ok: false, reason: "denied" });
      }
      // Reads the summary within the size limit.
      const data = JSON.parse(await boundedText(response, MAX_SUMMARY_BYTES));
      // Checks that it has the expected shape.
      if (
        // It must be a set of named values.
        !isObject(data) ||
        // It must be the version this code understands.
        data.version !== SUMMARY_VERSION ||
        // It must have its sections.
        !isObject(data.sections) ||
        // It must have its list of tables.
        !isObject(data.tables)
      )
        // Reports it as invalid if any of these is wrong.
        return finish({ ok: false, reason: "invalid" });
      // Reports success and hands over the summary.
      return finish({ ok: true, data });
    // If the request failed or was cancelled, does the next step.
    } catch {
      // Reports a general failure without details.
      return finish({ ok: false, reason: "failed" });
    // Always does the last step.
    } finally {
      // Switches off the time limit.
      clearTimeout(timer);
    }
  }
}
