// Reviewed, server-only read probes. These establish data availability, never
// write success, end-user authorization correctness, payment or message delivery.
import { PLATFORM_TARGETS } from "./platform-targets.mjs";
import { createStatusSummaryLoader } from "./status-summary.mjs";
export { PLATFORM_TARGETS };

async function readJson(response) {
  const reader = response.body?.getReader();
  if (!reader) throw Error("No response");
  let size = 0;
  const chunks = [];
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 1024 * 1024) throw Error("Response too large");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

export async function probePlatform(
  service,
  {
    fetchImpl = fetch,
    env = process.env,
    now = () => new Date(),
    timeoutMs = 10000,
    summary,
  } = {},
) {
  const started = Date.now();
  // Latency = this probe's own work plus the shared summary request duration,
  // excluding time spent waiting on a request another probe already started.
  let sharedWaitMs = 0;
  let sharedElapsedMs = 0;
  const result = (status, message, evidence = "direct") => ({
    serviceId: service.id,
    status,
    checkedAt: now().toISOString(),
    latencyMs: Math.max(
      0,
      Math.round(Date.now() - started - sharedWaitMs + sharedElapsedMs),
    ),
    message,
    evidence,
  });
  const gap = (message) => result("unknown", message, "monitoring-gap");
  const target = PLATFORM_TARGETS[service.check.target];
  if (!target || !Object.hasOwn(PLATFORM_TARGETS, service.check.target))
    return gap("No reviewed platform availability probe is configured.");
  let origin;
  try {
    origin = new URL(env.SUPABASE_URL);
    if (
      origin.protocol !== "https:" ||
      origin.username ||
      origin.password ||
      origin.search ||
      origin.hash ||
      origin.pathname !== "/"
    )
      throw Error("Invalid origin");
  } catch {
    return gap("Platform data monitoring configuration is unavailable.");
  }
  const key = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) return gap("Platform data monitoring credentials are unavailable.");
  const serverError = () =>
    result(
      "outage",
      "A platform data or public discovery read returned a server error.",
    );
  const accessGap = () =>
    gap(
      "Platform read access is unavailable; monitoring configuration or schema needs review.",
    );
  const unexpected = () =>
    gap("Platform read returned an unexpected response.");
  const unverified = () =>
    gap(
      "Platform read availability could not be verified; request failed, timed out, or returned invalid data.",
    );
  const loadSummary =
    summary ?? createStatusSummaryLoader({ fetchImpl, env, now, timeoutMs });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    // One shared summary request covers every reviewed table read.
    const waitStarted = Date.now();
    const loaded = await loadSummary();
    sharedWaitMs = Date.now() - waitStarted;
    sharedElapsedMs = loaded.elapsedMs;
    if (!loaded.ok) {
      if (loaded.reason === "rate-limit")
        return result(
          "degraded",
          "Platform read requests are being rate limited (HTTP 429).",
        );
      if (loaded.reason === "server") return serverError();
      if (loaded.reason === "denied") return accessGap();
      if (loaded.reason === "invalid") return unexpected();
      // config, credentials, timeout (statement cancelled) and failed requests.
      return unverified();
    }
    // Same order and stop-on-first-failure as the former sequential reads.
    for (const table of target.tables) {
      const read = loaded.data.tables[table];
      if (!read || typeof read !== "object" || typeof read.ok !== "boolean")
        return unexpected();
      if (!read.ok) {
        // A server error on the read is observed impact, as an HTTP 5xx was.
        if (read.error === "server") return serverError();
        // Missing table, column or grant: the former 4xx access gap.
        if (read.error === "schema") return accessGap();
        // A lock wait past 2 s or the monitoring query's own time budget is
        // unavailable telemetry, never a service failure.
        if (read.error === "busy" || read.error === "budget")
          return unverified();
        return unexpected();
      }
      if (read.id_is_text !== true) return unexpected();
    }
    if (target.publicPath) {
      const response = await fetchImpl(
        new URL(target.publicPath, "https://api.furries.ph"),
        {
          method: "GET",
          redirect: "error",
          signal: controller.signal,
          headers: { accept: "application/json" },
        },
      );
      if (!response.ok) {
        await response.body?.cancel();
        if (response.status === 429)
          return result(
            "degraded",
            "Platform read requests are being rate limited (HTTP 429).",
          );
        if (response.status >= 500) return serverError();
        return accessGap();
      }
      const body = await readJson(response);
      const rows = target.listKey === null ? body : body?.[target.listKey];
      if (!Array.isArray(rows)) return unexpected();
    }
    return result(
      "operational",
      target.publicPath
        ? "Data reads and public discovery API responded. Writes and protected actions were not exercised."
        : "Service data reads succeeded. Protected actions and writes were not exercised.",
    );
  } catch {
    return unverified();
  } finally {
    clearTimeout(timer);
  }
}
