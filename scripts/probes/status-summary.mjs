// Server-only. One aggregate database read per collector run replaces the
// per-table count and data-availability requests. The database function
// public.status_operations_summary (partners.furries.ph migration
// 20261217040000) returns a version, counts and booleans only: never rows,
// identifiers, timestamps, payloads, destinations or error text. Probes share
// one memoized result per run.
import { PLATFORM_TABLES } from "./platform-targets.mjs";

export const SUMMARY_FUNCTION = "status_operations_summary";
export const SUMMARY_VERSION = 1;
export const SUMMARY_WINDOW_MS = 15 * 60_000;
const MAX_SUMMARY_BYTES = 256 * 1024;
const MAX_ERROR_BYTES = 16 * 1024;
// PostgREST reports a cancelled statement (statement_timeout) with this
// SQLSTATE. That is the monitoring query running out of time, not evidence of
// a failed platform read, so it is a gap like any other timeout.
const STATEMENT_TIMEOUT = "57014";

const isObject = (value) =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);
const isCount = (value) => Number.isSafeInteger(value) && value >= 0;

// Same shape the old per-table HEAD counts produced. Missing, failed
// ({ ok: false, error }) or malformed sections throw, and the caller reports a
// monitoring gap, never health.
export function summaryQueue(section, key) {
  const queue = key ? section?.[key] : section;
  if (section?.ok !== true || !isObject(queue)) throw new Error("invalid");
  const { successes, failures, overdue, stalled } = queue;
  if (![successes, failures, overdue, stalled].every(isCount))
    throw new Error("invalid");
  return { successes, failures, overdue: overdue + stalled };
}

export function summaryCounts(section, fields) {
  if (section?.ok !== true) throw new Error("invalid");
  const values = fields.map((field) => section[field]);
  if (!values.every(isCount)) throw new Error("invalid");
  return values;
}

async function boundedText(response, limit) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("No response");
  let size = 0;
  const chunks = [];
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw new Error("Response too large");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return Buffer.concat(chunks).toString("utf8");
}

// Reads only the error code of a failed response; the body is never kept.
async function errorCode(response) {
  try {
    const code = JSON.parse(await boundedText(response, MAX_ERROR_BYTES))?.code;
    return typeof code === "string" ? code : null;
  } catch {
    return null;
  }
}

// Returns a function that performs at most one request per loader instance.
// Outcome: { ok: true, data, elapsedMs } or
// { ok: false, reason: "config" | "credentials" | "rate-limit" | "server" |
//   "timeout" | "denied" | "invalid" | "failed", elapsedMs }.
export function createStatusSummaryLoader({
  fetchImpl = fetch,
  env = process.env,
  now = () => new Date(),
  timeoutMs = 10000,
  tables = PLATFORM_TABLES,
} = {}) {
  let pending;
  return () => (pending ??= load());
  async function load() {
    const started = performance.now();
    const finish = (outcome) => ({
      ...outcome,
      elapsedMs: performance.now() - started,
    });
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
        origin.pathname !== "/"
      )
        throw new Error();
    } catch {
      return finish({ ok: false, reason: "config" });
    }
    if (!key) return finish({ ok: false, reason: "credentials" });
    const date = now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(
        new URL(`/rest/v1/rpc/${SUMMARY_FUNCTION}`, origin),
        {
          method: "POST",
          headers: {
            apikey: key,
            ...(key.startsWith("sb_secret_")
              ? {}
              : { authorization: `Bearer ${key}` }),
            accept: "application/json",
            "content-type": "application/json",
          },
          // The same instants the old count filters used: run time minus 15
          // minutes, and run time.
          body: JSON.stringify({
            p_since: new Date(date.valueOf() - SUMMARY_WINDOW_MS).toISOString(),
            p_now: date.toISOString(),
            p_tables: [...tables],
          }),
          redirect: "error",
          signal: controller.signal,
        },
      );
      if (!response.ok) {
        if (response.status === 429) {
          await response.body?.cancel();
          return finish({ ok: false, reason: "rate-limit" });
        }
        if (response.status >= 500)
          return finish({
            ok: false,
            reason:
              (await errorCode(response)) === STATEMENT_TIMEOUT
                ? "timeout"
                : "server",
          });
        await response.body?.cancel();
        return finish({ ok: false, reason: "denied" });
      }
      const data = JSON.parse(await boundedText(response, MAX_SUMMARY_BYTES));
      if (
        !isObject(data) ||
        data.version !== SUMMARY_VERSION ||
        !isObject(data.sections) ||
        !isObject(data.tables)
      )
        return finish({ ok: false, reason: "invalid" });
      return finish({ ok: true, data });
    } catch {
      return finish({ ok: false, reason: "failed" });
    } finally {
      clearTimeout(timer);
    }
  }
}
