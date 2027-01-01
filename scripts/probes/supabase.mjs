// Checks the health of Supabase, the company that hosts the shared Furries PH database, for the status page at status.furries.ph.
// It runs on the monitor's side, never in a visitor's browser. It only reads: whether the database answers, whether sign-in is ready, and how full things are.

// Server-only. Metrics contract: https://supabase.com/docs/guides/telemetry/metrics
// Sets the largest answer it will read, which is 2 MB.
const MAX_BODY = 2 * 1024 * 1024;
// Reads an answer as text, but gives up if it is too big. This protects the monitor from running out of memory.
async function boundedText(response) {
  // Gets ready to read the answer piece by piece.
  const reader = response.body?.getReader();
  // Stops if there is nothing to read.
  if (!reader) throw new Error("Missing body");
  // Keeps the pieces read so far.
  const chunks = [];
  // Counts how much has been read.
  let size = 0;
  // Reads carefully, so that the connection is always closed afterwards.
  try {
    // Keeps going until the answer ends.
    for (;;) {
      // Reads the next piece.
      const { done, value } = await reader.read();
      // Stops when there is no more.
      if (done) break;
      // Adds this piece's size to the count.
      size += value.byteLength;
      // Stops with an error if the answer is over the limit.
      if (size > MAX_BODY) throw new Error("Oversized body");
      // Keeps the piece.
      chunks.push(value);
    }
  // Always does this last step, whether or not the reading worked.
  } finally {
    // Closes the connection, ignoring any problem in doing so.
    await reader.cancel().catch(() => {});
  }
  // Joins the pieces into one text.
  return Buffer.concat(chunks).toString("utf8");
}

