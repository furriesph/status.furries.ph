// Server-only. Metrics contract: https://supabase.com/docs/guides/telemetry/metrics
const MAX_BODY = 2 * 1024 * 1024;
async function boundedText(response) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Missing body");
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY) throw new Error("Oversized body");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return Buffer.concat(chunks).toString("utf8");
}

function capacity(text) {
  const metrics = new Map();
  for (const line of text.split("\n")) {
    const match = line.match(
      /^([a-zA-Z_:][a-zA-Z0-9_:]*)(\{[^\n]*\})?\s+([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)(?:\s+\d+)?\s*$/,
    );
    if (!match) continue;
    const value = Number(match[3]);
    if (!Number.isFinite(value) || value < 0) continue;
    const entries = metrics.get(match[1]) || [];
    entries.push({ labels: match[2] || "", value });
    metrics.set(match[1], entries);
  }
  const max = metrics.get("max_connections_connection_count");
  const active = metrics.get("connection_stats_connection_count");
  const direct = metrics.get("direct_connection_stats_connection_count");
  const sizes = metrics.get("node_filesystem_size_bytes");
  const avail = metrics.get("node_filesystem_avail_bytes");
  const readonly = metrics.get("node_filesystem_readonly") || [];
  if (
    !max?.length ||
    !active?.length ||
    !direct?.length ||
    !sizes?.length ||
    !avail?.length
  )
    return null;
  // Each server has its own connection budget; never average saturation away.
  const serverKey = (labels) =>
    [
      ...labels.matchAll(
        /(?:^|[,\{])(server|supabase_identifier|supabase_project_ref)="((?:\\.|[^"\\])*)"/g,
      ),
    ]
      .map((m) => `${m[1]}=${m[2]}`)
      .sort()
      .join(",");
  const connectionSamples = max.flatMap((limit) =>
    [active, direct].map((series) => {
      const samples = series.filter(
        (entry) => serverKey(entry.labels) === serverKey(limit.labels),
      );
      const used = samples.reduce((sum, entry) => sum + entry.value, 0);
      return limit.value > 0 && samples.length
        ? { used, limit: limit.value, ratio: used / limit.value }
        : null;
    }),
  );
  const labelsKey = (labels) =>
    [...labels.matchAll(/([a-zA-Z_][a-zA-Z0-9_]*)="((?:\\.|[^"\\])*)"/g)]
      .map((m) => `${m[1]}=${m[2]}`)
      .sort()
      .join(",");
  // Hosted database storage is /data. Root images can report zero available
  // bytes despite a writable database volume, so do not call those DB capacity.
  // A changed/missing data mount is a monitoring gap, never assumed healthy.
  const disks = sizes
    .filter(
      (entry) =>
        entry.value > 0 &&
        /mountpoint="\/data(?:\/[^"\\]*)?"/.test(entry.labels) &&
        !/fstype="(?:tmpfs|devtmpfs|overlay|squashfs|proc|sysfs|ramfs)"/.test(
          entry.labels,
        ) &&
        !readonly.some(
          (ro) =>
            labelsKey(ro.labels) === labelsKey(entry.labels) && ro.value === 1,
        ),
    )
    .map((size) => {
      const remaining = avail.find(
        (entry) => labelsKey(entry.labels) === labelsKey(size.labels),
      );
      return remaining && remaining.value <= size.value
        ? { used: size.value - remaining.value, limit: size.value, ratio: 1 - remaining.value / size.value }
        : null;
    });
  if (
    !disks.length ||
    [...connectionSamples, ...disks].some(
      (sample) => !sample || !Number.isFinite(sample.ratio),
    )
  )
    return null;
  const connection = connectionSamples.reduce((worst, sample) =>
    sample.ratio > worst.ratio ? sample : worst,
  );
  const disk = disks.reduce((worst, sample) =>
    sample.ratio > worst.ratio ? sample : worst,
  );
  const metricTotal = (name) =>
    (metrics.get(name) || []).reduce((sum, entry) => sum + entry.value, 0);
  return {
    connections: connection.ratio,
    disk: disk.ratio,
    connection,
    diskUsage: disk,
    authUsers: metricTotal("auth_users_user_count"),
    realtimeSubscriptions: metricTotal("realtime_postgres_changes_total_subscriptions"),
    poolerClientLimit: metricTotal("pgbouncer_config_max_client_connections"),
    poolerActiveClients: metricTotal("pgbouncer_pools_client_active_connections"),
  };
}

function managementProjectRef(env) {
  const ref = env.SUPABASE_PROJECT_REF;
  return typeof ref === "string" && /^[a-z0-9]{20}$/i.test(ref) ? ref : null;
}

