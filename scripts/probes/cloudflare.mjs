// Checks on the health of Furries PH's Cloudflare services and prepares the result shown on status.furries.ph.
// It asks Cloudflare for recent error and usage figures. The public result describes daily use only in words and shares, never as exact amounts. It runs in the background collector, not in visitors' browsers.

// Collector-only. GraphQL bodies, identifiers and credentials never enter public results.
// Sources: developers.cloudflare.com/analytics/graphql-api/tutorials/querying-workers-metrics/
// and developers.cloudflare.com/workers/observability/metrics-and-analytics/
// The Cloudflare address that answers questions about traffic and errors.
const ENDPOINT = "https://api.cloudflare.com/client/v4/graphql";
// The base address for Cloudflare's other account information.
const API = "https://api.cloudflare.com/client/v4";
// The length of a day in milliseconds.
const DAY = 86_400_000;
// Defines a check that a value is a real, usable number.
const number = (value) =>
  // The value must be a number, must not be endless and must not be below zero.
  typeof value === "number" && Number.isFinite(value) && value >= 0;
// The result is public: the use of a daily allowance is a level in words, never
// a count. app/lib/usage-level.ts and the platform API read these words.
// Turns the use of a daily allowance into a public description. It takes the amount used and the limit.
const usageLevel = (used, limit) =>
  // Checks whether the whole allowance has been used.
  used >= limit
    // Calls that "limit reached".
    ? "limit reached"
    // Otherwise checks whether at least 85 percent has been used.
    : used * 100 >= limit * 85
      // Calls that "very high".
      ? "very high"
      // Otherwise checks whether at least 60 percent has been used.
      : used * 100 >= limit * 60
        // Calls that "high".
        ? "high"
        // Calls anything lower "normal".
        : "normal";
// A share of the traffic, never its amount: amounts add up to the daily use.
// Describes a part of the traffic as a percentage, so that the real amounts stay private.
const share = (part, total) => {
  // Says 0 percent when there is nothing to report.
  if (!part) return "0 percent";
  // Says 100 percent when the part is the whole.
  if (part >= total) return "100 percent";
  // Works out the percentage, rounded, and never shows more than 99 for something incomplete.
  const percent = Math.min(99, Math.round((part / total) * 100));
  // Gives the percentage, or "less than 1 percent" when it rounds down to nothing.
  return percent ? `${percent} percent` : "less than 1 percent";
};
// Writes a warning when usage is very high. It takes the name of the allowance and its level.
const usageWarning = (name, level) =>
  // Checks whether the limit has been reached.
  level === "limit reached"
    // Says that the account's allowance has been used up.
    ? `${name} usage has reached the account quota.`
    // Otherwise checks for very high use.
    : level === "very high"
      // Says that the allowance is nearly used up.
      ? `${name} usage is approaching the account quota.`
      // Gives no warning for lower levels.
      : null;