// Works out how full the database is from Supabase's list of measurements. It gives back connection and disk use, or nothing if any needed measurement is missing.
function capacity(text) {
  // Starts an empty collection of measurements, grouped by name.
  const metrics = new Map();
  // Goes through the list one line at a time.
  for (const line of text.split("\n")) {
    // Tries to read the line.
    const match = line.match(
      // Expects a name, optional details in curly brackets, and a number.
      /^([a-zA-Z_:][a-zA-Z0-9_:]*)(\{[^\n]*\})?\s+([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)(?:\s+\d+)?\s*$/,
    );
    // Skips a line that does not look like that.
    if (!match) continue;
    // Takes the number from the line.
    const value = Number(match[3]);
    // Skips numbers that make no sense or are below zero.
    if (!Number.isFinite(value) || value < 0) continue;
    // Finds the earlier measurements with the same name, if any.
    const entries = metrics.get(match[1]) || [];
    // Adds this one with its details.
    entries.push({ labels: match[2] || "", value });
    // Saves the group again.
    metrics.set(match[1], entries);
  }
  // Takes the most connections allowed at once.
  const max = metrics.get("max_connections_connection_count");
  // Takes the connections in use, one of two counts.
  const active = metrics.get("connection_stats_connection_count");
  // Takes the direct connections in use, the other count.
  const direct = metrics.get("direct_connection_stats_connection_count");
  // Takes the total size of each disk.
  const sizes = metrics.get("node_filesystem_size_bytes");
  // Takes the free space on each disk.
  const avail = metrics.get("node_filesystem_avail_bytes");
  // Takes which disks cannot be written to, if that is reported.
  const readonly = metrics.get("node_filesystem_readonly") || [];
  // Checks that everything needed is there.
  if (
    // The connection limits must be present.
    !max?.length ||
    // The first count of connections must be present.
    !active?.length ||
    // The count of direct connections must be present.
    !direct?.length ||
    // The disk sizes must be present.
    !sizes?.length ||
    // The free space must be present.
    !avail?.length
  )
    // Gives nothing back if any is missing, so that the page never guesses.
    return null;
  // Each server has its own connection budget; never average saturation away.
  // Works out which server a measurement belongs to.
  const serverKey = (labels) =>
    // Collects the identifying details.
    [
      // Looks through the measurement's details.
      ...labels.matchAll(
        // Picks out only the server name and the project's identifiers.
        /(?:^|[,\{])(server|supabase_identifier|supabase_project_ref)="((?:\\.|[^"\\])*)"/g,
      ),
    ]
      // Writes each as "name=value".
      .map((m) => `${m[1]}=${m[2]}`)
      // Sorts them so that the order does not matter.
      .sort()
      // Joins them into one label.
      .join(",");
  // Compares the connections in use with the limit, for each server.
  const connectionSamples = max.flatMap((limit) =>
    // Does this for both counts of connections.
    [active, direct].map((series) => {
      // Finds the matching measurements.
      const samples = series.filter(
        // Keeps only those from the same server as the limit.
        (entry) => serverKey(entry.labels) === serverKey(limit.labels),
      );
      // Adds up the connections in use.
      const used = samples.reduce((sum, entry) => sum + entry.value, 0);
      // Goes on only if there is a real limit and at least one measurement.
      return limit.value > 0 && samples.length
        // Records the number in use, the limit, and the share that is used.
        ? { used, limit: limit.value, ratio: used / limit.value }
        // Marks the pair as unknown otherwise.
        : null;
    }),
  );
  // Turns all of a measurement's details into one label, so that two measurements of the same disk can be matched.
  const labelsKey = (labels) =>
    // Picks out every detail.
    [...labels.matchAll(/([a-zA-Z_][a-zA-Z0-9_]*)="((?:\\.|[^"\\])*)"/g)]
      // Writes each as "name=value".
      .map((m) => `${m[1]}=${m[2]}`)
      // Sorts them so that the order does not matter.
      .sort()
      // Joins them into one label.
      .join(",");
  // Hosted database storage is /data. Root images can report zero available
  // bytes despite a writable database volume, so do not call those DB capacity.
  // A changed/missing data mount is a monitoring gap, never assumed healthy.
  // Works out how full each database disk is.
  const disks = sizes
    // Keeps only the disks that matter.
    .filter(
      // A disk must pass all of the checks below.
      (entry) =>
        // It must have a real size.
        entry.value > 0 &&
        // It must be where the database is stored, under "/data".
        /mountpoint="\/data(?:\/[^"\\]*)?"/.test(entry.labels) &&
        // It must not be a temporary or system-only area.
        !/fstype="(?:tmpfs|devtmpfs|overlay|squashfs|proc|sysfs|ramfs)"/.test(
          // Looks for that in the disk's details.
          entry.labels,
        // The next condition must hold too.
        ) &&
        // It must not be a disk that cannot be written to.
        !readonly.some(
          // Compares it with each disk in the "cannot be written to" list.
          (ro) =>
            // Matches the same disk when it is marked that way.
            labelsKey(ro.labels) === labelsKey(entry.labels) && ro.value === 1,
        ),
    )
    // Works out how full each remaining disk is.
    .map((size) => {
      // Finds the disk's free space.
      const remaining = avail.find(
        // Matches the two by their details.
        (entry) => labelsKey(entry.labels) === labelsKey(size.labels),
      );
      // Goes on only if the free space is known and is not larger than the disk.
      return remaining && remaining.value <= size.value
        // Records the space used, the size, and the share that is used.
        ? { used: size.value - remaining.value, limit: size.value, ratio: 1 - remaining.value / size.value }
        // Marks the disk as unknown otherwise.
        : null;
    });
  // Checks that every result can be trusted.
  if (
    // There must be at least one database disk.
    !disks.length ||
    // Looks through all the connection and disk results.
    [...connectionSamples, ...disks].some(
      // None of them may be unknown.
      (sample) => !sample || !Number.isFinite(sample.ratio),
    )
  )
    // Gives nothing back if any is in doubt.
    return null;
  // Finds the busiest set of connections, because the worst one matters most.
  const connection = connectionSamples.reduce((worst, sample) =>
    // Keeps whichever has the larger share in use.
    sample.ratio > worst.ratio ? sample : worst,
  );
  // Finds the fullest disk.
  const disk = disks.reduce((worst, sample) =>
    // Keeps whichever has the larger share in use.
    sample.ratio > worst.ratio ? sample : worst,
  );
  // Adds up every measurement with a given name.
  const metricTotal = (name) => {
    // Finds the measurements with that name.
    const entries = metrics.get(name);
    // Gives back the total, or nothing if Supabase sent none, because "not measured" is not the same as zero.
    return entries?.length ? entries.reduce((sum, entry) => sum + entry.value, 0) : null;
  };
  // Gives back everything that the checks below need.
  return {
    // The share of connections in use.
    connections: connection.ratio,
    // The share of the disk in use.
    disk: disk.ratio,
    // The full numbers for the busiest connections.
    connection,
    // The full numbers for the fullest disk.
    diskUsage: disk,
    // The number of live-update subscriptions, which let pages change without reloading.
    realtimeSubscriptions: metricTotal("realtime_postgres_changes_total_subscriptions"),
    // The most connections allowed through the pooler, a helper that shares database connections among many users.
    poolerClientLimit: metricTotal("pgbouncer_config_max_client_connections"),
    // The number of connections now going through the pooler.
    poolerActiveClients: metricTotal("pgbouncer_pools_client_active_connections"),
  };
}

