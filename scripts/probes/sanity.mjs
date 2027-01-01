// A check that asks Sanity, the service that stores Furries PH's editor content and images, whether it is working and how full it is.
// It runs for status.furries.ph, the page that shows whether services are up. It gathers only totals, never names or contents.

// Server-only public Content Lake aggregate. Asset identifiers and documents
// never leave this probe; only aggregate media counts and byte totals publish.
// Sets the largest answer it will read: 128 KB.
const MAX_BODY = 128 * 1024;

// Reads and checks the settings that say which Sanity store to ask.
function settings(env) {
  // Reads the Sanity project's code.
  const project = env.SANITY_PROJECT_ID;
  // Reads the name of the dataset, one named collection of content.
  const dataset = env.SANITY_DATASET;
  // Reads which dated version of Sanity's service to use, or a built-in one if none is set.
  const version = env.SANITY_API_VERSION || "2026-05-19";
  // Checks that all three look right.
  if (
    // The project code must be text.
    typeof project !== "string" ||
    // It must be 8 to 32 letters and digits.
    !/^[a-z0-9]{8,32}$/i.test(project) ||
    // The dataset name must be text.
    typeof dataset !== "string" ||
    // It must start with a letter or digit, use only simple characters and be at most 64 long.
    !/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(dataset) ||
    // The version must be text.
    typeof version !== "string" ||
    // It must look like a date, with or without a "v" in front.
    !/^v?20\d\d-\d\d-\d\d$/.test(version)
  )
    // Gives nothing if any of them is wrong.
    return null;
  // Gives back the three settings, adding the "v" to the version if it is missing.
  return { project, dataset, version: version.startsWith("v") ? version : `v${version}` };
}

// Reads an answer as structured data, but refuses one that is too large.
async function boundedJson(response) {
  // Gets ready to read the answer piece by piece.
  const reader = response.body?.getReader();
  // Fails if there is nothing to read.
  if (!reader) throw new Error("missing body");
  // Starts an empty pile for the pieces.
  const chunks = [];
  // Starts counting the size at zero.
  let size = 0;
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
      if (size > MAX_BODY) throw new Error("oversized body");
      // Keeps the piece.
      chunks.push(value);
    }
  // Always does the next step, even after a failure.
  } finally {
    // Closes the connection and ignores any problem in doing so.
    await reader.cancel().catch(() => {});
  }
  // Joins the pieces and reads them as structured data.
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

// Checks that a value is a whole number of zero or more.
const whole = (value) => Number.isSafeInteger(value) && value >= 0;
// Checks that a value is a whole number above zero.
const positiveWhole = (value) => Number.isSafeInteger(value) && value > 0;
// Turns a size into words people can read.
const formatBytes = (bytes) => {
  // Shows very small sizes in bytes.
  if (bytes < 1024) return `${bytes} B`;
  // Shows sizes under about a million bytes in KiB (thousands of bytes).
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KiB`;
  // Shows sizes under about a billion bytes in MiB (millions of bytes).
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(2)} MiB`;
  // Shows anything larger in GiB (billions of bytes).
  return `${(bytes / 1024 ** 3).toFixed(2)} GiB`;
};

// Reads the storage limits that Furries PH has entered in the settings.
function configuredPoolLimits(env) {
  // Reads the limit on the total size of images and files.
  const assetBytes = Number(env.SANITY_ASSET_POOL_LIMIT_BYTES);
  // Reads the limit on the number of documents.
  const documents = Number(env.SANITY_DOCUMENT_POOL_LIMIT);
  // Gives back both limits.
  return {
    // Uses the size limit if it is a proper number, or nothing if not.
    assetBytes: positiveWhole(assetBytes) ? assetBytes : null,
    // Uses the document limit in the same way.
    documents: positiveWhole(documents) ? documents : null,
  };
}

// Reads from Sanity's answer how many requests are allowed and how many are left for now.
function rateWindow(headers) {
  // Finds how many are left.
  const remaining = Number(
    // Looks for it under either of two common names.
    headers.get("ratelimit-remaining") ?? headers.get("x-ratelimit-remaining"),
  );
  // Finds how many are allowed.
  const limit = Number(
    // Looks for that under either of two common names too.
    headers.get("ratelimit-limit") ?? headers.get("x-ratelimit-limit"),
  );
  // Gives nothing if the numbers are missing or make no sense.
  if (!positiveWhole(limit) || !whole(remaining) || remaining > limit) return null;
  // Gives back both numbers.
  return { limit, remaining };
}

