// This file checks whether one part of the Furries PH platform can read its data, so that status.furries.ph can say whether it is up.
// It only reads; it uses a shared summary of the database and, for some services, one public address on partners-api, the shared backend.

// Reviewed, server-only read probes. These establish data availability, never
// write success, end-user authorization correctness, payment or message delivery.
// Brings in the list of services to check and what to look at for each.
import { PLATFORM_TARGETS } from "./platform-targets.mjs";
// Brings in the helper that asks the database for one summary that covers all the services.
import { createStatusSummaryLoader } from "./status-summary.mjs";
// Lets other files get the list of services from here too.
export { PLATFORM_TARGETS };

// Reads an answer from the web safely and turns it into usable data.
async function readJson(response) {
  // Gets ready to read the answer piece by piece.
  const reader = response.body?.getReader();
  // Stops with an error if there is nothing to read.
  if (!reader) throw Error("No response");
  // Keeps count of how much has been read.
  let size = 0;
  // Collects the pieces.
  const chunks = [];
  // Starts reading, making sure that the connection is closed at the end.
  try {
    // Keeps going until told to stop.
    for (;;) {
      // Gets the next piece.
      const { done, value } = await reader.read();
      // Stops when there are no more pieces.
      if (done) break;
      // Adds the size of this piece to the count.
      size += value.byteLength;
      // Gives up if the answer is larger than 1 MB, so that a faulty answer cannot use up the memory.
      if (size > 1024 * 1024) throw Error("Response too large");
      // Keeps the piece.
      chunks.push(value);
    }
  // Runs at the end, whether reading worked or not.
  } finally {
    // Closes the connection and ignores any trouble in doing so.
    await reader.cancel().catch(() => {});
  }
  // Joins the pieces and turns them into data.
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

// Checks one service and returns a result: its status, when it was checked, how long it took and a message.
export async function probePlatform(
  // The service to check.
  service,
  // Settings that can be swapped, mostly by tests.
  {
    // The tool for sending web requests.
    fetchImpl = fetch,
    // The settings and keys of the computer running the check.
    env = process.env,
    // The clock.
    now = () => new Date(),
    // How long to wait at most, 10 seconds by default.
    timeoutMs = 10000,
    // A shared summary loader, if several checks run together.
    summary,
  // All these settings may be left out.
  } = {},
// With those settings in hand, carries out the check below.
) {
  // Remembers when this check started.
  const started = Date.now();
  // Latency = this probe's own work plus the shared summary request duration,
  // excluding time spent waiting on a request another probe already started.
  // How long this check waited for the shared summary.
  let sharedWaitMs = 0;
  // How long the shared summary itself took.
  let sharedElapsedMs = 0;
  // Builds the result in the shape that the status site expects.
  const result = (status, message, evidence = "direct") => ({
    // Says which service it is about.
    serviceId: service.id,
    // Says how the service is doing.
    status,
    // Says when it was checked.
    checkedAt: now().toISOString(),
    // Works out how long it took, never less than zero.
    latencyMs: Math.max(
      // Zero is the lowest time that can be reported.
      0,
      // Takes the total time, removes the waiting and adds the real time of the shared summary.
      Math.round(Date.now() - started - sharedWaitMs + sharedElapsedMs),
    ),
    // The plain message to show.
    message,
    // Says what the result is based on.
    evidence,
  });
  // Builds a "we do not know" result, for when the checking itself has a problem and nothing is known about the service.
  const gap = (message) => result("unknown", message, "monitoring-gap");
  // Finds out what should be checked for this service.
  const target = PLATFORM_TARGETS[service.check.target];
  // Checks that this service is really in the list.
  if (!target || !Object.hasOwn(PLATFORM_TARGETS, service.check.target))
    // If not, says that no check has been set up.
    return gap("No reviewed platform availability probe is configured.");
  // A place for the database's web address.
  let origin;
  // Tries to read the address.
  try {
    // Takes it from the settings.
    origin = new URL(env.SUPABASE_URL);
    // Makes sure that it is a plain, secure address with nothing extra in it.
    if (
      // It must use a secure connection.
      origin.protocol !== "https:" ||
      // It must not contain a username.
      origin.username ||
      // It must not contain a password.
      origin.password ||
      // It must not carry extra questions at the end.
      origin.search ||
      // It must not point to a part of a page.
      origin.hash ||
      // It must not point to a page below the start.
      origin.pathname !== "/"
    )
      // Treats any other address as wrong.
      throw Error("Invalid origin");
  // Handles a missing or wrong address.
  } catch {
    // Says that the check is not set up properly.
    return gap("Platform data monitoring configuration is unavailable.");
  }
  // Gets the secret key for reading the database, under either of its two names.
  const key = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
  // Without a key, says that the check cannot be done.
  if (!key) return gap("Platform data monitoring credentials are unavailable.");
  // A ready-made result for when a read failed because of a server fault.
  const serverError = () =>
    // This is a real sign of trouble.
    result(
      // The service is reported as down.
      "outage",
      // The message that explains it.
      "A platform data or public discovery read returned a server error.",
    );
  // A ready-made result for when the check was not allowed to read, or the data was not where expected.
  const accessGap = () =>
    // This counts as "not known", not as a fault in the service.
    gap(
      // The message that explains it.
      "Platform read access is unavailable; monitoring configuration or schema needs review.",
    );
  // A ready-made result for an answer that does not make sense.
  const unexpected = () =>
    // The message that explains it.
    gap("Platform read returned an unexpected response.");
  // A ready-made result for when the check could not be finished.
  const unverified = () =>
    // This also counts as "not known".
    gap(
      // The message that explains it: it failed, took too long, or gave bad data.
      "Platform read availability could not be verified; request failed, timed out, or returned invalid data.",
    );
  // Picks how to get the database summary.
  const loadSummary =
    // Uses the shared one if given, otherwise makes one for this check alone.
    summary ?? createStatusSummaryLoader({ fetchImpl, env, now, timeoutMs });
  // Prepares a way to cancel a request.
  const controller = new AbortController();
  // Cancels the request to the public address if time runs out.
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  // Starts the real check.
  try {
    // One shared summary request covers every reviewed table read.
    // Remembers when waiting for the summary began.
    const waitStarted = Date.now();
    // Gets the summary.
    const loaded = await loadSummary();
    // Works out how long the wait was.
    sharedWaitMs = Date.now() - waitStarted;
    // Notes how long the summary itself took.
    sharedElapsedMs = loaded.elapsedMs;
    // Checks whether the summary failed.
    if (!loaded.ok) {
      // If too many requests had been sent,
      if (loaded.reason === "rate-limit")
        // reports the service as slowed down.
        return result(
          // The status used is "degraded", which means working with problems.
          "degraded",
          // The message that explains it.
          "Platform read requests are being rate limited (HTTP 429).",
        );
      // If the server had a fault, reports the service as down.
      if (loaded.reason === "server") return serverError();
      // If access was refused, reports that it is not known.
      if (loaded.reason === "denied") return accessGap();
      // If the answer made no sense, says so.
      if (loaded.reason === "invalid") return unexpected();
      // config, credentials, timeout (statement cancelled) and failed requests.
      // For every other reason, says that it could not be verified.
      return unverified();
    }
    // Same order and stop-on-first-failure as the former sequential reads.
    // Goes through each database table this service depends on, in order, and stops at the first problem.
    for (const table of target.tables) {
      // Finds what the summary says about this table.
      const read = loaded.data.tables[table];
      // Checks that the summary really holds an answer about the table.
      if (!read || typeof read !== "object" || typeof read.ok !== "boolean")
        // If not, reports an unexpected answer.
        return unexpected();
      // Checks whether reading the table failed.
      if (!read.ok) {
        // A server error on the read is observed impact, as an HTTP 5xx was.
        // If the server had a fault, the service is reported as down.
        if (read.error === "server") return serverError();
        // Missing table, column or grant: the former 4xx access gap.
        // If the table, or permission to read it, is missing, reports that it is not known.
        if (read.error === "schema") return accessGap();
        // A lock wait past 2 s or the monitoring query's own time budget is
        // unavailable telemetry, never a service failure.
        // If the table was busy or the check ran out of time,
        if (read.error === "busy" || read.error === "budget")
          // reports that it could not be verified, which does not blame the service.
          return unverified();
        // Any other failure counts as an unexpected answer.
        return unexpected();
      }
      // Checks that the record ids came back as text, as expected.
      if (read.id_is_text !== true) return unexpected();
    }
    // Some services also have a public address that should answer; those are checked too.
    if (target.publicPath) {
      // Asks partners-api for the public list.
      const response = await fetchImpl(
        // Builds the full address on api.furries.ph.
        new URL(target.publicPath, "https://api.furries.ph"),
        {
          // Only asks for data and changes nothing.
          method: "GET",
          // Treats being sent to another address as a failure.
          redirect: "error",
          // Lets the time limit cancel the request.
          signal: controller.signal,
          // Asks for the answer as data.
          headers: { accept: "application/json" },
        },
      );
      // Checks whether the request was refused or failed.
      if (!response.ok) {
        // Drops the rest of the answer.
        await response.body?.cancel();
        // If too many requests had been sent,
        if (response.status === 429)
          // reports the service as slowed down.
          return result(
            // The status used is "degraded".
            "degraded",
            // The message that explains it.
            "Platform read requests are being rate limited (HTTP 429).",
          );
        // If the server had a fault, reports the service as down.
        if (response.status >= 500) return serverError();
        // Any other refusal is reported as not known.
        return accessGap();
      }
      // Reads the answer.
      const body = await readJson(response);
      // Finds the list inside it.
      const rows = target.listKey === null ? body : body?.[target.listKey];
      // If there is no list, reports an unexpected answer.
      if (!Array.isArray(rows)) return unexpected();
    }
    // Everything worked, so reports the service as up.
    return result(
      // The status used is "operational".
      "operational",
      // Picks the message by whether a public address was checked.
      target.publicPath
        // Says that both the data and the public address answered, and that saving and protected actions were not tried.
        ? "Data reads and public discovery API responded. Writes and protected actions were not exercised."
        // Says that the data could be read, and that saving and protected actions were not tried.
        : "Service data reads succeeded. Protected actions and writes were not exercised.",
    );
  // Handles anything that went wrong along the way.
  } catch {
    // Reports that it could not be verified.
    return unverified();
  // Runs at the end in every case.
  } finally {
    // Switches off the time limit.
    clearTimeout(timer);
  }
}