// Finds the project's ID on Supabase.
function managementProjectRef(env) {
  // Reads it from the monitor's settings.
  const ref = env.SUPABASE_PROJECT_REF;
  // Uses it only if it is exactly 20 letters and numbers. Otherwise there is no ID.
  return typeof ref === "string" && /^[a-z0-9]{20}$/i.test(ref) ? ref : null;
}

// Adds up how many requests Supabase handled recently. It gives nothing back if the figures look wrong.
function managementUsage(value) {
  // Expects between 1 and 60 samples.
  if (!Array.isArray(value) || value.length < 1 || value.length > 60) return null;
  // Starts the totals at zero for sign-in, live updates, database and file requests.
  const totals = { auth: 0, realtime: 0, rest: 0, storage: 0 };
  // Goes through each sample.
  for (const sample of value) {
    // Rejects everything if a sample has no time.
    if (!sample || typeof sample.timestamp !== "string") return null;
    // Lists which figure in the sample goes into which total.
    const fields = [
      // Sign-in requests.
      ["total_auth_requests", "auth"],
      // Live-update requests.
      ["total_realtime_requests", "realtime"],
      // Database requests.
      ["total_rest_requests", "rest"],
      // File storage requests.
      ["total_storage_requests", "storage"],
    ];
    // Handles each of the four figures.
    for (const [field, total] of fields) {
      // Rejects everything if a figure is not a whole number, or is below zero.
      if (!Number.isSafeInteger(sample[field]) || sample[field] < 0) return null;
      // Adds it to its total.
      totals[total] += sample[field];
    }
  }
  // Gives back the totals and the number of samples.
  return { ...totals, samples: value.length };
}