// The main check, which runs one Cloudflare check and gives back a status, a message and the time taken.
export async function probeCloudflare(
  // The service being checked, taken from the status page's list of services.
  service,
  {
    // Uses the normal way of making web requests, which tests can replace.
    fetchImpl = fetch,
    // Reads private settings, such as keys, from the machine the check runs on.
    env = process.env,
    // Uses the current time, which tests can replace.
    now = () => new Date(),
    // Gives up after 10 seconds in total unless told otherwise.
    timeoutMs = 10000,
  // Uses all of these standard choices if none are given.
  } = {},
// The steps of the check start here.
) {
  // Notes the time of this check.
  const date = now();
  // Starts a timer to measure how long it takes.
  const started = performance.now();
  // Defines how a result is put together from a status, a message and how it was found out.
  const result = (status, message, evidence = "direct") => ({
    // Says which service the result is for.
    serviceId: service.id,
    // Includes the status, such as working, degraded or down.
    status,
    // Includes when the check was made.
    checkedAt: date.toISOString(),
    // Includes how long it took in milliseconds.
    latencyMs: Math.round(performance.now() - started),
    // Includes the message for people to read.
    message,
    // Includes whether this was measured directly or could not be measured.
    evidence,
  });
  // Defines the result for when the service could not be measured, which is not the same as being broken.
  const gap = (message) => result("unknown", message, "monitoring-gap");
  // Checks that this service asks for one of the two known checks: "workers" (is our code running) or "requests" (account usage).
  if (!["workers", "requests"].includes(service.check?.target))
    // Reports a gap if the check is unknown.
    return gap("Cloudflare monitoring target is invalid.");
  // Checks whether any needed setting is missing.
  if (
    // The key for reading Cloudflare's figures.
    !env.CLOUDFLARE_API_TOKEN ||
    // The reference of the Cloudflare account.
    !env.CLOUDFLARE_ACCOUNT_ID ||
    // The name of the program to check, needed only for the "workers" check.
    (service.check?.target === "workers" && !env.CLOUDFLARE_WORKER_NAME)
  )
    // Reports that the check could not be made.
    return gap(
      // Explains that keys and settings are needed.
      "Cloudflare account analytics monitoring needs collector credentials and scope.",
    );
  // Prepares a way to cancel all requests at once.
  const controller = new AbortController();
  // Cancels them when the time limit is up.
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  // Asks Cloudflare a question about traffic and errors. It takes the question and its details, and gives back the figures.
  async function query(query, variables) {
    // Sends the request to the traffic figures address.
    const response = await fetchImpl(ENDPOINT, {
      // Uses a request that carries data.
      method: "POST",
      // Refuses to be sent on to a different address.
      redirect: "error",
      // Lets the time limit cancel the request.
      signal: controller.signal,
      // Adds information about the request.
      headers: {
        // Proves that we may read this account's figures.
        authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}`,
        // Says that the request holds structured data.
        "content-type": "application/json",
      },
      // Includes the question and its details.
      body: JSON.stringify({ query, variables }),
    });
    // Checks whether Cloudflare refused or failed.
    if (!response.ok) {
      // Throws away the rest of the response.
      await response.body?.cancel();
      // Stops, noting separately when we asked too often.
      throw new Error(response.status === 429 ? "rate-limit" : "analytics");
    }
    // Limit even authenticated upstream responses; no provider body is echoed.
    // Prepares to read the answer piece by piece.
    const reader = response.body?.getReader();
    // Stops if there is no answer to read.
    if (!reader) throw new Error("analytics");
    // Starts counting the size of the answer.
    let size = 0;
    // Starts a list of the pieces received.
    const chunks = [];
    // Keeps reading until the answer ends.
    while (true) {
      // Reads the next piece.
      const { done, value } = await reader.read();
      // Stops reading when there is nothing left.
      if (done) break;
      // Adds the piece to the total size.
      size += value.byteLength;
      // Checks whether the answer is over 256,000 bytes.
      if (size > 256_000) {
        // Stops the download if it is too big.
        await reader.cancel();
        // Treats that as a failed check.
        throw new Error("analytics");
      }
      // Keeps the piece.
      chunks.push(value);
    }
    // Joins the pieces and reads them as structured data.
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    // Checks whether Cloudflare reported any errors.
    if (
      // Looks for an error section in the answer.
      body.errors != null &&
      // Counts it unless it is just an empty list.
      (!Array.isArray(body.errors) || body.errors.length)
    )
      // Treats reported errors as a failed check.
      throw new Error("analytics");
    // Stops if the expected figures are missing.
    if (!body.data?.viewer) throw new Error("analytics");
    // Gives back the figures.
    return body.data.viewer;
  }
  // Asks Cloudflare how many log events were recorded between two times, and gives back the total.
  async function telemetryEvents(start, end) {
    // Sends the request.
    const response = await fetchImpl(
      // Uses the address for this account's logs.
      `${API}/accounts/${encodeURIComponent(env.CLOUDFLARE_ACCOUNT_ID)}/workers/observability/telemetry/query`,
      {
        // Uses a request that carries data.
        method: "POST",
        // Refuses to be sent on to a different address.
        redirect: "error",
        // Lets the time limit cancel the request.
        signal: controller.signal,
        // Adds information about the request.
        headers: {
          // Proves that we may read this account's logs.
          authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}`,
          // Says that the request holds structured data.
          "content-type": "application/json",
        },
        // Describes what is wanted.
        body: JSON.stringify({
          // Gives the question a name.
          queryId: "status-page-observability-events",
          // Sets the start and end times.
          timeframe: { from: start, to: end },
          // Asks for totals and not for individual entries.
          chartType: "aggregate",
          // Leaves out the breakdown over time.
          ignoreSeries: true,
          // Asks Cloudflare not to save this as a stored query.
          dry: true,
          // Asks for a simple count of events.
          parameters: { calculations: [{ operator: "count", alias: "events" }] },
        }),
      },
    );
    // Checks whether Cloudflare refused or failed.
    if (!response.ok) {
      // Throws away the rest of the response.
      await response.body?.cancel();
      // Stops this check.
      throw new Error("telemetry");
    }
    // Prepares to read the answer piece by piece.
    const reader = response.body?.getReader();
    // Stops if there is no answer to read.
    if (!reader) throw new Error("telemetry");
    // Starts counting the size of the answer.
    let size = 0;
    // Starts a list of the pieces received.
    const chunks = [];
    // Reads the answer, making sure the connection is closed afterwards.
    try {
      // Keeps reading until the answer ends.
      while (true) {
        // Reads the next piece.
        const { done, value } = await reader.read();
        // Stops reading when there is nothing left.
        if (done) break;
        // Adds the piece to the total size.
        size += value.byteLength;
        // Stops if the answer is over 256,000 bytes.
        if (size > 256_000) throw new Error("telemetry");
        // Keeps the piece.
        chunks.push(value);
      }
    // Runs whether or not reading worked.
    } finally {
      // Closes the connection and ignores any problem in doing so.
      await reader.cancel().catch(() => {});
    }
    // Makes room for the answer.
    let body;
    // Tries to understand the answer.
    try {
      // Joins the pieces and reads them as structured data.
      body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    // Runs if the answer cannot be understood.
    } catch {
      // Stops this check.
      throw new Error("telemetry");
    }
    // Checks that Cloudflare says the request worked and that it sent calculations.
    if (body?.success !== true || !Array.isArray(body?.result?.calculations))
      // Stops this check if not.
      throw new Error("telemetry");
    // Looks through the calculations.
    const aggregate = body.result.calculations
      // Gathers all their totals into one list.
      .flatMap((calculation) => calculation?.aggregates ?? [])
      // Picks the first one with a usable number.
      .find((candidate) => number(candidate?.value) || number(candidate?.count));
    // Takes the number from whichever of two places it is in.
    const total = aggregate?.value ?? aggregate?.count;
    // Stops if no usable number was found.
    if (!number(total)) throw new Error("telemetry");
    // Gives back the number of events.
    return total;
  }
  // Counts what exists in the Cloudflare account, such as programs, sites and stores.
  async function liveAccountInventory() {
    // Lists what to count and where to ask.
    const paths = [
      // Programs that run on Cloudflare's servers, called Workers.
      ["Worker scripts", "workers/scripts?per_page=100"],
      // Websites hosted with Cloudflare Pages.
      ["Pages projects", "pages/projects"],
      // Simple key and value stores.
      ["KV namespaces", "storage/kv/namespaces?per_page=100"],
      // File storage areas, whose list sits one level deeper in the answer.
      ["R2 buckets", "r2/buckets?per_page=100", "buckets"],
      // Groups of small lasting stores, called Durable Objects.
      ["Durable Object namespaces", "workers/durable_objects/namespaces?per_page=100"],
      // Small databases.
      ["D1 databases", "d1/database?per_page=100"],
      // Queues of waiting jobs.
      ["Queues", "queues?per_page=100"],
    ];
    // Defines how one of these is counted.
    const read = async ([label, path, collectionKey]) => {
      // Sends the request.
      const response = await fetchImpl(
        // Builds the address for this account and this kind of item.
        `${API}/accounts/${encodeURIComponent(env.CLOUDFLARE_ACCOUNT_ID)}/${path}`,
        {
          // Only reads, and changes nothing.
          method: "GET",
          // Refuses to be sent on to a different address.
          redirect: "error",
          // Lets the time limit cancel the request.
          signal: controller.signal,
          // Proves that we may read this account.
          headers: { authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}` },
        },
      );
      // Checks whether Cloudflare refused or failed.
      if (!response.ok) {
        // Throws away the rest of the response.
        await response.body?.cancel();
        // Stops this count.
        throw new Error("inventory");
      }
      // Prepares to read the answer piece by piece.
      const reader = response.body?.getReader();
      // Stops if there is no answer to read.
      if (!reader) throw new Error("inventory");
      // Starts counting the size of the answer.
      let size = 0;
      // Starts a list of the pieces received.
      const chunks = [];
      // Reads the answer, making sure the connection is closed afterwards.
      try {
        // Keeps reading until the answer ends.
        while (true) {
          // Reads the next piece.
          const { done, value } = await reader.read();
          // Stops reading when there is nothing left.
          if (done) break;
          // Adds the piece to the total size.
          size += value.byteLength;
          // Stops if the answer is over 128,000 bytes.
          if (size > 128_000) throw new Error("inventory");
          // Keeps the piece.
          chunks.push(value);
        }
      // Runs whether or not reading worked.
      } finally {
        // Closes the connection and ignores any problem in doing so.
        await reader.cancel().catch(() => {});
      }
      // Makes room for the answer.
      let body;
      // Tries to understand the answer.
      try {
        // Joins the pieces and reads them as structured data.
        body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      // Runs if the answer cannot be understood.
      } catch {
        // Stops this count.
        throw new Error("inventory");
      }
      // Takes the total number that Cloudflare gives, if any.
      const total = body?.result_info?.total_count;
      // Finds the list of items in the answer.
      const collection = collectionKey ? body?.result?.[collectionKey] : body?.result;
      // Checks that the request worked and that there is a list.
      if (body?.success !== true || !Array.isArray(collection))
        // Stops this count if not.
        throw new Error("inventory");
      // Uses Cloudflare's total if it is a usable number.
      if (number(total)) return { label, count: total };
      // Otherwise counts the items in the list received.
      return { label, count: collection.length };
    };
    // Makes all the counts at the same time. If one fails, they all count as unavailable.
    return Promise.all(paths.map(read));
  }
  // Adds up calls and failures for our programs between two times, either for one program or for the whole account.
  async function workers(start, end, scoped) {
    // Asks Cloudflare for the figures.
    const viewer = await query(
      // Writes the question: for this account and these two times, and for one named program if wanted.
      // It asks for up to 100 groups of calls, sorted by how the calls ended.
      // For each group it asks for the number of calls, errors and further requests those calls made.
      `query Monitor($account: string, $start: string, $end: string${scoped ? ", $script: string" : ""}) {
      viewer { accounts(filter: {accountTag: $account}) {
        workersInvocationsAdaptive(limit: 100, filter: {datetime_geq: $start, datetime_lt: $end${scoped ? ", scriptName: $script" : ""}}) {
          dimensions { status } sum { requests errors subrequests }
        }
      }}
    }`,
      {
        // Gives the account to look at.
        account: env.CLOUDFLARE_ACCOUNT_ID,
        // Gives the start time.
        start: new Date(start).toISOString(),
        // Gives the end time.
        end: new Date(end).toISOString(),
        // Adds the program's name when only one is wanted.
        ...(scoped ? { script: env.CLOUDFLARE_WORKER_NAME } : {}),
      },
    );
    // Stops if the answer is not about exactly one account.
    if (viewer.accounts?.length !== 1) throw new Error("analytics");
    // Picks out the groups of calls.
    const rows = viewer.accounts[0].workersInvocationsAdaptive;
    // Checks for no groups, or so many that some may have been left out.
    if (!Array.isArray(rows) || !rows.length || rows.length >= 100)
      // Stops this check in either case.
      throw new Error("analytics");
    // Starts the total of calls.
    let requests = 0,
      // Starts the total of failures.
      errors = 0,
      // Starts the total of calls that ran out of an allowed resource.
      resources = 0;
    // Goes through each group.
    for (const row of rows) {
      // Checks that the group's figures make sense.
      if (
        // The number of calls must be usable.
        !number(row.sum?.requests) ||
        // The number of errors must be usable.
        !number(row.sum?.errors) ||
        // The number of further requests must be usable.
        !number(row.sum?.subrequests) ||
        // The way the calls ended must be given.
        typeof row.dimensions?.status !== "string" ||
        // There cannot be more errors than calls.
        row.sum.errors > row.sum.requests
      )
        // Stops this check if anything is wrong.
        throw new Error("analytics");
      // Adds this group's calls.
      requests += row.sum.requests;
      // Notes how these calls ended.
      const status = row.dimensions.status;
      // Checks whether the calls ended normally or the visitor simply left.
      errors += ["success", "clientDisconnected"].includes(status)
        // In that case counts only the errors reported.
        ? row.sum.errors
        // Otherwise counts every call in the group as failed.
        : Math.max(row.sum.errors, row.sum.requests);
      // Checks whether the calls ended because they used too much time or memory.
      if (/exceeded|limit|memory|cpu/i.test(status))
        // Counts them as resource failures too.
        resources += row.sum.requests;
    }
    // Gives back the three totals.
    return { requests, errors, resources };
  }
  // Starts the check itself.
  try {
    // Handles the check of one program, chosen in the settings.
    if (service.check?.target === "workers") {
      // Asks for its figures.
      const metrics = await workers(
        // Starts 15 minutes ago.
        date.getTime() - 15 * 60_000,
        // Ends now.
        date.getTime(),
        // Looks only at that one program.
        true,
      );
      // Checks whether there were no calls at all.
      if (!metrics.requests)
        // Reports that it could not be measured.
        return gap(
          // Explains that recent use is needed to judge it.
          "No recent Worker invocation evidence; runtime monitoring needs traffic.",
        );
      // Checks whether anything failed.
      if (metrics.errors)
        // Reports a problem.
        return result(
          // Calls it an outage if every call failed, otherwise degraded.
          metrics.errors >= metrics.requests ? "outage" : "degraded",
          // Checks whether some calls ran out of time or memory.
          metrics.resources
            // Gives the share of calls that hit a limit and the share that failed.
            ? `Worker resource-limit failures: ${share(metrics.resources, metrics.requests)}; execution failures: ${share(metrics.errors, metrics.requests)} of the calls in the last 15 minutes (analytics estimates).`
            // Otherwise gives only the share that failed.
            : `Worker execution failures: ${share(metrics.errors, metrics.requests)} of the calls in the last 15 minutes (analytics estimates).`,
        );
      // Reports that all is well.
      return result(
        // The status is "operational".
        "operational",
        // Explains that no failures were seen, and that the program's own replies are checked elsewhere.
        "Recent Worker invocations show no execution failures (analytics estimate). Application HTTP responses are checked separately.",
      );
    }
    // Otherwise checks the whole account, starting with the daily limit on calls from the settings.
    const daily = env.CLOUDFLARE_DAILY_REQUEST_LIMIT;
    // Reads the daily limit on log events.
    const observabilityDaily = env.CLOUDFLARE_DAILY_OBSERVABILITY_LIMIT;
    // Reads the monthly limit on build minutes, the time spent preparing new versions.
    const buildMinutesMonthly = env.CLOUDFLARE_MONTHLY_BUILD_MINUTES_LIMIT;
    // Checks that the limits are sensible.
    if (
      // Looks at all three limits.
      ![daily, observabilityDaily, buildMinutesMonthly]
        // Ignores limits that are not set.
        .filter(Boolean)
        // Requires every remaining one to pass.
        .every(
          // Looks at one limit.
          (value) =>
            // It must contain only digits.
            /^\d+$/.test(value) &&
            // It must be a size the computer can handle exactly.
            Number.isSafeInteger(Number(value)) &&
            // It must be more than zero.
            Number(value) > 0,
        )
    )
      // Reports that the check could not be made.
      return gap(
        // Explains that the limits in the settings are wrong.
        "Cloudflare request monitoring has invalid configured usage limits.",
      );
    // Starts a list of facts to report.
    const details = [],
      // Starts a list of warnings.
      warnings = [],
      // Starts a list of things that could not be measured.
      gaps = [];
    // Works out when today began in UTC, the shared world time.
    const startOfDay = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
    // Gets the account's calls so far today.
    const dayUsage = await workers(startOfDay, date.getTime(), false);
    // Checks whether a daily limit is set.
    if (daily) {
      // Works out how close today's use is to that limit.
      const level = usageLevel(dayUsage.requests, Number(daily));
      // Adds a fact to the report.
      details.push(
        // Says the level in words, without the number.
        `Cloudflare dashboard Worker requests today: ${level} (analytics estimate against the account quota).`,
      );
      // Prepares a warning if the use is very high.
      const warning = usageWarning("Daily Worker request", level);
      // Adds the warning if there is one.
      if (warning) warnings.push(warning);
    // Handles the case where no limit is set.
    } else {
      // Says that no level can be given.
      details.push("Cloudflare Worker requests today: no level; the account quota is not configured.");
    }
    // Checks whether a daily limit on log events is set.
    if (observabilityDaily) {
      // Tries to measure it.
      try {
        // Gets today's number of log events.
        const observedEvents = await telemetryEvents(startOfDay, date.getTime());
        // Works out how close that is to the limit.
        const level = usageLevel(observedEvents, Number(observabilityDaily));
        // Adds the level to the report in words.
        details.push(`Cloudflare dashboard Observability events today: ${level} (live telemetry query).`);
        // Prepares a warning if the use is very high.
        const warning = usageWarning("Daily Observability event", level);
        // Adds the warning if there is one.
        if (warning) warnings.push(warning);
      // Runs if the number could not be read.
      } catch {
        // Says that the number is unavailable and shows only the limit.
        details.push(`Cloudflare dashboard Observability events today: unavailable / ${Number(observabilityDaily)}; no verified event total was returned by the account telemetry query.`);
      }
    }
    // Checks whether a build minute limit is set.
    if (buildMinutesMonthly)
      // Shows the limit and says that its use is not measured.
      details.push(`Cloudflare dashboard Workers build minutes this month: unavailable / ${Number(buildMinutesMonthly)}; build-minute use is not measured.`);
    // Tries to count what is in the account.
    try {
      // Gets all the counts.
      const inventory = await liveAccountInventory();
      // Defines a short way to look up one count by name.
      const count = (label) => inventory.find((item) => item.label === label).count;
      // Adds a fact to the report.
      details.push(
        // Lists how many programs, sites, stores, databases and queues there are.
        `Live Cloudflare account inventory: ${count("Worker scripts")} Worker scripts, ${count("Pages projects")} Pages projects, ${count("KV namespaces")} KV namespaces, ${count("R2 buckets")} R2 buckets and ${count("Durable Object namespaces")} Durable Object namespaces; ${count("D1 databases")} D1 databases and ${count("Queues")} Queues.`,
      );
      // Adds another fact to the report.
      details.push(
        // Explains that plain website files are free without limit, and that costs are not measured here.
        "Daily limit scope for active products: static Pages assets are free and unlimited. Product billing usage is not measured.",
      );
    // Runs if the counts could not be read.
    } catch {
      // Records this as something not measured.
      gaps.push(
        // Explains what is missing.
        "Live Cloudflare product inventory is unavailable; per-product daily limit scope could not be confirmed.",
      );
    }
    // Checks whether a website area, called a zone, is set.
    if (!env.CLOUDFLARE_ZONE_ID)
      // Records that website replies are not being checked.
      gaps.push("Zone response-code monitoring is not configured.");
    // Otherwise checks them.
    else {
      // Tries to read the figures.
      try {
        // Asks Cloudflare for the figures.
        const viewer = await query(
          // Writes the question: for this zone and between these two times.
          // It asks for up to 1,000 groups of website requests, sorted by the reply number that visitors received.
          // For each group it asks how many requests there were.
          `query MonitorZone($zone: string, $start: Time, $end: Time) {
          viewer { zones(filter: {zoneTag: $zone}) {
            httpRequestsAdaptiveGroups(limit: 1000, filter: {datetime_geq: $start, datetime_lt: $end}) {
              count dimensions { edgeResponseStatus }
            }
          }}
        }`,
          {
            // Gives the zone to look at.
            zone: env.CLOUDFLARE_ZONE_ID,
            // Starts 15 minutes ago.
            start: new Date(date.getTime() - 15 * 60_000).toISOString(),
            // Ends now.
            end: date.toISOString(),
          },
        );
        // Picks out the groups of requests.
        const rows =
          // Checks that the answer is about exactly one zone.
          viewer.zones?.length === 1
            // Uses that zone's groups.
            ? viewer.zones[0].httpRequestsAdaptiveGroups
            // Uses nothing otherwise.
            : null;
        // Checks that the figures can be trusted.
        if (
          // There must be a list.
          !Array.isArray(rows) ||
          // The list must not be empty.
          !rows.length ||
          // The list must not be so long that some may have been left out.
          rows.length >= 1000 ||
          // No group may have a problem.
          rows.some(
            // Looks at one group.
            (row) =>
              // Its count must be usable.
              !number(row.count) ||
              // Its reply number must be a whole number.
              !Number.isInteger(row.dimensions?.edgeResponseStatus),
          )
        )
          // Stops this part if anything is wrong.
          throw new Error("analytics");
        // Stops this part if there were no requests at all.
        if (!rows.some((row) => row.count > 0)) throw new Error("analytics");
        // Adds up all the requests.
        const total = rows.reduce((sum, row) => sum + row.count, 0);
        // Starts working out how many were turned away for coming too fast.
        const throttled = rows
          // Picks the replies numbered 429, which means "too many requests".
          .filter((row) => row.dimensions.edgeResponseStatus === 429)
          // Adds them up.
          .reduce((sum, row) => sum + row.count, 0);
        // Starts working out how many failed because of a server fault.
        const failed = rows
          // Picks the replies numbered 500 and above.
          .filter((row) => row.dimensions.edgeResponseStatus >= 500)
          // Adds them up.
          .reduce((sum, row) => sum + row.count, 0);
        // Adds a fact to the report.
        details.push(
          // Gives both as shares of all requests.
          `Last 15 minutes across the zone: ${share(throttled, total)} HTTP 429, ${share(failed, total)} HTTP 5xx (analytics estimates).`,
        );
        // Checks whether any request was turned away.
        if (throttled > 0)
          // Adds a warning.
          warnings.push(
            // Says that some visitors were told to slow down.
            "HTTP 429 rate-limited responses observed across the monitored zone.",
          );
        // Checks whether any request failed.
        if (failed > 0)
          // Adds a warning.
          warnings.push(
            // Says that server errors were seen.
            "HTTP server errors observed across the monitored zone.",
          );
      // Runs if the figures could not be read or trusted.
      } catch {
        // Records this as something not measured.
        gaps.push(
          // Explains what is missing.
          "Zone response-code analytics are unavailable or incomplete.",
        );
      }
    }
    // Checks whether there are any warnings.
    if (warnings.length)
      // Reports "degraded", with the warnings first, then the facts, then what could not be measured.
      return result("degraded", [...warnings, ...details, ...gaps].join(" "));
    // Account-wide quota telemetry remains useful even when a supplemental zone or product meter is unavailable.
    // Checks whether anything could not be measured.
    if (gaps.length)
      // Adds that to the facts.
      details.push(`Additional monitoring detail: ${gaps.join(" ")}`);
    // Reports the account's status.
    return result(
      // The status is "operational".
      "operational",
      // Says that usage is below the warning levels only if there is a daily limit to compare with. Then lists the facts and notes that the figures are estimates.
      `${daily ? "Account request usage is below configured warning levels. " : ""}${details.join(" ")} Analytics are sampled estimates, not billing totals.`,
    );
  // Runs if a main request failed.
  } catch (error) {
    // Reports that the check could not be made.
    return gap(
      // Checks whether we had asked Cloudflare too often.
      error.message === "rate-limit"
        // Says so if that was the reason.
        ? "Cloudflare analytics API request limit reached; monitoring evidence is unavailable."
        // Otherwise says that the figures are unavailable, refused or incomplete.
        : "Cloudflare analytics are unavailable, denied, empty or incomplete; monitoring evidence is unavailable.",
    );
  // Runs at the end in every case.
  } finally {
    // Stops the time limit, which is no longer needed.
    clearTimeout(timer);
  }
}