// Runs the check on Sanity and gives back a result for the status page.
export async function probeSanity(
  // Takes the service being checked, to know its ID.
  service,
  // Takes optional replacements for the network, settings and clock, which help in tests. The check gives up after 10 seconds.
  { fetchImpl = fetch, env = process.env, now = () => new Date(), timeoutMs = 10000 } = {},
// The steps of the check begin here.
) {
  // Notes the start time, to measure how long the check takes.
  const started = performance.now();
  // Prepares a result with a status, a message and how the evidence was gathered.
  const result = (status, message, evidence = "direct") => ({
    // Says which service it is about.
    serviceId: service.id,
    // Says whether the service is working.
    status,
    // Says when it was checked.
    checkedAt: now().toISOString(),
    // Says how many thousandths of a second it took.
    latencyMs: Math.round(performance.now() - started),
    // Gives the message to show.
    message,
    // Says if this was seen directly or if there is a gap in the monitoring.
    evidence,
  });
  // Reads the settings.
  const config = settings(env);
  // Checks that they are usable.
  if (!config)
    // If not, reports "unknown", because the check itself is not set up correctly.
    return result("unknown", "Sanity media-pool monitoring needs a valid project, dataset and API version.", "monitoring-gap");
  // The question sent to Sanity: how many images, files and documents there are, and the total size of the images and files.
  const query = '{"images":count(*[_type == "sanity.imageAsset"]),"files":count(*[_type == "sanity.fileAsset"]),"documents":count(*[]),"imageBytes":math::sum(*[_type == "sanity.imageAsset"].size),"fileBytes":math::sum(*[_type == "sanity.fileAsset"].size)}';
  // Prepares a way to cancel the request.
  const controller = new AbortController();
  // Cancels it if it takes too long.
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  // Tries the request.
  try {
    // Starts building the address to ask.
    const url = new URL(
      // Uses the project, version and dataset from the settings.
      `https://${config.project}.api.sanity.io/${config.version}/data/query/${config.dataset}`,
    );
    // Adds the question to the address.
    url.searchParams.set("query", query);
    // Sends the request and waits for the answer.
    const response = await fetchImpl(url, {
      // Only reads, and changes nothing.
      method: "GET",
      // Fails if Sanity points to a different address.
      redirect: "error",
      // Allows the time limit to cancel it.
      signal: controller.signal,
    });
    // Checks whether Sanity said there were too many requests.
    if (response.status === 429) {
      // Closes the unread answer.
      await response.body?.cancel();
      // Reports the service as slowed down.
      return result("degraded", "Sanity is rate limiting the media-pool aggregate query (HTTP 429).");
    }
    // Checks whether Sanity had a fault of its own.
    if (response.status >= 500) {
      // Closes the unread answer.
      await response.body?.cancel();
      // Reports an outage.
      return result("outage", "Sanity returned a server error while reading media-pool aggregates.");
    }
    // Checks for any other refusal.
    if (!response.ok) {
      // Closes the unread answer.
      await response.body?.cancel();
      // Reports "unknown", since the problem is more likely in the check's own set-up.
      return result("unknown", "Sanity media-pool monitoring access failed; check collector configuration.", "monitoring-gap");
    }
    // Reads the totals from the answer.
    const data = (await boundedJson(response)).result;
    // Checks that all five totals are proper numbers.
    if (!data || ![data.images, data.files, data.documents, data.imageBytes, data.fileBytes].every(whole))
      // Treats the answer as invalid if any is not.
      throw new Error("invalid aggregate");
    // Reads the storage limits from the settings.
    const limits = configuredPoolLimits(env);
    // Adds the sizes of the images and files together.
    const assets = data.imageBytes + data.fileBytes;
    // Prepares the words about storage used.
    const assetQuota = limits.assetBytes
      // With a known limit, shows the amount, the limit and the percentage.
      ? `shared assets ${assets} B / ${limits.assetBytes} B (${Math.round((assets / limits.assetBytes) * 100)}%)`
      // Without one, shows the amount and says the limit is unavailable.
      : `shared assets ${assets} B / unavailable`;
    // Prepares the words about the number of documents.
    const documentQuota = limits.documents
      // With a known limit, shows the count, the limit and the percentage.
      ? `documents ${data.documents} / ${limits.documents} (${Math.round((data.documents / limits.documents) * 100)}%)`
      // Without one, shows the count and says the limit is unavailable.
      : `documents ${data.documents} / unavailable`;
    // Reads how much of the request allowance is left.
    const window = rateWindow(response.headers);
    // Prepares the words about that allowance.
    const rateSummary = window
      // If known, shows how many requests are used, allowed and left.
      ? `Direct Content Lake API rate window: ${window.limit - window.remaining} / ${window.limit} used (${Math.round(((window.limit - window.remaining) / window.limit) * 100)}%); ${window.remaining} remaining.`
      // If not, says that Sanity did not share it.
      : "Direct Content Lake API rate window is not exposed by the provider response.";
    // Builds the good result.
    return result(
      // Reports the service as working.
      "operational",
      // Lists all the totals, the limits and the request allowance in one message.
      `Live Sanity Content Lake media pools: ${data.images} image assets / ${formatBytes(data.imageBytes)}; ${data.files} file assets / ${formatBytes(data.fileBytes)}; ${data.documents} documents. Live media-pool quotas: ${assetQuota}; ${documentQuota}. ${rateSummary}`,
    );
  // If anything above failed, does the next step.
  } catch {
    // Reports "unknown" with a general message and none of the error's details.
    return result("unknown", "Sanity media-pool aggregates could not be verified; request failed, timed out, or returned invalid data.", "monitoring-gap");
  // Always does the last step.
  } finally {
    // Switches off the time limit.
    clearTimeout(timer);
  }
}