// Shared metrics scrape. One privileged metrics scrape per collector run feeds
// both the capacity and the product-limits components. Resolves to
// { status, body, elapsedMs } (body is null for a non-2xx status) or
// { failed: true, elapsedMs } for a network error, timeout or oversized body.
// The caller validates the origin and key before the first call.
// Prepares a shared way to fetch Supabase's measurements, so that two checks can use one fetch in the same run.
export function createSupabaseMetricsLoader({
  // Uses the normal way of making web requests, unless a test supplies its own.
  fetchImpl = fetch,
  // Uses the monitor's own settings, unless others are supplied.
  env = process.env,
  // Waits up to 10 seconds unless told otherwise.
  timeoutMs = 10000,
// Works with no settings given at all.
} = {}) {
  // Remembers the fetch once it has begun.
  let pending;
  // Starts the fetch the first time, and shares the same one after that.
  return () => (pending ??= load());
  // Does the actual fetching.
  async function load() {
    // Notes the start time.
    const started = Date.now();
    // Prepares a way to cancel the request.
    const controller = new AbortController();
    // Cancels it when the time limit is reached.
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    // Tries the fetch.
    try {
      // Takes the monitor's Supabase key from its settings, using the older setting if the newer one is empty.
      const key = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
      // Sends the request.
      const response = await fetchImpl(
        // Asks Supabase's address for private measurements.
        new URL("/customer/v1/privileged/metrics", env.SUPABASE_URL),
        {
          // Only reads.
          method: "GET",
          // Adds the proof of who is asking.
          headers: {
            // Sends the key in the form that Supabase expects here.
            authorization: `Basic ${Buffer.from(`service_role:${key}`).toString("base64")}`,
          },
          // Fails if Supabase tries to send it to another address, so that the key stays safe.
          redirect: "error",
          // Lets the time limit cancel it.
          signal: controller.signal,
        },
      );
      // Handles an answer that is not a success.
      if (!response.ok) {
        // Closes the answer without reading it.
        await response.body?.cancel();
        // Reports the answer's code and the time taken, without any measurements.
        return { status: response.status, body: null, elapsedMs: Date.now() - started };
      }
      // Reads the measurements, within the size limit.
      const body = await boundedText(response);
      // Reports the code, the measurements and the time taken.
      return { status: response.status, body, elapsedMs: Date.now() - started };
    // Handles a failed or timed-out request.
    } catch {
      // Reports that it failed and how long it took.
      return { failed: true, elapsedMs: Date.now() - started };
    // Always does this at the end.
    } finally {
      // Stops the timer.
      clearTimeout(timer);
    }
  }
}