function managementUsage(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 60) return null;
  const totals = { auth: 0, realtime: 0, rest: 0, storage: 0 };
  for (const sample of value) {
    if (!sample || typeof sample.timestamp !== "string") return null;
    const fields = [
      ["total_auth_requests", "auth"],
      ["total_realtime_requests", "realtime"],
      ["total_rest_requests", "rest"],
      ["total_storage_requests", "storage"],
    ];
    for (const [field, total] of fields) {
      if (!Number.isSafeInteger(sample[field]) || sample[field] < 0) return null;
      totals[total] += sample[field];
    }
  }
  return { ...totals, samples: value.length };
}

const AUTH_RATE_LIMITS = [
  ["rate_limit_anonymous_users", "anonymous users"],
  ["rate_limit_email_sent", "email sends"],
  ["rate_limit_sms_sent", "SMS sends"],
  ["rate_limit_token_refresh", "token refreshes"],
  ["rate_limit_verify", "verification attempts"],
  ["rate_limit_otp", "OTP requests"],
  ["rate_limit_web3", "Web3 requests"],
];

function authRateLimits(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const limits = [];
  for (const [key, label] of AUTH_RATE_LIMITS) {
    const amount = value[key];
    if (!Number.isSafeInteger(amount) || amount < 0) return null;
    limits.push({ label, amount });
  }
  return limits;
}

// Shared metrics scrape. One privileged metrics scrape per collector run feeds
// both the capacity and the product-limits components. Resolves to
// { status, body, elapsedMs } (body is null for a non-2xx status) or
// { failed: true, elapsedMs } for a network error, timeout or oversized body.
// The caller validates the origin and key before the first call.
export function createSupabaseMetricsLoader({
  fetchImpl = fetch,
  env = process.env,
  timeoutMs = 10000,
} = {}) {
  let pending;
  return () => (pending ??= load());
  async function load() {
    const started = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const key = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
      const response = await fetchImpl(
        new URL("/customer/v1/privileged/metrics", env.SUPABASE_URL),
        {
          method: "GET",
          headers: {
            authorization: `Basic ${Buffer.from(`service_role:${key}`).toString("base64")}`,
          },
          redirect: "error",
          signal: controller.signal,
        },
      );
      if (!response.ok) {
        await response.body?.cancel();
        return { status: response.status, body: null, elapsedMs: Date.now() - started };
      }
      const body = await boundedText(response);
      return { status: response.status, body, elapsedMs: Date.now() - started };
    } catch {
      return { failed: true, elapsedMs: Date.now() - started };
    } finally {
      clearTimeout(timer);
    }
  }
}