// Runs one Supabase check and gives back a result for the status page: the status, a short message and the time taken.
export async function probeSupabase(
  // Receives the service to check, as listed for the status page.
  service,
  {
    // Uses the normal way of making web requests, unless a test supplies its own.
    fetchImpl = fetch,
    // Uses the monitor's own settings, unless others are supplied.
    env = process.env,
    // Uses the real time, unless a test supplies its own.
    now = () => new Date(),
    // Waits up to 10 seconds unless told otherwise.
    timeoutMs = 10000,
    // Receives the shared measurements fetch, if there is one.
    supabaseMetrics,
  // Works with none of these given.
  } = {},
// Ends the list of what the check may be given and starts the check.
) {
  // Notes the start time.
  const started = Date.now();
  // Capacity and limits latency = own work plus the shared scrape duration,
  // excluding time spent waiting on a scrape the other component started.
  // Will hold the time spent waiting for the shared fetch.
  let sharedWaitMs = 0;
  // Will hold the time that the shared fetch itself took.
  let sharedElapsedMs = 0;
  // Builds a result in the form that the status page expects.
  const result = (status, message, evidence = "direct") => ({
    // Says which service it is about.
    serviceId: service.id,
    // Gives the status, such as operational or degraded.
    status,
    // Gives the time of the check.
    checkedAt: now().toISOString(),
    // Gives the time taken, never below zero.
    latencyMs: Math.max(
      // Sets zero as the lowest time that can be shown.
      0,
      // Swaps the waiting time for the real time of the shared fetch, so that both checks report fairly.
      Math.round(Date.now() - started - sharedWaitMs + sharedElapsedMs),
    ),
    // Gives the short public message.
    message,
    // Says whether this was seen directly or could not be checked.
    evidence,
  });
  // Builds a result for "we could not check this", which is shown as unknown and not as a failure.
  const gap = (message) => result("unknown", message, "monitoring-gap");
  // Takes the Supabase key from the settings, using the older setting if the newer one is empty.
  const key = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
  // Will hold the database's web address.
  let origin;
  // Checks that the address is safe to use.
  try {
    // Reads it from the settings.
    origin = new URL(env.SUPABASE_URL);
    // Rejects the address in any of these cases.
    if (
      // It is not a secure address.
      origin.protocol !== "https:" ||
      // It contains a user name.
      origin.username ||
      // It contains a password.
      origin.password ||
      // It has extra settings after a question mark.
      origin.search ||
      // It has something after a hash.
      origin.hash ||
      // It points to a page and not to the site itself.
      !["", "/"].includes(origin.pathname)
    )
      // Treats it as invalid.
      throw new Error("Invalid URL");
  // Handles a missing or invalid address.
  } catch {
    // Reports that the monitor is not set up properly.
    return gap("Database monitoring configuration is missing or invalid.");
  }
  // Reports the same if there is no key.
  if (!key) return gap("Database monitoring credentials are not configured.");
  // Reads which check is wanted.
  const target = service.check.target;
  // Lists the address used by each check.
  const paths = {
    // The database check reads the ID of one organiser.
    database: "/rest/v1/partners?select=id&limit=1",
    // The sign-in check asks whether that service is healthy.
    auth: "/auth/v1/health",
    // The capacity check reads the measurements.
    capacity: "/customer/v1/privileged/metrics",
    // The limits check reads the same measurements.
    limits: "/customer/v1/privileged/metrics",
  };
  // Reports a problem if the check is not one of these four.
  if (!paths[target]) return gap("Database monitoring target is invalid.");
  // Chooses how to prove who is asking.
  const headers =
    // The two checks that read measurements need one form.
    target === "capacity" || target === "limits"
      // Prepares the proof for those two checks.
      ? {
          // Sends the key in the form used for measurements.
          authorization: `Basic ${Buffer.from(`service_role:${key}`).toString("base64")}`,
        }
      // The other two checks need a different form.
      : {
          // Sends the key by itself.
          apikey: key,
          // Checks whether it is a newer kind of key.
          ...(key.startsWith("sb_secret_")
            // A newer key needs nothing more.
            ? {}
            // An older key must also be sent as a pass.
            : { authorization: `Bearer ${key}` }),
        };
  // Prepares a way to cancel the request.
  const controller = new AbortController();
  // Cancels it when the time limit is reached.
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  // Asks Supabase's management service, which has figures about the whole project.
  async function management(path) {
    // Reads the separate pass that it needs.
    const token = env.SUPABASE_MANAGEMENT_TOKEN;
    // Finds the project's ID.
    const projectRef = managementProjectRef(env);
    // Stops if either is missing.
    if (!token || !projectRef) throw new Error("management configuration");
    // Sends the request.
    const response = await fetchImpl(
      // Builds the address from the project's ID.
      `https://api.supabase.com/v1/projects/${projectRef}${path}`,
      {
        // Only reads.
        method: "GET",
        // Sends the pass.
        headers: { authorization: `Bearer ${token}` },
        // Fails if it is sent to another address, so that the pass stays safe.
        redirect: "error",
        // Lets the time limit cancel it.
        signal: controller.signal,
      },
    );
    // Handles an answer that is not a success.
    if (!response.ok) {
      // Closes the answer without reading it.
      await response.body?.cancel();
      // Stops with an error.
      throw new Error("management request");
    }
    // Reads the answer, within the size limit.
    return JSON.parse(await boundedText(response));
  }
  // Notes whether this check needs the measurements.
  const isMetrics = target === "capacity" || target === "limits";
  // Chooses how to fetch them.
  const loadMetrics =
    // Uses the shared fetch when there is one.
    supabaseMetrics ??
    // Makes its own otherwise.
    createSupabaseMetricsLoader({ fetchImpl, env, timeoutMs });
  // Runs the check, handling any failure at the end.
  try {
    // Will hold the answer's code.
    let status;
    // Will hold the answer's text.
    let body = null;
    // Will hold the answer itself.
    let response;
    // Handles the two checks that need measurements.
    if (isMetrics) {
      // Notes when the wait began.
      const waitStarted = Date.now();
      // Gets the measurements.
      const scrape = await loadMetrics();
      // Records how long it waited.
      sharedWaitMs = Date.now() - waitStarted;
      // Records how long the fetch itself took.
      sharedElapsedMs = scrape.elapsedMs;
      // Stops with an error if the fetch failed.
      if (scrape.failed) throw new Error("metrics");
      // Takes the answer's code.
      status = scrape.status;
      // Takes the measurements.
      body = scrape.body;
    // Handles the database and sign-in checks.
    } else {
      // Sends the request to the address for this check.
      response = await fetchImpl(new URL(paths[target], origin), {
        // Only reads.
        method: "GET",
        // Sends the proof chosen above.
        headers,
        // Fails if it is sent to another address, so that the key stays safe.
        redirect: "error",
        // Lets the time limit cancel it.
        signal: controller.signal,
      });
      // Takes the answer's code.
      status = response.status;
    }
    // Closes an answer that is not a success without reading it.
    if (status < 200 || status >= 300) await response?.body?.cancel();
    // Checks whether Supabase says that there were too many requests.
    if (status === 429)
      // Reports a partial problem.
      return result(
        // Uses the "degraded" status.
        "degraded",
        // Explains that Supabase is limiting the monitor's requests.
        "Supabase is rate limiting monitoring requests (HTTP 429).",
      );
    // Checks whether Supabase had an error of its own.
    if (status >= 500)
      // Reports an outage.
      return result("outage", "Supabase returned a server error.");
    // Checks for any other answer that is not a success.
    if (status < 200 || status >= 300)
      // Reports that the check could not be done.
      return gap(
        // Points to the monitor's set-up as the likely cause.
        "Supabase monitoring access failed; check collector configuration.",
      );
    // Reads the answer for the database and sign-in checks.
    if (!isMetrics) body = await boundedText(response);
    // Handles the two checks about how full things are.
    if (target === "capacity" || target === "limits") {
      // Works out how full the database is.
      const usage = capacity(body);
      // Checks whether that worked.
      if (!usage)
        // Reports that the measurements are incomplete.
        return gap("Database capacity metrics are incomplete or invalid.");
      // Handles the limits check.
      if (target === "limits") {
        // Turns a size into readable units.
        const formatBytes = (value) => {
          // Shows small sizes in KiB.
          if (value < 1024 ** 2) return `${Math.round(value / 1024)} KiB`;
          // Shows medium sizes in MiB.
          if (value < 1024 ** 3) return `${(value / 1024 ** 2).toFixed(1)} MiB`;
          // Shows large sizes in GiB.
          return `${(value / 1024 ** 3).toFixed(2)} GiB`;
        };
        // This text is public: no sign-in limits and no account totals.
        // Prepares the sentence about request numbers.
        let managementSummary =
          // Starts by saying that they are not collected.
          "Management API request usage is not collected.";
        // Tries to get them, as an optional extra.
        try {
          // Asks the management service.
          const usageResponse = await management(
            // Uses the address for counts of requests.
            "/analytics/endpoints/usage.api-counts",
          );
          // Adds up the figures.
          const usageTotals = managementUsage(usageResponse?.result);
          // Gives up if the figures look wrong.
          if (!usageTotals) throw new Error("management response");
          // Writes the sentence with the four totals.
          managementSummary = `Supabase Management API requests across the latest ${usageTotals.samples} one-minute samples: Auth ${usageTotals.auth}; Realtime ${usageTotals.realtime}; REST ${usageTotals.rest}; Storage ${usageTotals.storage}.`;
        // Handles a failure by keeping the "not collected" sentence.
        } catch {
          // The direct product metrics stay useful when optional management
          // analytics are denied or unavailable; no usage is fabricated.
        }
        // Prepares the words about live-update subscriptions.
        const realtimeSummary =
          // Checks whether Supabase sent that number.
          usage.realtimeSubscriptions === null
            // Says so if it did not, instead of showing a made-up zero.
            ? "active Realtime subscriptions not reported"
            // Otherwise shows the number.
            : `${Math.round(usage.realtimeSubscriptions)} active Realtime subscriptions`;
        // Prepares the words about the pooler, the helper that shares database connections.
        const poolerSummary =
          // Checks that Supabase sent both the number in use and a real limit to compare it with.
          usage.poolerActiveClients === null || !usage.poolerClientLimit
            // Says that it was not reported if either is missing.
            ? "pooler client connections not reported"
            // Otherwise shows the number in use and the limit.
            : `${Math.round(usage.poolerActiveClients)} / ${Math.round(usage.poolerClientLimit)} pooler client connections`;
        // Gives the result.
        return result(
          // Checks whether connections or disk are at least 80 percent full.
          usage.connections >= 0.8 || usage.disk >= 0.8
            // Reports a partial problem if so.
            ? "degraded"
            // Reports that all is well if not.
            : "operational",
          // Writes the public message with disk, connections, live updates and pooler use, and says what is not measured. The status page's service row reads the numbers back out of this wording.
          `Live Supabase product limits: database disk ${formatBytes(usage.diskUsage.used)} / ${formatBytes(usage.diskUsage.limit)} (${Math.round(usage.disk * 100)}%); busiest database connection pool ${Math.round(usage.connection.used)} / ${Math.round(usage.connection.limit)} (${Math.round(usage.connections * 100)}%); ${realtimeSummary}; ${poolerSummary}. ${managementSummary} Organization plan allowances, MAU, egress and Storage billing usage are not inferred.`,
        );
      }
      // For the capacity check, finds which of the two is fuller.
      const resource =
        // Names it as connections or disk.
        usage.connections >= usage.disk ? "connection" : "filesystem";
      // Checks whether either is at least 95 percent full.
      if (usage.connections >= 0.95 || usage.disk >= 0.95)
        // Gives that result.
        return result(
          // Reports a partial problem.
          "degraded",
          // Says which one it is.
          `Database ${resource} capacity is at least 95% utilized.`,
        );
      // Checks whether either is at least 80 percent full.
      if (usage.connections >= 0.8 || usage.disk >= 0.8)
        // Gives that result.
        return result(
          // Reports a partial problem.
          "degraded",
          // Says which one it is.
          `Database ${resource} capacity is at least 80% utilized.`,
        );
      // Handles a database with enough room.
      return result(
        // Reports that all is well.
        "operational",
        // Says that more than 20 percent is still free.
        "Database connections and disk have more than 20% headroom.",
      );
    }
    // Reads the answer of the database or sign-in check.
    const parsed = JSON.parse(body);
    // Checks that the database's answer looks right.
    if (
      // This part is only for the database check.
      target === "database" &&
      // The answer must be a list.
      (!Array.isArray(parsed) ||
        // It must have no more than one entry.
        parsed.length > 1 ||
        // The entry must have an ID.
        parsed.some((row) => !row || typeof row.id !== "string"))
    )
      // Reports that the answer was not as expected.
      return gap("Database read returned an unexpected response.");
    // Checks that the sign-in service's answer looks right.
    if (
      // This part is only for the sign-in check.
      target === "auth" &&
      // There must be an answer.
      (!parsed ||
        // It must be a set of named values.
        typeof parsed !== "object" ||
        // It must come from GoTrue, Supabase's sign-in program.
        parsed.name !== "GoTrue" ||
        // It must state a version.
        typeof parsed.version !== "string")
    )
      // Reports that the answer was not as expected.
      return gap("Authentication health returned an unexpected response.");
    // Checks whether the answer took 3 seconds or more.
    if (Date.now() - started >= 3000)
      // Gives that result.
      return result(
        // Reports a partial problem.
        "degraded",
        // Says that Supabase was slow.
        "Supabase responded slowly to the read-only health check.",
      );
    // Handles a good and quick answer.
    return result(
      // Reports that all is well.
      "operational",
      // Chooses the wording for the check that was run.
      target === "database"
        // Used for the database check.
        ? "Read-only database query succeeded."
        // Used for the sign-in check.
        : "Authentication health endpoint responded successfully.",
    );
  // Handles anything that went wrong along the way.
  } catch {
    // Reports that the check could not be done.
    return gap(
      // Explains the possible reasons without giving private details.
      "Supabase health could not be verified; request failed, timed out, or returned invalid data.",
    );
  // Always does this at the end.
  } finally {
    // Stops the timer.
    clearTimeout(timer);
  }
}