export async function probeSupabase(
  service,
  {
    fetchImpl = fetch,
    env = process.env,
    now = () => new Date(),
    timeoutMs = 10000,
    supabaseMetrics,
  } = {},
) {
  const started = Date.now();
  // Capacity and limits latency = own work plus the shared scrape duration,
  // excluding time spent waiting on a scrape the other component started.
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
  const key = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
  let origin;
  try {
    origin = new URL(env.SUPABASE_URL);
    if (
      origin.protocol !== "https:" ||
      origin.username ||
      origin.password ||
      origin.search ||
      origin.hash ||
      !["", "/"].includes(origin.pathname)
    )
      throw new Error("Invalid URL");
  } catch {
    return gap("Database monitoring configuration is missing or invalid.");
  }
  if (!key) return gap("Database monitoring credentials are not configured.");
  const target = service.check.target;
  const paths = {
    database: "/rest/v1/partners?select=id&limit=1",
    auth: "/auth/v1/health",
    capacity: "/customer/v1/privileged/metrics",
    limits: "/customer/v1/privileged/metrics",
  };
  if (!paths[target]) return gap("Database monitoring target is invalid.");
  const headers =
    target === "capacity" || target === "limits"
      ? {
          authorization: `Basic ${Buffer.from(`service_role:${key}`).toString("base64")}`,
        }
      : {
          apikey: key,
          ...(key.startsWith("sb_secret_")
            ? {}
            : { authorization: `Bearer ${key}` }),
        };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  async function management(path) {
    const token = env.SUPABASE_MANAGEMENT_TOKEN;
    const projectRef = managementProjectRef(env);
    if (!token || !projectRef) throw new Error("management configuration");
    const response = await fetchImpl(
      `https://api.supabase.com/v1/projects/${projectRef}${path}`,
      {
        method: "GET",
        headers: { authorization: `Bearer ${token}` },
        redirect: "error",
        signal: controller.signal,
      },
    );
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error("management request");
    }
    return JSON.parse(await boundedText(response));
  }
  const isMetrics = target === "capacity" || target === "limits";
  const loadMetrics =
    supabaseMetrics ??
    createSupabaseMetricsLoader({ fetchImpl, env, timeoutMs });
  try {
    let status;
    let body = null;
    let response;
    if (isMetrics) {
      const waitStarted = Date.now();
      const scrape = await loadMetrics();
      sharedWaitMs = Date.now() - waitStarted;
      sharedElapsedMs = scrape.elapsedMs;
      if (scrape.failed) throw new Error("metrics");
      status = scrape.status;
      body = scrape.body;
    } else {
      response = await fetchImpl(new URL(paths[target], origin), {
        method: "GET",
        headers,
        redirect: "error",
        signal: controller.signal,
      });
      status = response.status;
    }
    if (status < 200 || status >= 300) await response?.body?.cancel();
    if (status === 429)
      return result(
        "degraded",
        "Supabase is rate limiting monitoring requests (HTTP 429).",
      );
    if (status >= 500)
      return result("outage", "Supabase returned a server error.");
    if (status < 200 || status >= 300)
      return gap(
        "Supabase monitoring access failed; check collector configuration.",
      );
    if (!isMetrics) body = await boundedText(response);
    if (target === "capacity" || target === "limits") {
      const usage = capacity(body);
      if (!usage)
        return gap("Database capacity metrics are incomplete or invalid.");
      if (target === "limits") {
        const formatBytes = (value) => {
          if (value < 1024 ** 2) return `${Math.round(value / 1024)} KiB`;
          if (value < 1024 ** 3) return `${(value / 1024 ** 2).toFixed(1)} MiB`;
          return `${(value / 1024 ** 3).toFixed(2)} GiB`;
        };
        let managementSummary =
          "Management API request usage and Auth rate-limit configuration are unavailable; a separate management analytics credential is required.";
        try {
          const [usageResponse, authConfig] = await Promise.all([
            management("/analytics/endpoints/usage.api-counts"),
            management("/config/auth"),
          ]);
          const usageTotals = managementUsage(usageResponse?.result);
          const rateLimits = authRateLimits(authConfig);
          if (!usageTotals || !rateLimits) throw new Error("management response");
          managementSummary = `Supabase Management API requests across the latest ${usageTotals.samples} one-minute samples: Auth ${usageTotals.auth}; Realtime ${usageTotals.realtime}; REST ${usageTotals.rest}; Storage ${usageTotals.storage}. Current Auth rate limits per configured rolling hour: ${rateLimits.map(({ label, amount }) => `${label} ${amount}`).join("; ")}.`;
        } catch {
          // The direct product metrics stay useful when optional management
          // analytics are denied or unavailable; no usage is fabricated.
        }
        return result(
          usage.connections >= 0.8 || usage.disk >= 0.8
            ? "degraded"
            : "operational",
          `Live Supabase product limits: database disk ${formatBytes(usage.diskUsage.used)} / ${formatBytes(usage.diskUsage.limit)} (${Math.round(usage.disk * 100)}%); busiest database connection pool ${Math.round(usage.connection.used)} / ${Math.round(usage.connection.limit)} (${Math.round(usage.connections * 100)}%); ${Math.round(usage.authUsers)} Auth users; ${Math.round(usage.realtimeSubscriptions)} active Realtime subscriptions; ${Math.round(usage.poolerActiveClients)} / ${Math.round(usage.poolerClientLimit)} pooler client connections. ${managementSummary} Organization plan allowances, MAU, egress and Storage billing usage are not inferred.`,
        );
      }
      const resource =
        usage.connections >= usage.disk ? "connection" : "filesystem";
      if (usage.connections >= 0.95 || usage.disk >= 0.95)
        return result(
          "degraded",
          `Database ${resource} capacity is at least 95% utilized.`,
        );
      if (usage.connections >= 0.8 || usage.disk >= 0.8)
        return result(
          "degraded",
          `Database ${resource} capacity is at least 80% utilized.`,
        );
      return result(
        "operational",
        "Database connections and disk have more than 20% headroom.",
      );
    }
    const parsed = JSON.parse(body);
    if (
      target === "database" &&
      (!Array.isArray(parsed) ||
        parsed.length > 1 ||
        parsed.some((row) => !row || typeof row.id !== "string"))
    )
      return gap("Database read returned an unexpected response.");
    if (
      target === "auth" &&
      (!parsed ||
        typeof parsed !== "object" ||
        parsed.name !== "GoTrue" ||
        typeof parsed.version !== "string")
    )
      return gap("Authentication health returned an unexpected response.");
    if (Date.now() - started >= 3000)
      return result(
        "degraded",
        "Supabase responded slowly to the read-only health check.",
      );
    return result(
      "operational",
      target === "database"
        ? "Read-only database query succeeded."
        : "Authentication health endpoint responded successfully.",
    );
  } catch {
    return gap(
      "Supabase health could not be verified; request failed, timed out, or returned invalid data.",
    );
  } finally {
    clearTimeout(timer);
  }
}
